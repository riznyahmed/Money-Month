/* Money Month service worker. Build 806da66e3b
   - the app page: network first (so updates arrive), but never wait more than 1.5 seconds for a slow
     connection: the saved copy opens at once and the fresh copy is kept for the next open
   - icons and manifest: cache first
   - fonts: cached after first use
   - everything else (the online database, logins) is never touched or stored here */
const VER = 'money-month-806da66e3b';
const FONTS = 'money-month-fonts';
const NET_WAIT = 1500;   // milliseconds to wait for the network before showing the saved page
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon-64.png'];

self.addEventListener('install', e => {
  // ask the server for a fresh copy of every file (not the phone's older saved copy)
  e.waitUntil(caches.open(VER).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.indexOf('money-month-') === 0 && k !== VER && k !== FONTS).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(c => c.match(req).then(hit => {
      const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r }).catch(() => hit);
      return hit || net;
    })));
    return;
  }

  if (url.origin !== self.location.origin) return;   // database, logins, anything else: straight to the network

  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    const fromCache = () => caches.match('index.html').then(r => r || caches.match('./'));
    let done = false;
    const net = [];
    const answer = new Promise(resolve => {
      const finish = r => { if (!done && r) { done = true; resolve(r) } };
      // a slow connection must not hold up the opening: after NET_WAIT the saved page is shown instead
      const timer = setTimeout(() => { fromCache().then(finish).catch(() => {}) }, NET_WAIT);
      net.push(
        fetch(req, { cache: 'no-cache' })
          .then(r => {
            clearTimeout(timer);
            if (r && r.ok) {
              const copy = r.clone();
              finish(r);
              return caches.open(VER).then(c => c.put('index.html', copy));   // keep the fresh page for next time
            }
            // a server error must never replace a good saved page
            return fromCache().then(c => finish(c || r));
          })
          .catch(() => {
            clearTimeout(timer);
            return fromCache().then(c => { if (c) finish(c); else if (!done) { done = true; resolve(Response.error()) } });
          })
      );
    });
    e.respondWith(answer);
    e.waitUntil(Promise.all(net).catch(() => {}));   // keep the worker alive until the fresh page is saved
    return;
  }

  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r && r.ok) { const copy = r.clone(); caches.open(VER).then(c => c.put(req, copy)) }
    return r;
  })));
});
