// Service worker: makes the page open offline.
//   page (/):            network first, cached copy when offline
//   hashed /assets/*:    cache first (the name changes when the file does)
//   GET /api/v1/jobs:    network first, cached copy when offline
//   everything else:     straight to the network (saved jobs are never served stale)
const CACHE = "job-board-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const { precache } = await fetch("/assets-manifest.json").then((r) => r.json());
      await cache.addAll(["/", ...precache, "/assets/i18n/en.json", "/assets/i18n/hi.json"]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (req.mode === "navigate") return event.respondWith(networkFirst(new Request("/")));
  if (/^\/assets\/.+\.[0-9a-f]{10}\.\w+$/.test(url.pathname)) return event.respondWith(cacheFirst(req));
  if (url.pathname.startsWith("/assets/i18n/") || url.pathname === "/api/v1/jobs") return event.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await caches.match(req, { ignoreSearch: req.url.includes("/api/v1/jobs") });
    if (hit) return hit;
    throw err;
  }
}
