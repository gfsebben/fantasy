// Preços por rodada (CLAUDE.md, seção 7). Parâmetros sempre de seasons.valuation_config.
//
// - seedInitialPrices: preço da 1ª rodada = média da temporada anterior (pontuada com a tabela
//   da temporada nova, como na simulação) ÷ pointsPerCoin, entre min e max.
// - updatePrices: depois da rodada R consolidada, grava os preços da rodada R+1.
//   Só pontuação final entra. Quem não entrou em campo mantém o preço. Em seguida, o patrimônio de
//   cada time soma a variação de todos os escalados (team_round_scores.patrimony_variation).

import type { ScoutCounts } from '../../../../src/domain/game/scouts.ts';
import { livePlayerResult } from '../../../../src/domain/game/live.ts';
import { mean } from '../../../../src/domain/game/points.ts';
import { parseScoringRules, type ScoringRuleRow } from '../../../../src/domain/game/rules.ts';
import {
  initialPrice,
  minimumToGain,
  nextPrice,
  type InitialPriceConfig,
  type ValuationConfig,
} from '../../../../src/domain/game/valuation.ts';
import type { OutfieldPosition } from '../../../../src/domain/formations.ts';
import type { Row, ScoringDb } from '../sportmonks/importer.ts';
import { isRoundFinal, loadRound } from './round.ts';

const num = (v: unknown): number => Number(v);
const OUTFIELD = new Set(['GOL', 'LAT', 'ZAG', 'MEI', 'ATA']);

export interface SeasonValuation {
  valuation: ValuationConfig;
  initialPrice: InitialPriceConfig;
}

/** Lê e confere seasons.valuation_config. Sem configuração, não há preço: melhor parar do que inventar. */
export function parseValuationConfig(raw: unknown): SeasonValuation {
  const cfg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<SeasonValuation> | null;
  const v = cfg?.valuation;
  const i = cfg?.initialPrice;
  const isNum = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  const ok =
    v && i &&
    [v.pointsPerCoin, v.recentWeight, v.recentWindow, v.coinsPerPoint, v.minPrice].every(isNum) &&
    Array.isArray(v.earlyRoundFactors) && v.earlyRoundFactors.every(isNum) &&
    (v.maxRise === null || isNum(v.maxRise)) && (v.maxFall === null || isNum(v.maxFall)) &&
    [i.pointsPerCoin, i.min, i.max, i.minGames, i.defaultPrice].every(isNum);
  if (!ok) throw new Error('seasons.valuation_config ausente ou incompleto');
  return { valuation: v, initialPrice: i };
}

async function seasonValuation(db: ScoringDb, seasonId: number): Promise<SeasonValuation> {
  const season = (await db.selectIn('seasons', 'id', [seasonId], 'id,valuation_config'))[0];
  return parseValuationConfig(season?.valuation_config);
}

/** Jogadores do mercado: ativos, com posição (técnicos inclusive). */
async function marketPlayers(db: ScoringDb): Promise<Row[]> {
  const all = await db.selectEq('players', 'is_active', 'true', 'id,position,club_id', 'id');
  return all.filter((p) => p.position != null);
}

export interface InitialPricesSummary {
  round_id: number;
  players: number;
  with_history: number;
}

/**
 * Preços da 1ª rodada a partir da temporada anterior. Recusa se a rodada já tem escalação
 * (o preço de compra já foi carimbado e mudar agora seria injusto).
 */
export async function seedInitialPrices(
  db: ScoringDb,
  opts: { roundId: number; sourceSeasonId: number },
): Promise<InitialPricesSummary> {
  const round = await loadRound(db, opts.roundId);
  if ((await db.selectEq('lineups', 'round_id', opts.roundId, 'id', 'id')).length) {
    throw new Error(`Rodada ${opts.roundId} já tem escalações: preços iniciais não podem mudar`);
  }
  const cfg = await seasonValuation(db, round.seasonId);
  const rules = parseScoringRules(
    (await db.selectEq('scoring_rules', 'season_id', round.seasonId, 'code,points,applies_to,enabled', 'id')) as unknown as ScoringRuleRow[],
  );

  const matches = (await db.selectEq('matches', 'season_id', opts.sourceSeasonId, 'id,status', 'id')).filter((m) => m.status === 'finished');
  const stats = await db.selectIn('match_player_stats', 'match_id', matches.map((m) => num(m.id)), 'match_id,player_id,club_id,minutes_played,scouts');
  const market = await marketPlayers(db);
  const positionOf = new Map(market.map((p) => [num(p.id), String(p.position)]));

  // Pontos por aparição (quem entrou em campo) e média do clube em cada jogo (para o técnico).
  const appearances = new Map<number, number[]>();
  const clubMatch = new Map<string, number[]>();
  const statPlayers = await db.selectIn('players', 'id', [...new Set(stats.map((s) => num(s.player_id)))], 'id,position');
  const statPosition = new Map(statPlayers.map((p) => [num(p.id), p.position]));
  for (const s of stats) {
    const position = statPosition.get(num(s.player_id));
    if (typeof position !== 'string' || !OUTFIELD.has(position) || !(num(s.minutes_played) > 0)) continue;
    const r = livePlayerResult(
      { position: position as OutfieldPosition, matchStatus: 'finished', minutes: num(s.minutes_played), scouts: (s.scouts ?? {}) as ScoutCounts },
      rules,
    );
    const id = num(s.player_id);
    (appearances.get(id) ?? appearances.set(id, []).get(id)!).push(r.points);
    const key = `${num(s.club_id)}:${num(s.match_id)}`;
    (clubMatch.get(key) ?? clubMatch.set(key, []).get(key)!).push(r.points);
  }
  const clubGames = new Map<number, number[]>();
  for (const [key, points] of clubMatch) {
    const club = Number(key.split(':')[0]);
    (clubGames.get(club) ?? clubGames.set(club, []).get(club)!).push(mean(points)!);
  }

  let withHistory = 0;
  const rows: Row[] = market.map((p) => {
    const id = num(p.id);
    // Técnico: média do clube dele por jogo na temporada anterior.
    const history = positionOf.get(id) === 'TEC' ? (p.club_id == null ? [] : (clubGames.get(num(p.club_id)) ?? [])) : (appearances.get(id) ?? []);
    if (history.length >= cfg.initialPrice.minGames) withHistory++;
    const price = initialPrice(mean(history), history.length, cfg.initialPrice);
    return { player_id: id, round_id: opts.roundId, price, variation: 0, min_to_value: minimumToGain(price, [], cfg.valuation) };
  });
  if (rows.length) await db.upsert('player_prices', rows, 'player_id,round_id');
  return { round_id: opts.roundId, players: rows.length, with_history: withHistory };
}

export interface PriceUpdateSummary {
  round_id: number;
  next_round_id: number | null;
  players: number;
  rose: number;
  fell: number;
  teams: number;
}

export async function updatePrices(db: ScoringDb, roundId: number): Promise<PriceUpdateSummary> {
  const round = await loadRound(db, roundId);
  if (!isRoundFinal(round.matches)) throw new Error(`Rodada ${roundId} ainda não está consolidada`);
  const seasonRounds = await db.selectEq('rounds', 'season_id', round.seasonId, 'id,number', 'number');
  const next = seasonRounds.find((r) => num(r.number) === round.number + 1);
  if (!next) return { round_id: roundId, next_round_id: null, players: 0, rose: 0, fell: 0, teams: 0 };
  const cfg = await seasonValuation(db, round.seasonId);

  // Pontuações finais das rodadas até esta, em ordem.
  const history = new Map<number, number[]>(); // rodadas anteriores em que jogou
  const current = new Map<number, number>(); // esta rodada (só quem jogou)
  for (const r of seasonRounds.filter((r) => num(r.number) <= round.number)) {
    const scores = await db.selectEq('player_round_scores', 'round_id', num(r.id), 'player_id,points,played,status', 'player_id');
    for (const s of scores) {
      if (s.played !== true || s.status !== 'final') continue;
      const id = num(s.player_id);
      if (num(r.number) === round.number) current.set(id, num(s.points));
      else (history.get(id) ?? history.set(id, []).get(id)!).push(num(s.points));
    }
  }

  const prices = new Map(
    (await db.selectEq('player_prices', 'round_id', roundId, 'player_id,price', 'player_id')).map((p) => [num(p.player_id), num(p.price)]),
  );
  const market = await marketPlayers(db);
  let rose = 0;
  let fell = 0;
  const rows: Row[] = market.map((p) => {
    const id = num(p.id);
    const previousPoints = history.get(id) ?? [];
    const points = current.get(id);
    // Jogador que chegou depois da rodada 1 entra com o preço padrão.
    const price = prices.get(id) ?? initialPrice(null, 0, cfg.initialPrice);
    const update = nextPrice(
      { price, played: points !== undefined, points: points ?? 0, previousPoints, round: round.number },
      cfg.valuation,
    );
    if (update.variation > 0) rose++;
    if (update.variation < 0) fell++;
    const recent = points === undefined ? previousPoints : [...previousPoints, points];
    return {
      player_id: id,
      round_id: num(next.id),
      price: update.price,
      variation: update.variation,
      min_to_value: minimumToGain(update.price, recent, cfg.valuation),
    };
  });
  if (rows.length) await db.upsert('player_prices', rows, 'player_id,round_id');

  // Patrimônio: cada escalado (titulares, técnico e reservas) rende preço novo − preço de compra.
  const newPrice = new Map(rows.map((r) => [num(r.player_id), num(r.price)]));
  const lineups = await db.selectEq('lineups', 'round_id', roundId, 'id,team_id', 'id');
  const picks = lineups.length
    ? await db.selectIn('lineup_players', 'lineup_id', lineups.map((l) => num(l.id)), 'lineup_id,player_id,purchase_price')
    : [];
  const deltaCents = new Map<number, number>();
  for (const p of picks) {
    const id = num(p.player_id);
    const after = newPrice.get(id) ?? prices.get(id) ?? num(p.purchase_price);
    const key = num(p.lineup_id);
    deltaCents.set(key, (deltaCents.get(key) ?? 0) + Math.round(after * 100) - Math.round(num(p.purchase_price) * 100));
  }
  const teamRows = lineups.map((l) => ({
    team_id: l.team_id,
    round_id: roundId,
    patrimony_variation: (deltaCents.get(num(l.id)) ?? 0) / 100,
  }));
  if (teamRows.length) await db.upsert('team_round_scores', teamRows, 'team_id,round_id');
  await db.rpc('apply_team_balances', { p_season_id: round.seasonId });

  return { round_id: roundId, next_round_id: num(next.id), players: rows.length, rose, fell, teams: teamRows.length };
}
