#!/usr/bin/env node
// ============================================================
// Дымовой прогон EmberKeeper без браузера.
//   node scripts/smoke.mjs
// DOM — jsdom, IndexedDB — fake-indexeddb. Модули приложения
// импортируются прямо в Node, поэтому проверяется настоящий
// путь исполнения: boot → разделы → действия.
// ============================================================

import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, sign } from 'node:crypto';
import { deviceCode } from '../js/core/license.js';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (!process.env.EMBERKEEPER_TEST_LICENSE_LOADER) {
  const result = spawnSync(process.execPath, ['--experimental-loader', path.join(ROOT, 'tests/license-test-loader.mjs'), fileURLToPath(import.meta.url)], { stdio: 'inherit', env: { ...process.env, EMBERKEEPER_TEST_LICENSE_LOADER: '1' } });
  process.exit(result.status ?? 1);
}

// зависимости смоука не входят в проект: ищем их в /tmp/lint или в локальном node_modules
const LIBS = process.env.EMBERKEEPER_TEST_DEPS
  || (fs.existsSync('/tmp/lint/node_modules/jsdom') ? '/tmp/lint/node_modules' : path.join(ROOT, 'node_modules'));
const { JSDOM } = require(`${LIBS}/jsdom`);
const { indexedDB, IDBKeyRange } = require(`${LIBS}/fake-indexeddb`);


const url = (p) => pathToFileURL(path.join(ROOT, p)).href;

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;

// --- окружение браузера ---
window.indexedDB = indexedDB;
window.IDBKeyRange = IDBKeyRange;
window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
window.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
window.cancelAnimationFrame = clearTimeout;
window.HTMLCanvasElement.prototype.getContext = function () {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return new Proxy({}, {
    get: (t, k) => {
      if (k === 'canvas') return this;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => grad;
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 });
      if (k === 'createImageData') return () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 });
      return noop;
    },
    set: () => true,
  });
};
window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';
window.scrollTo = () => {};
window.alert = () => {};

// --- мини-сервер, чтобы fetch('data/library.json') работал как в браузере ---
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(8131, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:8131/';
const nodeFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const u = typeof input === 'string' ? input : input.url;
  return nodeFetch(u.startsWith('http') || u.startsWith('data:') ? u : BASE + u.replace(/^\.?\//, ''), init);
};

// глобальные ссылки для модулей
const GLOBALS = ['window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage',
  'HTMLElement', 'HTMLCanvasElement', 'Element', 'Node', 'NodeList', 'Event', 'CustomEvent', 'KeyboardEvent',
  'MouseEvent', 'PointerEvent', 'DragEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame',
  'matchMedia', 'ResizeObserver', 'IntersectionObserver', 'indexedDB', 'IDBKeyRange', 'Image', 'File', 'FileReader',
  'Blob', 'URL', 'URLSearchParams', 'DOMParser', 'MutationObserver', 'BroadcastChannel', 'structuredClone',
  'innerWidth', 'innerHeight', 'devicePixelRatio', 'scrollTo', 'alert', 'confirm', 'prompt', 'crypto'];
for (const g of GLOBALS) {
  if (window[g] !== undefined && globalThis[g] === undefined) {
    try { Object.defineProperty(globalThis, g, { value: window[g], configurable: true, writable: true }); } catch {}
  }
}
globalThis.self = window;
const testJwk = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/license-test-key.json'), 'utf8'));
const installation = '0123456789abcdef0123456789abcdef';
window.localStorage.setItem('emberkeeper.license.installation', installation);
const device = deviceCode('B', installation);
const prefix = 'EKL1.' + Buffer.from(JSON.stringify({ v: 1, product: 'EmberKeeper', device })).toString('base64url');
const signature = sign('sha256', Buffer.from(prefix), { key: createPrivateKey({ key: testJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
window.localStorage.setItem('emberkeeper.license.token', prefix + '.' + signature);


const errors = [];        // всё, что улетело в console.error
const fatal = [];         // только ошибки, не связанные с загрузкой ресурсов
const origError = console.error;
console.error = (...a) => {
  const text = a.map(x => (x && x.stack) || String(x)).join(' ');
  errors.push(text.slice(0, 800));
  if (!/fetch failed|Not supported|Failed to load resource/i.test(text)) fatal.push(text.slice(0, 800));
};

const unhandled = [];
process.on('unhandledRejection', (e) => unhandled.push((e && e.stack) || String(e)));

const wait = (ms = 100) => new Promise((r) => setTimeout(r, ms));

// --- 1. boot ---
const main = await import(url('js/main.js'));
const { App, Router, bus } = await import(url('js/core/store.js')).then(m => m).then(m => ({ ...m }));
const routerMod = await import(url('js/core/router.js'));

// main.js сам вызывает boot() — подождём
for (let i = 0; i < 80; i++) {
  await wait(100);
  if (window.EmberKeeper && window.document.body.dataset.booted) break;
}

const results = [];
const fail = (m) => results.push({ ok: false, m });
const pass = (m) => results.push({ ok: true, m });

if (!window.EmberKeeper) fail('window.EmberKeeper не появился');
else pass('boot: window.EmberKeeper определён');

if (!App?.c) fail('активная кампания не загрузилась (нет App.c)');
else pass(`демо-кампания: «${App.c.meta.name}», карт ${App.c.maps.length}, героев ${App.c.heroes.length}, НПС ${App.c.npcs.length}`);

// --- 2. разделы ---
const routes = ['home', 'map', 'initiative', 'table', 'heroes', 'npcs', 'relations', 'library',
  'bestiary', 'glossary', 'generator', 'assistant', 'scenes', 'sessions', 'dice', 'settings'];

const view = window.document.getElementById('view');
for (const name of routes) {
  const before = fatal.length;
  try {
    window.location.hash = `#/${name}`;
    routerMod.Router.render?.();
    await wait(260);
    const len = view.innerHTML.length;
    const errs = fatal.slice(before);
    if (len < 80) fail(`${name}: пустой рендер (${len} байт)`);
    else if (errs.length) fail(`${name}: ${errs[0].split('\n')[0]}`);
    else pass(`${name}: ${len} байт`);
  } catch (e) {
    fail(`${name}: ${e.message}`);
  }
}

// --- 3. палитра ---
try {
  const ev = new window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true });
  window.document.dispatchEvent(ev);
  await wait(160);
  const pal = window.document.querySelector('.palette, [data-palette]');
  if (pal) pass('Ctrl+K: палитра открылась');
  else fail('Ctrl+K: палитра не открылась');

  if (pal) {
    const input = pal.querySelector('input');
    if (input) {
      input.value = 'гоблин';
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      await wait(320);
      const hits = pal.querySelectorAll('.hit, .pal-row').length;
      pass(`палитра: поиск «гоблин» → ${hits} результатов`);
    }
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(120);
  }
} catch (e) { fail('палитра: ' + e.message); }

// --- 4. действия модели ---
try {
  const { newToken, uid } = window.__emberModel || {};
  if (typeof newToken === 'function') {
    const t = newToken({ x: 3, y: 4, name: 'Тестовый' });
    App.c.maps[0].tokens.push(t);
    pass(`newToken: ${t.id.slice(0, 10)}… добавлен на карту`);
  } else fail('__emberModel.newToken отсутствует');

  if (typeof App.c.map === 'function' && App.c.map(App.c.maps[0].id)) pass('campaign: геттеры map/hero/npc работают');
  else fail('campaign: геттер map не вернул карту');
} catch (e) { fail('действия модели: ' + e.message); }

// --- 5. дайсы ---
try {
  const dice = await import(url('js/features/dice.js'));
  const r = dice.rollFormula('2d6+3');
  if (r && typeof r.total === 'number' && r.total >= 5 && r.total <= 15) pass(`бросок 2d6+3 → ${r.total} (${r.parts?.join?.(', ') || ''})`);
  else fail('бросок 2d6+3 дал странный результат: ' + JSON.stringify(r));
  const bad = dice.parseFormula('ерунда');
  pass('parseFormula(ерунда) → ' + JSON.stringify(bad).slice(0, 60));
} catch (e) { fail('дайсы: ' + e.message); }

// --- 6. библиотека ---
try {
  const lib = await import(url('js/features/library.js'));
  if (typeof lib.default !== 'object') fail('library: default-экспорт не объект библиотеки');
  const loaded = await lib.default.load();
  const data = loaded;
  const counts = {};
  for (const [ed, cats] of Object.entries(data)) {
    if (!cats || typeof cats !== 'object') continue;
    for (const [k, v] of Object.entries(cats)) if (Array.isArray(v)) counts[ed + '.' + k] = v.length;
  }
  pass('библиотека: ' + Object.entries(counts).slice(0, 6).map(([k, v]) => k + '=' + v).join(', ') + '…');

  // поиск по заклинаниям
  const spells = lib.default.list('2014', 'spells');
  const fire = spells.filter(x => /огн/i.test(x.n));
  pass(`библиотека: заклинаний с «огн» — ${fire.length} (напр. «${fire[0]?.n || '—'}»)`);
  const mon = lib.default.monster('Гоблин', '2014');
  mon ? pass(`библиотека: статблок «Гоблин» — КД ${mon.ac}, ХП ${mon.hp}, ОП ${mon.cr}`) : fail('библиотека: статблок Гоблина не найден');

  // добавление монстра на карту
  const added = lib.addMonsterToMap(mon, App.c.maps[0]);
  App.c.maps[0].tokens.length && pass(`библиотека: «${mon.n}» добавлен на карту (${App.c.maps[0].tokens.length} токенов)`);
} catch (e) { fail('библиотека: ' + e.message); }

// --- 6б. диалоги: подтверждение и ввод ---
try {
  const ui = await import(url('js/core/ui.js'));
  const withTimeout = (p, ms = 1500) => Promise.race([p, new Promise((r) => setTimeout(() => r('__timeout'), ms))]);

  const promise = ui.confirmDialog({ title: 'Тест', text: 'Уверены?', ok: 'Да' });
  await wait(100);
  const dlg = window.document.querySelector('.modal-host');
  if (!dlg) fail('диалог подтверждения не открылся');
  else {
    const yes = [...dlg.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Да');
    if (!yes) fail('в диалоге нет кнопки «Да»');
    else {
      yes.click();
      const v = await withTimeout(promise);
      v === true ? pass('диалог: «Да» разрешает промис') : fail('диалог: промис вернул ' + JSON.stringify(v));
    }
  }

  const p2 = ui.promptDialog({ title: 'Имя', label: 'Значение', value: 'старое' });
  await wait(100);
  const dlg2 = window.document.querySelector('.modal-host');
  const inp = dlg2?.querySelector('input');
  if (!inp) fail('диалог ввода: нет поля');
  else {
    inp.value = 'новое';
    const okBtn = [...dlg2.querySelectorAll('button')].find((b) => /Сохранить/.test(b.textContent));
    okBtn?.click();
    const val = await withTimeout(p2);
    val === 'новое' ? pass('диалог ввода возвращает новое значение') : fail('диалог ввода вернул: ' + JSON.stringify(val));
  }
  // Esc закрывает окно
  const p3 = ui.confirmDialog({ title: 'Ещё', ok: 'Да' });
  await wait(80);
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const v3 = await withTimeout(p3);
  v3 === false ? pass('Esc закрывает диалог как отмену') : fail('Esc: промис вернул ' + JSON.stringify(v3));
} catch (e) { fail('диалоги: ' + e.message); }

// --- 7. экспорт/импорт кампании ---
try {
  const bundle = await App.c.exportAll();
  const json = JSON.stringify(bundle);
  const { Campaign } = await import(url('js/core/store.js'));
  const c2 = new Campaign('smoke-test');
  await c2.importAll(JSON.parse(json));
  await wait(120);
  const ok = c2.meta.name === App.c.meta.name && c2.heroes.length === App.c.heroes.length;
  ok ? pass(`экспорт/импорт: ${(json.length / 1024).toFixed(0)} КБ, кампания восстановлена`) : fail('экспорт/импорт: данные не совпали');
} catch (e) { fail('экспорт/импорт: ' + e.message); }

// --- вывод ---
console.error = origError;
const bad = results.filter(r => !r.ok);
for (const r of results) console.log((r.ok ? '  ✓ ' : '  ✗ ') + r.m);

if (unhandled.length) {
  console.log('\nнеобработанные промисы:');
  for (const u of unhandled.slice(0, 10)) console.log('  · ' + u.split('\n').slice(0, 3).join(' / '));
}
if (errors.length) {
  console.log('\nconsole.error:');
  for (const e of errors.slice(0, 15)) console.log('  · ' + e.split('\n')[0]);
}
console.log(`\n${bad.length ? '✗ проблем: ' + bad.length : '✓ всё чисто'} (${results.length - bad.length}/${results.length})`);
dom.window.close();
server.close();
process.exit(bad.length ? 1 : 0);
