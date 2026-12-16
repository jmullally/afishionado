/**
 * Replacement for "next/navigation" (wired with
 * `vi.mock("next/navigation", () => import("./helpers/navigation-mock"))`).
 * notFound() and redirect() throw errors whose `digest` identifies them, like Next's own.
 */
import { vi } from "vitest";

export class NavError extends Error {
  constructor(readonly digest: string) {
    super(digest);
  }
}

export const notFound = (): never => {
  throw new NavError("NEXT_NOT_FOUND");
};

export const redirect = (url: string): never => {
  throw new NavError(`NEXT_REDIRECT:${url}`);
};

export const router = { replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
export const useRouter = () => router;
export const usePathname = () => "/";
export const useSearchParams = () => new URLSearchParams();
