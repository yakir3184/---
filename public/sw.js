// שומר את מסכי האפליקציה בטלפון כדי שייפתחו מהר גם בקליטה חלשה.
// הנתונים עצמם (דיווחים, תמונות) תמיד הולכים לשרת. עבודה מלאה בלי קליטה – בשלב 2.
const CACHE = 'worklog-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // קבצי האפליקציה עם שם קבוע לגרסה – מהזיכרון קודם
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    })));
    return;
  }

  // דפים – מהרשת קודם, ואם אין קליטה – מהזיכרון
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(url.pathname, copy));
      return res;
    }).catch(() => caches.match(url.pathname).then((hit) => hit || caches.match('/'))));
  }
});
