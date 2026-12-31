// Fichier généré : garde l'appli disponible hors ligne et la met à jour à l'ouverture suivante
const V = "azulejo-d024730fb4", FILES = ["index.html","manifest.webmanifest","es.js","pt.js","en.js","verbs.js","es2.js","pt2.js","en2.js","es3.js","pt3.js","en3.js","engine.js","app.js","fonts/gabarito-latin-500-normal.woff2","fonts/gabarito-latin-700-normal.woff2","fonts/atkinson-hyperlegible-latin-400-normal.woff2","fonts/atkinson-hyperlegible-latin-700-normal.woff2","fonts/atkinson-hyperlegible-latin-400-italic.woff2","icon-180.png","icon-192.png","icon-512.png","icon-mask.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("azulejo-") && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request.mode === "navigate" ? "index.html" : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
