// Textos da tela "Regras do jogo". Os números vêm da temporada (seasons e scoring_rules no banco),
// nunca fixos aqui: se o admin muda um parâmetro, a tela acompanha.

import { LINEUP_RULES } from './game/season-rules';
import { minimumToGain, nextPrice, type InitialPriceConfig, type ValuationConfig } from './game/valuation';
import { formatGinga, formatNumber, formatPoints } from './format';
import { FORMATIONS } from './formations';

export type GuideSection = { title: string; body: string[] };

export type SeasonGuideParams = {
  initialBalance: number;
  /** seasons.market_close_minutes_before (nulo = ainda não definido). */
  marketCloseMinutesBefore: number | null;
  /** seasons.consolidation_delay em horas (nulo = ainda não definido). */
  consolidationDelayHours: number | null;
};

/** Número sem zeros à toa: 1.5 → "1,5"; 0.3 → "0,3"; 8 → "8". */
export function formatShort(value: number): string {
  const body = formatNumber(value, 2);
  return body.includes(',') ? body.replace(/,?0+$/, '') : body;
}

/** Percentual: 0.5 → "50%". */
function pct(value: number): string {
  return `${formatShort(value * 100)}%`;
}

/** "08:00:00", "8 hours" ou "1 day 02:00:00" (como o PostgREST devolve um interval) → horas. */
export function intervalToHours(value: string | null | undefined): number | null {
  if (!value) return null;
  let hours = 0;
  const days = /(-?\d+)\s+days?/.exec(value);
  if (days) hours += Number(days[1]) * 24;
  const hoursWord = /(-?\d+(?:\.\d+)?)\s+hours?/.exec(value);
  if (hoursWord) hours += Number(hoursWord[1]);
  const clock = /(-?\d+):(\d{2})(?::(\d{2}))?/.exec(value);
  if (clock) hours += Number(clock[1]) + Number(clock[2]) / 60 + Number(clock[3] ?? 0) / 3600;
  return days || hoursWord || clock ? hours : null;
}

function hoursLabel(h: number): string {
  return h === 1 ? '1 hora' : `${formatShort(h)} horas`;
}

export function gameRulesSections(p: SeasonGuideParams): GuideSection[] {
  const captain = formatShort(LINEUP_RULES.captainMultiplier);
  const formations = FORMATIONS.join(', ');
  const close =
    p.marketCloseMinutesBefore === null
      ? 'O mercado fecha antes do primeiro jogo da rodada.'
      : `O mercado fecha ${p.marketCloseMinutesBefore} minutos antes do primeiro jogo da rodada. Depois disso, ninguém mexe no time até a rodada acabar.`;
  const consolidation =
    p.consolidationDelayHours === null
      ? 'Depois do último jogo, a pontuação é conferida e vira final.'
      : `${hoursLabel(p.consolidationDelayHours)} depois do fim do último jogo, a pontuação é conferida com os dados oficiais e vira final. Só a final vale para ranking e valorização.`;

  return [
    {
      title: 'Escalação',
      body: [
        `Monte seu time com 11 jogadores numa formação (${formations}) e 1 técnico. Com 4 ou 5 defensores, 2 são laterais e o resto zagueiros; com 3 defensores, os 3 são zagueiros.`,
        'O time inteiro, incluindo técnico e reservas, precisa caber no seu patrimônio. O app não deixa contratar quem não cabe e mostra quanto falta.',
        'Se você não mexer no time, a escalação da rodada anterior continua valendo.',
      ],
    },
    {
      title: 'Capitão',
      body: [
        `Escolha 1 jogador (de linha ou goleiro) como capitão: a pontuação dele vale ${captain} vez (×${captain}).`,
        `Se o capitão não entrar em campo, o reserva que entra no lugar dele herda a braçadeira e pontua ×${captain}.`,
      ],
    },
    {
      title: 'Banco de reservas',
      body: [
        'Você pode ter 1 reserva por posição: goleiro, lateral, zagueiro, meia e atacante.',
        'Se um titular não entrar em campo, o reserva da mesma posição entra automaticamente no lugar dele.',
        'Os reservas custam gingas como os titulares e também valorizam ou desvalorizam a cada rodada.',
      ],
    },
    {
      title: 'Reserva de luxo',
      body: [
        'Marque 1 dos reservas como "de luxo". Se todos os titulares da posição dele jogaram, ele entra no lugar do titular de menor pontuação dessa posição, desde que tenha feito mais pontos que ele.',
        'Exemplo: seus 3 atacantes jogaram e o pior fez 3 pontos. Sua reserva de luxo atacante fez 4: ela assume a vaga. Titulares de outras posições não contam.',
        `Se um titular da posição dele não entrou em campo, a reserva de luxo entra como reserva comum. Se ela assumir a vaga do capitão, herda a braçadeira (×${captain}).`,
      ],
    },
    {
      title: 'Técnico',
      body: [
        'O técnico pontua a média de todos os jogadores do clube dele que entraram em campo na partida (todos, não só os que você escalou).',
      ],
    },
    {
      title: 'Rodada, parciais e mercado',
      body: [
        close,
        'Durante os jogos, a pontuação aparece ao vivo como parcial e pode mudar.',
        consolidation,
        'Com a rodada consolidada, os preços são atualizados e o mercado da próxima rodada abre.',
        'Jogo adiado ou cancelado fica fora da rodada: os jogadores dele contam como se não tivessem entrado em campo (o reserva da posição entra) e o técnico fica com 0.',
      ],
    },
    {
      title: 'Patrimônio',
      body: [
        `Todo time começa com ${formatGinga(p.initialBalance)}. Depois de cada rodada consolidada, seu patrimônio sobe ou desce com a variação de preço de todos os escalados: titulares, técnico e reservas.`,
        'Comprou um jogador por G$ 10 e ele foi para G$ 11,50? Seu patrimônio ganha G$ 1,50.',
      ],
    },
    {
      title: 'Ligas e rankings',
      body: [
        'Crie ligas privadas e chame os amigos pelo link de convite.',
        'Quem entra numa liga começa zerado nela: contam as rodadas cujo mercado fecha depois da entrada. Entrou com o mercado aberto, a rodada atual já conta; entrou com ele fechado, conta a partir da próxima.',
        'O ranking geral soma a temporada inteira.',
      ],
    },
  ];
}


export function valuationSections(
  v: ValuationConfig,
  initial: InitialPriceConfig | null,
): GuideSection[] {
  const priceWeight = 1 - v.recentWeight;
  const minFormula =
    v.recentWeight > 0
      ? `${pct(priceWeight)} × preço × ${formatShort(v.pointsPerCoin)} + ${pct(v.recentWeight)} × média das últimas ${v.recentWindow} rodadas que ele jogou`
      : `preço × ${formatShort(v.pointsPerCoin)}`;

  // Exemplo calculado com a própria fórmula da temporada.
  const examplePrice = 10;
  const recent = [6, 6, 6];
  const examplePoints = 10;
  const exampleMin = minimumToGain(examplePrice, recent, v);
  const lateRound = v.earlyRoundFactors.length + 1;
  const up = nextPrice({ price: examplePrice, played: true, points: examplePoints, previousPoints: recent, round: lateRound }, v);
  const down = nextPrice({ price: examplePrice, played: true, points: 2, previousPoints: recent, round: lateRound }, v);

  const limits: string[] = [];
  if (v.maxRise === null && v.maxFall === null) limits.push('Não há teto de alta nem de queda por rodada.');
  else {
    if (v.maxRise !== null) limits.push(`A alta máxima por rodada é ${formatGinga(v.maxRise)}.`);
    if (v.maxFall !== null) limits.push(`A queda máxima por rodada é ${formatGinga(v.maxFall)}.`);
  }
  limits.push(`Nenhum jogador vale menos que ${formatGinga(v.minPrice)}.`);

  const sections: GuideSection[] = [];
  if (initial) {
    sections.push({
      title: 'Preço inicial',
      body: [
        `Na primeira rodada, o preço de cada jogador vem da média de pontos dele em 2026: média ÷ ${formatShort(initial.pointsPerCoin)}, entre ${formatGinga(initial.min)} e ${formatGinga(initial.max)}.`,
        `Quem jogou menos de ${initial.minGames} partidas em 2026 começa com ${formatGinga(initial.defaultPrice)}.`,
      ],
    });
  }
  sections.push(
    {
      title: 'Mínimo para valorizar',
      body: [
        'Cada jogador tem um mínimo de pontos para valorizar na rodada. Ele aparece no mercado e depende do preço e das últimas pontuações:',
        `Mínimo = ${minFormula}.`,
        'Jogador caro precisa pontuar mais para subir. Quem vem jogando bem também precisa manter o nível.',
      ],
    },
    {
      title: 'Quanto o preço muda',
      body: [
        `Variação = ${formatShort(v.coinsPerPoint)} × (pontos na rodada − mínimo para valorizar). Fez mais que o mínimo, sobe; fez menos, cai.`,
        `Exemplo: jogador de ${formatGinga(examplePrice)} com média recente de ${formatPoints(6)} tem mínimo de ${formatPoints(exampleMin)}. Se fizer ${examplePoints} pontos, vai para ${formatGinga(up.price)}; se fizer 2, cai para ${formatGinga(down.price)}.`,
        ...(v.earlyRoundFactors.length > 0
          ? [
              `No começo da temporada o preço mexe menos: nas rodadas 1 a ${v.earlyRoundFactors.length}, a variação é multiplicada por ${v.earlyRoundFactors.map(formatShort).join(', ')}.`,
            ]
          : []),
        ...limits,
        'Quem não entrou em campo (ou teve o jogo adiado) mantém o preço.',
      ],
    },
  );
  return sections;
}

/** Explicação curta de cada scout (os pontos vêm do banco). */
const SCOUT_HINTS: Record<string, string> = {
  SG: 'Basta entrar em campo e o time não sofrer gol.',
  FD: 'Chute no gol que o goleiro defendeu.',
  PI: 'Passe que não chegou ao companheiro.',
  GS: 'Cada gol do adversário com ele em campo.',
  PD: 'Passe que deixou o companheiro na cara do gol. Não conta se virou assistência.',
  CT: 'Bola afastada da área de defesa.',
  GP: 'Chance clara de gol desperdiçada.',
  DE: 'Defesa de chute ao gol.',
  IN: 'Passe do adversário cortado no meio do caminho.',
};

export function scoutHint(code: string): string | null {
  return SCOUT_HINTS[code] ?? null;
}

const ALL_POSITIONS = ['GOL', 'LAT', 'ZAG', 'MEI', 'ATA'];
const POSITION_NAMES: Record<string, string> = {
  GOL: 'goleiro',
  LAT: 'lateral',
  ZAG: 'zagueiro',
  MEI: 'meia',
  ATA: 'atacante',
};

/** "Só goleiro", "Goleiro, lateral e zagueiro", "Não vale para goleiro" ou null (vale para todos). */
export function appliesToLabel(positions: readonly string[]): string | null {
  const set = new Set(positions);
  if (ALL_POSITIONS.every((p) => set.has(p))) return null;
  const missing = ALL_POSITIONS.filter((p) => !set.has(p));
  if (missing.length === 1) return `Não vale para ${POSITION_NAMES[missing[0]!]}`;
  const names = ALL_POSITIONS.filter((p) => set.has(p)).map((p) => POSITION_NAMES[p]!);
  if (names.length === 1) return `Só ${names[0]}`;
  const text = `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Pontos de scout com sinal: 8 → "+8,0"; -0.1 → "−0,1". */
export function formatScoutPoints(points: number): string {
  const decimals = Math.round(points * 10) === points * 10 ? 1 : 2;
  const body = formatNumber(points, decimals);
  return points > 0 ? `+${body}` : body;
}
