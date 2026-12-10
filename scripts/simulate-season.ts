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
import { SCOUT_CONFIG } from '../src/domain/game/season-rules';
import { loadSeedScoringRules } from '../src/domain/game/seed-rules';
import { initialPrice, nextPrice, type InitialPriceConfig, type ValuationConfig } from '../src/domain/game/valuation';

// ---------------------------------------------------------------------------
// Parâmetros (proposta inicial; ver relatório)

const NEW_SCOUTS: readonly ScoutCode[] = ['IN', 'PD', 'DR', 'CT', 'GP'];

export const PROPOSED_INITIAL_PRICE: InitialPriceConfig = {
  base: 1,
  perPoint: 1.4,
  min: 2,
  max: 18,
  minGames: 5,
  defaultPrice: 3,
};

export const PROPOSED_VALUATION: ValuationConfig = {
  sensitivity: 0.25,
  recentWindow: 5,
  maxRise: 2,
  maxFall: 1.5,
  minPrice: 1,
};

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
for (const key of ['base', 'perPoint'] as const) {
  const v = arg(`price-${key === 'perPoint' ? 'per-point' : key}`);
  if (v !== undefined) PROPOSED_INITIAL_PRICE[key] = Number(v);
}
const sens = arg('sensitivity');
if (sens !== undefined) PROPOSED_VALUATION.sensitivity = Number(sens);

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
say('## 6. Preços iniciais e valorização (fórmula proposta)');
say();
say(`Preço inicial = ${PROPOSED_INITIAL_PRICE.base} + ${PROPOSED_INITIAL_PRICE.perPoint} × média, entre ${PROPOSED_INITIAL_PRICE.min} e ${PROPOSED_INITIAL_PRICE.max}; menos de ${PROPOSED_INITIAL_PRICE.minGames} jogos = ${PROPOSED_INITIAL_PRICE.defaultPrice}.`);
say(`Valorização = ${PROPOSED_VALUATION.sensitivity} × (pontos − média das últimas ${PROPOSED_VALUATION.recentWindow} rodadas jogadas), alta máx. ${PROPOSED_VALUATION.maxRise}, queda máx. ${PROPOSED_VALUATION.maxFall}, preço mín. ${PROPOSED_VALUATION.minPrice}.`);
say();
say('Os preços iniciais aqui usam a média da própria temporada simulada (em 2027 virão da média de 2026), então servem para ver a escala, não para prever.');
say();

const startPrice = new Map<number, number>();
const seasonAvg = new Map<number, number>();
for (const [id, list] of perPlayer) {
  const a = avg(list.map((x) => x.points));
  seasonAvg.set(id, a);
  startPrice.set(id, initialPrice(a, list.length, PROPOSED_INITIAL_PRICE));
}
for (const id of players.keys()) if (!startPrice.has(id)) startPrice.set(id, PROPOSED_INITIAL_PRICE.defaultPrice);

const priceRows: (string | number)[][] = [];
for (const pos of OUTFIELD_POSITIONS) {
  const prices = [...startPrice.entries()].filter(([id]) => positionOf.get(id) === pos && (perPlayer.get(id)?.length ?? 0) >= PROPOSED_INITIAL_PRICE.minGames).map(([, p]) => p);
  priceRows.push([pos, prices.length, fmt(quantile(prices, 0)), fmt(quantile(prices, 0.25)), fmt(quantile(prices, 0.5)), fmt(quantile(prices, 0.75)), fmt(quantile(prices, 1))]);
}
const coachPrices = coachRank.map((c) => initialPrice(c.v, coachByTeam.get(c.t)!.length, PROPOSED_INITIAL_PRICE));
priceRows.push(['TEC', coachPrices.length, fmt(quantile(coachPrices, 0)), fmt(quantile(coachPrices, 0.25)), fmt(quantile(coachPrices, 0.5)), fmt(quantile(coachPrices, 0.75)), fmt(quantile(coachPrices, 1))]);
say(table(['Posição', 'Jogadores (5+ jogos)', 'Mín', 'P25', 'Mediana', 'P75', 'Máx'], priceRows));
say();

// Custo do "time dos sonhos" 4-3-3 por média da temporada (o saldo inicial é 100)
const best = (pos: OutfieldPosition, n: number) =>
  leaders.filter((p) => positionOf.get(p.id) === pos).slice(0, n).reduce((s, p) => s + startPrice.get(p.id)!, 0);
const dream = best('GOL', 1) + best('LAT', 2) + best('ZAG', 2) + best('MEI', 3) + best('ATA', 3) + Math.max(...coachPrices);
const medianTeam = (() => {
  let s = 0;
  for (const [pos, n] of [['GOL', 1], ['LAT', 2], ['ZAG', 2], ['MEI', 3], ['ATA', 3]] as const) {
    const prices = [...startPrice.entries()].filter(([id]) => positionOf.get(id) === pos && (perPlayer.get(id)?.length ?? 0) >= 5).map(([, p]) => p);
    s += n * quantile(prices, 0.5);
  }
  return s + quantile(coachPrices, 0.5);
})();
say(`Custo de um 4-3-3 com as maiores médias de cada posição + o técnico mais caro: **${fmt(dream)}** (saldo inicial: 100). Time "mediano" (mediana de cada posição): **${fmt(medianTeam)}**.`);
say();

// Valorização rodada a rodada
const price = new Map(startPrice);
const history = new Map<number, number[]>();
const variations: number[] = [];
let cappedUp = 0;
let cappedDown = 0;
let atMin = 0;
const pointsByRoundPlayer = new Map<string, number>();
for (const a of season.appearances) pointsByRoundPlayer.set(`${a.round}:${a.playerId}`, a.points);
for (const r of rounds) {
  for (const id of perPlayer.keys()) {
    const pts = pointsByRoundPlayer.get(`${r}:${id}`);
    const update = nextPrice(
      { price: price.get(id)!, played: pts !== undefined, points: pts ?? 0, previousPoints: history.get(id) ?? [], baseline: seasonAvg.get(id) ?? 0 },
      PROPOSED_VALUATION,
    );
    if (pts !== undefined) {
      variations.push(update.variation);
      if (update.capped && update.variation > 0) cappedUp++;
      if (update.capped && update.variation < 0) cappedDown++;
      if (update.price === PROPOSED_VALUATION.minPrice) atMin++;
      history.set(id, [...(history.get(id) ?? []), pts]);
    }
    price.set(id, update.price);
  }
}
const absVar = variations.map(Math.abs);
say(table(
  ['Variações (jogador que jogou)', 'Valor'],
  [
    ['Quantidade', variations.length],
    ['Variação média absoluta', fmt(avg(absVar))],
    ['P90 da variação absoluta', fmt(quantile(absVar, 0.9))],
    ['Batendo no teto de alta', `${fmt((100 * cappedUp) / variations.length, 1)}%`],
    ['Batendo no limite de queda', `${fmt((100 * cappedDown) / variations.length, 1)}%`],
    ['No preço mínimo depois da rodada', `${fmt((100 * atMin) / variations.length, 1)}%`],
  ],
));
say();
const deltas = [...perPlayer.keys()]
  .filter((id) => (perPlayer.get(id)?.length ?? 0) >= 10)
  .map((id) => ({ id, from: startPrice.get(id)!, to: price.get(id)! }))
  .sort((a, b) => b.to - b.from - (a.to - a.from));
const describe = (d: (typeof deltas)[number]) => `${players.get(d.id)!.name} (${positionOf.get(d.id)}) ${fmt(d.from)} → ${fmt(d.to)}`;
say(`Maiores altas na temporada: ${deltas.slice(0, 5).map(describe).join('; ')}.`);
say();
say(`Maiores quedas: ${deltas.slice(-5).reverse().map(describe).join('; ')}.`);
say();

const report = out.join('\n');
if (outFile) {
  writeFileSync(outFile, report, 'utf8');
  console.log(`Relatório salvo em ${outFile}`);
} else {
  console.log(report);
}


