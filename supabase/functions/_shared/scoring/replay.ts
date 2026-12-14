// Modo replay (ambiente de testes): reproduz jogos já gravados como se fossem ao vivo, em ritmo
// acelerado, para testar parciais, consolidação, preços e ligas com rodadas "de verdade".
// O payload completo de cada jogo fica em raw_payloads (entity 'replay_fixture').
//
// Em cada instante, o jogo mostra a fração já "jogada" (0 a 1) do jogo real:
// - minutos em campo de cada jogador conforme o momento em que entrou e saiu;
// - estatísticas proporcionais ao tempo em campo. Cada lance "acontece" num momento fixo do jogo
//   (sorteio determinístico por jogador e estatística), então o 1 desarme de um zagueiro aparece em
//   algum ponto da partida, e não só no apito final (arredondar para baixo deixava a parcial em 0);
// - placar = gols dos jogadores (e gols contra) já "marcados", para bater com os scouts.
// Não é o lance a lance real, mas dá parciais que andam.

import type { Row, ScoringDb } from '../sportmonks/importer.ts';
import { mapMatchStatus } from '../sportmonks/transform.ts';
import type { SmFixture, SmLineup } from '../sportmonks/types.ts';

const STATE_NOT_STARTED = 1;
const STATE_LIVE = 2;
const MINUTES_TYPE_ID = 119;
const GOALS_TYPE_ID = 52;
const OWN_GOALS_TYPE_ID = 324;
const MATCH_MINUTES = 90;

/** Número em [0, 1) fixo para cada (jogador, estatística): o momento do lance dentro do tempo em campo. */
export function replayOffset(playerId: number, typeId: number): number {
  let h = (Math.imul(playerId | 0, 0x9e3779b1) ^ Math.imul(typeId | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** Quantos dos `total` lances já aconteceram com `share` (0 a 1) do tempo em campo. */
export function replayCount(total: number, share: number, offset: number): number {
  if (share >= 1) return total;
  return Math.min(total, Math.floor(total * share + offset));
}

/** Fixture como estaria após a fração `progress` (0 a 1) do jogo. 1 ou mais = o payload final intacto. */
export function replayFrame(fixture: SmFixture, progress: number): SmFixture {
  const final = mapMatchStatus(fixture.state_id);
  if (progress >= 1 || final === 'postponed' || final === 'cancelled') return fixture;
  const p = Math.max(0, progress);
  const clock = p * MATCH_MINUTES;
  const notStarted = p === 0;

  const lineups = (fixture.lineups ?? []).map((lineup) => {
    const details = lineup.details ?? [];
    const minutes = Number(details.find((d) => d.type_id === MINUTES_TYPE_ID)?.data?.value ?? 0);
    if (notStarted || minutes <= 0) return { ...lineup, details: [] };
    const started = lineup.type_id === 11;
    // Titular joga de 0 a `minutes`; reserva entra em 90 − `minutes`.
    const onField = started ? Math.min(minutes, clock) : Math.max(0, clock - (MATCH_MINUTES - minutes));
    if (onField <= 0) return { ...lineup, details: [] };
    const share = onField / minutes;
    return {
      ...lineup,
      details: details.map((d) => {
        const value = d.data?.value;
        if (d.type_id === MINUTES_TYPE_ID) return { ...d, data: { ...d.data, value: Math.max(1, Math.floor(onField)) } };
        return typeof value === 'number'
          ? { ...d, data: { ...d.data, value: replayCount(value, share, replayOffset(lineup.player_id, d.type_id)) } }
          : d;
      }),
    };
  });

  // Placar: gols dos jogadores do time + gols contra do adversário, se os números do jogo final batem
  // com o placar; senão, proporcional ao tempo.
  const goalsOf = (ls: readonly SmLineup[], teamId: number, own: boolean) =>
    ls.reduce((sum, l) => {
      const mine = l.team_id === teamId;
      if (own ? !mine : mine) return sum;
      return sum + Number(l.details?.find((d) => d.type_id === (own ? GOALS_TYPE_ID : OWN_GOALS_TYPE_ID))?.data?.value ?? 0);
    }, 0);
  const teamGoals = (ls: readonly SmLineup[], teamId: number) => goalsOf(ls, teamId, true) + goalsOf(ls, teamId, false);
  const original = fixture.lineups ?? [];
  const scores = (fixture.scores ?? []).map((s) => {
    if (s.description !== 'CURRENT') return s;
    const finalGoals = s.score?.goals ?? 0;
    const consistent = original.length > 0 && teamGoals(original, s.participant_id) === finalGoals;
    const goals = consistent ? teamGoals(lineups, s.participant_id) : Math.floor(finalGoals * p);
    return { ...s, score: { ...s.score, goals } };
  });

  return {
    ...fixture,
    state_id: notStarted ? STATE_NOT_STARTED : STATE_LIVE,
    state: { developer_name: notStarted ? 'NS' : 'INPLAY_1ST_HALF' },
    scores,
    lineups,
  } as SmFixture;
}

export const REPLAY_ENTITY = 'replay_fixture';

/** Payload completo gravado para o replay. */
export async function storedFixture(db: ScoringDb, fixtureId: number): Promise<SmFixture> {
  const rows: Row[] = await db.selectEq('raw_payloads', 'external_id', fixtureId, 'id,entity,payload', 'id');
  const row = rows.filter((r) => r.entity === REPLAY_ENTITY).at(-1);
  if (!row) throw new Error(`Jogo ${fixtureId} sem payload de replay`);
  const payload = row.payload as { data?: SmFixture } & SmFixture;
  return payload.data ?? payload;
}
