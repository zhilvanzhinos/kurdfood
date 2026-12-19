const cacheName = "kurdfood-0.9.11";
const assets = [
  "/",
  "/design/theme.css",
  "/design/font.woff2",
  "/design/calendar.js",
  "/design/ui.js",
  "/design/events.js",
  "/design/connect.js",
  "/design/live.js",
  "/design/app.webmanifest",
  "/design/saqqez-logo.png",
  "/design/kebab.webp",
  "/design/icon192.png",
  "/design/icon512.png",
  "/leaflet/leaflet.js",
  "/leaflet/leaflet.css",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(assets))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("kurdfood-") && name !== cacheName)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.search ||
    !assets.includes(url.pathname)
  )
    return;
  e.respondWith(
    fetch(e.request).catch(
      async () =>
        (await (await caches.open(cacheName)).match(e.request)) ||
        Response.error(),
    ),
  );
});
