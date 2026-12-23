/**
 * A tiny in-memory stand-in for the Supabase client used by the screens' Server Components.
 * Tables are arrays of fixture rows (joined columns such as `product` are already nested in the
 * fixture). Filters (eq, in, not-is-null, the friendship `or(and(...),and(...))` shape), order,
 * limit, maybeSingle and `{ count: "exact", head: true }` are applied for real, so a page only
 * "sees" the rows its query would select. Row-level security is emulated by the fixtures
 * themselves: put in a table only what RLS would let the signed-in user read.
 */
type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

export type QueryLog = { table: string; select?: string; filters: string[] };

export type FakeOptions = {
  user: { id: string; email?: string } | null;
  tables?: Record<string, Row[]>;
  rpc?: Record<string, (args: Record<string, unknown>) => unknown>;
};

/** Splits on commas that are not inside parentheses. */
function splitTop(expr: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of expr) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  return cur ? [...out, cur] : out;
}

/** `%term%` → case-insensitive regex, like Postgres ilike. */
const likeRegex = (pattern: string) => {
  const body = pattern.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&").replace(/%/g, ".*");
  return new RegExp("^" + body + "$", "i");
};

/** One `col.op.value` condition: eq, ilike or in.(a,b). */
function parseCond(cond: string): Filter {
  const [col, op, ...rest] = cond.split(".");
  const val = rest.join(".");
  if (op === "eq") return (row) => String(row[col]) === val;
  if (op === "ilike") return (row) => row[col] != null && likeRegex(val).test(String(row[col]));
  if (op === "in") {
    const vals = val.replace(/^\(|\)$/g, "").split(",");
    return (row) => vals.includes(String(row[col]));
  }
  throw new Error(`fake supabase: unsupported or() op ${op}`);
}

/** `and(a,b),and(c,d)` (the friendship shape) or a plain list `a,b,c`; any group matching passes. */
function parseOr(expr: string): Filter {
  const groups = splitTop(expr).map((part) => {
    const m = /^and\((.*)\)$/.exec(part);
    const conds = (m ? m[1].split(",") : [part]).map(parseCond);
    return (row: Row) => conds.every((c) => c(row));
  });
  return (row) => groups.some((g) => g(row));
}

class Query implements PromiseLike<{ data: unknown; count: number | null; error: null }> {
  private filters: Filter[] = [];
  private orders: { col: string; asc: boolean }[] = [];
  private max: number | null = null;
  private head = false;
  private wantCount = false;
  constructor(
    private rows: Row[],
    readonly log: QueryLog,
  ) {}
  select(cols?: string, opts?: { count?: string; head?: boolean }) {
    this.log.select = cols;
    this.head = Boolean(opts?.head);
    this.wantCount = Boolean(opts?.count);
    return this;
  }
  eq(col: string, val: unknown) {
    this.log.filters.push(`eq:${col}=${String(val)}`);
    this.filters.push((r) => r[col] === val);
    return this;
  }
  neq(col: string, val: unknown) {
    this.log.filters.push(`neq:${col}=${String(val)}`);
    this.filters.push((r) => r[col] !== val);
    return this;
  }
  in(col: string, vals: unknown[]) {
    this.log.filters.push(`in:${col}=${vals.join(",")}`);
    this.filters.push((r) => vals.includes(r[col]));
    return this;
  }
  ilike(col: string, pattern: string) {
    this.log.filters.push(`ilike:${col}=${pattern}`);
    const re = likeRegex(pattern);
    this.filters.push((r) => r[col] != null && re.test(String(r[col])));
    return this;
  }
  not(col: string, op: string, val: unknown) {
    if (op !== "is" || val !== null) throw new Error("fake supabase: only not(col, 'is', null) is supported");
    this.log.filters.push(`not-null:${col}`);
    this.filters.push((r) => r[col] !== null && r[col] !== undefined);
    return this;
  }
  or(expr: string) {
    this.log.filters.push(`or:${expr}`);
    this.filters.push(parseOr(expr));
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  private run() {
    let out = this.rows.filter((r) => this.filters.every((f) => f(r)));
    // Stable multi-key sort: apply keys from last to first.
    for (const { col, asc } of [...this.orders].reverse()) {
      out = [...out].sort((a, b) => {
        const x = String(a[col] ?? "");
        const y = String(b[col] ?? "");
        return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
      });
    }
    if (this.max !== null) out = out.slice(0, this.max);
    return out;
  }
  maybeSingle<T = Row>() {
    const out = this.run();
    return Promise.resolve({ data: (out[0] ?? null) as T | null, error: null });
  }
  then<A = { data: unknown; count: number | null; error: null }, B = never>(
    ok?: ((v: { data: unknown; count: number | null; error: null }) => A | PromiseLike<A>) | null,
    fail?: ((e: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    const out = this.run();
    const value = { data: this.head ? null : out, count: this.wantCount ? out.length : null, error: null as null };
    return Promise.resolve(value).then(ok, fail);
  }
}

export function fakeSupabase(opts: FakeOptions) {
  const queries: QueryLog[] = [];
  const signed: string[][] = [];
  const client = {
    queries,
    signed,
    auth: { getUser: async () => ({ data: { user: opts.user }, error: null }) },
    from(table: string) {
      const log: QueryLog = { table, filters: [] };
      queries.push(log);
      return new Query(opts.tables?.[table] ?? [], log);
    },
    // Awaitable directly (`await supabase.rpc(...)`) or through maybeSingle().
    rpc(name: string, args: Record<string, unknown> = {}) {
      const data = opts.rpc?.[name]?.(args) ?? null;
      const result = Promise.resolve({ data, error: null });
      return Object.assign(result, { maybeSingle: () => result });
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          signed.push(paths);
          return { data: paths.map((path) => ({ path, signedUrl: `https://signed.test/${path}` })), error: null };
        },
      }),
    },
  };
  return client;
}

export type FakeClient = ReturnType<typeof fakeSupabase>;
