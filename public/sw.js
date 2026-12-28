const SHELL_CACHE = 'hnue-quiz-shell-v2';
const ASSETS_CACHE = 'hnue-quiz-assets-v2';
const ACTIVE_CACHES = new Set([SHELL_CACHE, ASSETS_CACHE]);

const SCOPE_PREFIX = (() => {
  try {
    const scopeUrl = (self.registration && self.registration.scope) || self.location.href;
    const pathname = new URL(scopeUrl).pathname;
    return pathname.endsWith('/') ? pathname : `${pathname}/`;
  } catch {
    return '/';
  }
})();
const ASSETS_PREFIX = `${SCOPE_PREFIX}assets/`;
const SHELL_PRECACHE_URLS = [
  SCOPE_PREFIX,
  `${SCOPE_PREFIX}index.html`,
  `${SCOPE_PREFIX}manifest.webmanifest`,
  `${SCOPE_PREFIX}pwa-192x192-v2.png`,
  `${SCOPE_PREFIX}pwa-512x512-v2.png`,
  `${SCOPE_PREFIX}pwa-maskable-192x192-v2.png`,
  `${SCOPE_PREFIX}pwa-maskable-512x512-v2.png`,
  `${SCOPE_PREFIX}apple-touch-icon-v2.png`,
  `${SCOPE_PREFIX}favicon-32x32-v2.png`,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_PRECACHE_URLS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('hnue-quiz-') && !ACTIVE_CACHES.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Strictly NetworkOnly for external origins (Supabase, Google Fonts, Gemini API, etc.)
  // and any path outside /hnue-quiz/ so sibling repos on iamjulies.github.io stay isolated.
  if (
    url.origin !== self.location.origin ||
    url.hostname.endsWith('supabase.co') ||
    !url.pathname.startsWith(SCOPE_PREFIX) ||
    url.pathname === `${SCOPE_PREFIX}sw.js` ||
    url.pathname.includes('/@vite/') ||
    url.pathname.includes('/@react-refresh') ||
    url.pathname.includes('/node_modules/')
  ) {
    return;
  }

  // NetworkFirst for navigations and HTML shell so new deploys take effect immediately
  const isNavigation =
    request.mode === 'navigate' ||
    url.pathname === SCOPE_PREFIX ||
    url.pathname === `${SCOPE_PREFIX}index.html`;

  if (isNavigation) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((cache) => cache.put(`${SCOPE_PREFIX}index.html`, copy));
          }
          return response;
        })
        .catch(async () => {
          return (
            (await caches.match(request)) ||
            (await caches.match(`${SCOPE_PREFIX}index.html`)) ||
            (await caches.match(SCOPE_PREFIX)) ||
            Response.error()
          );
        }),
    );
    return;
  }

  // CacheFirst for immutable hashed Vite build assets under /hnue-quiz/assets/
  if (url.pathname.startsWith(ASSETS_PREFIX)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(ASSETS_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
    return;
  }

  // NetworkFirst with cache fallback for manifest, icons, and other same-scope static files
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          void caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => (await caches.match(request)) || Response.error()),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    try {
      payload = { body: event.data.text() };
    } catch {
      payload = {};
    }
  }

  const title = payload.title || 'HNUE Quiz';
  const body = payload.body || 'Bạn có thông báo mới trên HNUE Quiz.';
  const url = payload.url || '/';
  const tag = payload.tag || 'hnue-quiz-push';
  const icon = payload.icon || `${SCOPE_PREFIX}pwa-192x192-v2.png`;
  const badge = payload.badge || `${SCOPE_PREFIX}favicon-32x32-v2.png`;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge,
      tag,
      renotify: Boolean(tag),
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || '/';
  let targetUrl;
  try {
    targetUrl = new URL(rawUrl, self.location.origin).href;
  } catch {
    targetUrl = self.location.origin + '/';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && 'focus' in client) {
            await client.focus();
            if ('navigate' in client) {
              await client.navigate(targetUrl);
            }
            return;
          }
        } catch {
          // ignore
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
