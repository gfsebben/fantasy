-- Verificações da consulta de jogadores (migração 20261214100000): soma de scouts e média, só finais.
\set ON_ERROR_STOP 1

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FALHOU: %', label; end if;
  raise notice 'ok: %', label;
end $$;

insert into public.clubs (name, short_name, code) values ('Clube A', 'A', 'AAA'), ('Clube B', 'B', 'BBB');
insert into public.players (club_id, name, display_name, position, position_source, sportmonks_player_id)
values (1, 'Atacante A', 'Atacante', 'ATA', 'admin', 1), (2, 'Zagueiro B', 'Zagueiro', 'ZAG', 'admin', 2);
insert into public.rounds (season_id, number, status) values (1, 1, 'consolidated'), (1, 2, 'consolidated'), (1, 3, 'market_closed');
insert into public.matches (season_id, round_id, home_club_id, away_club_id) values (1, 1, 1, 2), (1, 2, 2, 1), (1, 3, 1, 2);

insert into public.match_player_stats (match_id, player_id, club_id, minutes_played, scouts, status) values
  (1, 1, 1, 90, '{"G": 1, "FT": 1}', 'final'),
  (2, 1, 1, 80, '{"G": 2, "DS": 1}', 'final'),
  (3, 1, 1, 30, '{"G": 5}', 'partial'),          -- rodada ao vivo: não entra
  (1, 2, 2, 0, '{}', 'final');                     -- não entrou em campo
insert into public.player_round_scores (player_id, round_id, match_id, points, played, status) values
  (1, 1, 1, 11, true, 'final'),
  (1, 2, 2, 17.2, true, 'final'),
  (1, 3, 3, 40, true, 'partial'),
  (2, 1, 1, 0, false, 'final');

begin;
set local role authenticated;
select pg_temp.check((select games = 2 and points = 28.2 and average = 14.10 and last_points = 17.2 and last_round_number = 2
                      from public.player_season_stats(1) where player_id = 1), 'jogos, pontos, média e última só com finais');
select pg_temp.check((select scouts = '{"G": 3, "FT": 1, "DS": 1}'::jsonb from public.player_season_stats(1) where player_id = 1),
                     'soma dos scouts só com finais');
select pg_temp.check(not exists (select 1 from public.player_season_stats(1) where player_id = 2), 'quem não jogou fica de fora');
commit;
