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
import { loadRound, scoreRound, type RoundScoreSummary } from './round.ts';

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
}

/**
 * Consolida a rodada: grava como final cada jogo encerrado que ainda é parcial.
 * A espera pela consolidação do fornecedor (seasons.consolidation_delay) fica com quem agenda a chamada.
 */
export async function runConsolidate(db: ScoringDb, api: SportmonksClient, sha256: Sha256, roundId: number): Promise<ConsolidateSummary> {
  const round = await loadRound(db, roundId);
  const pendingIds = round.matches.filter((m) => m.status !== 'postponed' && m.status !== 'cancelled' && !m.final).map((m) => m.id);
  const fixtureIds = pendingIds.length
    ? (await db.selectIn('matches', 'id', pendingIds, 'id,sportmonks_fixture_id')).map((m) => num(m.sportmonks_fixture_id))
    : [];

  const fixtures: IngestResult[] = [];
  for (const id of fixtureIds) {
    const fixture = await fetchFixture(api, id);
    // Só consolida jogo que o fornecedor dá como encerrado (ou adiado/cancelado); o resto fica parcial.
    fixtures.push(await ingestAndStore(db, sha256, fixture, isClosedState(fixture.state_id)));
  }

  const scored = await scoreRound(db, roundId);
  let prices: PriceUpdateSummary | null = null;
  if (scored.status === 'final') {
    prices = await updatePrices(db, roundId);
    const r = (await db.selectIn('rounds', 'id', [roundId], 'season_id,number'))[0]!;
    await db.upsert('rounds', [{ season_id: r.season_id, number: r.number, status: 'consolidated' }], 'season_id,number');
  }
  return { fixtures, round: scored, prices, consolidated: scored.status === 'final' };
}

/** Encerrado, adiado ou cancelado: o jogo não muda mais dentro da rodada. */
function isClosedState(stateId: number): boolean {
  const status = mapMatchStatus(stateId);
  return status === 'finished' || status === 'postponed' || status === 'cancelled';
}
