// Pontuação: parciais ao vivo, consolidação, preços (CLAUDE.md, seções 3, 5 e 7).
//
// POST (só service role; o pg_cron chama com ela):
//   { "job": "live" }                                   a cada minuto durante os jogos (pg_cron)
//   { "job": "replay_tick" }                            ambiente de testes: avança os jogos reproduzidos
//   { "job": "consolidate", "round_id": 1 }             depois da janela de consolidação
//   { "job": "score", "round_id": 1 }                   repontua sem buscar nada na Sportmonks
//   { "job": "fixture", "fixture_id": 123, "final": false }   reprocessa um jogo
//   { "job": "initial_prices", "round_id": 1, "source_season_id": 2 }  preços da 1ª rodada
//   { "job": "availability", "round_id": 1 }            status dos jogadores (provável, reserva,
//                                                        machucado, suspenso), a cada 15 min com o mercado aberto
//
// A chave da Sportmonks vem do secret SPORTMONKS_API_TOKEN e nunca sai do servidor.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { isServiceRoleRequest } from '../_shared/auth/service-role.ts';

import { SportmonksClient, SportmonksError } from '../_shared/sportmonks/client.ts';
import { supabaseImportDb } from '../_shared/sportmonks/supabase-db.ts';
import { replaySource, runConsolidate, runFixture, runLive, runReplayTick, sportmonksSource } from '../_shared/scoring/jobs.ts';
import { seedInitialPrices } from '../_shared/scoring/prices.ts';
import { scoreRound } from '../_shared/scoring/round.ts';
import { replayPrematchSource, runAvailability, sportmonksPrematchSource } from '../_shared/availability/job.ts';

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function isReplayRound(db: ReturnType<typeof supabaseImportDb>, roundId: unknown): Promise<boolean> {
  if (!Number.isInteger(roundId)) return false;
  const round = (await db.selectIn('rounds', 'id', [roundId as number], 'season_id'))[0];
  if (!round) return false;
  const season = (await db.selectIn('seasons', 'id', [Number(round.season_id)], 'data_source'))[0];
  return season?.data_source === 'replay';
}

type Body = { job?: string; round_id?: number; fixture_id?: number; final?: boolean; source_season_id?: number };

Deno.serve(async (request) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (!isServiceRoleRequest(request, serviceKey)) {
    return Response.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as Body;
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const db = supabaseImportDb(supabase);

  // Temporada de replay (testes) não fala com a Sportmonks.
  const replay =
    body.job === 'replay_tick' ||
    ((body.job === 'consolidate' || body.job === 'availability') && (await isReplayRound(db, body.round_id)));
  const needsApi = !replay && (body.job === 'live' || body.job === 'consolidate' || body.job === 'fixture' || body.job === 'availability');
  const token = Deno.env.get('SPORTMONKS_API_TOKEN');
  if (needsApi && !token) return Response.json({ error: 'SPORTMONKS_API_TOKEN não configurado.' }, { status: 503 });
  const api = new SportmonksClient(token ?? '');
  const int = (v: unknown) => Number.isInteger(v);

  try {
    switch (body.job) {
      case 'live':
        return Response.json(await runLive(db, api, sha256));
      case 'replay_tick':
        return Response.json(await runReplayTick(db));
      case 'consolidate':
        if (!int(body.round_id)) break;
        return Response.json(await runConsolidate(db, replay ? replaySource(db) : sportmonksSource(api), sha256, body.round_id!));
      case 'score':
        if (!int(body.round_id)) break;
        return Response.json(await scoreRound(db, body.round_id!));
      case 'fixture':
        if (!int(body.fixture_id)) break;
        return Response.json(await runFixture(db, api, sha256, body.fixture_id!, body.final === true));
      case 'availability':
        if (!int(body.round_id)) break;
        return Response.json(
          await runAvailability(db, replay ? replayPrematchSource(db) : sportmonksPrematchSource(api), body.round_id!, {
            replay,
            sha256: replay ? undefined : sha256,
          }),
        );
      case 'initial_prices':
        if (!int(body.round_id) || !int(body.source_season_id)) break;
        return Response.json(await seedInitialPrices(db, { roundId: body.round_id!, sourceSeasonId: body.source_season_id! }));
    }
    return Response.json({ error: 'Job inválido. Veja o cabeçalho de score-round/index.ts.' }, { status: 400 });
  } catch (error) {
    const status = error instanceof SportmonksError ? 502 : 500;
    return Response.json({ error: String(error instanceof Error ? error.message : error) }, { status });
  }
});
