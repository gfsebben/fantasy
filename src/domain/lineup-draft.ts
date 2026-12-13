// Rascunho da escalação no app (CLAUDE.md, seções 4, 5 e 7).
// Espelha as validações de public.save_lineup: o banco é quem decide; aqui é para o usuário
// ver o problema antes de salvar. Funções puras, sem React.

import {
  formationSlots,
  OUTFIELD_POSITIONS,
  POSITIONS,
  type Formation,
  type OutfieldPosition,
  type Position,
} from './formations';
import { formatGinga } from './format';

export type DraftPlayer = {
  id: number;
  name: string;
  position: Position;
  price: number;
  clubCode?: string | null;
};

export type PlayerLookup = ReadonlyMap<number, DraftPlayer>;

/** Regras do banco por temporada (seasons.lineup_config). */
export type LineupConfig = {
  /** Os reservas entram no custo do time? */
  benchCosts: boolean;
  /** O reserva precisa custar no máximo o titular mais barato da posição? */
  benchPriceCap: boolean;
};

/** Decisão do Gabriel em 10/12/2026: o banco paga como titular, sem teto de preço. */
export const DEFAULT_LINEUP_CONFIG: LineupConfig = { benchCosts: true, benchPriceCap: false };

export type Draft = {
  formation: Formation;
  /** Titulares e técnico, na ordem em que foram escalados. */
  starters: number[];
  /** Reservas: no máximo 1 por posição, sem técnico. */
  bench: number[];
  captainId: number | null;
  luxuryId: number | null;
};

export const POSITION_NAMES: Record<Position, { one: string; many: string }> = {
  GOL: { one: 'goleiro', many: 'goleiros' },
  LAT: { one: 'lateral', many: 'laterais' },
  ZAG: { one: 'zagueiro', many: 'zagueiros' },
  MEI: { one: 'meia', many: 'meias' },
  ATA: { one: 'atacante', many: 'atacantes' },
  TEC: { one: 'técnico', many: 'técnicos' },
};

export type DraftResult = { ok: true; draft: Draft } | { ok: false; error: string };

export function emptyDraft(formation: Formation = '4-3-3'): Draft {
  return { formation, starters: [], bench: [], captainId: null, luxuryId: null };
}

function pick<T extends DraftPlayer>(players: ReadonlyMap<number, T>, ids: readonly number[]): T[] {
  return ids.map((id) => players.get(id)).filter((p): p is T => p !== undefined);
}

export function startersByPosition<T extends DraftPlayer>(
  draft: Draft,
  players: ReadonlyMap<number, T>,
): Record<Position, T[]> {
  const out = Object.fromEntries(POSITIONS.map((p) => [p, [] as T[]])) as Record<Position, T[]>;
  for (const p of pick(players, draft.starters)) out[p.position].push(p);
  return out;
}

export function benchByPosition<T extends DraftPlayer>(
  draft: Draft,
  players: ReadonlyMap<number, T>,
): Partial<Record<OutfieldPosition, T>> {
  const out: Partial<Record<OutfieldPosition, T>> = {};
  for (const p of pick(players, draft.bench)) {
    if (p.position !== 'TEC') out[p.position] = p;
  }
  return out;
}

/** Vagas de titular ainda livres por posição. */
export function openSlots(draft: Draft, players: PlayerLookup): Record<Position, number> {
  const slots = formationSlots(draft.formation);
  const by = startersByPosition(draft, players);
  return Object.fromEntries(POSITIONS.map((p) => [p, Math.max(0, slots[p] - by[p].length)])) as Record<
    Position,
    number
  >;
}

export function isInDraft(draft: Draft, playerId: number): boolean {
  return draft.starters.includes(playerId) || draft.bench.includes(playerId);
}

export function addStarter(draft: Draft, player: DraftPlayer, players: PlayerLookup): DraftResult {
  if (draft.starters.includes(player.id)) return { ok: false, error: `${player.name} já está no time.` };
  if (openSlots(draft, players)[player.position] === 0) {
    const slots = formationSlots(draft.formation)[player.position];
    const name = POSITION_NAMES[player.position];
    return {
      ok: false,
      error:
        slots === 0
          ? `A formação ${draft.formation} não usa ${name.many}. Troque a formação para escalar ${player.name}.`
          : `Sem vaga de ${name.one} na ${draft.formation}. Tire alguém da posição antes.`,
    };
  }
  const bench = draft.bench.filter((id) => id !== player.id);
  return {
    ok: true,
    draft: {
      ...draft,
      starters: [...draft.starters, player.id],
      bench,
      luxuryId: draft.luxuryId === player.id ? null : draft.luxuryId,
    },
  };
}

/** Coloca no banco, substituindo o reserva da mesma posição. */
export function setBench(draft: Draft, player: DraftPlayer, players: PlayerLookup): DraftResult {
  if (player.position === 'TEC') return { ok: false, error: 'Técnico não vai para o banco.' };
  if (draft.starters.includes(player.id)) {
    return { ok: false, error: `${player.name} já é titular. Tire do time antes de pôr no banco.` };
  }
  const current = benchByPosition(draft, players)[player.position];
  const bench = [...draft.bench.filter((id) => id !== current?.id && id !== player.id), player.id];
  const luxuryId = draft.luxuryId === current?.id ? null : draft.luxuryId;
  return { ok: true, draft: { ...draft, bench, luxuryId } };
}

export function removePlayer(draft: Draft, playerId: number): Draft {
  return {
    ...draft,
    starters: draft.starters.filter((id) => id !== playerId),
    bench: draft.bench.filter((id) => id !== playerId),
    captainId: draft.captainId === playerId ? null : draft.captainId,
    luxuryId: draft.luxuryId === playerId ? null : draft.luxuryId,
  };
}

/**
 * Vende o time inteiro: tira titulares, técnico e banco de uma vez (capitão e luxo também).
 * Mantém a formação. O saldo volta sozinho, porque ele é o patrimônio menos o custo do rascunho.
 */
export function sellAll(draft: Draft): Draft {
  return emptyDraft(draft.formation);
}

/**
 * Troca a formação. Quem não cabe mais sai do time (os últimos escalados da posição).
 * Retorna quem saiu, para avisar o usuário.
 */
export function changeFormation(
  draft: Draft,
  formation: Formation,
  players: PlayerLookup,
): { draft: Draft; removed: DraftPlayer[] } {
  const slots = formationSlots(formation);
  const kept: number[] = [];
  const removed: DraftPlayer[] = [];
  const used: Record<Position, number> = { GOL: 0, LAT: 0, ZAG: 0, MEI: 0, ATA: 0, TEC: 0 };
  for (const p of pick(players, draft.starters)) {
    if (used[p.position] < slots[p.position]) {
      used[p.position] += 1;
      kept.push(p.id);
    } else {
      removed.push(p);
    }
  }
  let next: Draft = { ...draft, formation, starters: kept };
  for (const p of removed) next = removePlayer(next, p.id);
  return { draft: next, removed };
}

export function setCaptain(draft: Draft, player: DraftPlayer): DraftResult {
  if (!draft.starters.includes(player.id)) return { ok: false, error: 'O capitão precisa ser titular.' };
  if (player.position === 'TEC') return { ok: false, error: 'O técnico não pode ser capitão.' };
  return { ok: true, draft: { ...draft, captainId: player.id } };
}

export function toggleLuxury(draft: Draft, playerId: number): DraftResult {
  if (!draft.bench.includes(playerId)) return { ok: false, error: 'A reserva de luxo precisa estar no banco.' };
  return { ok: true, draft: { ...draft, luxuryId: draft.luxuryId === playerId ? null : playerId } };
}

/** Custo do time na rodada (titulares + técnico, e o banco quando a temporada cobra). */
export function draftCost(draft: Draft, players: PlayerLookup, config: LineupConfig = DEFAULT_LINEUP_CONFIG): number {
  const ids = config.benchCosts ? [...draft.starters, ...draft.bench] : draft.starters;
  // Centavos inteiros para não acumular erro de ponto flutuante.
  return pick(players, ids).reduce((sum, p) => sum + Math.round(p.price * 100), 0) / 100;
}

/** Teto de preço do reserva da posição (preço do titular mais barato), ou null se não há teto. */
export function benchPriceCap(
  draft: Draft,
  position: OutfieldPosition,
  players: PlayerLookup,
  config: LineupConfig = DEFAULT_LINEUP_CONFIG,
): number | null {
  if (!config.benchPriceCap) return null;
  const prices = startersByPosition(draft, players)[position].map((p) => p.price);
  return prices.length ? Math.min(...prices) : null;
}

/** Problemas que impedem salvar. Lista vazia = pode salvar. */
export function validateDraft(
  draft: Draft,
  players: PlayerLookup,
  balance: number,
  config: LineupConfig = DEFAULT_LINEUP_CONFIG,
): string[] {
  const issues: string[] = [];
  const missing = [...draft.starters, ...draft.bench].filter((id) => !players.has(id));
  if (missing.length) issues.push('Há jogador indisponível nesta rodada. Troque e salve de novo.');

  const open = openSlots(draft, players);
  const lacking = POSITIONS.filter((p) => open[p] > 0).map((p) => {
    const n = open[p];
    return `${n} ${n === 1 ? POSITION_NAMES[p].one : POSITION_NAMES[p].many}`;
  });
  if (lacking.length) issues.push(`Falta escalar: ${lacking.join(', ')}.`);

  if (draft.captainId === null || !draft.starters.includes(draft.captainId)) {
    issues.push('Escolha o capitão entre os titulares.');
  }

  const bench = benchByPosition(draft, players);
  for (const pos of OUTFIELD_POSITIONS) {
    const reserve = bench[pos];
    const cap = benchPriceCap(draft, pos, players, config);
    if (reserve && cap !== null && reserve.price > cap) {
      issues.push(`O reserva ${reserve.name} custa mais que o ${POSITION_NAMES[pos].one} titular mais barato.`);
    }
  }
  if (draft.luxuryId !== null && !draft.bench.includes(draft.luxuryId)) {
    issues.push('A reserva de luxo precisa estar no banco.');
  }

  const cost = draftCost(draft, players, config);
  if (cost > balance) {
    issues.push(`Gingas insuficientes: o time custa ${formatGinga(cost)} e você tem ${formatGinga(balance)}.`);
  }
  return issues;
}

/** Argumentos de public.save_lineup. */
export function toSaveLineupArgs(draft: Draft, roundId: number) {
  return {
    p_round_id: roundId,
    p_formation: draft.formation,
    p_starters: draft.starters,
    p_bench: draft.bench,
    p_captain: draft.captainId,
    p_luxury: draft.luxuryId,
  };
}

/**
 * Confere se a contratação cabe no patrimônio: o time depois da mudança não pode custar mais que o
 * saldo. Só barra quando a mudança aumenta o custo (tirar ou trocar por alguém mais barato sempre pode,
 * mesmo que o time já esteja acima do saldo por valorização ou preço novo).
 */
export function withinBudget(
  before: Draft,
  result: DraftResult,
  player: DraftPlayer,
  players: PlayerLookup,
  balance: number,
  config: LineupConfig = DEFAULT_LINEUP_CONFIG,
): DraftResult {
  if (!result.ok) return result;
  const costBefore = draftCost(before, players, config);
  const costAfter = draftCost(result.draft, players, config);
  if (costAfter <= costBefore || costAfter <= balance) return result;
  const missing = Math.round((costAfter - balance) * 100) / 100;
  return {
    ok: false,
    error: `Gingas insuficientes para ${player.name}: faltam ${formatGinga(missing)}. Troque alguém por um jogador mais barato.`,
  };
}
