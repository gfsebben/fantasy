// Cliente mínimo da Sportmonks v3 (fetch puro: roda no Deno e no Node).
// O token vai no header Authorization, nunca na URL, para não aparecer em log.

import type { SeasonBundle, SmFixture, SmSeason, SmSquadEntry, SmTeam } from './types.ts';

export const SPORTMONKS_BASE = 'https://api.sportmonks.com/v3';
export const BRASILEIRAO_LEAGUE_ID = 648;

/** Includes usados pelo importador do calendário (mesmos nomes do dump em disco). */
export const INCLUDES = {
  season: 'rounds',
  teams: 'coaches.coach',
  squad: 'player',
  fixturesList: 'participants;scores;periods',
  /** Jogo com scouts por jogador (pontuação). Mesmo formato do dump em disco. */
  fixtureStats: 'participants;scores;state;lineups.details;lineups.player;lineups.detailedposition',
} as const;

export class SportmonksError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface RawResponse {
  path: string;
  body: unknown;
}

export class SportmonksClient {
  /** Toda resposta bruta recebida, para gravar em raw_payloads. */
  readonly responses: RawResponse[] = [];

  constructor(
    private readonly token: string,
    private readonly fetchFn: Fetch = fetch as unknown as Fetch,
  ) {}

  async get<T = unknown>(path: string, params: Record<string, string | number> = {}): Promise<{ data: T; pagination?: { has_more?: boolean } }> {
    const url = new URL(SPORTMONKS_BASE + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetchFn(url.toString(), { headers: { Authorization: this.token, Accept: 'application/json' } });
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
        continue;
      }
      const body = (await res.json().catch(() => ({}))) as { data?: T; message?: string; pagination?: { has_more?: boolean } };
      if (!res.ok) throw new SportmonksError(res.status, `Sportmonks ${res.status} em ${path}: ${body.message ?? ''}`);
      // Recurso fora do plano volta 200 sem "data" (memória do projeto: sportmonks.md).
      if (!('data' in body)) throw new SportmonksError(403, `Sportmonks sem 'data' em ${path}: ${body.message ?? ''}`);
      this.responses.push({ path, body });
      return body as { data: T; pagination?: { has_more?: boolean } };
    }
  }

  async getAll<T>(path: string, params: Record<string, string | number> = {}): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; ; page++) {
      const body = await this.get<T[] | T>(path, { per_page: 50, ...params, page });
      const chunk = body.data;
      if (Array.isArray(chunk)) out.push(...chunk);
      else if (chunk) out.push(chunk);
      if (!body.pagination?.has_more) return out;
    }
  }

  /** Temporada inteira no formato do importador (sem estatísticas por jogador). */
  async fetchSeasonBundle(seasonId: number): Promise<SeasonBundle> {
    const season = (await this.get<SmSeason>(`/football/seasons/${seasonId}`, { include: INCLUDES.season })).data;
    const teams = await this.getAll<SmTeam>(`/football/teams/seasons/${seasonId}`, { include: INCLUDES.teams });
    const squads: Record<string, SmSquadEntry[]> = {};
    for (const team of teams) {
      squads[String(team.id)] = (
        await this.get<SmSquadEntry[]>(`/football/squads/seasons/${seasonId}/teams/${team.id}`, { include: INCLUDES.squad })
      ).data ?? [];
    }
    const fixtures = await this.getAll<SmFixture>('/football/fixtures', {
      filters: `fixtureSeasons:${seasonId}`,
      include: INCLUDES.fixturesList,
    });
    return { season, teams, squads, fixtures };
  }
}
