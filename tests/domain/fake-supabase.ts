import type { SupabaseClient } from "@supabase/supabase-js";
import { vi } from "vitest";

export type Call = { table: string; ops: [string, unknown[]][] };

/**
 * A tiny chainable stand-in for the Supabase query builder. `respond(table, call)` decides
 * what `{ data }` each awaited query (or maybeSingle()) resolves to; every call is recorded.
 */
export function fakeSupabase(respond: (table: string, call: Call) => unknown) {
  const calls: Call[] = [];
  const from = vi.fn((table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const result = () => Promise.resolve({ data: respond(table, call), error: null });
    const builder: Record<string, unknown> = {};
    for (const op of ["select", "eq", "or", "in"]) {
      builder[op] = (...args: unknown[]) => {
        call.ops.push([op, args]);
        return builder;
      };
    }
    builder.maybeSingle = () => {
      call.ops.push(["maybeSingle", []]);
      return result();
    };
    builder.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => result().then(ok, bad);
    return builder;
  });
  const createSignedUrls = vi.fn();
  const storage = { from: vi.fn(() => ({ createSignedUrls })) };
  return { client: { from, storage } as unknown as SupabaseClient, calls, from, storage, createSignedUrls };
}
