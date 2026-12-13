# Dados da Sportmonks: dump da temporada 2026 e importador

## Onde estão os dados brutos

O payload bruto do Brasileirão Série A 2026 inteiro (liga 648, temporada 26763, 380 jogos) foi
baixado durante o teste de 14 dias da Sportmonks (plano Starter, que expira em 24/12/2026) e está
**fora do git**, no PC do Gabriel:

```
C:\Fantasy\data\sportmonks\648_26763\
```

São cerca de 200 MB de JSON. Não commitar: é dado licenciado da Sportmonks. Para levar a outra
máquina, copie a pasta inteira e aponte `SPORTMONKS_DUMP_DIR` para ela.

Para baixar de novo ou completar (pula os jogos já salvos e encerrados):

```powershell
$env:SPORTMONKS_API_TOKEN = "<chave>"   # só na sessão, nunca em arquivo
python tools/sportmonks_dump.py --out C:\Fantasy\data\sportmonks
```

## Formato

Todo arquivo é a resposta da API **exatamente como veio** (`{ "data": ..., "subscription": ..., "rate_limit": ... }`),
salvo em UTF-8, exceto as listas paginadas, que foram juntadas num array.

| Caminho | Endpoint | Conteúdo |
|---|---|---|
| `manifest.json` | — | quando rodou, quantos jogos, includes usados |
| `meta/types.json` | `/core/types` | array: catálogo de `type_id` (estatísticas, eventos, posições). Use para traduzir `type_id` |
| `meta/states.json` | `/football/states` | array: `state_id` dos jogos (5 = FT) |
| `meta/league.json` | `/football/leagues/648` | liga |
| `meta/season.json` | `/football/seasons/26763?include=stages;rounds` | temporada com as 38 rodadas (`rounds[].name` = número) |
| `meta/schedule.json` | `/football/schedules/seasons/26763` | calendário em árvore estágio → rodada → jogos |
| `meta/standings.json` | `/football/standings/seasons/26763?include=participant;details` | classificação final |
| `teams/teams.json` | `/football/teams/seasons/26763?include=venue;coaches.coach` | array dos 20 clubes (`short_code` = sigla) e técnicos |
| `squads/<team_id>.json` | `/football/squads/seasons/26763/teams/<id>?include=player.position;player.detailedPosition;player.nationality;position;details` | elenco da temporada; `details` = totais do jogador na temporada |
| `fixtures_index.json` | `/football/fixtures?filters=fixtureSeasons:26763` | array dos 380 jogos (sem includes) |
| `fixtures/<fixture_id>.json` | `/football/fixtures/<id>?include=...` (abaixo) | **o jogo completo, com estatísticas por jogador** |
| `fixtures_extra/<fixture_id>.json` | `/football/fixtures/<id>?include=comments;timeline;trends;ballCoordinates;tvStations` | narração, linha do tempo e tendências por minuto |

Includes de `fixtures/<id>.json`:
`participants;scores;state;venue;round;stage;periods;events;statistics;formations;lineups.details;lineups.player;lineups.position;lineups.detailedposition;lineups.type;coaches;referees;sidelined;metadata;weatherreport`.

O plano Starter recusa `xGFixture`, `pressure`, `predictions`, `odds` e `expectedLineups`.

### Um jogo (`fixtures/<id>.json` → `data`)

- `participants[]`: os 2 clubes; `meta.location` = `home`/`away`.
- `scores[]`: placar por período; o final é `description = "CURRENT"`, `score.goals` por `participant_id`.
- `periods[]`: tempos de jogo, com `started`/`ended` (unix) e `minutes`.
- `events[]`: gols, cartões, substituições (`type_id`, `minute`, `player_id`, `related_player_id`).
- `lineups[]`: uma linha por jogador relacionado. `type_id` 11 = titular, 12 = banco.
  `player` traz o cadastro (`position_id`, `detailed_position_id`).
- `lineups[].details[]`: **estatísticas do jogador no jogo**: `{ "type_id": 119, "data": { "value": 71 } }`.
  Estatística zero **é omitida** (não vem com valor 0). Quem ficou no banco sem entrar não tem `details`.
- `statistics[]`: estatísticas do time (`participant_id`, `type_id`, `data.value`).
- `coaches[]`: técnicos do jogo.

`type_id` que alimentam os scouts: ver `supabase/functions/_shared/sportmonks/mapping.ts`
(ex.: 52 gols, 79 assistências, 119 minutos, 64 trave, 57 defesas, 51 impedimentos).

### Posições

`position_id`: 24 goleiro, 25 defensor, 26 meio-campo, 27 atacante.
`detailed_position_id` separa lateral de zagueiro: 148 zagueiro, 154 lateral-direito, 155 lateral-esquerdo
(lista completa em `meta/types.json`, `model_type = "position"`).

## Ler o dump no código

```ts
import { readFixtures, readSeasonBundle } from './scripts/sportmonks/dump-reader.ts';

const fixtures = readFixtures();        // 380 jogos completos, em ordem de data
const bundle = readSeasonBundle();      // temporada + clubes + elencos + jogos (formato do importador)
```

O diretório padrão é `C:\Fantasy\data\sportmonks\648_26763`; troque com `SPORTMONKS_DUMP_DIR`.

## Importador (calendário, clubes e jogadores)

Código compartilhado em `supabase/functions/_shared/sportmonks/`:

- `transform.ts`: payload → linhas (temporada, rodadas, clubes, jogadores, técnicos, jogos). Puro.
- `importer.ts`: `importSeason(db, bundle, opts)` grava com upsert nas chaves da Sportmonks.
- `client.ts`: busca o `SeasonBundle` na API.
- `supabase-db.ts`: implementação do banco sobre supabase-js; `memory-db.ts`, em memória para testes.

Regras:

- **Idempotente.** Reimportar o mesmo bundle não muda nada (teste em `importer.test.ts` e sobre o dump real em `scripts/sportmonks/dump.test.ts`).
- Posição: `detailed_position` separa LAT de ZAG (seção 4). Defensor sem detalhe fica com posição nula para o admin definir. Posição com `position_source = 'admin'` nunca é sobrescrita.
- Sigla do clube (`clubs.code`) vem do `short_code` da Sportmonks só no primeiro insert; depois um admin pode trocar (ex.: `CTH` → `COR`) sem o importador desfazer.
- Técnico = técnico principal ativo do clube (`coaches`, `position_id` 221), gravado em `players` com posição `TEC`.
- Quem jogou mas não está em nenhum elenco final entra como inativo (para as estatísticas acharem o jogador).
- `syncRosters` (só na temporada corrente): muda jogador de clube e inativa quem saiu do elenco e o técnico substituído.
- O importador não toca em `matches.stats_status`, `consolidated_at` nem no `status` das rodadas: isso é da rotina de pontuação.

Rodar:

- Edge Function: `POST /functions/v1/import-sportmonks` com `{ "job": "season", "season_id": 26763 }` e a service role no `Authorization`. Para a temporada corrente, `"sync_rosters": true`.
- Dump no banco local: `npm run import:dump -- --dry-run` (só confere, em memória) ou, com `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do `supabase start`, `npm run import:dump`.

Fica para o motor de pontuação: `match_player_stats` a partir de `lineups.details` (o dump já tem tudo).

## Escudos e fotos (13/12/2026)

- O importador grava `clubs.logo_url` (team `image_path`) e `players.photo_url` (player/coach `image_path`).
  O placeholder genérico da Sportmonks (`.../placeholder.png`) vira nulo. Uma resposta sem imagem não apaga a gravada.
- O app aponta direto para o CDN da Sportmonks. Sem imagem, ou com `app_settings.show_official_images = false`
  (Perfil › Administração, só admin), mostra a sigla + cor.
- Banco já montado (ambiente de testes): `npm run images:backfill -- --dir C:\Fantasy\data\sportmonks\648_26763`
  com `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` no ambiente (`--dry-run` só conta). Só atualiza as imagens.
