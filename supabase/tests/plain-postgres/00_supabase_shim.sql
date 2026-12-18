-- Imita o mínimo do Supabase (papéis, auth.users, auth.uid()) para rodar as migrações
-- num Postgres comum, sem Docker. Só para testes locais/CI; nunca aplicar em produção.


create schema extensions; create schema auth;
create table auth.users (id uuid primary key, raw_user_meta_data jsonb default '{}', email text, created_at timestamptz not null default now(), last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;
-- Os privilégios padrão das roles da API vêm da migração 20261210185900_default_privileges.sql.
