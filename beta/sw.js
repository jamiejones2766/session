const CACHE = "session-beta-v4";
const ASSETS = [
  "./", "./index.html", "./styles.css", "./manifest.json", "./icon-192.png", "./icon-512.png",
  "./js/main.js", "./js/store.js", "./js/util.js", "./js/plan.js", "./js/session.js", "./js/history.js",
  "./js/sync.js", "./js/timers.js", "./js/fx.js", "./js/charts.js", "./js/specs.js", "./js/insights.js", "./js/lifts.js", "./js/views.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("session-beta") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/* Network-first for the app shell, cache as the offline fallback: committed
   code reaches the phone whenever there is signal. GitHub data is never cached here. */
self.addEventListener("fetch", (e) => {
  const url = e.request.url;
  if (e.request.method !== "GET" || url.includes("raw.githubusercontent.com") || url.includes("api.github.com")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || Response.error()))
  );
});
