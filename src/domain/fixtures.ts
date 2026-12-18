import { formatDateTimeShortBR } from './format';

// Jogos da rodada vistos por clube: "o próximo jogo" de cada jogador no mercado e na escalação.

export type RoundMatch = {
  id: number;
  status: 'scheduled' | 'live' | 'finished' | 'postponed' | 'cancelled';
  kickoff_at: string | null;
  home_club_id: number;
  away_club_id: number;
  home_score: number | null;
  away_score: number | null;
  home: { code: string; short_name: string | null; logo_url?: string | null } | null;
  away: { code: string; short_name: string | null; logo_url?: string | null } | null;
};

export type ClubFixture = {
  match: RoundMatch;
  isHome: boolean;
  opponentCode: string;
};

/** Para cada clube, o jogo dele na rodada (o primeiro, se houver mais de um). */
export function fixturesByClub(matches: readonly RoundMatch[]): Map<number, ClubFixture> {
  const map = new Map<number, ClubFixture>();
  const sorted = [...matches].sort((a, b) => (a.kickoff_at ?? '9').localeCompare(b.kickoff_at ?? '9'));
  for (const m of sorted) {
    if (!map.has(m.home_club_id)) map.set(m.home_club_id, { match: m, isHome: true, opponentCode: m.away?.code ?? '—' });
    if (!map.has(m.away_club_id)) map.set(m.away_club_id, { match: m, isHome: false, opponentCode: m.home?.code ?? '—' });
  }
  return map;
}

/** "PAL x FLA · sáb 12/12 19h00" (mandante primeiro), ou o estado do jogo. */
export function fixtureLabel(f: ClubFixture | undefined): string {
  if (!f) return 'sem jogo na rodada';
  const m = f.match;
  const teams = `${m.home?.code ?? '—'} x ${m.away?.code ?? '—'}`;
  switch (m.status) {
    case 'postponed':
      return `${teams} · adiado`;
    case 'cancelled':
      return `${teams} · cancelado`;
    case 'live':
      return `${m.home?.code ?? '—'} ${m.home_score ?? 0} x ${m.away_score ?? 0} ${m.away?.code ?? '—'} · ao vivo`;
    case 'finished':
      return `${m.home?.code ?? '—'} ${m.home_score ?? 0} x ${m.away_score ?? 0} ${m.away?.code ?? '—'} · encerrado`;
    default:
      return m.kickoff_at ? `${teams} · ${formatDateTimeShortBR(m.kickoff_at)}` : `${teams} · a definir`;
  }
}

/** Curto, para o campinho: "x FLA" (casa) ou "@ FLA" (fora). */
export function opponentShort(f: ClubFixture | undefined): string {
  if (!f) return 'sem jogo';
  return `${f.isHome ? 'x' : '@'} ${f.opponentCode}`;
}
