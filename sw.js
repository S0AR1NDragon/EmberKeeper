// ============================================================
// EmberKeeper · service worker
// Приложение должно открываться в подвале без интернета.
//  · shell (html/css/js/svg/шрифты) — cache-first после установки
//  · картинки карт — stale-while-revalidate
//  · data/library.json — 19 МБ: грузим по сети, кладём в отдельный кэш
// ============================================================

const VERSION = 'emberkeeper-v1.11.19';
const SHELL = `${VERSION}-shell`;
const MEDIA = `${VERSION}-media`;
const DATA = `${VERSION}-data`;

const SHELL_FILES = [
  './',
  './index.html',
  './player.html',
  './app.html',
  './manifest.json',
  './manifest-player.json',
  './css/player-app.css',
  './js/player-app.js',
  './css/app.css',
  './css/views.css',
  './js/main.js',
  './js/core/util.js',
  './js/core/clocks.js',
  './js/core/library-clean.js',
  './js/core/license.js',
  './js/core/revocation.js',
  './js/core/license-config.js',
  './js/vendor/license-crypto.js',
  './js/core/db.js',
  './js/core/ui.js',
  './js/core/store.js',
  './js/core/router.js',
  './js/core/fx.js',
  './js/core/updater.js',
  './js/core/dim.js',
  './js/features/updater-ui.js',
  './js/features/home.js',
  './js/features/map.js',
  './js/features/initiative.js',
  './js/features/table.js',
  './js/features/heroes.js',
  './js/features/npcs.js',
  './js/features/relations.js',
  './js/features/library.js',
  './js/features/homebrew.js',
  './js/features/glossary.js',
  './js/features/generator.js',
  './js/features/scenes.js',
  './js/features/sessions.js',
  './js/features/dice.js',
  './js/features/tokens.js',
  './js/features/live.js',
  './js/features/settings.js',
  './js/features/demo.js',
  './js/features/player.js',
  './assets/img/logo.svg',
  './assets/img/ui-art/book.png',
  './assets/img/ui-art/chest.png',
  './assets/img/ui-art/clash.png',
  './assets/img/ui-art/clock.png',
  './assets/img/ui-art/dice.png',
  './assets/img/ui-art/gen-city.png',
  './assets/img/ui-art/gen-dungeon.png',
  './assets/img/ui-art/gen-tavern.png',
  './assets/img/ui-art/home.png',
  './assets/img/ui-art/image.png',
  './assets/img/ui-art/link.png',
  './assets/img/ui-art/map.png',
  './assets/img/ui-art/screen.png',
  './assets/img/ui-art/scroll.png',
  './assets/img/ui-art/settings.png',
  './assets/img/ui-art/shield.png',
  './assets/img/ui-art/skull.png',
  './assets/img/ui-art/sparkles.png',
  './assets/img/ui-art/star.png',
  './assets/img/ui-art/user.png',
  './assets/img/ui-art/users.png',
  './assets/img/appearance-arcane.jpg',
  './assets/img/appearance-forest.jpg',
  './assets/img/appearance-manuscript.jpg',
  './assets/img/logo-180.png',
  './assets/img/logo-192.png',
  './assets/img/logo-512.png',
  './assets/img/logo-maskable.png',
  './assets/fonts/Quicksand-Regular.ttf',
  './assets/fonts/Quicksand-Bold.ttf',
  './assets/fonts/Nunito-Regular.ttf',
  './assets/fonts/Nunito-Bold.ttf',
  './assets/fonts/PlayfairDisplay.ttf',
  // фоны подземелий нужны офлайн — они и есть карты
  ...['basement-1', 'basement-2', 'cave-1', 'cave-2', 'dungeon-1', 'dungeon-2',
      'field-1', 'field-2', 'forest-1', 'forest-2', 'house-1', 'house-2']
    .map((n) => `./assets/battlemaps/${n}.jpg`),
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    let failed = 0;
    // не падаем, если чего-то нет
    await Promise.all(SHELL_FILES.map(async (f) => {
      try {
        const res = await fetch(f, { cache: 'reload' });
        if (res.ok) await cache.put(f, res);
        else failed++;
      } catch { failed++; }
    }));
    // оболочка неполная — помечаем: в fetch офлайн-фолбэк на index.html
    // всё равно отработает, а при первом же онлайне кэш доберётся
    if (failed) console.warn(`EmberKeeper SW: ${failed} файлов не скачались — оболочка неполная`);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // Переносим ранее загруженную библиотеку, чтобы обновление оболочки не
    // лишило пользователя офлайн-доступа, если сеть временно недоступна.
    const target = await caches.open(DATA);
    for (const key of keys.filter(k => k !== DATA && /^emberkeeper-.*-data$/.test(k)).reverse()) {
      const old = await caches.open(key);
      for (const req of await old.keys()) if (!await target.match(req)) {
        const response = await old.match(req);
        if (response) await target.put(req, response);
      }
    }
    await Promise.all(keys.filter(k => k.startsWith('emberkeeper-') && !k.startsWith(VERSION)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'skip-waiting') self.skipWaiting();
  if (e.data === 'clear-data') {
    e.waitUntil(caches.delete(DATA).then(() => caches.delete(MEDIA)));
  }
});

function isRange(req) { return req.headers.has('range'); }

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;
  // Audio/video ranges не кэшируем
  if (isRange(req)) return;

  // большая библиотека — сеть, затем кэш; офлайн — из кэша
  if (url.pathname.endsWith('/data/library.json') || url.pathname.endsWith('/data/library.manifest.json')) {
    event.respondWith((async () => {
      const cache = await caches.open(DATA);
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok) { await cache.put(req, res.clone()); return res; }
        const hit = await cache.match(req, { ignoreSearch: true });
        return hit || res;
      } catch {
        const hit = await cache.match(req, { ignoreSearch: true });
        if (hit) return hit;
        return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json' } });
      }
    })());
    return;
  }

  // картинки/фоны — показываем из кэша, обновляем в фоне
  if (/\.(png|jpg|jpeg|webp|gif|svg|woff2?|ttf|otf)$/i.test(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(MEDIA);
      const hit = await cache.match(req, { ignoreSearch: false });
      const net = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      return hit || (await net) || new Response('', { status: 504 });
    })());
    return;
  }

  // document/навигация: свежий HTML при сети, кэш — только офлайн,
  // иначе после обновления приложения открывается старая разметка
  if (req.mode === 'navigate' || /\.html$/.test(url.pathname) || url.pathname.endsWith('/')) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const isPlayer = url.pathname.endsWith('/player.html');
      const isApp = url.pathname.endsWith('/app.html') || url.pathname.endsWith('/app') || url.pathname.endsWith('/play');
      const key = isPlayer ? './player.html' : isApp ? './app.html' : './index.html';
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(key, res.clone());
        return res;
      } catch {
        const hit = await cache.match(key);
        if (hit) return hit;
        return new Response('<!doctype html><meta charset="utf-8"><body style="background:#0b0806;color:#e9c894;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><div style="font-size:40px">🔥</div><h1>EmberKeeper</h1><p>Нет сети, а оболочка ещё не сохранена.<br>Подключитесь один раз — дальше всё работает офлайн.</p></div></body>', { headers: { 'content-type': 'text/html; charset=utf-8' }, status: 200 });
      }
    })());
    return;
  }

  // скрипты и стили: из кэша мгновенно, но с проверкой сети —
  // иначе после обновления остаётся старый CSS и «фикс не сработал»
  if (/\.(?:js|css|json)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const hit = await cache.match(req, { ignoreSearch: true });
      const net = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      return (await net) || hit || new Response('', { status: 504 });
    })());
  }
});
