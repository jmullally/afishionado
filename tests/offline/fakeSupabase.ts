/**
 * A tiny stand-in for the Supabase browser client, enough for the offline code paths:
 * chainable table queries, storage uploads and the saved session.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Op = [method: string, args: unknown[]];
export type Query = { table: string; ops: Op[] };
export type Result = { data?: unknown; error?: unknown };

export type FakeOptions = {
  /** Answers a finished table query (select / insert / …). Default: no rows, no error. */
  query?: (q: Query) => Result | Promise<Result>;
  /** Answers a storage upload. Default: success. */
  upload?: (path: string, body: unknown, opts: unknown) => Result | Promise<Result>;
  /** User id of the saved session (getSession), or null for signed out. */
  sessionUserId?: string | null;
  /** Makes getSession throw (e.g. storage unavailable). */
  sessionThrows?: boolean;
  /** getUser result; defaults to the session user. */
  getUser?: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>;
};

export function fakeSupabase(opts: FakeOptions = {}) {
  const queries: Query[] = [];
  const uploads: { bucket: string; path: string; body: unknown; opts: unknown }[] = [];
  const removed: { bucket: string; paths: string[] }[] = [];

  const from = (table: string) => {
    const q: Query = { table, ops: [] };
    queries.push(q);
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "insert", "update", "delete", "eq", "neq", "order", "range", "maybeSingle", "single", "in"]) {
      builder[m] = (...args: unknown[]) => {
        q.ops.push([m, args]);
        return builder;
      };
    }
    builder.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve()
        .then(() => (opts.query ? opts.query(q) : { data: [], error: null }))
        .then((r) => ({ data: null, error: null, ...r }))
        .then(resolve, reject);
    return builder;
  };

  const storage = {
    from: (bucket: string) => ({
      upload: async (path: string, body: unknown, o: unknown) => {
        uploads.push({ bucket, path, body, opts: o });
        const r = opts.upload ? await opts.upload(path, body, o) : {};
        return { data: r.error ? null : { path }, error: r.error ?? null };
      },
      remove: async (paths: string[]) => {
        removed.push({ bucket, paths });
        return { data: [], error: null };
      },
    }),
  };

  const sessionUser = opts.sessionUserId === undefined ? "user-a" : opts.sessionUserId;
  const auth = {
    getSession: async () => {
      if (opts.sessionThrows) throw new Error("storage unavailable");
      return { data: { session: sessionUser ? { user: { id: sessionUser } } : null }, error: null };
    },
    getUser:
      opts.getUser ?? (async () => ({ data: { user: sessionUser ? { id: sessionUser } : null }, error: null })),
  };

  const client = { from, storage, auth } as unknown as SupabaseClient;
  return { client, queries, uploads, removed };
}

/** The value passed to the first call of `method` in a query, e.g. arg(q, "range") → [0, 999]. */
export function args(q: Query, method: string) {
  return q.ops.find(([m]) => m === method)?.[1];
}

export function allArgs(q: Query, method: string) {
  return q.ops.filter(([m]) => m === method).map(([, a]) => a);
}
