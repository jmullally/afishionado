// Boots an in-process Postgres (PGlite, WASM) with a minimal Supabase shim, then runs every
// migration in supabase/migrations/ in order plus supabase/seed.sql. Used by the DB- tests
// (SPEC database). One instance per test file; tests create their own users so they don't clash.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const root = join(__dirname, "..", "..", "supabase");

/**
 * The parts of Supabase the migrations rely on: the API roles, auth.users + auth.uid(), and the
 * storage schema (buckets, objects with RLS on, storage.foldername). Privileges mirror Supabase:
 * anon/authenticated/service_role get table privileges in public (RLS is what restricts them),
 * service_role bypasses RLS.
 */
const SHIM = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean default false,
  created_at timestamptz default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz default now()
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export const migrationFiles = () =>
  readdirSync(join(root, "migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();

/** Fresh database with the shim, all migrations and (unless `seed: false`) the seed applied. */
export async function bootDb(opts: { seed?: boolean; upTo?: string } = {}): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SHIM);
  for (const file of migrationFiles()) {
    if (opts.upTo && file > opts.upTo) break;
    await db.exec(readFileSync(join(root, "migrations", file), "utf8"));
  }
  if (opts.seed !== false && !opts.upTo) await db.exec(readFileSync(join(root, "seed.sql"), "utf8"));
  return db;
}

export const seedSql = () => readFileSync(join(root, "seed.sql"), "utf8");
export const migrationSql = (file: string) => readFileSync(join(root, "migrations", file), "utf8");

/** Creates an auth user as the superuser (fires the new-user trigger). Returns its id. */
export async function createUser(
  db: PGlite,
  opts: { email?: string; displayName?: string; id?: string } = {},
): Promise<string> {
  const id = opts.id ?? randomUUID();
  const email = opts.email ?? `${id.slice(0, 8)}@example.com`;
  const meta = opts.displayName === undefined ? {} : { display_name: opts.displayName };
  await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, email, meta]);
  return id;
}

/** Runs `fn` in a transaction as the `authenticated` role with auth.uid() = userId, so RLS applies. Commits on success. */
export async function asUser<T>(db: PGlite, userId: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    return fn(tx);
  });
}

/** Runs `fn` in a transaction as the `anon` role (signed out). */
export async function asAnon<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    return fn(tx);
  });
}

/** Shorthand: run one query as a user and return its rows. */
export async function q<T = Record<string, unknown>>(db: PGlite, userId: string, sql: string, params: unknown[] = []) {
  return asUser(db, userId, async (tx) => (await tx.query<T>(sql, params)).rows);
}

/** Inserts a product directly (as superuser, bypassing RLS). Returns its id. */
export async function addProduct(
  db: PGlite,
  fields: { name?: string; species?: string; status?: string; createdBy?: string | null; barcode?: string | null } = {},
): Promise<string> {
  const brand = (await db.query<{ id: string }>("select id from public.brands order by name limit 1")).rows[0]?.id
    ?? (await db.query<{ id: string }>("insert into public.brands (name) values ('Test Brand') returning id")).rows[0].id;
  const { rows } = await db.query<{ id: string }>(
    `insert into public.products (brand_id, name, species, status, created_by, barcode)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [brand, fields.name ?? `Tin ${randomUUID().slice(0, 8)}`, fields.species ?? "sardines", fields.status ?? "approved", fields.createdBy ?? null, fields.barcode ?? null],
  );
  return rows[0].id;
}

/** Inserts a check-in directly (as superuser). Returns its id. */
export async function addCheckin(
  db: PGlite,
  userId: string,
  productId: string,
  fields: { visibility?: "private" | "friends"; photoPath?: string | null; thumbPath?: string | null; rating?: number } = {},
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.checkins (user_id, product_id, rating, visibility, photo_path, thumb_path)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [userId, productId, fields.rating ?? 4, fields.visibility ?? "private", fields.photoPath ?? null, fields.thumbPath ?? null],
  );
  return rows[0].id;
}

/** Makes two users accepted friends (as superuser). */
export async function befriend(db: PGlite, a: string, b: string) {
  await db.query(
    "insert into public.friendships (requester, addressee, status, accepted_at) values ($1, $2, 'accepted', now())",
    [a, b],
  );
}

export const uuid = randomUUID;
