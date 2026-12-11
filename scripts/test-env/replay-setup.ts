// Monta a temporada de testes "replay": o Brasileirão 2026 jogado de novo, em ritmo acelerado,
// com as regras de 2027 (tabela, valorização, saldo, fechamento do mercado). Serve para o Gabriel e os
// amigos testarem rodadas de verdade (escalar, parciais, consolidação, preços, ligas) antes de 27/01.
//
// O que faz, em ordem:
//  1. importa calendário, clubes, elencos e técnicos de 2026 (mesmo importador da Edge Function);
//  2. marca 2026 como temporada corrente em modo replay, com a configuração de 2027 copiada;
//  3. reagenda os 380 jogos: rodada N começa em start + (N−1) × roundEveryHours, jogos espaçados;
//  4. guarda o payload completo de cada jogo em raw_payloads (o replay lê de lá, sem Sportmonks);
//  5. grava os preços da rodada 1 (média de 2026 com a tabela de 2027, como na simulação);
//  6. abre o mercado da rodada 1.
// Depois disso, o pg_cron conduz tudo: fecha o mercado, reproduz os jogos, consolida e reabre.

import type { OutfieldPosition } from '../../src/domain/formations.ts';
import { mean } from '../../src/domain/game/points.ts';
import { parseScoringRules, type ScoringRuleRow } from '../../src/domain/game/rules.ts';
import { deriveScouts, scoreScouts } from '../../src/domain/game/scouts.ts';
import { SCOUT_CONFIG } from '../../src/domain/game/season-rules.ts';
import { initialPrice, minimumToGain } from '../../src/domain/game/valuation.ts';
import { parseValuationConfig } from '../../supabase/functions/_shared/scoring/prices.ts';
import { REPLAY_ENTITY } from '../../supabase/functions/_shared/scoring/replay.ts';
import { parseFixture } from '../../supabase/functions/_shared/sportmonks/fixture.ts';
import { importSeason, storeRawPayloads, type Row, type ScoringDb } from '../../supabase/functions/_shared/sportmonks/importer.ts';
import type { SeasonBundle } from '../../supabase/functions/_shared/sportmonks/types.ts';

export interface ReplayOptions {
  /** Início do 1º jogo da rodada 1. Precisa ser depois de agora + closeMinutes. */
  start: Date;
  /** Horas entre o início de uma rodada e o da seguinte. */
  roundEveryHours: number;
  /** Minutos entre um jogo e o próximo da mesma rodada. */
  matchGapMinutes: number;
  /** Duração real de cada jogo reproduzido. */
  matchMinutes: number;
  /** Mercado fecha N minutos antes do 1º jogo (2027 usa 30). */
  closeMinutes: number;
  /** Espera depois do último jogo para consolidar. */
  consolidationDelayMinutes: number;
  /** Ano da temporada que serve de modelo (tabela, valorização, saldo). */
  templateYear: number;
  sha256: (text: string) => Promise<string>;
}

export interface ReplaySummary {
  season_id: number;
  matches: number;
  first_kickoff: string;
  last_kickoff: string;
  market_closes_at: unknown;
  priced_players: number;
}

const num = (v: unknown): number => Number(v);
const OUTFIELD = new Set(['GOL', 'LAT', 'ZAG', 'MEI', 'ATA']);

export async function setupReplaySeason(db: ScoringDb, bundle: SeasonBundle, opts: ReplayOptions): Promise<ReplaySummary> {
  if (opts.start.getTime() - opts.closeMinutes * 60_000 <= Date.now()) {
    throw new Error('O início precisa ser depois de agora + o tempo de fechamento do mercado.');
  }

  // 1. Calendário, clubes, elencos, técnicos.
  const imported = await importSeason(db, bundle, { today: bundle.season.ending_at?.slice(0, 10) ?? '2026-12-31', syncRosters: true });
  const seasonId = imported.season_id;

  // Pasta só com jogos (sem elencos): quem jogou em 2026 fica disponível no mercado.
  if (Object.keys(bundle.squads).length === 0) {
    const smIds = [...new Set(bundle.fixtures.flatMap((f) => (f.lineups ?? []).map((l) => l.player_id)).filter((id) => id != null))];
    const rows = await db.selectIn('players', 'sportmonks_player_id', smIds, 'sportmonks_player_id,name,display_name');
    await db.upsert('players', rows.map((p) => ({ ...p, is_active: true })), 'sportmonks_player_id');
  }

  // 2. Configuração copiada da temporada modelo.
  const template = (await db.selectIn('seasons', 'year', [opts.templateYear], 'id,initial_balance,valuation_config'))[0];
  if (!template) throw new Error(`Temporada modelo ${opts.templateYear} não existe`);
  const valuation = parseValuationConfig(template.valuation_config);
  const season = (await db.selectIn('seasons', 'id', [seasonId], 'id,year,name'))[0]!;

  for (const current of await db.selectEq('seasons', 'is_current', 'true', 'year,name', 'id')) {
    if (num(current.year) !== num(season.year)) await db.upsert('seasons', [{ year: current.year, name: current.name, is_current: false }], 'year');
  }
  await db.upsert(
    'seasons',
    [
      {
        year: season.year,
        name: season.name,
        is_current: true,
        data_source: 'replay',
        replay_config: { matchMinutes: opts.matchMinutes },
        valuation_config: template.valuation_config,
        initial_balance: template.initial_balance,
        market_close_minutes_before: opts.closeMinutes,
        consolidation_delay: `${opts.consolidationDelayMinutes} minutes`,
      },
    ],
    'year',
  );

  const templateRules = await db.selectEq('scoring_rules', 'season_id', num(template.id), 'code,name,points,applies_to,enabled,sort_order,notes', 'id');
  await db.upsert('scoring_rules', templateRules.map((r) => ({ ...r, season_id: seasonId })), 'season_id,code');
  const rules = parseScoringRules(templateRules as unknown as ScoringRuleRow[]);

  // 3. Rodadas zeradas e jogos reagendados.
  const rounds = await db.selectEq('rounds', 'season_id', seasonId, 'id,number', 'number');
  await db.upsert(
    'rounds',
    rounds.map((r) => ({ season_id: seasonId, number: r.number, status: 'scheduled', market_opens_at: null, market_closes_at: null })),
    'season_id,number',
  );
  const roundNumber = new Map(rounds.map((r) => [num(r.id), num(r.number)]));
  const matches = await db.selectEq('matches', 'season_id', seasonId, 'id,sportmonks_fixture_id,round_id,home_club_id,away_club_id,kickoff_at', 'id');
  const byRound = new Map<number, Row[]>();
  for (const m of matches) {
    const n = roundNumber.get(num(m.round_id));
    if (n === undefined) continue;
    (byRound.get(n) ?? byRound.set(n, []).get(n)!).push(m);
  }
  const kickoffs: string[] = [];
  const rescheduled: Row[] = [];
  for (const [n, list] of byRound) {
    list.sort((a, b) => String(a.kickoff_at).localeCompare(String(b.kickoff_at)) || num(a.id) - num(b.id));
    list.forEach((m, i) => {
      const kickoff = new Date(opts.start.getTime() + (n - 1) * opts.roundEveryHours * 3_600_000 + i * opts.matchGapMinutes * 60_000).toISOString();
      kickoffs.push(kickoff);
      rescheduled.push({
        sportmonks_fixture_id: m.sportmonks_fixture_id,
        season_id: seasonId,
        round_id: m.round_id,
        home_club_id: m.home_club_id,
        away_club_id: m.away_club_id,
        kickoff_at: kickoff,
        status: 'scheduled',
        home_score: null,
        away_score: null,
        stats_status: 'partial',
        finished_at: null,
        consolidated_at: null,
      });
    });
  }
  if (rescheduled.length) await db.upsert('matches', rescheduled, 'sportmonks_fixture_id');

  // 4. Payload completo de cada jogo para o replay.
  const matchIdBySm = new Map(matches.map((m) => [num(m.sportmonks_fixture_id), num(m.id)]));
  const raw = [];
  for (const f of bundle.fixtures) {
    if (!matchIdBySm.has(f.id)) continue;
    raw.push({ entity: REPLAY_ENTITY, external_id: f.id, match_id: matchIdBySm.get(f.id)!, payload: { data: f }, sha256: await opts.sha256(JSON.stringify(f)) });
  }
  for (let i = 0; i < raw.length; i += 20) await storeRawPayloads(db, raw.slice(i, i + 20));

  // 5. Preços da rodada 1: média da temporada com a tabela da temporada modelo.
  const players = await db.selectEq('players', 'is_active', 'true', 'id,sportmonks_player_id,position,club_id', 'id');
  const clubs = await db.selectAll('clubs', 'id,sportmonks_team_id');
  const clubBySm = new Map(clubs.map((c) => [num(c.sportmonks_team_id), num(c.id)]));
  const allPlayers = await db.selectIn(
    'players',
    'sportmonks_player_id',
    [...new Set(bundle.fixtures.flatMap((f) => (f.lineups ?? []).map((l) => l.player_id)).filter((id) => id != null))],
    'sportmonks_player_id,position',
  );
  const positionBySm = new Map(allPlayers.map((p) => [num(p.sportmonks_player_id), p.position]));
  const appearances = new Map<number, number[]>();
  const clubGames = new Map<number, number[]>();
  for (const f of bundle.fixtures) {
    const parsed = parseFixture(f);
    if (parsed.status !== 'finished') continue;
    const perClub = new Map<number, number[]>();
    for (const p of parsed.players) {
      const position = positionBySm.get(p.playerId);
      if (typeof position !== 'string' || !OUTFIELD.has(position) || !((p.stats.minutes ?? 0) > 0)) continue;
      const conceded = p.teamId === parsed.home.id ? parsed.away.goals : parsed.home.goals;
      const points = scoreScouts(deriveScouts(p.stats, { teamGoalsConceded: conceded }, SCOUT_CONFIG), position as OutfieldPosition, rules).points;
      (appearances.get(p.playerId) ?? appearances.set(p.playerId, []).get(p.playerId)!).push(points);
      (perClub.get(p.teamId) ?? perClub.set(p.teamId, []).get(p.teamId)!).push(points);
    }
    for (const [teamSm, points] of perClub) {
      const club = clubBySm.get(teamSm);
      if (club !== undefined) (clubGames.get(club) ?? clubGames.set(club, []).get(club)!).push(mean(points)!);
    }
  }
  const round1 = rounds.find((r) => num(r.number) === 1);
  if (!round1) throw new Error('Temporada sem rodada 1');
  const prices: Row[] = players
    .filter((p) => p.position != null)
    .map((p) => {
      const history =
        p.position === 'TEC' ? (p.club_id == null ? [] : (clubGames.get(num(p.club_id)) ?? [])) : (appearances.get(num(p.sportmonks_player_id)) ?? []);
      const price = initialPrice(mean(history), history.length, valuation.initialPrice);
      return { player_id: p.id, round_id: round1.id, price, variation: 0, min_to_value: minimumToGain(price, [], valuation.valuation) };
    });
  if (prices.length) await db.upsert('player_prices', prices, 'player_id,round_id');

  // 6. Mercado da rodada 1.
  const closes = await db.rpc('open_round_market', { p_round_id: num(round1.id) });

  kickoffs.sort();
  return {
    season_id: seasonId,
    matches: rescheduled.length,
    first_kickoff: kickoffs[0] ?? '',
    last_kickoff: kickoffs.at(-1) ?? '',
    market_closes_at: closes,
    priced_players: prices.length,
  };
}
