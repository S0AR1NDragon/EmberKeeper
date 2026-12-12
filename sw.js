// ============================================================
// EmberKeeper · service worker
// Приложение должно открываться в подвале без интернета.
//  · shell (html/css/js/svg/шрифты) — cache-first после установки
//  · картинки карт — stale-while-revalidate
//  · data/library.json — 19 МБ: грузим по сети, кладём в отдельный кэш
// ============================================================

const VERSION = 'emberkeeper-v1.11.41-scene-ai-109';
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
  './js/core/token-art.js',
  './js/core/token-conditions.js',
  './js/core/map-objects.js',
  './js/core/object-loot.js',
  './js/core/token-groups.js',
  './js/core/music-links.js',
  './js/core/scene-cutout.js',
  './js/core/drawings.js',
  './js/core/scene-image.js',
  './js/core/image-edit.js',
  './js/features/image-ai-editor.js',
  './js/core/pptx-import.js',
  './js/core/gif-player.js',
  './assets/vendor/gifuct/gifuct.js',
  './assets/vendor/fflate/fflate.js',
  './js/core/composite-npc.js',
  './js/features/composite-editor.js',
  './js/core/spellbook.js',
  './js/core/dice-visual.js',
  './js/core/dice-data.js',
  './js/core/dice-styles.js',
  './js/core/dice-textures.js',
  './js/core/dice-glitter.js',
  './js/core/dice-webgl.js',
  './js/core/relations-hierarchy.js',
  './js/core/assistant.js',
  './js/core/assistant-state.js',
  './js/core/encounter-map.js',
  './js/core/map-actions.js',
  './assets/img/effects/arcane-burst.webp',
  './assets/img/effects/portal-ring.webp',
  './assets/img/effects/sigil-outer.webp',
  './assets/img/effects/sigil-inner.webp',
  './assets/img/effects/sigil-spark.webp',
  './assets/img/effects/blossom-vortex.webp',
  './assets/img/effects/fire-blast.webp',
  './assets/img/effects/fire-explosion-core.webp',
  './assets/img/effects/fire-explosion-front.webp',
  './assets/img/effects/frost-blast.webp',
  './assets/img/effects/death-blast.webp',
  './assets/img/effects/smoke-plume.webp',
  './assets/img/effects/petal-sprite.webp',
  './assets/img/effects/projectile.webp',
  './assets/img/effects/arcane-missile.webp',
  './assets/img/effects/weapon-sword.webp',
  './assets/img/effects/weapon-spear.webp',
  './assets/img/effects/weapon-hammer.webp',
  './assets/img/effects/weapon-arrow.webp',
  './assets/img/effects/bolt-fire.webp',
  './assets/img/effects/bolt-frost.webp',
  './assets/img/effects/bolt-storm.webp',
  './assets/img/effects/ice-shard.webp',
  './assets/img/effects/bolt-acid.webp',
  './assets/img/effects/bolt-poison.webp',
  './assets/img/effects/bolt-necrotic.webp',
  './assets/img/effects/acid-droplet.webp',
  './assets/img/effects/poison-vapor.webp',
  './assets/img/effects/condition-poison-bubbles.webp',
  './assets/img/effects/necrotic-wisp.webp',
  './assets/img/effects/bolt-radiant.webp',
  './assets/img/effects/bolt-force.webp',
  './assets/img/effects/bolt-psychic.webp',
  './assets/img/effects/bolt-thunder.webp',
  './assets/img/effects/radiant-feather.webp',
  './assets/img/effects/force-shard.webp',
  './assets/img/effects/psychic-wisp.webp',
  './assets/img/effects/thunder-wave.webp',
  './assets/img/effects/bolt-bludgeoning.webp',
  './assets/img/effects/bolt-piercing.webp',
  './assets/img/effects/bolt-slashing.webp',
  './assets/img/effects/bolt-healing.webp',
  './assets/img/effects/bolt-magic.webp',
  './assets/img/effects/stone-fragment.webp',
  './assets/img/effects/metal-fragment.webp',
  './assets/img/effects/healing-leaf.webp',
  './assets/img/effects/arcane-fragment.webp',
  './assets/img/effects/cube-fire.webp',
  './assets/img/effects/cube-frost.webp',
  './assets/img/effects/cube-arcane.webp',
  './assets/img/effects/cone-fire.webp',
  './assets/img/effects/cone-frost.webp',
  './assets/img/effects/cone-arcane.webp',
  './assets/img/effects/teleport-mist-detail.webp',
  './assets/img/effects/teleport-shadow-detail.webp',
  './assets/img/effects/teleport-starlight-detail.webp',
  './assets/img/effects/layer-embers.webp',
  './assets/img/effects/layer-crystals.webp',
  './assets/img/effects/layer-ethereal.webp',
  './assets/img/effects/line-lightning.webp',
  './assets/img/effects/line-fire.webp',
  './assets/img/effects/line-frost.webp',
  './assets/img/effects/line-arcane.webp',
  './assets/img/effects/line-toxic.webp',
  './assets/img/effects/line-physical.webp',
  './assets/img/effects/cone-volume-fire.webp',
  './assets/img/effects/cone-volume-ice.webp',
  './assets/img/effects/cone-volume-magic.webp',
  './assets/img/effects/cone-layer-flames.webp',
  './assets/img/effects/cone-layer-frost.webp',
  './assets/img/effects/cone-layer-energy.webp',
  './assets/img/effects/cone-dust-detail.webp',
  './assets/img/effects/cone-toxic-detail.webp',
  './assets/img/effects/cone-spark-detail.webp',
  './assets/img/effects/cone-lightning.webp',
  './assets/img/effects/cone-thunder.webp',
  './assets/img/effects/cone-acid.webp',
  './assets/img/effects/cone-poison.webp',
  './assets/img/effects/cone-necrotic.webp',
  './assets/img/effects/cone-radiant.webp',
  './assets/img/effects/cone-force.webp',
  './assets/img/effects/cone-psychic.webp',
  './assets/img/effects/cone-bludgeoning.webp',
  './assets/img/effects/cone-piercing.webp',
  './assets/img/effects/cone-slashing.webp',
  './assets/img/effects/cone-healing.webp',
  './assets/img/effects/ground-embers.webp',
  './assets/img/effects/ground-flames.webp',
  './assets/img/effects/holy-ground.webp',
  './assets/img/effects/lasting-frost.webp',
  './assets/img/effects/lasting-lightning.webp',
  './assets/img/effects/lasting-nature.webp',
  './assets/img/effects/lasting-acid.webp',
  './assets/img/effects/lasting-necrotic.webp',
  './assets/img/effects/lasting-poison.webp',
  './assets/img/effects/lasting-thunder.webp',
  './assets/img/effects/lasting-force.webp',
  './assets/img/effects/lasting-psychic.webp',
  './assets/img/effects/lasting-magic.webp',
  './assets/img/effects/lasting-bludgeoning.webp',
  './assets/img/effects/lasting-piercing.webp',
  './assets/img/effects/lasting-slashing.webp',
  './assets/img/encounters/city-street.jpg',
  './assets/img/encounters/alley.jpg',
  './assets/img/encounters/sewer.jpg',
  './js/core/dice-physics.js',
  './js/core/dice-carved.js',
  './assets/vendor/cannon-es.js',
  './assets/vendor/three.module.min.js',
  './assets/vendor/FontLoader.js',
  './assets/vendor/dice-fonts/helvetiker_regular.js',
  './assets/vendor/dice-fonts/gentilis_regular.js',
  './assets/vendor/dice-fonts/optimer_bold.js',
  './assets/img/dice-textures/marble.jpg',
  './assets/img/dice-textures/galaxy.jpg',
  './assets/img/dice-textures/glitter.jpg',
  './assets/img/dice-textures/stone.jpg',
  './assets/img/dice-textures/pearl.jpg',
  './assets/img/dice-textures/wood.jpg',
  './assets/img/dice-textures/scales.jpg',
  './assets/audio/dice/wood-1.wav',
  './assets/audio/dice/wood-2.wav',
  './assets/audio/dice/wood-3.wav',
  './assets/audio/dice/wood-4.wav',
  './js/core/dungeon.js',
  './js/core/dungeon-art-shapes.js',
  './assets/img/dungeon/slate-floor.jpg',
  './assets/img/dungeon/flagstone-floor.jpg',
  './assets/img/dungeon/path-floor.jpg',
  './assets/img/dungeon/floor-ash.jpg',
  './assets/img/dungeon/floor-umber.jpg',
  './assets/img/dungeon/floor-crypt.jpg',
  './assets/img/dungeon/path-worn.jpg',
  './assets/img/dungeon/props/barrel.webp',
  './assets/img/dungeon/props/crystal.webp',
  './assets/img/dungeon/props/door.webp',
  './assets/img/dungeon/props/trap.webp',
  './assets/img/dungeon/props/stairs.webp',
  './assets/img/dungeon/props/portal.webp',
  './assets/img/dungeon/props/rune.webp',
  './assets/img/dungeon/props/chest.webp',
  './assets/img/dungeon/wall-generated.jpg',
  './assets/img/dungeon/decor/rune.webp',
  './assets/img/dungeon/decor/statue.webp',
  './assets/img/dungeon/decor/workbench.webp',
  './assets/img/dungeon/decor/table-dining.webp',
  './assets/img/dungeon/decor/chains.webp',
  './assets/img/dungeon/decor/sarcophagus.webp',
  './assets/img/dungeon/decor/camp.webp',
  './assets/img/dungeon/decor/debris.webp',
  './assets/img/dungeon/decor/library.webp',
  './assets/img/dungeon/decor/altar.webp',
  './assets/img/dungeon/decor/column.webp',
  './assets/img/dungeon/decor/bones.webp',
  './assets/img/dungeon/decor/crates.webp',
  './assets/img/dungeon/decor/sacks.webp',
  './assets/img/dungeon/decor/fountain.webp',
  './assets/img/dungeon/decor/skeleton.webp',
  './assets/img/dungeon/decor/bedroll.webp',
  './assets/img/dungeon/decor/ruins.webp',
  './assets/img/dungeon/decor/web.webp',
  './assets/img/dungeon/decor/cage.webp',
  './assets/img/dungeon/decor/coffin-open.webp',
  './assets/img/dungeon/decor/coffin-upright.webp',
  './assets/img/dungeon/decor/column-whole.webp',
  './assets/img/dungeon/decor/pillar-square.webp',
  './assets/img/dungeon/decor/pillar-broken-small.webp',
  './assets/img/dungeon/decor/column-broken.webp',
  './assets/img/dungeon/decor/torch-lit.webp',
  './assets/img/dungeon/decor/torch-out.webp',
  './assets/img/dungeon/decor/torch-floor.webp',
  './assets/img/dungeon/decor/blood.webp',
  './assets/img/dungeon/decor/puddle.webp',
  './assets/img/dungeon/decor/cracks.webp',
  './assets/img/dungeon/decor/moss.webp',
  './assets/img/dungeon/decor/ritual.webp',
  './assets/img/dungeon/decor/rubble.webp',


  './assets/img/dungeon/stone-floor.jpg',
  './assets/img/dungeon/chamber.jpg',
  './assets/img/dungeon/corridor.jpg',
  './assets/img/dungeon/crypt.jpg',
  './assets/img/dungeon/vault.jpg',
  './assets/img/dungeon/boss.jpg',
  './assets/img/dungeon/collapse.png',
  './assets/img/dungeon/shrine.jpg',
  './assets/img/dungeon/workshop.jpg',
  './assets/img/dungeon/refuge.jpg',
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
  './js/features/hero-frame.js',
  './js/features/npcs.js',
  './js/features/relations.js',
  './js/features/assistant.js',
  './js/features/library.js',
  './js/features/homebrew.js',
  './js/features/glossary.js',
  './js/features/generator.js',
  './js/features/scenes.js',
  './js/features/scene-cutout.js',
  './js/features/scene-cutout-worker.js',
  './assets/vendor/scene-cutout/ort.min.js',
  './assets/vendor/scene-cutout/ort-wasm-simd-threaded.mjs',
  './assets/vendor/scene-cutout/ort-wasm-simd-threaded.wasm',
  './assets/vendor/scene-cutout/isnet-q8.onnx',
  './js/features/sessions.js',
  './js/features/dice.js',
  './js/features/tokens.js',
  './js/features/live.js',
  './js/features/settings.js',
  './js/features/demo.js',
  './js/features/player.js',
  './assets/img/logo.svg',
  './assets/img/demo/ivar.jpg',
  './assets/img/demo/bran.jpg',
  './assets/img/demo/mira.jpg',
  './assets/img/demo/vayne.jpg',
  './assets/img/demo/nightingale.jpg',
  './assets/img/demo/serena-cutout.png',
  './assets/img/demo/tarn-cutout.png',
  './assets/img/demo/lyra-cutout.png',
  './assets/img/demo/ollie-cutout.png',
  './assets/img/demo/serena.jpg',
  './assets/img/demo/tarn.jpg',
  './assets/img/demo/lyra.jpg',
  './assets/img/demo/ollie.jpg',
  './assets/img/auras/small-feathers.png',
  './assets/img/auras/layer-light.png',
  './assets/img/auras/layer-fire.png',
  './assets/img/auras/layer-tentacles.png',
  './assets/img/auras/layer-mist.png',
  './assets/img/auras/layer-frost.png',
  './assets/img/auras/radiance-ring.png',
  './assets/img/auras/storm.png',
  './assets/img/auras/nature.png',
  './assets/img/auras/poison.png',
  './assets/img/auras/bubble.png',
  './assets/img/auras/barrier.png',
  './assets/img/auras/mist.png',
  './assets/img/frames/boss-infernal.png',
  './assets/img/frames/boss-necromancer.png',
  './assets/img/frames/boss-spider.png',
  './assets/img/frames/boss-abyss.png',
  './assets/img/frames/boss-warlord.png',
  './assets/img/frames/ally-forest.png',
  './assets/img/frames/ally-celestial.png',
  './assets/img/frames/ally-druid.png',
  './assets/img/frames/ally-knight.png',
  './assets/img/frames/ally-moon.png',
  './assets/img/frames/boss-plague.png',
  './assets/img/frames/boss-vampire.png',
  './assets/img/frames/boss-glacier.png',
  './assets/img/frames/boss-clockwork.png',
  './assets/img/frames/boss-void.png',
  './assets/img/frames/ally-ocean.png',
  './assets/img/frames/ally-dwarven.png',
  './assets/img/frames/ally-sun.png',
  './assets/img/frames/ally-bard.png',
  './assets/img/frames/ally-arcane.png',
  './assets/img/props/rune.jpg',
  './assets/img/props/crystal.jpg',
  './assets/img/props/skeleton.jpg',
  './assets/img/props/portal.jpg',
  './assets/img/props/quest.jpg',
  './assets/img/props/note.jpg',
  './assets/img/props/remains.png',
  './assets/img/props/remains-humanoid-2.png',
  './assets/img/props/remains-humanoid-3.png',
  './assets/img/props/remains-beast-1.png',
  './assets/img/props/remains-beast-2.png',
  './assets/img/props/remains-titan-1.png',
  './assets/img/props/remains-titan-2.png',
  './assets/img/props/chest.jpg',
  './assets/img/props/door.jpg',
  './assets/img/props/stairs.jpg',
  './assets/img/props/bed.jpg',
  './assets/img/props/fire.jpg',
  './assets/img/props/barrel.jpg',
  './assets/img/props/potion.jpg',
  './assets/img/props/weapon.jpg',
  './assets/img/props/trap.jpg',
  './assets/img/props/grave.jpg',
  './assets/img/frames/boss-dragon.png',
  './assets/img/frames/boss-skull.png',
  './assets/img/frames/npc-royal.png',
  './assets/img/frames/npc-arcane.png',
  './assets/img/auras/ground-magic.png',
  './assets/img/auras/ground-darkness.png',
  './assets/img/auras/ground-tentacles.png',
  './assets/img/auras/ground-fire.png',
  './assets/img/auras/ground-frost.png',
  './assets/img/auras/ground-radiance.png',
  './assets/img/auras/ground-storm.png',
  './assets/img/auras/ground-nature.png',
  './assets/img/auras/ground-poison.png',
  './assets/img/auras/ground-mist.png',
  './assets/img/auras/magic.png',
  './assets/img/auras/darkness.png',
  './assets/img/auras/tentacles.png',
  './assets/img/auras/fire.png',
  './assets/img/auras/frost.png',
  './assets/img/bestiary/aberration.jpg',
  './assets/img/bestiary/beast.jpg',
  './assets/img/bestiary/celestial.jpg',
  './assets/img/bestiary/construct.jpg',
  './assets/img/bestiary/dragon.jpg',
  './assets/img/bestiary/elemental.jpg',
  './assets/img/bestiary/fiend.jpg',
  './assets/img/bestiary/giant.jpg',
  './assets/img/bestiary/ooze.svg',
  './assets/img/bestiary/plant.jpg',
  './assets/img/bestiary/undead.jpg',
  './assets/img/ui-art/fallen-mark.svg',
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

  // Модель удаления фона и runtime крупные и версионируются вместе с оболочкой.
  // Не скачиваем десятки мегабайт заново при каждом открытии редактора.
  if (url.pathname.includes('/assets/vendor/scene-cutout/')) {
    event.respondWith((async () => {
      const shell = await caches.open(SHELL);
      const hit = await shell.match(req);
      if (hit) return hit;
      try { const res=await fetch(req); if(res.ok) await shell.put(req,res.clone()); return res; }
      catch { return new Response('', {status:504}); }
    })());
    return;
  }

  // картинки/фоны — показываем из кэша, обновляем в фоне
  if (/\.(png|jpg|jpeg|webp|gif|svg|woff2?|ttf|otf)$/i.test(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(MEDIA);
      // Встроенные изображения заранее лежат в shell, в том числе при первом офлайн-запуске.
      const hit = await cache.match(req, { ignoreSearch: false }) || await (await caches.open(SHELL)).match(req, { ignoreSearch: false });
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
