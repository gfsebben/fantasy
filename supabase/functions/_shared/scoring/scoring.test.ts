import { describe, expect, it } from 'vitest';

import { loadSeedScoringRules } from '../../../../src/domain/game/seed-rules';
import { INITIAL_PRICE_CONFIG, VALUATION_CONFIG } from '../../../../src/domain/game/season-rules';
import { SportmonksClient } from '../sportmonks/client';
import type { Row } from '../sportmonks/importer';
import { MemoryDb } from '../sportmonks/memory-db';
import type { SmFixture } from '../sportmonks/types';
import { ingestFixture } from './ingest';
import { replaySource, runConsolidate, runLive, runReplayTick, sportmonksSource } from './jobs';
import { REPLAY_ENTITY, replayCount, replayFrame, replayOffset } from './replay';
import { seedInitialPrices, updatePrices } from './prices';
import { scoreRound } from './round';

// ---------------------------------------------------------------------------
// Cenário: clubes A (100), B (200), C (300), D (400). Rodada 1: A×B (jogo 1001) e C×D (1002).
// Cada clube tem 11 titulares (sm id = clube + 0..10) e 5 reservas (11..15).
// ---------------------------------------------------------------------------
const STATE = { NS: 1, LIVE: 2, FT: 5, POSTPONED: 10 } as const;
const T = { MINUTES: 119, GOALS: 52, TACKLES: 78 } as const;

// [position_id, detailed_position_id] por índice: GOL, LAT, LAT, ZAG, ZAG, MEI×3, ATA×3, banco GOL LAT ZAG MEI ATA.
const SHAPE: [number, number | null][] = [
  [24, null], [25, 155], [25, 154], [25, 148], [25, 148], [26, null], [26, null], [26, null], [27, null], [27, null], [27, null],
  [24, null], [25, 155], [25, 148], [26, null], [27, null],
];

type Stats = Partial<Record<keyof typeof T, number>>;

function fixture(id: number, home: number, away: number, stateId: number, goals: [number, number], stats: Record<number, Stats> = {}): SmFixture {
  const lineups = [home, away].flatMap((team) =>
    SHAPE.map(([positionId, detailedId], i) => {
      const smId = team + i;
      const starter = i <= 10;
      const s: Stats | undefined = smId in stats ? stats[smId] : starter && stateId !== STATE.NS ? { MINUTES: 90, TACKLES: 1 } : undefined;
      return {
        player_id: smId,
        team_id: team,
        type_id: starter ? 11 : 12,
        player_name: `Jogador ${smId}`,
        position_id: positionId,
        player: { id: smId, display_name: `J${smId}`, position_id: positionId, detailed_position_id: detailedId },
        details: s ? Object.entries(s).map(([k, v]) => ({ type_id: T[k as keyof typeof T], data: { value: v } })) : [],
      };
    }),
  );
  return {
    id,
    season_id: 1,
    round_id: 1,
    state_id: stateId,
    state: { developer_name: stateId === STATE.FT ? 'FT' : stateId === STATE.POSTPONED ? 'POSTPONED' : 'X' },
    participants: [
      { id: home, name: `Clube ${home}`, meta: { location: 'home' } },
      { id: away, name: `Clube ${away}`, meta: { location: 'away' } },
    ],
    scores: [
      { participant_id: home, description: 'CURRENT', score: { goals: goals[0] } },
      { participant_id: away, description: 'CURRENT', score: { goals: goals[1] } },
    ],
    lineups,
  } as unknown as SmFixture;
}

async function setup() {
  const db = new MemoryDb();
  const valuation = { valuation: VALUATION_CONFIG, initialPrice: INITIAL_PRICE_CONFIG };
  await db.upsert('seasons', [{ year: 2026, name: '2026' }, { year: 2027, name: '2027', valuation_config: valuation }], 'year');
  const [s2026, s2027] = db.rows('seasons').map((s) => s.id as number) as [number, number];
  await db.upsert('rounds', [1, 2].map((number) => ({ season_id: s2027, number })), 'season_id,number');
  const [r1, r2] = db.rows('rounds').map((r) => r.id as number) as [number, number];
  await db.upsert(
    'scoring_rules',
    loadSeedScoringRules().map((r, i) => ({ id: 1000 + i, season_id: s2027, code: r.code, points: r.points, applies_to: r.appliesTo, enabled: r.enabled })),
    'season_id,code',
  );
  await db.upsert('clubs', [100, 200, 300, 400].map((sm) => ({ sportmonks_team_id: sm, name: `Clube ${sm}`, code: `C${sm / 100}X` })), 'sportmonks_team_id');
  const club = new Map(db.rows('clubs').map((c) => [c.sportmonks_team_id as number, c.id as number]));
  await db.upsert(
    'matches',
    [
      { sportmonks_fixture_id: 1001, season_id: s2027, round_id: r1, home_club_id: club.get(100), away_club_id: club.get(200), status: 'scheduled' },
      { sportmonks_fixture_id: 1002, season_id: s2027, round_id: r1, home_club_id: club.get(300), away_club_id: club.get(400), status: 'scheduled' },
    ],
    'sportmonks_fixture_id',
  );
  // Técnicos (vêm do importador do calendário).
  await db.upsert(
    'players',
    [100, 200, 300, 400].map((sm) => ({ sportmonks_coach_id: sm, name: `Técnico ${sm}`, display_name: `T${sm}`, position: 'TEC', club_id: club.get(sm) })),
    'sportmonks_coach_id',
  );
  // Escalações anunciadas antes dos jogos: o importador conhece os jogadores.
  await ingestFixture(db, fixture(1001, 100, 200, STATE.NS, [0, 0]), { final: false });
  await ingestFixture(db, fixture(1002, 300, 400, STATE.NS, [0, 0]), { final: false });

  const id = (sm: number) => db.rows('players').find((p) => p.sportmonks_player_id === sm)!.id as number;
  const coach = (sm: number) => db.rows('players').find((p) => p.sportmonks_coach_id === sm)!.id as number;
  return { db, s2026, s2027, r1, r2, club, id, coach };
}

/** Time do usuário: 4-3-3 com defesa e ataque do clube A e o meio do clube C. Capitão A8, luxo A15 (ATA). */
async function addLineup(ctx: Awaited<ReturnType<typeof setup>>) {
  const { db, r1, id, coach } = ctx;
  await db.upsert('lineups', [{ id: 1, team_id: 77, round_id: r1, formation: '4-3-3', captain_player_id: id(108), luxury_reserve_player_id: id(115) }], 'id');
  const pos = ['GOL', 'LAT', 'LAT', 'ZAG', 'ZAG', 'MEI', 'MEI', 'MEI', 'ATA', 'ATA', 'ATA'];
  const starters = pos.map((position, i) => ({ sm: position === 'MEI' ? 300 + i : 100 + i, position }));
  const bench = [
    { sm: 111, position: 'GOL' },
    { sm: 112, position: 'LAT' },
    { sm: 113, position: 'ZAG' },
    { sm: 314, position: 'MEI' },
    { sm: 115, position: 'ATA' },
  ];
  const rows: Row[] = [
    ...starters.map((p) => ({ lineup_id: 1, player_id: id(p.sm), slot: 'starter', position: p.position })),
    { lineup_id: 1, player_id: coach(100), slot: 'starter', position: 'TEC' },
    ...bench.map((p) => ({ lineup_id: 1, player_id: id(p.sm), slot: 'bench', position: p.position })),
  ];
  await db.upsert('lineup_players', rows, 'lineup_id,player_id');
}

function fakeApi(fixtures: Record<number, SmFixture>, inplay: SmFixture[] = []) {
  const fn = async (url: string) => {
    const u = new URL(url);
    const m = u.pathname.match(/fixtures\/(\d+)$/);
    const body = u.pathname.endsWith('/livescores/inplay')
      ? { data: inplay, pagination: { has_more: false } }
      : m && fixtures[Number(m[1])]
        ? { data: fixtures[Number(m[1])] }
        : { message: 'not found' };
    return { ok: true, status: 200, json: async () => body };
  };
  return new SportmonksClient('token', fn);
}
const sha = async (text: string) => String(text.length) + text.slice(0, 40);

const teamScore = (db: MemoryDb) => db.rows('team_round_scores').find((t) => t.team_id === 77)!;
const entries = (db: MemoryDb) => teamScore(db).entries as { player_id: number; role: string; points: number; is_captain: boolean; replaced_player_id: number | null }[];

// ---------------------------------------------------------------------------

describe('ingestFixture', () => {
  it('grava scouts derivados por jogador e é idempotente', async () => {
    const { db, id } = await setup();
    const live = fixture(1001, 100, 200, STATE.LIVE, [1, 0], { 109: { MINUTES: 50, GOALS: 1, TACKLES: 2 } });
    await ingestFixture(db, live, { final: false });
    const count = db.rows('match_player_stats').length;
    await ingestFixture(db, live, { final: false });
    expect(db.rows('match_player_stats')).toHaveLength(count);

    const row = db.rows('match_player_stats').find((r) => r.player_id === id(109))!;
    expect(row).toMatchObject({ minutes_played: 50, status: 'partial', started: true, scouts: { G: 1, DS: 2, SG: 1 } });
    expect(row.raw_stats).toEqual({ '119': 50, '52': 1, '78': 2 });
    // Goleiro do B sofreu o gol: sem SG.
    expect(db.rows('match_player_stats').find((r) => r.player_id === id(200))!.scouts).toEqual({ DS: 1 });
    const match = db.rows('matches').find((m) => m.sportmonks_fixture_id === 1001)!;
    expect(match).toMatchObject({ status: 'live', home_score: 1, away_score: 0, stats_status: 'partial' });
  });

  it('não regrava como parcial um jogo já consolidado; jogo desconhecido é ignorado', async () => {
    const { db } = await setup();
    await ingestFixture(db, fixture(1001, 100, 200, STATE.FT, [0, 0]), { final: true });
    expect(await ingestFixture(db, fixture(1001, 100, 200, STATE.LIVE, [3, 0]), { final: false })).toMatchObject({ skipped: 'already_final' });
    expect(await ingestFixture(db, fixture(9999, 100, 200, STATE.LIVE, [0, 0]), { final: false })).toMatchObject({ skipped: 'unknown_match' });
  });

  it('cria jogador que estreou e não estava no elenco', async () => {
    const { db } = await setup();
    const f = fixture(1001, 100, 200, STATE.LIVE, [0, 0]);
    (f.lineups as unknown[]).push({ player_id: 199, team_id: 100, type_id: 12, player: { id: 199, position_id: 27 }, details: [{ type_id: 119, data: { value: 10 } }] });
    const result = await ingestFixture(db, f, { final: false });
    expect(result).toMatchObject({ new_players: 1 });
    expect(db.rows('players').find((p) => p.sportmonks_player_id === 199)).toMatchObject({ position: 'ATA', is_active: true });
  });
});

describe('scoreRound', () => {
  it('parcial: jogo do meio-campo por começar mantém os titulares e não aciona o banco', async () => {
    const ctx = await setup();
    await addLineup(ctx);
    await ingestFixture(ctx.db, fixture(1001, 100, 200, STATE.LIVE, [0, 0], { 115: { MINUTES: 20, GOALS: 1 } }), { final: false });
    const summary = await scoreRound(ctx.db, ctx.r1);
    expect(summary.status).toBe('partial');
    const e = entries(ctx.db);
    expect(e.map((x) => x.player_id)).toEqual(expect.arrayContaining([ctx.id(305), ctx.id(306), ctx.id(307)]));
    // Os atacantes do A já estão em campo: a parcial mostra o luxo como se o jogo acabasse agora.
    expect(e.find((x) => x.player_id === ctx.id(115))).toMatchObject({ role: 'luxury_reserve' });
    expect(teamScore(ctx.db).status).toBe('partial');
    expect(ctx.db.rpcCalls).toHaveLength(0);
  });

  it('final: banco cobre quem não jogou, luxo entra no pior atacante, capitão ×1,5, ranking recalculado', async () => {
    const ctx = await setup();
    await addLineup(ctx);
    const api = fakeApi({
      // Capitão A8 fez 3 desarmes (3,6); A15 (luxo) entrou e fez gol.
      1001: fixture(1001, 100, 200, STATE.FT, [0, 0], { 108: { MINUTES: 90, TACKLES: 3 }, 115: { MINUTES: 30, GOALS: 1 } }),
      // C5 não entrou em campo; o reserva C14 entrou e fez 2 desarmes.
      1002: fixture(1002, 300, 400, STATE.FT, [0, 1], { 305: {}, 314: { MINUTES: 45, TACKLES: 2 } }),
    });
    const result = await runConsolidate(ctx.db, sportmonksSource(api), sha, ctx.r1);
    expect(result.consolidated).toBe(true);
    expect(teamScore(ctx.db).status).toBe('final');

    const e = entries(ctx.db);
    expect(e.find((x) => x.player_id === ctx.id(314))).toMatchObject({ role: 'substitute', replaced_player_id: ctx.id(305), points: 2.4 });
    // A9 e A10 fizeram 1,2 (1 desarme); A15 fez 8 e assume a vaga do pior (empate: o primeiro, A9).
    expect(e.find((x) => x.player_id === ctx.id(115))).toMatchObject({ role: 'luxury_reserve', points: 8, replaced_player_id: ctx.id(109) });
    expect(e.find((x) => x.is_captain)).toMatchObject({ player_id: ctx.id(108), points: 5.4 });
    expect(e).toHaveLength(12);
    const sum = Math.round(e.reduce((acc, x) => acc + x.points * 100, 0)) / 100;
    expect(teamScore(ctx.db).points).toBe(sum);

    // Técnico do A: média de quem jogou no A (titulares + A15).
    const coachRow = ctx.db.rows('player_round_scores').find((r) => r.player_id === ctx.coach(100))!;
    expect(coachRow).toMatchObject({ played: true, status: 'final' });

    expect(ctx.db.rpcCalls).toEqual([
      { fn: 'refresh_season_ranking', args: { p_season_id: ctx.s2027 } },
      { fn: 'apply_team_balances', args: { p_season_id: ctx.s2027 } },
      { fn: 'open_round_market', args: { p_round_id: ctx.r2 } },
    ]);
    expect(result.next_market).toMatchObject({ round_id: ctx.r2 });
    expect(ctx.db.rows('rounds').find((r) => r.id === ctx.r1)!.status).toBe('consolidated');
    expect(ctx.db.rows('raw_payloads').filter((r) => r.entity === 'fixture')).toHaveLength(2);
  });

  it('jogo adiado: escalados contam como não jogou e o reserva do mesmo jogo também não entra', async () => {
    const ctx = await setup();
    await addLineup(ctx);
    const api = fakeApi({
      1001: fixture(1001, 100, 200, STATE.FT, [0, 0]),
      1002: fixture(1002, 300, 400, STATE.POSTPONED, [0, 0]),
    });
    const result = await runConsolidate(ctx.db, sportmonksSource(api), sha, ctx.r1);
    expect(result.consolidated).toBe(true);
    const e = entries(ctx.db);
    for (const sm of [305, 306, 307]) expect(e.find((x) => x.player_id === ctx.id(sm))).toMatchObject({ role: 'starter', points: 0 });
    // Técnico do C (jogo adiado) fica com 0.
    expect(ctx.db.rows('player_round_scores').find((r) => r.player_id === ctx.coach(300))).toMatchObject({ points: 0, played: false });
  });

  it('consolidação com um jogo ainda em andamento fica parcial e não mexe em preço', async () => {
    const ctx = await setup();
    const api = fakeApi({ 1001: fixture(1001, 100, 200, STATE.FT, [0, 0]), 1002: fixture(1002, 300, 400, STATE.LIVE, [0, 0]) });
    const result = await runConsolidate(ctx.db, sportmonksSource(api), sha, ctx.r1);
    expect(result).toMatchObject({ consolidated: false, prices: null });
    expect(ctx.db.rows('matches').find((m) => m.sportmonks_fixture_id === 1002)!.stats_status).toBe('partial');
    await expect(updatePrices(ctx.db, ctx.r1)).rejects.toThrow(/consolidada/);
  });
});

describe('runLive', () => {
  it('grava o inplay e busca o jogo que saiu do inplay para pegar o apito final', async () => {
    const ctx = await setup();
    await ingestFixture(ctx.db, fixture(1002, 300, 400, STATE.LIVE, [0, 0]), { final: false });
    const api = fakeApi({ 1002: fixture(1002, 300, 400, STATE.FT, [2, 0]) }, [fixture(1001, 100, 200, STATE.LIVE, [0, 0])]);
    const summary = await runLive(ctx.db, api, sha);
    expect(summary.fixtures).toHaveLength(2);
    expect(ctx.db.rows('matches').find((m) => m.sportmonks_fixture_id === 1002)).toMatchObject({ status: 'finished', home_score: 2, stats_status: 'partial' });
    expect(summary.rounds).toEqual([expect.objectContaining({ round_id: ctx.r1, status: 'partial' })]);
  });
});

describe('preços', () => {
  it('rodada consolidada gera o preço da próxima: quem pontuou acima do mínimo sobe, abaixo cai, quem não jogou mantém', async () => {
    const ctx = await setup();
    const market = ctx.db.rows('players').filter((p) => p.position != null);
    await ctx.db.upsert('player_prices', market.map((p) => ({ player_id: p.id, round_id: ctx.r1, price: 10 })), 'player_id,round_id');
    await addLineup(ctx);
    for (const p of ctx.db.rows('lineup_players')) p.purchase_price = 10; // o banco carimba o preço da rodada
    const api = fakeApi({
      1001: fixture(1001, 100, 200, STATE.FT, [0, 0], { 109: { MINUTES: 90, GOALS: 2 } }),
      1002: fixture(1002, 300, 400, STATE.FT, [0, 0]),
    });
    const result = await runConsolidate(ctx.db, sportmonksSource(api), sha, ctx.r1);
    expect(result.prices).toMatchObject({ next_round_id: ctx.r2, players: market.length });
    const price = (sm: number) => ctx.db.rows('player_prices').find((p) => p.player_id === ctx.id(sm) && p.round_id === ctx.r2)!;
    // A9: 16 pontos, mínimo 6,5 (10 × 0,65), rodada 1 (fator 0,5): +0,5 × 0,3 × 9,5 = +1,43 (arredondado em centavos).
    expect(price(109)).toMatchObject({ price: 11.43, variation: 1.43 });
    // A8: 1,2 ponto: cai.
    expect(Number(price(108).variation)).toBeLessThan(0);
    // A15 (reserva que não entrou) mantém o preço.
    expect(price(115)).toMatchObject({ price: 10, variation: 0 });
    // Mínimo para valorizar na rodada 2 = 50% × 11,43 × 0,65 + 50% × 16.
    expect(price(109).min_to_value).toBeCloseTo(0.5 * 11.43 * 0.65 + 0.5 * 16, 2);

    // Patrimônio: soma (preço novo − 10) de todos os 17 escalados, reservas inclusive.
    const picked = ctx.db.rows('lineup_players').map((p) => p.player_id);
    const expected = picked.reduce<number>((acc, id) => {
      const next = ctx.db.rows('player_prices').find((p) => p.player_id === id && p.round_id === ctx.r2)!;
      return acc + Math.round(Number(next.price) * 100) - 1000;
    }, 0) / 100;
    expect(picked).toHaveLength(17);
    expect(teamScore(ctx.db).patrimony_variation).toBe(expected);
    expect(expected).not.toBe(0);
    expect(ctx.db.rpcCalls.map((c) => c.fn)).toEqual(['refresh_season_ranking', 'apply_team_balances', 'open_round_market']);
  });

  it('preço inicial pela temporada anterior, com a tabela da temporada nova', async () => {
    const ctx = await setup();
    // Cinco jogos de 2026 entre A e B: A9 faz 1 gol e 1 desarme em todos (9,2 pontos).
    for (let i = 0; i < 5; i++) {
      await ctx.db.upsert(
        'matches',
        [{ sportmonks_fixture_id: 2000 + i, season_id: ctx.s2026, home_club_id: ctx.club.get(100), away_club_id: ctx.club.get(200), status: 'scheduled' }],
        'sportmonks_fixture_id',
      );
      await ingestFixture(ctx.db, fixture(2000 + i, 100, 200, STATE.FT, [1, 1], { 109: { MINUTES: 90, GOALS: 1, TACKLES: 1 } }), { final: true });
    }
    const summary = await seedInitialPrices(ctx.db, { roundId: ctx.r1, sourceSeasonId: ctx.s2026 });
    const price = (playerId: number) => ctx.db.rows('player_prices').find((p) => p.player_id === playerId && p.round_id === ctx.r1)!;
    expect(price(ctx.id(109)).price).toBe(14.15); // 9,2 ÷ 0,65
    expect(price(ctx.id(300)).price).toBe(3); // clube C sem jogos em 2026: preço padrão
    expect(price(ctx.id(108)).price).toBe(2); // 1,2 ÷ 0,65 = 1,85, mínimo G$ 2
    expect(Number(price(ctx.coach(100)).price)).toBeGreaterThan(2);
    expect(summary.with_history).toBeGreaterThan(0);

    await addLineup(ctx);
    await expect(seedInitialPrices(ctx.db, { roundId: ctx.r1, sourceSeasonId: ctx.s2026 })).rejects.toThrow(/escalações/);
  });
});

describe('replay (ambiente de testes)', () => {
  const full = () => fixture(1001, 100, 200, STATE.FT, [2, 0], { 109: { MINUTES: 90, GOALS: 2, TACKLES: 4 }, 115: { MINUTES: 30, GOALS: 1 } });
  const stat = (f: SmFixture, sm: number, typeId: number) =>
    Number(f.lineups!.find((l) => l.player_id === sm)!.details!.find((d) => d.type_id === typeId)?.data?.value ?? 0);

  it('quadro do meio do jogo: titular com metade, reserva que entra aos 60 ainda fora, placar parcial', () => {
    const half = replayFrame(full(), 0.5);
    expect(half.state_id).toBe(STATE.LIVE);
    expect(stat(half, 109, 119)).toBe(45);
    expect(stat(half, 109, 78)).toBe(2);
    expect(stat(half, 109, 52)).toBe(1);
    expect(half.lineups!.find((l) => l.player_id === 115)!.details).toEqual([]);
    expect(half.scores!.find((s) => s.participant_id === 100)!.score!.goals).toBe(1);
  });

  it('lance único aparece durante o jogo (não só no apito final) e nunca volta atrás', () => {
    // 1 gol e 1 desarme: com o arredondamento para baixo, a parcial ficava em 0 até o fim.
    const one = () => fixture(1002, 100, 200, STATE.FT, [1, 0], { 109: { MINUTES: 90, GOALS: 1, TACKLES: 1 } });
    const steps = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.99].map((p) => replayFrame(one(), p));
    const tackles = steps.map((f) => stat(f, 109, 78));
    expect(tackles.some((v) => v === 1)).toBe(true);
    expect(tackles).toEqual([...tackles].sort((a, b) => a - b));
    // Placar acompanha os gols dos jogadores (os números do jogo batem com o placar final).
    for (const f of steps) {
      expect(f.scores!.find((s) => s.participant_id === 100)!.score!.goals).toBe(stat(f, 109, 52));
    }
  });

  it('replayCount: proporcional com deslocamento fixo, completo no fim', () => {
    expect(replayCount(4, 0.5, 0)).toBe(2);
    expect(replayCount(1, 0.5, 0.6)).toBe(1);
    expect(replayCount(1, 0.3, 0.6)).toBe(0);
    expect(replayCount(3, 1, 0.99)).toBe(3);
    expect(replayCount(3, 0.999, 0.99)).toBe(3);
    const o = replayOffset(123, 78);
    expect(o).toBe(replayOffset(123, 78));
    expect(o).toBeGreaterThanOrEqual(0);
    expect(o).toBeLessThan(1);
  });

  it('no fim, o payload completo; antes de começar, sem estatística', () => {
    expect(replayFrame(full(), 1.2)).toEqual(full());
    const start = replayFrame(full(), 0);
    expect(start.state_id).toBe(STATE.NS);
    expect(start.lineups!.every((l) => (l.details ?? []).length === 0)).toBe(true);
  });

  it('runReplayTick avança os jogos que já começaram e a consolidação usa o payload gravado', async () => {
    const ctx = await setup();
    const season = ctx.db.rows('seasons').find((s) => s.id === ctx.s2027)!;
    Object.assign(season, { is_current: true, data_source: 'replay', replay_config: { matchMinutes: 10 } });
    const kickoff = new Date('2027-01-27T19:00:00Z');
    for (const m of ctx.db.rows('matches')) m.kickoff_at = kickoff.toISOString();
    await ctx.db.upsert('raw_payloads', [
      { source: 'sportmonks', entity: REPLAY_ENTITY, external_id: 1001, payload: { data: full() }, payload_sha256: 'a' },
      { source: 'sportmonks', entity: REPLAY_ENTITY, external_id: 1002, payload: { data: fixture(1002, 300, 400, STATE.FT, [0, 0]) }, payload_sha256: 'b' },
    ], 'source,entity,external_id,payload_sha256');

    await runReplayTick(ctx.db, new Date(kickoff.getTime() + 5 * 60_000)); // metade dos 10 minutos
    expect(ctx.db.rows('matches').find((m) => m.sportmonks_fixture_id === 1001)).toMatchObject({ status: 'live', home_score: 1 });
    expect(ctx.db.rows('team_round_scores')).toHaveLength(0); // sem escalação no cenário
    expect(ctx.db.rows('player_round_scores').find((r) => r.player_id === ctx.id(109))).toMatchObject({ status: 'partial', played: true });

    await runReplayTick(ctx.db, new Date(kickoff.getTime() + 11 * 60_000));
    expect(ctx.db.rows('matches').find((m) => m.sportmonks_fixture_id === 1001)).toMatchObject({ status: 'finished', home_score: 2, stats_status: 'partial' });
    expect(ctx.db.rows('matches').find((m) => m.sportmonks_fixture_id === 1001)!.finished_at).toBeTruthy();

    const result = await runConsolidate(ctx.db, replaySource(ctx.db), sha, ctx.r1);
    expect(result.consolidated).toBe(true);
    expect(ctx.db.rows('match_player_stats').every((r) => r.status === 'final')).toBe(true);
  });
});
