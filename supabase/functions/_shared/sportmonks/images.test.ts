import { describe, expect, it } from 'vitest';

import { importSeason } from './importer';
import { MemoryDb } from './memory-db';
import { clubFields, headCoaches, imageUrl, playerFromSquad, playersFromLineups } from './transform';
import type { SeasonBundle } from './types';

const LOGO = 'https://cdn.sportmonks.com/images/soccer/teams/0/1024.png';
const PHOTO = 'https://cdn.sportmonks.com/images/soccer/players/1/1.png';
const PLACEHOLDER = 'https://cdn.sportmonks.com/images/soccer/placeholder.png';

describe('imageUrl', () => {
  it('aceita a URL https do CDN', () => {
    expect(imageUrl(LOGO)).toBe(LOGO);
    expect(imageUrl(`  ${PHOTO} `)).toBe(PHOTO);
  });

  it('descarta placeholder, vazio, http e lixo', () => {
    expect(imageUrl(PLACEHOLDER)).toBeNull();
    expect(imageUrl('')).toBeNull();
    expect(imageUrl(null)).toBeNull();
    expect(imageUrl(undefined)).toBeNull();
    expect(imageUrl('http://cdn.sportmonks.com/x.png')).toBeNull();
    expect(imageUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('imagens no transform', () => {
  it('escudo do clube, foto do jogador e do técnico', () => {
    expect(clubFields({ id: 1024, name: 'Flamengo', image_path: LOGO }).logo_url).toBe(LOGO);
    expect(clubFields({ id: 1024, name: 'Flamengo' }).logo_url).toBeNull();
    expect(playerFromSquad({ player_id: 1, team_id: 1024, player: { id: 1, name: 'A', image_path: PHOTO } }).photo_url).toBe(PHOTO);
    expect(playerFromSquad({ player_id: 1, team_id: 1024, player: { id: 1, name: 'A', image_path: PLACEHOLDER } }).photo_url).toBeNull();
    const fromLineup = playersFromLineups([
      { id: 9, season_id: 1, round_id: 1, state_id: 5, lineups: [{ player_id: 3, team_id: 1024, player: { id: 3, image_path: PHOTO } }] },
    ]);
    expect(fromLineup[0]!.photo_url).toBe(PHOTO);
    const coaches = headCoaches(
      [{ id: 1024, name: 'Flamengo', coaches: [{ coach_id: 7, team_id: 1024, position_id: 221, active: true, coach: { id: 7, name: 'T', image_path: PHOTO } }] }],
      '2026-12-01',
    );
    expect(coaches[0]!.photo_url).toBe(PHOTO);
  });
});

function bundle(withImages: boolean): SeasonBundle {
  const img = (url: string) => (withImages ? url : null);
  return {
    season: { id: 26763, league_id: 648, name: '2026', rounds: [{ id: 1, name: '1' }] },
    teams: [
      {
        id: 1024,
        name: 'Flamengo',
        short_code: 'FLA',
        image_path: img(LOGO),
        coaches: [{ coach_id: 7, team_id: 1024, position_id: 221, active: true, coach: { id: 7, name: 'Técnico', image_path: img(PHOTO) } }],
      },
    ],
    squads: { '1024': [{ player_id: 1, team_id: 1024, position_id: 24, player: { id: 1, name: 'Goleiro', position_id: 24, image_path: img(PHOTO) } }] },
    fixtures: [],
  };
}

describe('importador grava escudo e foto', () => {
  const opts = { today: '2026-12-01', syncRosters: true };

  it('grava na primeira importação', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(true), opts);
    expect(db.rows('clubs')[0]!.logo_url).toBe(LOGO);
    const players = db.rows('players');
    expect(players.find((p) => p.sportmonks_player_id === 1)!.photo_url).toBe(PHOTO);
    expect(players.find((p) => p.sportmonks_coach_id === 7)!.photo_url).toBe(PHOTO);
  });

  it('resposta sem imagem não apaga a que já está gravada', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(true), opts);
    await importSeason(db, bundle(false), opts);
    expect(db.rows('clubs')[0]!.logo_url).toBe(LOGO);
    const players = db.rows('players');
    expect(players.find((p) => p.sportmonks_player_id === 1)!.photo_url).toBe(PHOTO);
    expect(players.find((p) => p.sportmonks_coach_id === 7)!.photo_url).toBe(PHOTO);
  });

  it('sem imagem nenhuma fica nulo (app usa sigla + cor)', async () => {
    const db = new MemoryDb();
    await importSeason(db, bundle(false), opts);
    expect(db.rows('clubs')[0]!.logo_url).toBeNull();
    expect(db.rows('players').every((p) => p.photo_url == null)).toBe(true);
  });
});
