// Um Postgres na memória (PGlite) com o que as migrations do CRM pedem do Supabase, e todas elas
// aplicadas em ordem. Nada aqui fala com o banco publicado: não precisa de chave nem de internet.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATIONS = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));

// O mínimo do Supabase que as migrations usam: os três papéis, o auth.users, a identidade do login
// por e-mail e as funções da sessão
const SUPABASE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb not null default '{}', raw_user_meta_data jsonb not null default '{}');
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users, provider text not null, identity_data jsonb not null);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users, created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Como no Supabase: tudo o que nasce em public já sai liberado para os três papéis, e cada
-- migration revoga o que não for de todos
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

export async function montarBanco({ ate } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE);
  const arquivos = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of arquivos) {
    if (ate && f > ate) break;
    try {
      await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
    } catch (e) {
      throw new Error(`migration ${f}: ${e.message}`);
    }
  }
  return { db, aplicadas: arquivos.filter((f) => !ate || f <= ate) };
}
