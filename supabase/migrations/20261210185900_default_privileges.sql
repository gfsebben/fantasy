-- Golaço FG · privilégios padrão das roles da API (anon, authenticated, service_role).
--
-- Projetos Supabase novos deixaram de dar acesso automático às tabelas do schema public para as roles
-- da API. As migrações seguintes partem do padrão antigo (tudo liberado, com RLS ligado) e depois
-- restringem o que não deve ser acessível (20261210190100_security.sql e as que revogam tabelas
-- internas). Esta migração, que roda antes de todas, devolve o padrão antigo para que todo projeto
-- (testes e produção) fique igual ao que os testes verificam.
--
-- Vale só para objetos criados depois dela pelo dono das migrações (postgres).

grant usage on schema public to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
