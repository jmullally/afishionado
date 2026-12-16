const BASE = "https://same-site.invalid";

/**
 * The `next` path to send someone to after signing in, or "/" when it isn't a path on this site.
 * Rejects "//host", "/\host" and paths with control characters, which browsers and the URL parser
 * turn into links to another site.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/";
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  return new URL(next, BASE).origin === BASE ? next : "/";
}
