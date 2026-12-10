// Importador Sportmonks -> Postgres (esqueleto).
// Roteiro item 2: calendário, clubes e jogadores. Ainda sem chave da Sportmonks (conta pendente),
// então as etapas abaixo só estão desenhadas.
//
// Regras (CLAUDE.md, seção 3):
// - Só o servidor fala com a Sportmonks. A chave vem do secret SPORTMONKS_API_TOKEN, nunca do app.
// - Idempotente: upsert por sportmonks_*_id e por (match_id, player_id). Reprocessar não duplica.
// - Guardar o payload bruto em raw_payloads (com sha256) para auditoria e reprocessamento.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SPORTMONKS_BASE = 'https://api.sportmonks.com/v3';
const BRASILEIRAO_LEAGUE_ID = 648;

type Job = 'clubs' | 'players' | 'fixtures' | 'live';

async function sportmonksGet(path: string, token: string, params: Record<string, string> = {}) {
  const url = new URL(`${SPORTMONKS_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  // Token no header, para não aparecer em URL nem em log.
  const response = await fetch(url, { headers: { Authorization: token, Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Sportmonks ${response.status} em ${path}`);
  }
  return response.json();
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (request) => {
  const token = Deno.env.get('SPORTMONKS_API_TOKEN');
  if (!token) {
    return Response.json({ error: 'SPORTMONKS_API_TOKEN não configurado.' }, { status: 503 });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { job } = (await request.json().catch(() => ({}))) as { job?: Job };

  switch (job) {
    case 'clubs':
      // TODO: GET /football/seasons/{id}?include=teams -> upsert em clubs (sportmonks_team_id).
      break;
    case 'players':
      // TODO: GET /football/squads/seasons/{season}/teams/{team} -> upsert em players,
      // posição via mapPosition() (../_shared/sportmonks/mapping.ts); técnicos via coaches.
      break;
    case 'fixtures':
      // TODO: GET /football/fixtures/between/... filtrado por liga BRASILEIRAO_LEAGUE_ID
      // -> upsert em rounds e matches.
      break;
    case 'live':
      // TODO (roteiro item 5): GET /football/livescores/inplay?include=lineups.details
      // a cada 30–60 s -> raw_payloads + upsert em match_player_stats (status 'partial').
      break;
    default:
      return Response.json({ error: 'Informe job: clubs, players, fixtures ou live.' }, { status: 400 });
  }

  // Mantém as referências usadas até as etapas serem implementadas.
  void supabase;
  void sportmonksGet;
  void sha256;
  void BRASILEIRAO_LEAGUE_ID;

  return Response.json({ job, status: 'not_implemented' }, { status: 501 });
});
