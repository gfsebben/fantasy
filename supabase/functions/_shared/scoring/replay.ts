// Modo replay (ambiente de testes): reproduz jogos já gravados como se fossem ao vivo, em ritmo
// acelerado, para testar parciais, consolidação, preços e ligas com rodadas "de verdade".
// O payload completo de cada jogo fica em raw_payloads (entity 'replay_fixture').
//
// Em cada instante, o jogo mostra a fração já "jogada" (0 a 1) do jogo real:
// - minutos em campo de cada jogador conforme o momento em que entrou e saiu;
// - estatísticas proporcionais ao tempo em campo (arredondadas para baixo);
// - placar proporcional. Não é o lance a lance real, mas dá parciais que andam.

import type { Row, ScoringDb } from '../sportmonks/importer.ts';
import { mapMatchStatus } from '../sportmonks/transform.ts';
import type { SmFixture } from '../sportmonks/types.ts';

const STATE_NOT_STARTED = 1;
const STATE_LIVE = 2;
const MINUTES_TYPE_ID = 119;
const MATCH_MINUTES = 90;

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
        return typeof value === 'number' ? { ...d, data: { ...d.data, value: Math.floor(value * share) } } : d;
      }),
    };
  });

  const scores = (fixture.scores ?? []).map((s) =>
    s.description === 'CURRENT' ? { ...s, score: { ...s.score, goals: Math.floor((s.score?.goals ?? 0) * p) } } : s,
  );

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
