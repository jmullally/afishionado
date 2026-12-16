/**
 * A tiny chainable stand-in for the Supabase client used by server code. Every query chain
 * (from/rpc) is recorded as a list of [method, args] steps; awaiting a chain resolves to whatever
 * `respond` returns for it (default `{ data: null, error: null }`). Storage calls are recorded too.
 */
export type Step = [method: string, args: unknown[]];
export type Chain = { kind: "from" | "rpc"; target: string; args: unknown[]; steps: Step[] };
export type Result = { data?: unknown; error?: { message: string; code?: string } | null };
export type StorageCall = { bucket: string; method: string; args: unknown[] };

const CHAIN_METHODS = [
  "select", "insert", "update", "delete", "eq", "neq", "ilike", "or", "order", "limit",
  "single", "maybeSingle",
] as const;

export function makeFakeSupabase(user: { id: string } | null = { id: "user-1" }) {
  const chains: Chain[] = [];
  const storageCalls: StorageCall[] = [];
  const authCalls: string[] = [];
  const fake = {
    chains,
    storageCalls,
    authCalls,
    respond: ((): Result | undefined => undefined) as (chain: Chain) => Result | undefined,
    storageRespond: ((): Result | undefined => undefined) as (call: StorageCall) => Result | undefined,
    user,
    authError: null as { message: string } | null,
    /** Steps of the n-th chain on a table/rpc, for compact assertions. */
    on(target: string) {
      return chains.filter((c) => c.target === target);
    },
    client: {} as Record<string, unknown>,
  };

  function chain(kind: Chain["kind"], target: string, args: unknown[]) {
    const rec: Chain = { kind, target, args, steps: [] };
    chains.push(rec);
    const builder: Record<string, unknown> = {};
    for (const m of CHAIN_METHODS) {
      builder[m] = (...a: unknown[]) => {
        rec.steps.push([m, a]);
        return builder;
      };
    }
    builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null, ...(fake.respond(rec) ?? {}) }).then(resolve, reject);
    return builder;
  }

  fake.client = {
    from: (table: string) => chain("from", table, []),
    rpc: (name: string, args?: unknown) => chain("rpc", name, args === undefined ? [] : [args]),
    storage: {
      from: (bucket: string) => {
        const op = (method: string) => async (...args: unknown[]) => {
          const call = { bucket, method, args };
          storageCalls.push(call);
          return { data: null, error: null, ...(fake.storageRespond(call) ?? {}) };
        };
        return { list: op("list"), remove: op("remove"), upload: op("upload") };
      },
    },
    auth: {
      getUser: async () => {
        authCalls.push("getUser");
        return { data: { user: fake.user }, error: null };
      },
      signOut: async () => {
        authCalls.push("signOut");
        return { error: null };
      },
      exchangeCodeForSession: async (code: string) => {
        authCalls.push(`exchangeCodeForSession:${code}`);
        return { error: fake.authError };
      },
      verifyOtp: async (params: unknown) => {
        authCalls.push(`verifyOtp:${JSON.stringify(params)}`);
        return { error: fake.authError };
      },
    },
  };
  return fake;
}

export type FakeSupabase = ReturnType<typeof makeFakeSupabase>;

/** Mirrors Next's redirect(): throws, so code after it never runs. */
export class RedirectError extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT;${url}`);
  }
}
