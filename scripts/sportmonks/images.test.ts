import { describe, expect, it } from 'vitest';

import { imageUpdates } from './images';

describe('imageUpdates (preencher imagens a partir do dump)', () => {
  it('junta escudos, fotos de elenco, súmula e técnicos, sem placeholder', () => {
    const u = imageUpdates({
      season: { id: 1, league_id: 648, name: '2026' },
      teams: [
        {
          id: 10,
          name: 'A',
          image_path: 'https://cdn/x/10.png',
          coaches: [{ coach_id: 5, team_id: 10, position_id: 221, active: true, coach: { id: 5, image_path: 'https://cdn/c/5.png' } }],
        },
      ],
      squads: { '10': [{ player_id: 1, team_id: 10, player: { id: 1, image_path: 'https://cdn/p/1.png' } }] },
      fixtures: [
        {
          id: 100,
          season_id: 1,
          round_id: 1,
          state_id: 5,
          starting_at: '2026-01-01 20:00:00',
          participants: [{ id: 20, image_path: 'https://cdn/x/20.png' }],
          lineups: [
            { player_id: 1, team_id: 10, player: { id: 1, image_path: 'https://cdn/p/1-old.png' } },
            { player_id: 2, team_id: 20, player: { id: 2, image_path: 'https://cdn/images/soccer/placeholder.png' } },
            { player_id: 3, team_id: 20, player: { id: 3, image_path: 'https://cdn/p/3.png' } },
          ],
        },
      ],
    });
    expect([...u.clubs]).toEqual([
      [10, 'https://cdn/x/10.png'],
      [20, 'https://cdn/x/20.png'],
    ]);
    // Elenco ganha da súmula; placeholder fica de fora.
    expect(u.players.get(1)).toBe('https://cdn/p/1.png');
    expect(u.players.has(2)).toBe(false);
    expect(u.players.get(3)).toBe('https://cdn/p/3.png');
    expect(u.coaches.get(5)).toBe('https://cdn/c/5.png');
  });
});
