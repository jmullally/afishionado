// afishionado service worker: keeps the offline page and the app's code on the phone so
// scanning and check-ins work without a connection. Pages always come from the network when
// it's there; with no connection, any page opens the saved /offline page instead.
//
// Registered as /sw.js?v=<deploy id>, so each deploy installs a fresh copy of the offline page.

const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const SHELL = `shell-${VERSION}`;
const ASSETS = `assets-${VERSION}`;
const OFFLINE_URL = "/offline";

// Hashed build files never change, so they're safe to keep and serve from the cache.
const isAsset = (url) =>
  url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/zxing/") || url.pathname.startsWith("/icons/");

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const res = await fetch(OFFLINE_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`Couldn't fetch ${OFFLINE_URL}`);
      const html = await res.clone().text();
      await cache.put(OFFLINE_URL, res);
      // Everything the offline page loads (scripts, styles, fonts), including chunk paths that only
      // appear escaped inside its inline data.
      const files = new Set(
        [...html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)].map((m) => m[0]).concat(["/zxing/zxing_reader.wasm", "/icons/icon-192.png"]),
      );
      const assets = await caches.open(ASSETS);
      await Promise.all([...files].map((f) => assets.add(f).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== ASSETS) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match(OFFLINE_URL, { ignoreSearch: true });
        if (!offline) return Response.error();
        // Send other pages to /offline so the app starts at the right address.
        return url.pathname === OFFLINE_URL ? offline : Response.redirect(OFFLINE_URL, 302);
      }),
    );
    return;
  }

  if (isAsset(url)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const res = await fetch(request);
        if (res.ok) (await caches.open(ASSETS)).put(request, res.clone());
        return res;
      })(),
    );
  }
});
