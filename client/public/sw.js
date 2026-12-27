const SHELL = "krikbuzz-shell-v1";
const DATA = "krikbuzz-score-v1";

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const response = await fetch("/");
    const html = await response.clone().text();
    await cache.put("/", response);
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
    await cache.addAll([...assets, "/manifest.webmanifest", "/app-icon.svg"]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const publicScore = /^\/api\/matches(?:\/[^/]+\/(?:balls|scorecard|innings-summary))?$/.test(url.pathname);
  if (publicScore) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        return await cache.match(request, { ignoreSearch: true }) || Response.error();
      }
    })());
  } else if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        return await fetch(request);
      } catch {
        return await cache.match(request) ||
          (request.mode === "navigate" ? await cache.match("/") : Response.error());
      }
    })());
  }
});
