// Rotinas da pontuação, chamadas pela Edge Function score-round (e testadas com banco em memória).
//
// - live: polling durante os jogos (seção 3). Busca livescores/inplay e também cada jogo que o
//   banco ainda acha que está ao vivo mas saiu do inplay (apito final), grava parcial e repontua.
// - consolidate: depois dos jogos, rebusca cada jogo encerrado, grava como final, repontua a rodada
//   e, com a rodada inteira final, atualiza preços e marca a rodada como consolidada.
// - score: só repontua (ex.: depois de um admin corrigir a posição de um jogador).

import type { SportmonksClient } from '../sportmonks/client.ts';
import { INCLUDES } from '../sportmonks/client.ts';
import type { ScoringDb } from '../sportmonks/importer.ts';
import { storeRawPayloads } from '../sportmonks/importer.ts';
import { mapMatchStatus } from '../sportmonks/transform.ts';
import type { SmFixture } from '../sportmonks/types.ts';
import { ingestFixture, type IngestResult } from './ingest.ts';
import { updatePrices, type PriceUpdateSummary } from './prices.ts';
import { replayFrame, storedFixture } from './replay.ts';
import { loadRound, scoreRound, type RoundScoreSummary } from './round.ts';

/** De onde vem o payload de um jogo: a API da Sportmonks ou o replay gravado. */
export type FixtureSource = (fixtureId: number) => Promise<SmFixture>;

export function sportmonksSource(api: SportmonksClient): FixtureSource {
  return (id) => fetchFixture(api, id);
}

export function replaySource(db: ScoringDb): FixtureSource {
  return (id) => storedFixture(db, id);
}

export type Sha256 = (text: string) => Promise<string>;

const num = (v: unknown): number => Number(v);

async function ingestAndStore(db: ScoringDb, sha256: Sha256, fixture: SmFixture, final: boolean): Promise<IngestResult> {
  const result = await ingestFixture(db, fixture, { final });
  if (!('skipped' in result)) {
    await storeRawPayloads(db, [
      { entity: 'fixture', external_id: fixture.id, match_id: result.match_id, payload: fixture, sha256: await sha256(JSON.stringify(fixture)) },
    ]);
  }
  return result;
}

async function fetchFixture(api: SportmonksClient, fixtureId: number): Promise<SmFixture> {
  return (await api.get<SmFixture>(`/football/fixtures/${fixtureId}`, { include: INCLUDES.fixtureStats })).data;
}

/** Reprocessa um jogo (com payload bruto) e repontua a rodada dele. */
export async function runFixture(db: ScoringDb, api: SportmonksClient, sha256: Sha256, fixtureId: number, final: boolean) {
  const fixture = await ingestAndStore(db, sha256, await fetchFixture(api, fixtureId), final);
  const round = 'round_id' in fixture && fixture.round_id != null ? await scoreRound(db, fixture.round_id) : null;
  return { fixture, round };
}

export interface LiveSummary {
  fixtures: IngestResult[];
  rounds: RoundScoreSummary[];
}

export async function runLive(db: ScoringDb, api: SportmonksClient, sha256: Sha256): Promise<LiveSummary> {
  const inplay = await api.getAll<SmFixture>('/football/livescores/inplay', { include: INCLUDES.fixtureStats });
  const results: IngestResult[] = [];
  for (const fixture of inplay) results.push(await ingestAndStore(db, sha256, fixture, false));

  // Jogos que acabaram desde a última consulta saem do inplay: busca um a um para pegar o apito final.
  const seen = new Set(inplay.map((f) => f.id));
  const stillLive = (await db.selectEq('matches', 'status', 'live', 'sportmonks_fixture_id', 'id'))
    .map((m) => num(m.sportmonks_fixture_id))
    .filter((id) => id && !seen.has(id));
  for (const id of stillLive) results.push(await ingestAndStore(db, sha256, await fetchFixture(api, id), false));

  const roundIds = [...new Set(results.flatMap((r) => ('round_id' in r && r.round_id != null ? [r.round_id] : [])))];
  const rounds: RoundScoreSummary[] = [];
  for (const id of roundIds) rounds.push(await scoreRound(db, id));
  return { fixtures: results, rounds };
}

export interface ConsolidateSummary {
  fixtures: IngestResult[];
  round: RoundScoreSummary;
  prices: PriceUpdateSummary | null;
  consolidated: boolean;
  /** Mercado da rodada seguinte: quando fecha, ou por que não abriu (ex.: rodada sem jogo marcado). */
  next_market: { round_id: number; closes_at?: unknown; error?: string } | null;
}

/**
 * Replay: avança cada jogo da temporada corrente que já "começou", conforme o relógio.
 * Duração de cada jogo em minutos reais: seasons.replay_config.matchMinutes (padrão 15).
 */
export async function runReplayTick(db: ScoringDb, now: Date = new Date()): Promise<LiveSummary> {
  const season = (await db.selectEq('seasons', 'is_current', 'true', 'id,data_source,replay_config', 'id'))[0];
  if (!season || season.data_source !== 'replay') return { fixtures: [], rounds: [] };
  const matchMinutes = Number((season.replay_config as { matchMinutes?: number } | null)?.matchMinutes ?? 15);
  const matches = (await db.selectEq('matches', 'season_id', num(season.id), 'id,sportmonks_fixture_id,status,kickoff_at', 'id')).filter(
    (m) => (m.status === 'scheduled' || m.status === 'live') && m.kickoff_at != null && new Date(String(m.kickoff_at)) <= now,
  );
  const results: IngestResult[] = [];
  for (const m of matches) {
    const progress = (now.getTime() - new Date(String(m.kickoff_at)).getTime()) / (matchMinutes * 60_000);
    const fixture = replayFrame(await storedFixture(db, num(m.sportmonks_fixture_id)), progress);
    // O payload completo já está guardado: não grava um bruto por quadro.
    results.push(await ingestFixture(db, fixture, { final: false }));
  }
  const roundIds = [...new Set(results.flatMap((r) => ('round_id' in r && r.round_id != null ? [r.round_id] : [])))];
  const rounds: RoundScoreSummary[] = [];
  for (const id of roundIds) rounds.push(await scoreRound(db, id));
  return { fixtures: results, rounds };
}

/**
 * Consolida a rodada: grava como final cada jogo encerrado que ainda é parcial.
 * A espera pela consolidação do fornecedor (seasons.consolidation_delay) fica com quem agenda a chamada.
 */
export async function runConsolidate(db: ScoringDb, source: FixtureSource, sha256: Sha256, roundId: number): Promise<ConsolidateSummary> {
  const round = await loadRound(db, roundId);
  const pendingIds = round.matches.filter((m) => m.status !== 'postponed' && m.status !== 'cancelled' && !m.final).map((m) => m.id);
  const fixtureIds = pendingIds.length
    ? (await db.selectIn('matches', 'id', pendingIds, 'id,sportmonks_fixture_id')).map((m) => num(m.sportmonks_fixture_id))
    : [];

  const fixtures: IngestResult[] = [];
  for (const id of fixtureIds) {
    const fixture = await source(id);
    // Só consolida jogo que o fornecedor dá como encerrado (ou adiado/cancelado); o resto fica parcial.
    fixtures.push(await ingestAndStore(db, sha256, fixture, isClosedState(fixture.state_id)));
  }

  const scored = await scoreRound(db, roundId);
  let prices: PriceUpdateSummary | null = null;
  let nextMarket: { round_id: number; closes_at?: unknown; error?: string } | null = null;
  if (scored.status === 'final') {
    prices = await updatePrices(db, roundId);
    const r = (await db.selectIn('rounds', 'id', [roundId], 'season_id,number'))[0]!;
    await db.upsert('rounds', [{ season_id: r.season_id, number: r.number, status: 'consolidated' }], 'season_id,number');
    // Seção 7: o mercado da rodada seguinte abre depois da consolidação.
    if (prices.next_round_id !== null) {
      try {
        nextMarket = { round_id: prices.next_round_id, closes_at: await db.rpc('open_round_market', { p_round_id: prices.next_round_id }) };
      } catch (error) {
        nextMarket = { round_id: prices.next_round_id, error: String(error instanceof Error ? error.message : error) };
      }
    }
  }
  return { fixtures, round: scored, prices, consolidated: scored.status === 'final', next_market: nextMarket };
}

/** Encerrado, adiado ou cancelado: o jogo não muda mais dentro da rodada. */
function isClosedState(stateId: number): boolean {
  const status = mapMatchStatus(stateId);
  return status === 'finished' || status === 'postponed' || status === 'cancelled';
}
