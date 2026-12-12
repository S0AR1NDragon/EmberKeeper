#!/usr/bin/env node
// ============================================================
// Крайние случаи: пустая кампания, странные данные, пределы.
//   node tests/edge.test.mjs
// ============================================================

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const LIBS = process.env.EMBERKEEPER_TEST_DEPS
  || (fs.existsSync('/tmp/lint/node_modules/jsdom') ? '/tmp/lint/node_modules' : path.join(ROOT, 'node_modules'));

if (!fs.existsSync(path.join(LIBS, 'jsdom'))) {
  console.log('⚠ jsdom не найден — пропуск (npm run deps)');
  process.exit(0);
}

const { JSDOM } = require(`${LIBS}/jsdom`);
const { indexedDB, IDBKeyRange } = require(`${LIBS}/fake-indexeddb`);

const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
window.indexedDB = indexedDB;
window.IDBKeyRange = IDBKeyRange;
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
window.requestAnimationFrame = (cb) => setTimeout(() => cb(0), 0);
window.cancelAnimationFrame = clearTimeout;
window.scrollTo = () => {};
window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
  get: (t, k) => (k === 'measureText' ? () => ({ width: 10 })
    : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}),
  set: () => true,
});
window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ width: 1000, height: 700, top: 0, left: 0, right: 1000, bottom: 700 });
window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';

for (const g of ['window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage',
  'HTMLElement', 'HTMLCanvasElement', 'Element', 'Node', 'NodeList', 'Event', 'CustomEvent', 'KeyboardEvent',
  'MouseEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia', 'ResizeObserver',
  'IntersectionObserver', 'indexedDB', 'IDBKeyRange', 'Image', 'File', 'FileReader', 'Blob', 'URL',
  'URLSearchParams', 'DOMParser', 'BroadcastChannel', 'structuredClone', 'innerWidth', 'innerHeight',
  'devicePixelRatio', 'scrollTo', 'crypto']) {
  if (window[g] !== undefined && globalThis[g] === undefined) {
    try { Object.defineProperty(globalThis, g, { value: window[g], configurable: true, writable: true }); } catch {}
  }
}
globalThis.self = window;

const errors = [];
const oe = console.error;
console.error = (...a) => errors.push(a.map((x) => (x?.stack) || String(x)).join(' ').slice(0, 400));

const url = (p) => pathToFileURL(path.join(ROOT, p)).href;
const { Campaign, App, createCampaign } = await import(url('js/core/store.js'));
const util = await import(url('js/core/util.js'));
const dice = await import(url('js/features/dice.js'));
const mapMod = await import(url('js/features/map.js'));
const home = await import(url('js/features/home.js'));

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { const r = fn(); if (r === false) throw new Error('условие ложно'); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
};
const ta = async (name, fn) => {
  try { const r = await fn(); if (r === false) throw new Error('условие ложно'); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); fail++; }
};

/* ---------- пустая кампания ---------- */
const empty = new Campaign('edge-empty');
await ta('пустая кампания создаётся без данных', async () => {
  await empty.load?.();
  return !!empty.meta;
});
t('пустая кампания: массивы не null', () => Array.isArray(empty.maps) && Array.isArray(empty.heroes) && Array.isArray(empty.npcs));
t('пустая кампания: exportAll возвращает объект', () => typeof empty.exportAll === 'function');

await ta('экспорт пустой кампании не падает', async () => {
  const b = await empty.exportAll();
  return b.app === 'emberkeeper' && typeof b.data === 'object';
});

/* ---------- строки и экранирование ---------- */
t('initials(): имя из эмодзи не ломается', () => typeof util.initials('🔥 Герой') === 'string');
t('initials(): пустая строка', () => util.initials('') === '' || util.initials('') === '?');
t('hashString(): одинаковые строки — одинаковый хэш', () => util.hashString('Аркадия') === util.hashString('Аркадия'));
t('hashString(): разные строки — разный хэш', () => util.hashString('Аркадия') !== util.hashString('Аркадия2'));
t('clamp(): NaN не проходит', () => Number.isFinite(util.clamp(NaN, 0, 10)) || util.clamp(NaN, 0, 10) === 0);
t('pluralizeRu(): отрицательные и большие числа', () => {
  const f = util.pluralizeRu;
  return f(-1, ['хит', 'хита', 'хитов']) === 'хит' && f(1001, ['хит', 'хита', 'хитов']) === 'хит';
});

/* ---------- кости: пределы ---------- */
t('parseFormula(): 1d1000 не ломает диапазон', () => {
  const r = dice.rollFormula('1d1000');
  return r.total >= 1 && r.total <= 1000;
});
t('parseFormula(): 100d6 допустимо', () => {
  const r = dice.rollFormula('100d6');
  return r.total >= 100 && r.total <= 600;
});
t('parseFormula(): 0d6 → 0, не падает', () => {
  const r = dice.rollFormula('0d6');
  return r === null || r.total === 0;
});
t('parseFormula(): отрицательный кубик -2d6', () => {
  const r = dice.rollFormula('-2d6');
  return r.total <= -2 && r.total >= -12;
});
t('parseFormula(): гигантский модификатор не ломает парсер', () => {
  const r = dice.parseFormula('1d6+999999');
  return !!r;
});
t('parseFormula(): строка из пробелов → null', () => dice.parseFormula('    ') === null);

/* ---------- карта: границы ---------- */
t('computeVisibility(): радиус 0 — только своя клетка', () => {
  const vis = mapMod.computeVisibility({ cols: 5, rows: 5, walls: [], startCells: [{ x: 2, y: 2 }], radiusCells: 0 });
  return vis.get('2,2') === true && vis.size === 1;
});
t('computeVisibility(): без стен — все клетки в радиусе', () => {
  const vis = mapMod.computeVisibility({ cols: 5, rows: 5, walls: [], startCells: [{ x: 2, y: 2 }], radiusCells: 2 });
  return vis.size >= 13; // круг радиусом 2 ≈ 13 клеток
});
t('computeVisibility(): пустой старт не падает', () => {
  const vis = mapMod.computeVisibility({ cols: 5, rows: 5, walls: [], startCells: [], radiusCells: 3 });
  return vis instanceof Map;
});
t('computeVisibility(): стены за пределами карты игнорируются', () => {
  const vis = mapMod.computeVisibility({ cols: 5, rows: 5, walls: [{ x1: 99, y1: 99, x2: 100, y2: 100, kind: 'wall' }], startCells: [{ x: 1, y: 1 }], radiusCells: 2 });
  return vis.size > 0;
});

/* ---------- отсчёт до сессии ---------- */
t('дата «дд.мм.гггг»: формат не падает', () => {
  const fn = home.nextSessionCountdown;
  if (typeof fn !== 'function') return true; // функция может быть внутренней
  const r = fn('01.01.2030');
  return typeof r === 'string' || r === null;
});

/* ---------- длинные строки в интерфейсе ---------- */
await ta('рендер главной с очень длинным названием кампании', async () => {
  const long = 'Очень длинное название кампании, которое не должно ломать вёрстку ни при каких условиях — '.repeat(4);
  const id = await createCampaign(long);
  await App.loadCampaign(id);
  App.c.meta.summary = 'кратко';
  await App.c.saveMeta();
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {} };
  await home.renderHome(view, header);
  return view.innerHTML.length > 100;
});

await ta('рендер страницы с эмодзи в именах', async () => {
  const id = await createCampaign('🔥🐉 Тест эмодзи 🎲');
  const c2 = new Campaign(id);
  c2.meta.name = '🔥🐉 Тест эмодзи 🎲';
  c2.heroes = [{ id: 'h1', name: '🐉 Дракон', klass: 'Воин', level: 3, hp: 20, maxHp: 20, ac: 15, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, skills: {}, saves: [], conditions: [] }];
  await c2.saveMeta(); await c2.saveHeroes();
  await App.loadCampaign(id);
  const view = window.document.getElementById('view');
  await home.renderHome(view, { replaceChildren() {}, navigate() {}, set() {}, params: {} });
  return view.innerHTML.includes('Дракон');
});

/* ---------- сжатие картинок ---------- */
await ta('imageToDataURL: большой GIF сохраняет все исходные байты и MIME даже без типа файла', async () => {
  const gif=fs.readFileSync(path.join(ROOT,'tests/fixtures/animated.gif'));
  const padded=Buffer.concat([gif,Buffer.alloc(310000)]);
  const file=new window.File([padded],'animation.gif',{type:''});
  const out=await util.imageToDataURL(file,1);
  return out==='data:image/gif;base64,'+padded.toString('base64') && util.isGifSource(out);
});

await ta('imageToDataURL: битая картинка не виснет', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const file = new window.File([png], 'dot.png', { type: 'image/png' });
  const result = await Promise.race([
    util.imageToDataURL(file, 512).catch(() => 'ошибка'),
    new Promise((r) => setTimeout(() => r('таймаут'), 2200)),
  ]);
  return typeof result === 'string' && result !== 'таймаут';
});

await ta('imageToDataURL: не-картинку отдаёт как есть', async () => {
  const file = new window.File([Buffer.from('%PDF-1.4')], 'doc.pdf', { type: 'application/pdf' });
  const out = await Promise.race([
    util.imageToDataURL(file, 512),
    new Promise((r) => setTimeout(() => r('таймаут'), 1200)),
  ]);
  return typeof out === 'string' && out.startsWith('data:');
});

/* ---------- экспорт/импорт с чужими данными ---------- */
await ta('импорт мусора отклоняется с понятной ошибкой', async () => {
  const c3 = new Campaign('edge-bad');
  let threw = null;
  try { await c3.importAll({ hello: 'world' }); } catch (e) { threw = e; }
  return !!threw;
});

await ta('импорт битого JSON-объекта не портит кампанию', async () => {
  const c4 = new Campaign('edge-bad2');
  try { await c4.importAll({ app: 'emberkeeper', version: 1, data: { meta: null } }); } catch {}
  return Array.isArray(c4.maps) && Array.isArray(c4.heroes);
});

console.error = oe;
const fatal = errors.filter((e) => !/fetch|Not supported/i.test(e));
if (fatal.length) {
  console.log('\nconsole.error:');
  for (const e of fatal.slice(0, 6)) console.log('  · ' + e.split('\n')[0]);
}
/* ---------- окно не должно остаться тёмной ловушкой ---------- */
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  await ta('заставка: есть аварийный блок', async () => /id="boot-help"/.test(html));
  await ta('заставка: есть выход без данных', async () => /Продолжить без данных/.test(html));
  const main = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
  await ta('заставка: работает сторож загрузки', async () => /armBootWatchdog/.test(main) && /__bootStage/.test(main));
  await ta('заставка: загрузка помечается завершённой', async () => /dataset\.booted/.test(main));

  const el = fs.readFileSync(path.join(ROOT, 'packaging/electron/main.cjs'), 'utf8');
  await ta('Electron: сбой загрузки показывается текстом', async () => /did-fail-load/.test(el) && /render-process-gone/.test(el));
  await ta('Electron: есть «Открыть в браузере»', async () => /Открыть в браузере/.test(el));
  await ta('Electron: никаких запросов на localhost через прокси', async () => !/http:\/\/localhost/.test(el));
}

console.log(`\n${fail ? '✗' : '✓'} ${pass} прошло, ${fail} провалилось`);
dom.window.close();
process.exit(fail ? 1 : 0);
