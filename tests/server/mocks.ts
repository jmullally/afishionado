/**
 * Shared state for the module mocks declared at the top of each server test file.
 * Test files call vi.mock(...) themselves (hoisted) and point the factories at this state.
 */
import { makeFakeSupabase, type FakeSupabase } from "./fakeSupabase";

export const state: {
  fake: FakeSupabase;
  revalidated: unknown[][];
  ssrOptions: { cookies: { getAll(): unknown; setAll(c: unknown[]): void } } | null;
  cookieSets: unknown[][];
  connectionCalls: number;
} = {
  fake: makeFakeSupabase(),
  revalidated: [],
  ssrOptions: null,
  cookieSets: [],
  connectionCalls: 0,
};

export function reset(user: { id: string } | null = { id: "user-1" }) {
  state.fake = makeFakeSupabase(user);
  state.revalidated = [];
  state.ssrOptions = null;
  state.cookieSets = [];
  state.connectionCalls = 0;
  return state.fake;
}

/** Runs a server action and returns the redirect URL it threw (or null if it returned normally). */
export async function redirectOf(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const m = /^NEXT_REDIRECT;(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
}
