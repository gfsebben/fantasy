// Simulação de uma temporada inteira com dados reais da Sportmonks (CLAUDE.md, seção 3 do roteiro).
//
// Uso:
//   npx tsx scripts/simulate-season.ts --data <pasta com fixtures/*.json> [--out relatorio.md]
//        [--sg-min-minutes 1] [--key-passes-include-assists true]
//
// Lê os JSONs crus de GET /fixtures/{id}, pontua todo mundo com a tabela aprovada
// (supabase/migrations/*_seed_season_2027_scoring.sql) e reporta:
// - pontuação média por posição, com e sem os scouts novos;
// - quanto cada scout pesa em cada posição;
// - sensibilidade do SG aos minutos mínimos;
// - preços iniciais e valorização rodada a rodada com a fórmula proposta.
//
// Nada daqui vai para produção: os parâmetros abaixo são a proposta inicial para o Gabriel avaliar.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseFixture, type ParsedFixture } from '../supabase/functions/_shared/sportmonks/fixture';
import { OUTFIELD_POSITIONS, type OutfieldPosition } from '../src/domain/formations';
import { mean } from '../src/domain/game/points';
import { coachRoundResult, type PlayerRoundResult } from '../src/domain/game/round';
import { deriveScouts, scoreScouts, SCOUT_CODES, type ScoringRule, type ScoutCode, type ScoutConfig } from '../src/domain/game/scouts';
import { INITIAL_PRICE_CONFIG, SCOUT_CONFIG, VALUATION_CONFIG } from '../src/domain/game/season-rules';
import { loadSeedScoringRules } from '../src/domain/game/seed-rules';
import { initialPrice, nextPrice, type InitialPriceConfig, type ValuationConfig } from '../src/domain/game/valuation';

// ---------------------------------------------------------------------------
// Parâmetros (proposta inicial; ver relatório)

const NEW_SCOUTS: readonly ScoutCode[] = ['IN', 'PD', 'DR', 'CT', 'GP'];

// Parâmetros aprovados para 2027 (season-rules.ts); os argumentos abaixo permitem testar outros.
export const PROPOSED_VALUATION: ValuationConfig = { ...VALUATION_CONFIG };
export const PROPOSED_INITIAL_PRICE: InitialPriceConfig = { ...INITIAL_PRICE_CONFIG };

// ---------------------------------------------------------------------------
// Argumentos

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const dataDir = arg('data');
if (!dataDir) {
  console.error('Uso: npx tsx scripts/simulate-season.ts --data <pasta> [--out relatorio.md]');
  process.exit(1);
}
const scoutConfig: ScoutConfig = {
  cleanSheetMinMinutes: Number(arg('sg-min-minutes', String(SCOUT_CONFIG.cleanSheetMinMinutes))),
  keyPassesIncludeAssists: arg('key-passes-include-assists', String(SCOUT_CONFIG.keyPassesIncludeAssists)) === 'true',
};
const outFile = arg('out');

// --rules "IN=0.5,CT=0.1,GP=off": testa outra tabela sem mexer na migração.
const ruleOverrides = new Map<string, number | 'off'>();
for (const item of (arg('rules') ?? '').split(',').filter(Boolean)) {
  const [code, value] = item.split('=');
  if (!code || value === undefined) throw new Error(`--rules inválido: ${item}`);
  ruleOverrides.set(code.trim(), value.trim() === 'off' ? 'off' : Number(value));
}
// --points-per-coin 0.6 --coins-per-point 0.3 --recent-weight 0.5: testa outra calibragem.
const ppcArg = arg('points-per-coin');
if (ppcArg !== undefined) PROPOSED_VALUATION.pointsPerCoin = PROPOSED_INITIAL_PRICE.pointsPerCoin = Number(ppcArg);
const cppArg = arg('coins-per-point');
if (cppArg !== undefined) PROPOSED_VALUATION.coinsPerPoint = Number(cppArg);
const rwArg = arg('recent-weight');
if (rwArg !== undefined) PROPOSED_VALUATION.recentWeight = Number(rwArg);

// ---------------------------------------------------------------------------
// Carga

const fixturesDir = existsSync(join(dataDir, 'fixtures')) ? join(dataDir, 'fixtures') : dataDir;
const files = readdirSync(fixturesDir).filter((f) => f.endsWith('.json')).sort();
const fixtures: ParsedFixture[] = [];
const loadErrors: string[] = [];
for (const file of files) {
  try {
    fixtures.push(parseFixture(JSON.parse(readFileSync(join(fixturesDir, file), 'utf8'))));
  } catch (error) {
    loadErrors.push(`${file}: ${(error as Error).message}`);
  }
}

const roundNumber = (f: ParsedFixture) => Number(f.roundName ?? NaN);

interface PlayerInfo {
  name: string;
  teamId: number;
  votes: Map<OutfieldPosition, number>;
  profile: OutfieldPosition | null;
  genericId: number | null;
}
const players = new Map<number, PlayerInfo>();
const teamNames = new Map<number, string>();

for (const f of fixtures) {
  for (const t of [f.home, f.away]) teamNames.set(t.id, t.shortCode ?? t.name);
  for (const p of f.players) {
    const info = players.get(p.playerId) ?? { name: p.name, teamId: p.teamId, votes: new Map(), profile: null, genericId: null };
    info.teamId = p.teamId; // fica o último clube (transferências no meio do ano)
    info.profile ??= p.profilePosition;
    info.genericId ??= p.positionId;
    if (p.started && p.lineupPosition) info.votes.set(p.lineupPosition, (info.votes.get(p.lineupPosition) ?? 0) + 1);
    players.set(p.playerId, info);
  }
}

// Posição na temporada = a mais escalada como titular; senão o cadastro; defensor sem detalhe vira ZAG.
const positionSource = { lineup: 0, profile: 0, fallbackDefender: 0, unknown: 0 };
const positionOf = new Map<number, OutfieldPosition>();
for (const [id, info] of players) {
  const voted = [...info.votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (voted) { positionOf.set(id, voted); positionSource.lineup++; continue; }
  if (info.profile) { positionOf.set(id, info.profile); positionSource.profile++; continue; }
  if (info.genericId === 25) { positionOf.set(id, 'ZAG'); positionSource.fallbackDefender++; continue; }
  positionSource.unknown++;
}

// ---------------------------------------------------------------------------
// Pontuação

interface Appearance {
  playerId: number;
  teamId: number;
  fixtureId: number;
  round: number;
  position: OutfieldPosition;
  minutes: number;
  started: boolean;
  points: number;
  legacyPoints: number;
  byScout: Partial<Record<ScoutCode, number>>;
}

function scoreSeason(rules: readonly ScoringRule[], config: ScoutConfig) {
  const legacyRules = rules.map((r) => (NEW_SCOUTS.includes(r.code) ? { ...r, enabled: false } : r));
  const appearances: Appearance[] = [];
  const coaches: { teamId: number; round: number; points: number }[] = [];
  const statusCount = { finished: 0, postponed: 0, cancelled: 0, notFinished: 0 };

  for (const f of fixtures) {
    if (f.status === 'finished') statusCount.finished++;
    else if (f.status === 'postponed') statusCount.postponed++;
    else if (f.status === 'cancelled') statusCount.cancelled++;
    else statusCount.notFinished++;
    if (f.status !== 'finished') continue;

    const byTeam = new Map<number, PlayerRoundResult[]>();
    for (const p of f.players) {
      const position = positionOf.get(p.playerId);
      const minutes = p.stats.minutes ?? 0;
      if (!position || minutes <= 0) continue;
      const conceded = p.teamId === f.home.id ? f.away.goals : f.home.goals;
      const scouts = deriveScouts(p.stats, { teamGoalsConceded: conceded }, config);
      const scored = scoreScouts(scouts, position, rules);
      const byScout: Partial<Record<ScoutCode, number>> = {};
      for (const item of scored.breakdown) byScout[item.code] = item.points;
      appearances.push({
        playerId: p.playerId,
        teamId: p.teamId,
        fixtureId: f.fixtureId,
        round: roundNumber(f),
        position,
        minutes,
        started: p.started,
        points: scored.points,
        legacyPoints: scoreScouts(scouts, position, legacyRules).points,
        byScout,
      });
      const list = byTeam.get(p.teamId) ?? [];
      list.push({ status: 'played', points: scored.points });
      byTeam.set(p.teamId, list);
    }
    for (const [teamId, list] of byTeam) {
      coaches.push({ teamId, round: roundNumber(f), points: coachRoundResult('finished', list).points });
    }
  }
  return { appearances, coaches, statusCount };
}

const rules = loadSeedScoringRules().map((r) => {
  const o = ruleOverrides.get(r.code);
  if (o === undefined) return r;
  return o === 'off' ? { ...r, enabled: false } : { ...r, points: o };
});
const season = scoreSeason(rules, scoutConfig);

// ---------------------------------------------------------------------------
// Estatística

function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}
const fmt = (v: number | null | undefined, digits = 2) =>
  v === null || v === undefined || Number.isNaN(v) ? '–' : v.toFixed(digits).replace('.', ',');
const avg = (values: readonly number[]) => mean(values) ?? NaN;

function table(headers: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n');
}

const out: string[] = [];
const say = (s = '') => out.push(s);

const rounds = [...new Set(fixtures.map(roundNumber).filter((r) => !Number.isNaN(r)))].sort((a, b) => a - b);

say('# Simulação da temporada com a tabela do Golaço FG');
say();
say(`Dados: ${fixtures.length} jogos lidos de \`${fixturesDir}\` (${files.length} arquivos, ${loadErrors.length} com erro), rodadas ${rounds[0] ?? '–'} a ${rounds.at(-1) ?? '–'}.`);
say(`Situação: ${season.statusCount.finished} finalizados, ${season.statusCount.postponed} adiados, ${season.statusCount.cancelled} cancelados, ${season.statusCount.notFinished} sem resultado.`);
say(`Jogadores: ${players.size} (posição pela escalação: ${positionSource.lineup}; pelo cadastro: ${positionSource.profile}; defensor sem detalhe tratado como ZAG: ${positionSource.fallbackDefender}; sem posição: ${positionSource.unknown}).`);
if (ruleOverrides.size) say(`**Tabela alterada para teste:** ${[...ruleOverrides].map(([c, v]) => `${c}=${v}`).join(', ')}.`);
say(`Parâmetros: SG com no mínimo ${scoutConfig.cleanSheetMinMinutes} min em campo; PD desconta assistência: ${scoutConfig.keyPassesIncludeAssists ? 'sim' : 'não'}.`);
if (loadErrors.length) say(`\nErros de leitura: ${loadErrors.slice(0, 10).join('; ')}`);
say();

// 1. Média por posição
const regular = (a: Appearance) => a.minutes >= 60;
say('## 1. Pontuação por posição');
say();
say('Por participação (jogador que entrou em campo). "60+ min" = só quem jogou pelo menos 60 minutos, o perfil típico de titular escalado.');
say();
const positionRows: (string | number)[][] = [];
for (const pos of OUTFIELD_POSITIONS) {
  const all = season.appearances.filter((a) => a.position === pos);
  const reg = all.filter(regular);
  positionRows.push([
    pos,
    all.length,
    fmt(avg(all.map((a) => a.points))),
    fmt(avg(reg.map((a) => a.points))),
    fmt(avg(reg.map((a) => a.legacyPoints))),
    fmt(avg(reg.map((a) => a.points - a.legacyPoints))),
    fmt(quantile(reg.map((a) => a.points), 0.1)),
    fmt(quantile(reg.map((a) => a.points), 0.5)),
    fmt(quantile(reg.map((a) => a.points), 0.9)),
  ]);
}
const coachPts = season.coaches.map((c) => c.points);
positionRows.push(['TEC', coachPts.length, fmt(avg(coachPts)), '–', '–', '–', fmt(quantile(coachPts, 0.1)), fmt(quantile(coachPts, 0.5)), fmt(quantile(coachPts, 0.9))]);
const allPts = season.appearances.map((a) => a.points);
const allLegacy = season.appearances.map((a) => a.legacyPoints);
say(`Média geral por participação: **${fmt(avg(allPts))}** (só scouts herdados: ${fmt(avg(allLegacy))}; razão ${fmt(avg(allPts) / avg(allLegacy))}).`);
say();
say(table(['Posição', 'Particip.', 'Média', 'Média 60+ min', 'Só scouts herdados (60+)', 'Efeito dos scouts novos (60+)', 'P10', 'Mediana', 'P90'], positionRows));
say();

// 2. Top 5 por posição em cada rodada (o que um bom escalador colhe)
say('## 2. O que os melhores de cada posição fazem por rodada');
say();
say('Média, por rodada, dos 5 melhores da posição (com e sem scouts novos). Mostra qual setor decide a rodada.');
say();
const topRows: (string | number)[][] = [];
for (const pos of OUTFIELD_POSITIONS) {
  const tops: number[] = [];
  const topsLegacy: number[] = [];
  for (const r of rounds) {
    const inRound = season.appearances.filter((a) => a.position === pos && a.round === r);
    tops.push(avg([...inRound].sort((a, b) => b.points - a.points).slice(0, 5).map((a) => a.points)));
    topsLegacy.push(avg([...inRound].sort((a, b) => b.legacyPoints - a.legacyPoints).slice(0, 5).map((a) => a.legacyPoints)));
  }
  topRows.push([pos, fmt(avg(tops.filter((x) => !Number.isNaN(x)))), fmt(avg(topsLegacy.filter((x) => !Number.isNaN(x))))]);
}
say(table(['Posição', 'Top 5 da rodada (todos os scouts)', 'Top 5 (só herdados)'], topRows));
say();

// 3. Peso de cada scout por posição
say('## 3. Pontos por scout, por participação de 60+ min');
say();
const scoutRows: (string | number)[][] = [];
for (const code of SCOUT_CODES) {
  const row: (string | number)[] = [NEW_SCOUTS.includes(code) ? `**${code}** (novo)` : code];
  let any = false;
  for (const pos of OUTFIELD_POSITIONS) {
    const reg = season.appearances.filter((a) => a.position === pos && regular(a));
    const v = avg(reg.map((a) => a.byScout[code] ?? 0));
    if (Math.abs(v) >= 0.005) any = true;
    row.push(fmt(v));
  }
  if (any) scoutRows.push(row);
}
say(table(['Scout', ...OUTFIELD_POSITIONS], scoutRows));
say();

// 4. SG x minutos mínimos
say('## 4. SG conforme os minutos mínimos em campo (decidido: basta entrar)');
say();
const sgRows: (string | number)[][] = [];
for (const minutes of [1, 30, 45, 60, 90]) {
  const alt = scoreSeason(rules, { ...scoutConfig, cleanSheetMinMinutes: minutes });
  const row: (string | number)[] = [`${minutes} min`];
  for (const pos of ['GOL', 'LAT', 'ZAG'] as const) {
    const all = alt.appearances.filter((a) => a.position === pos);
    row.push(fmt(avg(all.map((a) => a.points))));
  }
  sgRows.push(row);
}
say(table(['SG exige', 'GOL (média geral)', 'LAT', 'ZAG'], sgRows));
say();

// 5. Destaques (sanidade)
say('## 5. Maiores médias da temporada (mínimo de 10 jogos com 60+ min)');
say();
const perPlayer = new Map<number, Appearance[]>();
for (const a of season.appearances) perPlayer.set(a.playerId, [...(perPlayer.get(a.playerId) ?? []), a]);
const leaders = [...perPlayer.entries()]
  .map(([id, list]) => ({ id, list, reg: list.filter(regular) }))
  .filter((p) => p.reg.length >= 10)
  .map((p) => ({ ...p, average: avg(p.list.map((a) => a.points)) }))
  .sort((a, b) => b.average - a.average);
for (const pos of OUTFIELD_POSITIONS) {
  const top = leaders.filter((p) => positionOf.get(p.id) === pos).slice(0, 5);
  say(`- **${pos}**: ${top.map((p) => `${players.get(p.id)!.name} (${teamNames.get(players.get(p.id)!.teamId)}) ${fmt(p.average)} em ${p.list.length} j`).join('; ')}`);
}
const coachByTeam = new Map<number, number[]>();
for (const c of season.coaches) coachByTeam.set(c.teamId, [...(coachByTeam.get(c.teamId) ?? []), c.points]);
const coachRank = [...coachByTeam.entries()].map(([t, l]) => ({ t, v: avg(l) })).sort((a, b) => b.v - a.v);
say(`- **TEC** (por clube): ${coachRank.slice(0, 5).map((c) => `${teamNames.get(c.t)} ${fmt(c.v)}`).join('; ')} … pior: ${coachRank.slice(-3).map((c) => `${teamNames.get(c.t)} ${fmt(c.v)}`).join('; ')}`);
say();

// 6. Preços e valorização
say('## 6. Preços iniciais e valorização');
say();
const V = PROPOSED_VALUATION;
say(`**Mínimo para valorizar (MPV)** = ${fmt(1 - V.recentWeight)} × (preço × ${fmt(V.pointsPerCoin)}) + ${fmt(V.recentWeight)} × média das últimas ${V.recentWindow} rodadas jogadas (sem histórico, só o preço).`);
say(`**Variação** = ${fmt(V.coinsPerPoint)} × (pontos − MPV), com fator ${V.earlyRoundFactors.map((f) => fmt(f, 1)).join(' / ')} nas rodadas 1 a ${V.earlyRoundFactors.length}; preço mínimo ${fmt(V.minPrice)}${V.maxRise === null ? ', sem teto por rodada' : ''}. Não jogou = mantém o preço.`);
say(`**Preço inicial** = média de 2026 ÷ ${fmt(V.pointsPerCoin)} (o "preço justo"), entre ${PROPOSED_INITIAL_PRICE.min} e ${PROPOSED_INITIAL_PRICE.max}; menos de ${PROPOSED_INITIAL_PRICE.minGames} jogos = ${PROPOSED_INITIAL_PRICE.defaultPrice}.`);
say();
say('Os preços iniciais aqui usam a média da própria temporada simulada (em 2027 virão da média de 2026), então servem para ver a escala, não para prever.');
say();

const seasonAvg = new Map<number, number>();
for (const [id, list] of perPlayer) seasonAvg.set(id, avg(list.map((x) => x.points)));
const pointsByRoundPlayer = new Map<string, number>();
for (const a of season.appearances) pointsByRoundPlayer.set(`${a.round}:${a.playerId}`, a.points);

function simulatePrices(init: InitialPriceConfig, val: ValuationConfig) {
  const start = new Map<number, number>();
  for (const id of players.keys()) start.set(id, initialPrice(seasonAvg.get(id) ?? null, perPlayer.get(id)?.length ?? 0, init));
  const coachStart = coachRank.map((c) => initialPrice(c.v, coachByTeam.get(c.t)!.length, init));
  const eligible = (pos: OutfieldPosition) =>
    [...start.entries()].filter(([id]) => positionOf.get(id) === pos && (perPlayer.get(id)?.length ?? 0) >= init.minGames);
  const best = (pos: OutfieldPosition, n: number) =>
    leaders.filter((p) => positionOf.get(p.id) === pos).slice(0, n).reduce((sum, p) => sum + start.get(p.id)!, 0);
  const dream = best('GOL', 1) + best('LAT', 2) + best('ZAG', 2) + best('MEI', 3) + best('ATA', 3) + Math.max(...coachStart);
  let median = quantile(coachStart, 0.5);
  for (const [pos, n] of [['GOL', 1], ['LAT', 2], ['ZAG', 2], ['MEI', 3], ['ATA', 3]] as const) {
    median += n * quantile(eligible(pos).map(([, p]) => p), 0.5);
  }
  // Banco (1 por posição) também é pago (decisão do Gabriel, 10/12/2026).
  const nth = (pos: OutfieldPosition, i: number) => start.get(leaders.filter((p) => positionOf.get(p.id) === pos)[i]!.id)!;
  const dreamBench = nth('GOL', 1) + nth('LAT', 2) + nth('ZAG', 2) + nth('MEI', 3) + nth('ATA', 3);
  const benchAt = (q: number) =>
    OUTFIELD_POSITIONS.reduce((sum, pos) => sum + quantile(eligible(pos).map(([, p]) => p), q), 0);
  const medianBench = benchAt(0.5);
  const cheapBench = benchAt(0.25);

  const price = new Map(start);
  const history = new Map<number, number[]>();
  const variations: number[] = [];
  let atMin = 0;
  for (const r of rounds) {
    for (const id of perPlayer.keys()) {
      const pts = pointsByRoundPlayer.get(`${r}:${id}`);
      if (pts === undefined) continue; // não jogou: mantém o preço
      const update = nextPrice({ price: price.get(id)!, played: true, points: pts, previousPoints: history.get(id) ?? [], round: r }, val);
      variations.push(update.variation);
      if (update.price === val.minPrice) atMin++;
      history.set(id, [...(history.get(id) ?? []), pts]);
      price.set(id, update.price);
    }
  }
  const regulars = [...perPlayer.keys()].filter((id) => (perPlayer.get(id)?.length ?? 0) >= 10);
  const abs = variations.map(Math.abs);
  return {
    start,
    final: price,
    coachStart,
    dream,
    median,
    dreamBench,
    medianBench,
    cheapBench,
    meanAbs: avg(abs),
    p90Abs: quantile(abs, 0.9),
    maxRise: Math.max(...variations),
    maxFall: Math.min(...variations),
    atMinPct: (100 * atMin) / variations.length,
    avgStart: avg(regulars.map((id) => start.get(id)!)),
    avgFinal: avg(regulars.map((id) => price.get(id)!)),
    regulars,
    variations: variations.length,
  };
}

const sim = simulatePrices(PROPOSED_INITIAL_PRICE, V);

const priceRows: (string | number)[][] = [];
for (const pos of OUTFIELD_POSITIONS) {
  const prices = [...sim.start.entries()].filter(([id]) => positionOf.get(id) === pos && (perPlayer.get(id)?.length ?? 0) >= PROPOSED_INITIAL_PRICE.minGames).map(([, p]) => p);
  priceRows.push([pos, prices.length, fmt(quantile(prices, 0)), fmt(quantile(prices, 0.25)), fmt(quantile(prices, 0.5)), fmt(quantile(prices, 0.75)), fmt(quantile(prices, 1))]);
}
priceRows.push(['TEC', sim.coachStart.length, fmt(quantile(sim.coachStart, 0)), fmt(quantile(sim.coachStart, 0.25)), fmt(quantile(sim.coachStart, 0.5)), fmt(quantile(sim.coachStart, 0.75)), fmt(quantile(sim.coachStart, 1))]);
say('Preço inicial por posição:');
say();
say(table(['Posição', 'Jogadores (5+ jogos)', 'Mín', 'P25', 'Mediana', 'P75', 'Máx'], priceRows));
say();
say(`Custo de um 4-3-3 com as maiores médias de cada posição + o técnico mais caro: **${fmt(sim.dream)}** (saldo inicial: 100). Time "mediano" (mediana de cada posição): **${fmt(sim.median)}**.`);
say();
say(`Com o banco pago (5 reservas, 1 por posição): time dos sonhos + os próximos melhores no banco = **${fmt(sim.dream + sim.dreamBench)}**; time mediano + banco mediano = **${fmt(sim.median + sim.medianBench)}**; time mediano + banco barato (25% mais baratos de cada posição) = **${fmt(sim.median + sim.cheapBench)}**.`);
say();
say(table(
  ['Valorização ao longo da temporada (jogador que jogou)', 'Valor'],
  [
    ['Variações calculadas', sim.variations],
    ['Variação média absoluta', fmt(sim.meanAbs)],
    ['P90 da variação absoluta', fmt(sim.p90Abs)],
    ['Maior alta / maior queda numa rodada', `${fmt(sim.maxRise)} / ${fmt(sim.maxFall)}`],
    ['No preço mínimo depois da rodada', `${fmt(sim.atMinPct, 1)}%`],
    ['Preço médio dos regulares (10+ jogos): início → fim', `${fmt(sim.avgStart)} → ${fmt(sim.avgFinal)}`],
  ],
));
say();
const deltas = sim.regulars
  .map((id) => ({ id, from: sim.start.get(id)!, to: sim.final.get(id)! }))
  .sort((a, b) => b.to - b.from - (a.to - a.from));
const describe = (d: (typeof deltas)[number]) => `${players.get(d.id)!.name} (${positionOf.get(d.id)}) ${fmt(d.from)} → ${fmt(d.to)}`;
say(`Maiores altas na temporada: ${deltas.slice(0, 5).map(describe).join('; ')}.`);
say();
say(`Maiores quedas: ${deltas.slice(-5).reverse().map(describe).join('; ')}.`);
say();

say('### Calibragem: outras combinações');
say();
say('Mesma fórmula, mudando pontos por moeda (escala dos preços) e moedas por ponto (quanto o preço mexe).');
say();
const sweepRows: (string | number)[][] = [];
for (const ppc of [0.45, 0.55, 0.65]) {
  for (const cpp of [0.3, 0.4, 0.5]) {
    const r = simulatePrices({ ...PROPOSED_INITIAL_PRICE, pointsPerCoin: ppc }, { ...V, pointsPerCoin: ppc, coinsPerPoint: cpp });
    sweepRows.push([fmt(ppc), fmt(cpp), fmt(r.median), fmt(r.dream), fmt(r.meanAbs), fmt(r.p90Abs), `${fmt(r.maxRise)} / ${fmt(r.maxFall)}`]);
  }
}
say(table(['Pontos por moeda', 'Moedas por ponto', 'Time mediano', 'Time dos sonhos', 'Variação média', 'P90', 'Maior alta / queda'], sweepRows));
say();

const report = out.join('\n');
if (outFile) {
  writeFileSync(outFile, report, 'utf8');
  console.log(`Relatório salvo em ${outFile}`);
} else {
  console.log(report);
}


