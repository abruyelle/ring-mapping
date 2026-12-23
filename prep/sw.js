// App Preparation disponible hors ligne. Incrementer VERSION a chaque livraison.
// Le nom ne commence pas par 'ring-mapping-' : l'app Terrain efface ces caches-la a chaque mise a jour.
const VERSION = 'rm-prep-10'; // garder en phase avec APP_VERSION dans prep/prep.js
const FILES = [
  './', 'index.html', 'prep.css', 'wizard.css', 'prep.js', 'strings.js', 'strings-tabs.js', 'data.js', 'map.js', 'reports.js', 'charts.js', 'expert.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  '../styles.css', '../lib/xlsx.mini.min.js',
  '../js/config.js', '../js/draw.js', '../js/exchange.js', '../js/geometry.js', '../js/i18n.js', '../js/photos.js', '../js/project.js', '../js/qc.js',
  '../js/report.js', '../js/rfr.js', '../js/store.js', '../js/tunnel.js', '../js/wizard.js', '../js/view3d.js', '../lib/three.module.min.js',
];

self.addEventListener('install', (e) => {
  // cache 'reload' : GitHub Pages laisse le navigateur garder ses fichiers 10 min ; sans cela une nouvelle version
  // pourrait s'installer avec d'anciens modules.
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rm-prep-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Au bureau le reseau est la : on le prend d'abord, pour avoir toujours les modules partages a jour
// avec l'app Terrain ; le cache ne sert que hors ligne.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true, cacheName: VERSION })
      .then((hit) => hit || Response.error())),
  );
});
