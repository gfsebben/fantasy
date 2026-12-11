// Status dos jogadores no mercado: provável titular, reserva, machucado, suspenso.
//
// Fontes da Sportmonks, em ordem de confiança (docs.sportmonks.com, consultado em 11/12/2026):
//   1. lineups (oficial, ~1 h antes do jogo; type_id 11 = titular, 12 = banco). Todos os planos.
//   2. expectedLineups (add-on "Premium Expected Lineups", Growth ou acima; analistas;
//      type_id 77614 = titular, 77615 = banco).
//   3. predictedLineups (automático, a partir de histórico, lesões e suspensões; o type_id não é
//      documentado: quem tem formation_field é tratado como titular).
//   4. sidelined (machucados e suspensos, com sideline.category, datas e jogos perdidos). Todos os planos.
//
// Regras:
// - Escalação oficial vale sobre tudo (se o clube escalou o jogador, ele joga).
// - Sem escalação oficial, quem está em sidelined ativo na data do jogo fica machucado/suspenso/em dúvida,
//   mesmo que a escalação esperada o traga.
// - Com alguma escalação (oficial, esperada ou prevista) do clube, quem não aparece nela é reserva.
// - Sem escalação nenhuma do clube, quem não está em sidelined fica sem informação (null).

import type { SmFixture } from '../sportmonks/types.ts';

export type AvailabilityStatus = 'probable' | 'reserve' | 'doubtful' | 'injured' | 'suspended';
export type AvailabilitySource = 'official_lineup' | 'expected_lineup' | 'predicted_lineup' | 'sidelined' | 'replay';

export const OFFICIAL_STARTER = 11;
export const OFFICIAL_BENCH = 12;
export const EXPECTED_STARTER = 77614;
export const EXPECTED_BENCH = 77615;

/** Tipos de suspensão (model_type injury_suspension). O resto do catálogo é lesão, doença ou outro motivo. */
export const SUSPENSION_TYPE_IDS: ReadonlySet<number> = new Set([1608, 1611, 1610, 1616, 1692, 1615, 561]);

/** "Doubtful" (category injury): jogador em dúvida, não necessariamente fora. */
export const DOUBTFUL_TYPE_IDS: ReadonlySet<number> = new Set([1682]);

/** Texto em português para as suspensões conhecidas (o catálogo da Sportmonks é em inglês). */
const SUSPENSION_REASON: Record<number, string> = {
  1608: 'cartão vermelho',
  1611: 'cartões amarelos',
  1610: 'suspensão',
  1616: 'doping',
  1692: 'suspensão',
  1615: 'decisão do tribunal',
  561: 'suspensão',
};

export interface SmLineupEntry {
  player_id: number;
  team_id: number;
  type_id?: number | null;
  formation_field?: string | null;
}

export interface SmSidelined {
  player_id: number;
  participant_id?: number | null;
  type_id?: number | null;
  sideline?: {
    category?: string | null; // 'injury' | 'suspended' (visto no Brasileirão em 11/12/2026; a doc diz 'suspension')
    start_date?: string | null;
    end_date?: string | null;
    games_missed?: number | null;
    completed?: boolean | null;
  } | null;
  type?: { id?: number; name?: string | null } | null;
}

/** Jogo antes do apito, com o que interessa ao status. */
export type SmPrematchFixture = Pick<SmFixture, 'id' | 'starting_at' | 'participants'> & {
  lineups?: SmLineupEntry[] | null;
  expectedlineups?: SmLineupEntry[] | null;
  expectedLineups?: SmLineupEntry[] | null;
  predictedlineups?: SmLineupEntry[] | null;
  predictedLineups?: SmLineupEntry[] | null;
  sidelined?: SmSidelined[] | null;
};

export interface PlayerAvailability {
  sportmonks_player_id: number;
  sportmonks_team_id: number;
  status: AvailabilityStatus;
  source: AvailabilitySource;
  /** Detalhe em português para o selo (ex.: "cartão vermelho", "volta prevista 20/12"). */
  reason: string | null;
  expected_return: string | null; // YYYY-MM-DD
}

export interface FixtureAvailability {
  players: PlayerAvailability[];
  /** Clubes (Sportmonks) com alguma escalação: os não listados deles são reserva. */
  teamsWithLineup: { sportmonks_team_id: number; source: AvailabilitySource }[];
}

const day = (s: string | null | undefined): string | null => (s ? s.slice(0, 10) : null);

/** O sidelined vale para um jogo nesta data? */
export function sidelinedOn(entry: SmSidelined, fixtureDate: string | null): boolean {
  const s = entry.sideline;
  // Sem detalhes (include "sidelined" puro, como no dump de 2026): o registro é do próprio jogo.
  if (!s) return true;
  const start = day(s.start_date);
  const end = day(s.end_date);
  if (!fixtureDate) return !s.completed;
  if (start && start > fixtureDate) return false;
  // end_date nulo = volta sem data (segue fora). "completed" sozinho não prova que voltou antes do jogo.
  if (end && end < fixtureDate) return false;
  if (!end && s.completed) return false;
  return true;
}

export type SidelinedStatus = 'doubtful' | 'injured' | 'suspended';

export function sidelinedCategory(entry: SmSidelined): SidelinedStatus {
  const typeId = entry.type_id ?? entry.type?.id ?? null;
  const category = entry.sideline?.category?.toLowerCase();
  if (category === 'suspension' || category === 'suspended') return 'suspended';
  if (typeId != null && DOUBTFUL_TYPE_IDS.has(typeId)) return 'doubtful';
  if (category === 'injury') return 'injured';
  return typeId != null && SUSPENSION_TYPE_IDS.has(typeId) ? 'suspended' : 'injured';
}

function formatReturn(date: string): string {
  const [, m, d] = date.split('-');
  return `${d}/${m}`;
}

function sidelinedReason(entry: SmSidelined, status: SidelinedStatus): string | null {
  const typeId = entry.type_id ?? entry.type?.id ?? null;
  const parts: string[] = [];
  if (status === 'suspended' && typeId != null && SUSPENSION_REASON[typeId]) parts.push(SUSPENSION_REASON[typeId]!);
  const end = day(entry.sideline?.end_date);
  if (status !== 'suspended' && end) parts.push(`volta prevista ${formatReturn(end)}`);
  return parts.length ? parts.join(' · ') : null;
}

type LineupPick = { entries: SmLineupEntry[]; source: AvailabilitySource; starter: (e: SmLineupEntry) => boolean };

/** A melhor escalação disponível de um clube neste jogo. */
function lineupFor(fixture: SmPrematchFixture, teamId: number, replay: boolean): LineupPick | null {
  const of = (list: SmLineupEntry[] | null | undefined) => (list ?? []).filter((e) => e.team_id === teamId && e.player_id != null);
  const official = of(fixture.lineups);
  // Antes da confirmação, a Sportmonks pode trazer a lista parcial: só vale com 11 titulares.
  if (official.filter((e) => e.type_id === OFFICIAL_STARTER).length >= 11) {
    return { entries: official, source: replay ? 'replay' : 'official_lineup', starter: (e) => e.type_id === OFFICIAL_STARTER };
  }
  const expected = of(fixture.expectedLineups ?? fixture.expectedlineups);
  if (expected.some((e) => e.type_id === EXPECTED_STARTER)) {
    return { entries: expected, source: 'expected_lineup', starter: (e) => e.type_id === EXPECTED_STARTER };
  }
  const predicted = of(fixture.predictedLineups ?? fixture.predictedlineups);
  if (predicted.length) {
    const hasField = predicted.some((e) => e.formation_field);
    return {
      entries: predicted,
      source: 'predicted_lineup',
      starter: (e) => (hasField ? Boolean(e.formation_field) : e.type_id !== EXPECTED_BENCH && e.type_id !== OFFICIAL_BENCH),
    };
  }
  return null;
}

/**
 * Status de cada jogador citado num jogo.
 * `replay`: ambiente de testes, que usa a escalação real do jogo de 2026 como se fosse a esperada.
 */
export function deriveFixtureAvailability(fixture: SmPrematchFixture, opts: { replay?: boolean } = {}): FixtureAvailability {
  const date = day(fixture.starting_at ?? null);
  const teams = (fixture.participants ?? []).map((p) => p.id);
  const players: PlayerAvailability[] = [];
  const teamsWithLineup: FixtureAvailability['teamsWithLineup'] = [];

  for (const teamId of teams) {
    const lineup = lineupFor(fixture, teamId, opts.replay === true);
    const official = lineup?.source === 'official_lineup';
    const byPlayer = new Map<number, PlayerAvailability>();

    if (lineup) {
      teamsWithLineup.push({ sportmonks_team_id: teamId, source: lineup.source });
      for (const e of lineup.entries) {
        byPlayer.set(e.player_id, {
          sportmonks_player_id: e.player_id,
          sportmonks_team_id: teamId,
          status: lineup.starter(e) ? 'probable' : 'reserve',
          source: lineup.source,
          reason: null,
          expected_return: null,
        });
      }
    }

    const sidelined = (fixture.sidelined ?? []).filter(
      (s) => s.player_id != null && (s.participant_id == null || s.participant_id === teamId),
    );
    for (const s of sidelined) {
      // Sem participant_id, o registro só vale para o clube cuja escalação o cita (ou o 1º clube, se nenhuma cita).
      if (s.participant_id == null && !byPlayer.has(s.player_id) && teamId !== teams[0]) continue;
      if (!sidelinedOn(s, date)) continue;
      if (official && byPlayer.has(s.player_id)) continue; // escalado oficialmente: joga
      const status = sidelinedCategory(s);
      const prev = byPlayer.get(s.player_id);
      // Com dois registros vale o mais grave: suspensão, depois lesão, depois dúvida.
      if (prev && prev.source === 'sidelined' && SEVERITY[prev.status] >= SEVERITY[status]) continue;
      byPlayer.set(s.player_id, {
        sportmonks_player_id: s.player_id,
        sportmonks_team_id: teamId,
        status,
        source: 'sidelined',
        reason: sidelinedReason(s, status),
        expected_return: status === 'suspended' ? null : day(s.sideline?.end_date),
      });
    }
    players.push(...byPlayer.values());
  }
  return { players, teamsWithLineup };
}

const SEVERITY: Record<AvailabilityStatus, number> = { probable: 0, reserve: 0, doubtful: 1, injured: 2, suspended: 3 };

export interface RosterPlayer {
  player_id: number;
  sportmonks_player_id: number | null;
  sportmonks_team_id: number;
}

export interface AvailabilityRow {
  player_id: number;
  status: AvailabilityStatus | null;
  source: AvailabilitySource | null;
  reason: string | null;
  expected_return: string | null;
}

/**
 * Status de todo o elenco da rodada. Quem não aparece em lugar nenhum fica reserva (se o clube tem
 * escalação) ou sem informação (null), para que um status antigo não fique preso.
 */
export function roundAvailability(fixtures: FixtureAvailability[], roster: RosterPlayer[]): AvailabilityRow[] {
  const known = new Map<number, PlayerAvailability>();
  const lineupTeams = new Map<number, AvailabilitySource>();
  for (const f of fixtures) {
    for (const p of f.players) {
      const prev = known.get(p.sportmonks_player_id);
      if (!prev || rank(p) > rank(prev)) known.set(p.sportmonks_player_id, p);
    }
    for (const t of f.teamsWithLineup) lineupTeams.set(t.sportmonks_team_id, t.source);
  }
  return roster.map((r) => {
    const p = r.sportmonks_player_id == null ? undefined : known.get(r.sportmonks_player_id);
    if (p) return { player_id: r.player_id, status: p.status, source: p.source, reason: p.reason, expected_return: p.expected_return };
    const source = lineupTeams.get(r.sportmonks_team_id);
    return source
      ? { player_id: r.player_id, status: 'reserve', source, reason: 'fora da lista', expected_return: null }
      : { player_id: r.player_id, status: null, source: null, reason: null, expected_return: null };
  });
}

// Clube com dois jogos na rodada (raro): vale o status mais "forte".
function rank(p: PlayerAvailability): number {
  return { probable: 5, reserve: 1, doubtful: 4, injured: 2, suspended: 3 }[p.status];
}
