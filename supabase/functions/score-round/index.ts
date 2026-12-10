// Pontuação: parciais ao vivo, consolidação, preços (CLAUDE.md, seções 3, 5 e 7).
//
// POST (só service role; o pg_cron chama com ela):
//   { "job": "live" }                                   a cada 30–60 s durante os jogos
//   { "job": "consolidate", "round_id": 1 }             depois da janela de consolidação
//   { "job": "score", "round_id": 1 }                   repontua sem buscar nada na Sportmonks
//   { "job": "fixture", "fixture_id": 123, "final": false }   reprocessa um jogo
//   { "job": "initial_prices", "round_id": 1, "source_season_id": 2 }  preços da 1ª rodada
//
// A chave da Sportmonks vem do secret SPORTMONKS_API_TOKEN e nunca sai do servidor.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { SportmonksClient, SportmonksError } from '../_shared/sportmonks/client.ts';
import { supabaseImportDb } from '../_shared/sportmonks/supabase-db.ts';
import { runConsolidate, runFixture, runLive } from '../_shared/scoring/jobs.ts';
import { seedInitialPrices } from '../_shared/scoring/prices.ts';
import { scoreRound } from '../_shared/scoring/round.ts';

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

type Body = { job?: string; round_id?: number; fixture_id?: number; final?: boolean; source_season_id?: number };

Deno.serve(async (request) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (request.headers.get('Authorization') !== `Bearer ${serviceKey}`) {
    return Response.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as Body;
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const db = supabaseImportDb(supabase);

  const needsApi = body.job === 'live' || body.job === 'consolidate' || body.job === 'fixture';
  const token = Deno.env.get('SPORTMONKS_API_TOKEN');
  if (needsApi && !token) return Response.json({ error: 'SPORTMONKS_API_TOKEN não configurado.' }, { status: 503 });
  const api = new SportmonksClient(token ?? '');
  const int = (v: unknown) => Number.isInteger(v);

  try {
    switch (body.job) {
      case 'live':
        return Response.json(await runLive(db, api, sha256));
      case 'consolidate':
        if (!int(body.round_id)) break;
        return Response.json(await runConsolidate(db, api, sha256, body.round_id!));
      case 'score':
        if (!int(body.round_id)) break;
        return Response.json(await scoreRound(db, body.round_id!));
      case 'fixture':
        if (!int(body.fixture_id)) break;
        return Response.json(await runFixture(db, api, sha256, body.fixture_id!, body.final === true));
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
