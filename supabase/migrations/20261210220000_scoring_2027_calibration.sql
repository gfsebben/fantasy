-- Golaço FG · calibração da tabela 2027 com a simulação da temporada 2026 (docs/simulacao-2026.md).
-- Aprovado pelo Gabriel em 10/12/2026:
-- - Interceptação (IN): 0,8 -> 0,6, para o lateral não virar o setor mais forte.
-- - Defesa (DE, só GOL): 1,0 -> 1,3, para o goleiro não ficar muito atrás dos outros setores.

update public.scoring_rules set points = 0.6
where code = 'IN' and season_id = (select id from public.seasons where year = 2027);

update public.scoring_rules set points = 1.3
where code = 'DE' and season_id = (select id from public.seasons where year = 2027);
