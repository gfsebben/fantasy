// Escudos e fotos a partir de um SeasonBundle (dump em disco ou API), para preencher
// clubs.logo_url e players.photo_url num banco já montado, sem mexer em mais nada.

import { imageUrl } from '../../supabase/functions/_shared/sportmonks/transform.ts';
import type { SeasonBundle } from '../../supabase/functions/_shared/sportmonks/types.ts';

export interface ImageUpdates {
  clubs: Map<number, string>; // sportmonks_team_id -> logo_url
  players: Map<number, string>; // sportmonks_player_id -> photo_url
  coaches: Map<number, string>; // sportmonks_coach_id -> photo_url
}

/** Só as imagens que valem (https, sem placeholder). Elenco tem prioridade sobre súmula. */
export function imageUpdates(bundle: SeasonBundle): ImageUpdates {
  const clubs = new Map<number, string>();
  const players = new Map<number, string>();
  const coaches = new Map<number, string>();
  const put = (map: Map<number, string>, id: number | null | undefined, raw: string | null | undefined) => {
    const url = imageUrl(raw);
    if (id != null && url && !map.has(id)) map.set(id, url);
  };

  for (const team of bundle.teams) {
    put(clubs, team.id, team.image_path);
    for (const c of team.coaches ?? []) put(coaches, c.coach_id, c.coach?.image_path);
  }
  for (const entry of Object.values(bundle.squads).flat()) put(players, entry.player_id, entry.player?.image_path);
  // Súmulas: do jogo mais recente para o mais antigo.
  const fixtures = [...bundle.fixtures].sort((a, b) => (b.starting_at ?? '').localeCompare(a.starting_at ?? ''));
  for (const f of fixtures) {
    for (const p of f.participants ?? []) put(clubs, p.id, p.image_path);
    for (const lu of f.lineups ?? []) put(players, lu.player_id, lu.player?.image_path);
  }
  return { clubs, players, coaches };
}
