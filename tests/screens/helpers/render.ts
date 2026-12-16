/**
 * Renders a page the way Next does on the server, async Server Components and all.
 *
 * Why prerender: React's client renderer (and RTL) cannot render async components, and the pages
 * put their data fetching in async children behind <Suspense>. `prerender` from react-dom/static
 * waits for every boundary to resolve, so the HTML it returns is the finished page. An error thrown
 * inside a boundary (e.g. our notFound()/redirect() stand-ins) does not reject; React reports it to
 * onError and emits the fallback. We collect those and rethrow the first, so tests can assert on
 * `rejects.toMatchObject({ digest: "NEXT_REDIRECT:/me" })`.
 *
 * The HTML is then placed into jsdom's body so @testing-library's `screen` queries work.
 */
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";

export async function toHtml(element: ReactNode): Promise<string> {
  const errors: unknown[] = [];
  const { prelude } = await prerender(element, { onError: (e) => void errors.push(e) });
  const html = await new Response(prelude).text();
  if (errors.length) throw errors[0];
  return html;
}

export async function renderServer(element: ReactNode): Promise<HTMLElement> {
  const html = await toHtml(element);
  document.body.innerHTML = html;
  return document.body;
}

/** Shorthand for the `params` / `searchParams` promises Next passes to pages. */
export const props = <P extends object = Record<string, string>, S extends object = Record<string, string>>(
  params: P = {} as P,
  searchParams: S = {} as S,
) => ({ params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) });

/** hrefs of every link in the rendered page. */
export const hrefs = () => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));

/** href of the link whose accessible text (or aria-label) matches. */
export function hrefOf(text: string | RegExp): string | null {
  const match = (s: string) => (typeof text === "string" ? s.trim() === text : text.test(s));
  const a = [...document.querySelectorAll("a")].find(
    (el) => match(el.textContent ?? "") || match(el.getAttribute("aria-label") ?? ""),
  );
  if (!a) throw new Error(`no link matching ${String(text)}`);
  return a.getAttribute("href");
}
