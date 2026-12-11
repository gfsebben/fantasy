// Importador Sportmonks -> Postgres (roteiro item 2: calendário, clubes e jogadores).
//
// POST { "job": "season", "season_id": 26763, "sync_rosters": false }
//   Baixa temporada, rodadas, clubes, elencos, técnicos e calendário e grava com upsert.
//   sync_rosters = true só para a temporada corrente (move jogador de clube e inativa quem saiu).
//
// Regras (CLAUDE.md, seção 3):
// - Só o servidor fala com a Sportmonks. A chave vem do secret SPORTMONKS_API_TOKEN, nunca do app.
// - Idempotente: upsert pelas chaves da Sportmonks (ver _shared/sportmonks/importer.ts).
// - Payload bruto de cada resposta vai para raw_payloads (com sha256, sem duplicar).
//
// Chamada só com a service role (o pg_cron chama com ela). Usuário do app não chega aqui.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { isServiceRoleRequest } from '../_shared/auth/service-role.ts';

import { SportmonksClient, SportmonksError } from '../_shared/sportmonks/client.ts';
import { importSeason, storeRawPayloads } from '../_shared/sportmonks/importer.ts';
import { supabaseImportDb } from '../_shared/sportmonks/supabase-db.ts';

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function entityOf(path: string): { entity: string; external_id: number | null } {
  const m = path.match(/^\/football\/(seasons|teams\/seasons|squads\/seasons|fixtures)(?:\/(\d+))?(?:\/teams\/(\d+))?/);
  if (!m) return { entity: path, external_id: null };
  if (m[1] === 'squads/seasons') return { entity: 'squad', external_id: m[3] ? Number(m[3]) : null };
  if (m[1] === 'teams/seasons') return { entity: 'teams', external_id: m[2] ? Number(m[2]) : null };
  if (m[1] === 'seasons') return { entity: 'season', external_id: m[2] ? Number(m[2]) : null };
  return { entity: 'fixtures_list', external_id: null };
}

Deno.serve(async (request) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (!isServiceRoleRequest(request, serviceKey)) {
    return Response.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  const token = Deno.env.get('SPORTMONKS_API_TOKEN');
  if (!token) {
    return Response.json({ error: 'SPORTMONKS_API_TOKEN não configurado.' }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as { job?: string; season_id?: number; sync_rosters?: boolean };
  if (body.job !== 'season' || !Number.isInteger(body.season_id)) {
    return Response.json({ error: 'Informe { job: "season", season_id: <id da Sportmonks> }.' }, { status: 400 });
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  const db = supabaseImportDb(supabase);
  const api = new SportmonksClient(token);

  try {
    const bundle = await api.fetchSeasonBundle(body.season_id!);
    const summary = await importSeason(db, bundle, {
      today: new Date().toISOString().slice(0, 10),
      syncRosters: body.sync_rosters === true,
    });
    const raw = [];
    for (const r of api.responses) {
      const text = JSON.stringify(r.body);
      raw.push({ ...entityOf(r.path), payload: r.body, sha256: await sha256(text) });
    }
    await storeRawPayloads(db, raw);
    return Response.json({ job: body.job, ...summary, raw_payloads: raw.length });
  } catch (error) {
    const status = error instanceof SportmonksError ? 502 : 500;
    return Response.json({ error: String(error instanceof Error ? error.message : error) }, { status });
  }
});
