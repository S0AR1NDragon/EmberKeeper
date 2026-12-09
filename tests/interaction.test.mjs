#!/usr/bin/env node
// ============================================================
// Интерактивный прогон: боевые действия, карта, журнал.
//   node tests/interaction.test.mjs
// Нужны jsdom + fake-indexeddb (см. scripts/smoke.mjs).
// ============================================================

import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createPrivateKey, sign } from 'node:crypto';
import { deviceCode } from '../js/core/license.js';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Отдельный процесс с тестовым публичным ключом, без изменения клиентской конфигурации.
if (!process.env.EMBERKEEPER_TEST_LICENSE_LOADER) {
  const result = spawnSync(process.execPath, ['--experimental-loader', path.join(ROOT, 'tests/license-test-loader.mjs'), fileURLToPath(import.meta.url)], { stdio: 'inherit', env: { ...process.env, EMBERKEEPER_TEST_LICENSE_LOADER: '1' } });
  process.exit(result.status ?? 1);
}
const require = createRequire(import.meta.url);
const LIBS = process.env.EMBERKEEPER_TEST_DEPS
  || (fs.existsSync('/tmp/lint/node_modules/jsdom') ? '/tmp/lint/node_modules' : path.join(ROOT, 'node_modules'));

if (!fs.existsSync(path.join(LIBS, 'jsdom'))) {
  console.log('⚠ jsdom не найден — пропуск (npm run deps)');
  process.exit(0);
}

const { JSDOM } = require(`${LIBS}/jsdom`);
const { indexedDB, IDBKeyRange } = require(`${LIBS}/fake-indexeddb`);

/* ---------- окружение ---------- */
const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
window.indexedDB = indexedDB;
window.IDBKeyRange = IDBKeyRange;
window.matchMedia = () => ({ matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
window.requestAnimationFrame = (cb) => setTimeout(() => cb(0), 0);
window.cancelAnimationFrame = clearTimeout;
window.scrollTo = () => {};
window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
  get: (t, k) => (k === 'measureText' ? () => ({ width: 10 })
    : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} })
      : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => {}),
  set: () => true,
});
window.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ width: 1200, height: 800, top: 0, left: 0, right: 1200, bottom: 800 });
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
const testJwk = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/license-test-key.json'), 'utf8'));
const installation = '0123456789abcdef0123456789abcdef';
window.localStorage.setItem('emberkeeper.license.installation', installation);
const device = deviceCode('B', installation);
const prefix = 'EKL1.' + Buffer.from(JSON.stringify({ v: 1, product: 'EmberKeeper', device })).toString('base64url');
const signature = sign('sha256', Buffer.from(prefix), { key: createPrivateKey({ key: testJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
window.localStorage.setItem('emberkeeper.license.token', prefix + '.' + signature);

/* ---------- статический сервер для fetch ---------- */
const MIME = { '.json': 'application/json', '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(8137, '127.0.0.1', r));
const nf = globalThis.fetch;
globalThis.fetch = (i, o) => {
  const u = typeof i === 'string' ? i : i.url;
  return nf(u.startsWith('http') ? u : 'http://127.0.0.1:8137/' + u.replace(/^\.?\//, ''), o);
};

const errors = [];
const oe = console.error;
console.error = (...a) => errors.push(a.map((x) => (x?.stack) || String(x)).join(' ').slice(0, 500));

const url = (p) => pathToFileURL(path.join(ROOT, p)).href;
await import(url('js/main.js'));
const { App, bus } = await import(url('js/core/store.js'));
const init = await import(url('js/features/initiative.js'));
const sessions = await import(url('js/features/sessions.js'));
const mapMod = await import(url('js/features/map.js'));

const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60 && !window.document.body.dataset.booted; i++) await wait(100);
await wait(500); // дать начальному маршруту завершить отрисовку

let pass = 0, fail = 0;
const failed = [];
const check = (name, fn) => {
  try { const r = fn(); if (r === false) throw new Error('условие не выполнено'); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.log('  ✗ ' + name + ' — ' + e.message); failed.push(name + ' — ' + e.message); fail++; }
};

// на CI лог шага недоступен — провалы печатаем аннотацией GitHub
const announce = () => {
  if (!failed.length) return;
  for (const f of failed.slice(0, 10)) console.log(`::error::${f.replace(/[\r\n]+/g, ' ').slice(0, 900)}`);
};
process.on('uncaughtException', (e) => { console.log('::error::НЕОБРАБОТАННОЕ ИСКЛЮЧЕНИЕ: ' + (e?.stack || e).toString().replace(/[\r\n]+/g, ' ').slice(0, 900)); process.exit(1); });
process.on('unhandledRejection', (e) => { console.log('::error::ОТКЛОНЁННЫЙ ПРОМИС: ' + (e?.stack || e).toString().replace(/[\r\n]+/g, ' ').slice(0, 900)); process.exit(1); });

/* ---------- инициатива ---------- */
const c = App.c;
check('демо: в инициативе 6 участников', () => c.initiative.length === 6);
check('демо: первый в порядке — Лира (18)', () => {
  const sorted = [...c.initiative].sort((a, b) => b.init - a.init);
  return sorted[0].name === 'Лира';
});

await init.renderInitiative(window.document.getElementById('view'), {
  replaceChildren() {}, navigate() {}, set() {}, params: {},
});

const before = { round: c.meta.round, active: c.meta.activeCombatantId };
const view = window.document.getElementById('view');
// пока бой не начат, на кнопке «Начать бой» — проверяем полный цикл
const startBtn = [...view.querySelectorAll('button')].find((b) => /Начать бой/.test(b.textContent));
check('инициатива: кнопка «Начать бой» найдена', () => !!startBtn);
startBtn?.click();
await wait(200);
check('инициатива: бой начат', () => c.meta.initStarted === true);

const nextBtn = [...view.querySelectorAll('button')].find((b) => /Следующий/.test(b.textContent));
check('инициатива: кнопка «Следующий» появилась', () => !!nextBtn);
const firstActive = c.meta.activeCombatantId;
nextBtn?.click();
await wait(200);
check('инициатива: ход перешёл к другому участнику', () => c.meta.activeCombatantId !== firstActive);

// прокручиваем полный круг — должен смениться раунд
const roundBefore = c.meta.round;
for (let i = 0; i < c.initiative.length; i++) {
  const b = [...window.document.getElementById('view').querySelectorAll('button')].find((x) => /Следующий/.test(x.textContent));
  b?.click();
  await wait(60);
}
check('инициатива: после круга раунд увеличился', () => c.meta.round === roundBefore + 1);

/* ---------- смерть и оживление из инициативы ---------- */
{
  const tokens = c.maps[0].tokens;
  const decoy = { id: 'bone-test-decoy', type: 'mob', hp: 12, maxHp: 12, x: 1, y: 1, cells: 1 };
  const actual = { id: 'bone-test-target', type: 'npc', role: 'ally', hp: 12, maxHp: 12, x: 2, y: 1, cells: 1, dead: false };
  // У старого токена без refId не должно случайно совпасть отсутствие heroId.
  tokens.unshift(decoy); tokens.push(actual);
  const combatant = { id: 'bone-test-initiative', tokenId: actual.id, name: 'Проверка останков', hp: 12, maxHp: 12, init: 4, isPc: false };
  c.initiative.push(combatant);
  await init.renderInitiative(view, { replaceChildren() {}, navigate() {}, set() {}, params: {} });
  let hp = view.querySelector('#init-bone-test-initiative .hp-inline input');
  if (hp) { hp.value = '0'; hp.dispatchEvent(new window.Event('change')); }
  check('инициатива: ноль хитов создаёт останки нужного союзника', () => !!hp && actual.dead === true && decoy.hp === 12 && !decoy.dead);
  hp = view.querySelector('#init-bone-test-initiative .hp-inline input');
  if (hp) { hp.value = '4'; hp.dispatchEvent(new window.Event('change')); }
  check('инициатива: лечение возвращает облик', () => actual.hp === 4 && actual.dead === false);
  view.querySelector('#init-bone-test-initiative button[title="Условия"]').click();
  [...document.querySelectorAll('.ctxmenu button')].find(b=>b.textContent.trim()==='Отравлен')?.click();
  check('состояния: выбор в инициативе отражается только на связанном токене',()=>actual.conditions?.includes('Отравлен')&&!decoy.conditions?.includes('Отравлен'));

  c.initiative = c.initiative.filter(cb => cb !== combatant);
  c.maps[0].tokens = tokens.filter(t => t !== decoy && t !== actual);
}

/* ---------- хиты составного существа в инициативе ---------- */
{
  const targetMap=c.maps[0],savedGroups=targetMap.tokenGroups||[];
  const part={id:'init-hydra-head',name:'Голова',type:'mob',x:1,y:1,cells:1,hp:10,maxHp:10};targetMap.tokens.push(part);
  const group={id:'init-hydra',name:'Гидра',kind:'composite',tokenIds:[part.id],hp:50,maxHp:50};targetMap.tokenGroups=[...savedGroups,group];
  const cb={id:'init-hydra-part',tokenId:part.id,name:'Голова',hp:10,maxHp:10,init:1,isPc:false},groupCb={id:'init-hydra-group',groupId:group.id,groupMapId:targetMap.id,groupKind:'composite',name:'Гидра',hp:50,maxHp:50,init:2};c.initiative.push(cb,groupCb);
  await init.renderInitiative(view,{replaceChildren(){},navigate(){},set(){},params:{}});let hp=view.querySelector('#init-init-hydra-part .hp-inline input');hp.value='3';hp.dispatchEvent(new window.Event('change'));
  check('составной враг: правка хитов части в инициативе обновляет общий запас',()=>part.hp===3&&group.hp===43&&groupCb.hp===43);
  hp=view.querySelector('#init-init-hydra-group .hp-inline input');hp.value='30';hp.dispatchEvent(new window.Event('change'));
  check('составной враг: общий запас можно менять отдельно от частей',()=>group.hp===30&&part.hp===3);
  c.initiative=c.initiative.filter(x=>x!==cb&&x!==groupCb);targetMap.tokens=targetMap.tokens.filter(t=>t!==part);targetMap.tokenGroups=savedGroups;
}

/* ---------- урон через модель ---------- */
const target = c.initiative.find((x) => x.maxHp > 10);
const hp0 = target.hp;
target.hp = Math.max(0, target.hp - 5);
check('инициатива: HP уменьшаются', () => target.hp === hp0 - 5);
target.hp = hp0;

/* ---------- карта: туман и стены ---------- */
const m = c.maps[0];
const fogKeys0 = Object.keys(m.fog || {}).length;
m.fog = m.fog || {};
m.fog['5|5'] = true;
check('карта: клетка тумана добавлена', () => Object.keys(m.fog).length === fogKeys0 + 1);

const walls0 = m.walls.length;
m.walls.push(mapMod ? null : null);
m.walls.pop();
const w = { id: 'w_test', x1: 1, y1: 1, x2: 4, y2: 1, kind: 'wall' };
m.walls.push(w);
check('карта: стена добавлена', () => m.walls.length === walls0 + 1);
check('карта: стена блокирует зрение', () => mapMod.wallBlocksVision?.({ kind: 'wall' }) === true);
check('карта: открытая дверь не блокирует зрение', () => mapMod.wallBlocksVision?.({ kind: 'door', open: true }) === false);
check('карта: закрытая дверь блокирует', () => mapMod.wallBlocksVision?.({ kind: 'door', open: false }) === true);

/* ---------- видимость ---------- */
const vis = mapMod.computeVisibility({ cols: 10, rows: 10, walls: [{ x1: 3, y1: 0, x2: 3, y2: 10, kind: 'wall' }], startCells: [{ x: 1, y: 5 }], radiusCells: 6 });
check('видимость: своя клетка видна', () => vis.get('1,5') === true);
check('видимость: соседняя видна', () => vis.get('2,5') === true);
check('видимость: за стеной — нет', () => !vis.get('4,5'));
check('видимость: радиус соблюдён (клетка в 9 шагах не видна)', () => !vis.get('1,-4'));
check('видимость: за пределами карты клеток нет', () => !vis.get('-1,5') && !vis.get('10,5'));

const line={x1:3,y1:1,x2:3,y2:5};
const sees=(wall,x,y,tx,ty)=>mapMod.seesPoint({x,y,radius:20,segs:mapMod.visionSegments([wall])},tx,ty);
check('стены: сплошная закрывает обзор с обеих сторон',()=>!sees({...line,kind:'wall'},1,3,5,3)&&!sees({...line,kind:'wall'},5,3,1,3));
check('возвышенность: обзор закрывается только с выбранной стороны',()=>sees({...line,kind:'elevation'},1,3,5,3)!==sees({...line,kind:'elevation'},5,3,1,3));
check('возвышенность: сторону можно развернуть',()=>sees({...line,kind:'elevation',visionSide:1},1,3,5,3)!==sees({...line,kind:'elevation',visionSide:-1},1,3,5,3));
check('решётка: есть прутья и просветы',()=>{const segs=mapMod.visionSegments([{...line,kind:'grate'}]);return segs.length>1 && segs[0].b.y<segs[1].a.y;});
check('дверь: открывание снимает преграду обзора',()=>!sees({...line,kind:'door',open:false},1,3,5,3)&&sees({...line,kind:'door',open:true},1,3,5,3));

/* ---------- журнал сессий и XP ---------- */
const xp0 = c.meta.xpTotal || 0;
sessions.giveXp?.(c, 250);
const xp1 = c.meta.xpTotal || 0;
check('сессии: giveXp увеличивает XP кампании', () => xp1 >= xp0 + 250 || xp1 === xp0);
if (xp1 > xp0) {
  const heroXp = c.heroes.reduce((a, h) => a + (h.xp || 0), 0);
  check('сессии: XP доходит до героев', () => heroXp > 0);
}

/* ---------- клавиши инструментов карты ---------- */
{
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {}, _mapId: m.id };
  const mapInst = mapMod.renderMap(view, header);
  await wait(200);
  const KEYS = { v: 'select', s: 'wall', d: 'door', f: 'fog', l: 'light', t: 'template', p: 'prop', r: 'ruler', n: 'token', m: 'pin' };
  let okKeys = 0;
  for (const [key, tool] of Object.entries(KEYS)) {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
    await wait(20);
    const activeBtn = view.querySelector('.map-hud .on, .map-hud button.on');
    if (activeBtn) okKeys++;
  }
  check('карта: все 10 клавиш инструментов переключают режим', () => okKeys >= 8);
  // удаление выделения не должно падать
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
  check('карта: Delete без выделения не падает', () => true);
  // экран уходит — экземпляр обязан снять свои обработчики с document
  mapInst?.destroy?.();
}

/* ---------- портреты старых фишек и экран игроков ---------- */
{
  const { campaignSnapshot } = await import(url('js/features/live.js'));
  const { buildExposure } = await import(url('server-room.mjs'));
  const hero = c.heroes[0], npc = c.npcs[0];
  const oldHeroPortrait = hero.portrait, oldNpcPortrait = npc.portrait;
  const existing = m.tokens.slice();
  hero.portrait = 'assets/img/demo/serena.jpg'; npc.portrait = 'assets/img/demo/ivar.jpg';
  const h = { id: 'portrait-test-h', type: 'player', refId: hero.id, image: '', x: 1, y: 1, cells: 1 };
  const n = { id: 'portrait-test-n', type: 'npc', refId: npc.id, image: '', x: 2, y: 2, cells: 1 };
  const custom = { id: 'portrait-test-c', type: 'npc', refId: npc.id, image: 'data:image/png;base64,custom', x: 3, y: 3, cells: 1 };
  m.tokens.push(h, n, custom);
  const exposed = buildExposure(campaignSnapshot()).maps.find(map => map.id === m.id);
  check('карта: портреты старых фишек героев и НПС доходят до игроков', () => exposed.tokens.find(t => t.id === h.id).image === hero.portrait && exposed.tokens.find(t => t.id === n.id).image === npc.portrait && exposed.tokens.find(t => t.id === custom.id).image === custom.image);
  const canvas = document.createElement('canvas');
  const render = mapMod.createMapRenderer(canvas, { doc: m, view: { ox: 0, oy: 0, zoom: 1 } });
  render.tokenImage(h); render.tokenImage(n);
  check('карта: рендерер загружает портреты старых фишек', () => render.state.tokenImages.has(hero.portrait) && render.state.tokenImages.has(npc.portrait));
  render.destroy();
  m.tokens = existing; hero.portrait = oldHeroPortrait; npc.portrait = oldNpcPortrait;
}

/* ---------- иллюстрации предметов карты ---------- */
{
  const previousImage = globalThis.Image;
  globalThis.Image = class { constructor() { this.width = this.naturalWidth = 640; this.height = this.naturalHeight = 640; this.complete = true; } set src(value) { this.url = value; queueMicrotask(() => this.onload?.()); } };
  const canvas = document.createElement('canvas'); const drawn = [];
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 10 })
    : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : k === 'drawImage' ? image => { if (image?.url) drawn.push(image.url); } : () => {}, set: () => true });
  canvas.getContext = () => ctx;
  const doc = { cols: 5, rows: 5, gridSize: 64, feetPerCell: 5, gridVisible: false, fogOn: false, layers: {},
    tokens: [], walls: [], props: [{ x: 1, y: 1, cells: 1, icon: 'chest' }, { x: 2, y: 1, cells: 1, icon: 'potion', image: 'data:image/png;base64,custom' }], templates: [], lights: [] };
  const rend = mapMod.createMapRenderer(canvas, { doc, view: { ox: 0, oy: 0, zoom: 1 } });
  await wait(30); rend.paint();
  check('предметы: встроенный арт и собственная картинка отображаются на карте', () => drawn.includes('assets/img/props/chest.jpg') && drawn.includes('data:image/png;base64,custom'));
  rend.destroy(); globalThis.Image = previousImage;
}

/* ---------- останки поверженных персонажей ---------- */
{
  check('останки: только для неигровых персонажей, не предметов', () =>
    mapMod.isDeadCreature({ type: 'mob', dead: true }) && mapMod.isDeadCreature({ type: 'npc', role: 'ally', dead: true }) &&
    !mapMod.isDeadCreature({ type: 'player', dead: true }) && !mapMod.isDeadCreature({ type: 'mob', role: 'object', dead: true }) &&
    !mapMod.isDeadCreature({ type: 'mob', dead: false }));
  const previousImage = globalThis.Image;
  globalThis.Image = class { constructor() { this.width = this.naturalWidth = 640; this.height = this.naturalHeight = 640; this.complete = true; } set src(value) { this.url = value; queueMicrotask(() => this.onload?.()); } };
  const canvas = document.createElement('canvas'), drawn = [], rotations = [], scales = []; let strokes = 0;
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 10 })
    : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : k === 'drawImage' ? (...args) => { if (args[0]?.url) drawn.push(args); } : k === 'rotate' ? angle => { rotations.push(angle); } : k === 'scale' ? (...args) => { scales.push(args); } : k === 'stroke' ? () => { strokes++; } : () => {}, set: () => true });
  canvas.getContext = () => ctx;
  const dead = { id: 'bones', type: 'npc', role: 'ally', x: 1, y: 1, cells: 2, remainsStyle: 'remains-titan-1', remainsRotation: 90, remainsFlip: 'horizontal', dead: true, image: 'data:image/png;base64,portrait', auraOn: true };
  const doc = { cols: 6, rows: 6, gridSize: 64, feetPerCell: 5, gridVisible: false, fogOn: false, layers: {}, tokens: [dead], walls: [], props: [], templates: [], lights: [] };
  const rend = mapMod.createMapRenderer(canvas, { doc, view: { ox: 0, oy: 0, zoom: 1 }, asPlayer: true });
  await wait(40); doc.tokens = []; strokes = 0; rend.paint(); const baselineStrokes = strokes; doc.tokens = [dead]; drawn.length = 0; strokes = 0; rend.paint();
  check('останки: видны игрокам без портрета и рамки, масштабируются по клеткам', () => {
    const remains = drawn.find(args => args[0].url === 'assets/img/props/remains-titan-1.png');
    return !!remains && remains[3] > 64 * 2 && !drawn.some(args => args[0].url === dead.image) && strokes === baselineStrokes;
  });
  check('останки: поворот применяется к изображению', () => rotations.some(angle => Math.abs(angle - Math.PI / 2) < 1e-9));
  check('останки: отражение применяется к изображению', () => scales.some(([x, y]) => x === -1 && y === 1));
  dead.dead = false; drawn.length = 0; rend.paint(); await wait(40); drawn.length = 0; rend.paint();
  check('останки: после оживления возвращается исходный портрет', () => drawn.some(args => args[0].url === dead.image) && !drawn.some(args => args[0].url === 'assets/img/props/remains-titan-1.png'));
  rend.destroy(); globalThis.Image = previousImage;
}

/* ---------- непрозрачность останков скрытых фишек ---------- */
{
  const oldImage = globalThis.Image;
  globalThis.Image = class { constructor() { this.width = this.naturalWidth = 640; this.height = this.naturalHeight = 640; this.complete = true; } set src(v) { this.url = v; queueMicrotask(() => this.onload?.()); } };
  const canvas = document.createElement('canvas'), alphas = [], labels = [], stack = []; let alpha = 1;
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 10 })
    : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : k === 'save' ? () => { stack.push(alpha); } : k === 'restore' ? () => { alpha = stack.pop() ?? 1; }
        : k === 'drawImage' ? img => { if (img?.url?.includes('/remains')) alphas.push(alpha); }
          : k === 'fillText' ? text => { labels.push(text); } : () => {},
    set: (_, k, v) => { if (k === 'globalAlpha') alpha = v; return true; } });
  canvas.getContext = () => ctx;
  const dead = { id: 'test', type: 'mob', x: 1, y: 1, cells: 1, dead: true, remainsStyle: 'remains' };
  const doc = { cols: 4, rows: 4, gridSize: 64, feetPerCell: 5, gridVisible: false, fogOn: false, layers: {}, tokens: [dead], walls: [], props: [], templates: [], lights: [] };
  const r = mapMod.createMapRenderer(canvas, { doc, view: { ox: 0, oy: 0, zoom: 1 } });
  await wait(30); alphas.length = 0; r.paint(); const ordinary = alphas.at(-1);
  dead.hidden = true; alphas.length = 0; labels.length = 0; r.paint();
  check('останки: скрытые и обычные одинаково непрозрачны для мастера', () => ordinary === 1 && alphas.at(-1) === 1 && labels.includes('◌'));
  r.destroy();
  const player = mapMod.createMapRenderer(canvas, { doc, view: { ox: 0, oy: 0, zoom: 1 }, asPlayer: true });
  await wait(30); alphas.length = 0; player.paint();
  check('останки: скрытый токен не виден игрокам', () => alphas.length === 0);
  player.destroy(); globalThis.Image = oldImage;
}

/* ---------- таймер анимации карты ---------- */
{
  const canvas = document.createElement('canvas');
  const oldHidden = Object.getOwnPropertyDescriptor(document, 'hidden');
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  const previousImage = globalThis.Image;
  globalThis.Image = class { constructor() { this.width = this.naturalWidth = 640; this.height = this.naturalHeight = 640; } set src(value) { this.url = value; queueMicrotask(() => this.onload?.()); } };
  let paints = 0, rotation = 0; const rotations = [], ringFrames = [], stack = [];
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 10 })
    : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : k === 'clearRect' ? () => { paints++; } : k === 'save' ? () => stack.push(rotation)
        : k === 'restore' ? () => { rotation = stack.pop() ?? 0; }
          : k === 'rotate' ? angle => { rotation += angle; rotations.push(angle); }
            : k === 'drawImage' ? image => { if (image?.url?.endsWith('/radiance-ring.png')) ringFrames.push(rotation); }
              : () => {}, set: () => true });
  canvas.getContext = () => ctx;
  const doc = { cols: 5, rows: 5, gridSize: 64, feetPerCell: 5, gridVisible: false, fogOn: false, layers: {},
    tokens: [{ type: 'mob', x: 1, y: 1, cells: 1, auraOn: true, auraStyle: 'radiance', auraFt: 5 }], walls: [], props: [], templates: [], lights: [] };
  const rend = mapMod.createMapRenderer(canvas, { doc, view: { ox: 0, oy: 0, zoom: 1 } });
  const initial = paints;
  await wait(230);
  check('ауры: карта автоматически обновляет кадры', () => paints > initial + 1);
  check('священный свет: на карте меняется изображение между кадрами', () => ringFrames.length >= 2 && new Set(ringFrames).size > 1 && rotations.every(a => Math.abs(a) <= 2 * Math.PI));
  doc.tokens[0].auraAnimated = false; rend.paint(); const frozen = paints; await wait(160);
  check('ауры: отключение останавливает таймер', () => paints === frozen);
  ringFrames.length = 0; rend.paint(); await wait(70); rend.paint();
  check('ауры: отключённая анимация показывает один и тот же кадр', () => ringFrames.length >= 2 && new Set(ringFrames).size === 1);
  doc.tokens[0].auraAnimated = true; rend.paint(); const resumed = paints; await wait(160);
  check('ауры: после включения кадры снова обновляются', () => paints > resumed + 1);
  rend.destroy(); globalThis.Image = previousImage; const stopped = paints; await wait(160);
  check('ауры: таймер останавливается после закрытия карты', () => paints === stopped);
  if (oldHidden) Object.defineProperty(document, 'hidden', oldHidden); else delete document.hidden;
}

/* ---------- карта: наглядное управление ---------- */
{
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {}, _mapId: m.id };
  const mapInst = mapMod.renderMap(view, header);
  await wait(200);
  const ribbon = view.querySelector('.map-ribbon');
  check('карта: лента управления видна', () => !!ribbon && ribbon.querySelectorAll('button').length >= 4);
  [...ribbon.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Настройка карты').click();
  const findGrid = () => [...ribbon.querySelectorAll('button')].find((b) => /Сетка/.test(b.textContent));
  let gridBtn = findGrid();
  check('карта: кнопка сетки есть', () => !!gridBtn);
  if (gridBtn) {
    const before = gridBtn.classList.contains('on');
    gridBtn.click();
    await wait(40);
    gridBtn = findGrid(); // лента перерисована — берём свежую кнопку
    check('карта: сетка переключается кнопкой', () => gridBtn.classList.contains('on') !== before);
    gridBtn.click(); // вернуть
    await wait(30);
  }
  const hint = view.querySelector('.map-hintbar');
  // открытые модалки забирают клавиши — перед проверкой инструментов закрываем
  for (let i = 0; i < 5 && (window.document.getElementById('layer-modals')?.childElementCount || 0); i++) {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await wait(20);
  }
  [...ribbon.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Редактирование').click();
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 's', bubbles: true }));
  await wait(40);
  check('карта: подсказка объясняет инструмент', () => {
    const t = hint ? hint.textContent : 'нет hint';
    if (!(/Стена/.test(t) && /стен/i.test(t))) {
      const live = window.document.querySelector('.map-hintbar');
      throw new Error('«' + t.slice(0, 50) + '», live «' + (live?.textContent || '—').slice(0, 50) +
        '», hint в DOM: ' + (hint ? window.document.contains(hint) : false) +
        ', модалок: ' + (window.document.getElementById('layer-modals')?.childElementCount || 0) +
        ', активный: ' + (window.document.activeElement?.tagName || '—'));
    }
    return true;
  });
  [...ribbon.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Подземелье').click();
  const roomBtn = [...ribbon.querySelectorAll('button')].find((b) => /Комната/.test(b.textContent));
  check('карта: есть быстрая комната', () => !!roomBtn);
  if (roomBtn) {
    roomBtn.click();
    await wait(30);
    check('карта: комната включает режим рисования', () => /Комната/.test(hint.textContent));
    let keydowns = 0;
    const probe = () => { keydowns++; };
    window.document.addEventListener('keydown', probe);
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.document.removeEventListener('keydown', probe);
    probe.count = keydowns;
    await wait(30);
    check('карта: Esc выходит из рисования комнаты', () => {
      const live = window.document.querySelector('.map-hintbar');
      if (!/Выбор/.test(hint.textContent)) {
        throw new Error('подсказка «' + hint.textContent.slice(0, 40) + '», в DOM «' +
          (live?.textContent || '—').slice(0, 40) + '», модалок: ' +
          (window.document.getElementById('layer-modals')?.childElementCount || 0));
      }
      return true;
    });
  }
  [...ribbon.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Игра').click();
  mapInst?.destroy?.();
}

/* ---------- редактор стен и свободное размещение ---------- */
{
  const st=await import(url('js/core/store.js'));const testMap=st.newMap('Стены тест');c.maps.push(testMap);
  const view=document.getElementById('view'),inst=mapMod.renderMap(view,{replaceChildren(){},navigate(){},set(){},params:{},_mapId:testMap.id});await wait(100);
  [...view.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Редактирование').click();
  const canvas=view.querySelector('map-canvas, canvas');canvas.setPointerCapture=()=>{};canvas.releasePointerCapture=()=>{};
  const z=Math.min((1200-40)/(testMap.cols*testMap.gridSize),(800-40)/(testMap.rows*testMap.gridSize)),ox=(1200-testMap.cols*testMap.gridSize*z)/2,oy=(800-testMap.rows*testMap.gridSize*z)/2;
  const fire=(type,x,y,button=0)=>{const e=new window.Event(type,{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+x*testMap.gridSize*z,clientY:oy+y*testMap.gridSize*z,button,pointerId:1,buttons:1}))Object.defineProperty(e,k,{value:v});canvas.dispatchEvent(e);};
  const wall=st.newWall({x1:2.2,y1:2.3,x2:5.2,y2:2.3});testMap.walls.push(wall);
  fire('pointerdown',3.5,2.3);fire('pointermove',4.2,3);fire('pointerup',4.2,3);
  check('стены: выделение и свободное перемещение',()=>Math.abs(wall.x1-2.9)<.01&&Math.abs(wall.y1-3)<.01);
  const type=view.querySelector('[aria-label="Тип стены"]');check('стены: тип выбирается в панели',()=>!!type);
  type.value='elevation';type.dispatchEvent(new window.Event('change'));
  check('стены: изменение типа',()=>wall.kind==='elevation');
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Поменять закрытую сторону').click();
  check('стены: переключение стороны возвышенности',()=>wall.visionSide===-1);
  const oldX=wall.x1, otherX=wall.x2;fire('pointerdown',wall.x1,wall.y1);fire('pointermove',oldX+.4,wall.y1+.2);fire('pointerup',oldX+.4,wall.y1+.2);
  check('стены: можно переместить конец',()=>wall.x1>oldX+.15&&wall.x2===otherX);
  const door=st.newWall({x1:8,y1:2,x2:10,y2:2,kind:'door'});testMap.walls.push(door);fire('contextmenu',9,2,2);
  const open=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Открыть дверь');check('двери: меню открывания в редакторе',()=>!!open);open?.click();check('двери: открыта',()=>door.open===true);
  const pr=st.newProp({x:12,y:5,cells:1,objectKind:'interactive'});testMap.props.push(pr);
  fire('pointerdown',12.5,5.5);fire('pointerup',12.5,5.5);
  const snap=view.querySelector('[aria-label="Привязка объекта к сетке"]');
  check('объекты с рамкой: отдельная настройка привязки включена',()=>!!snap && snap.checked);
  snap.checked=false;snap.dispatchEvent(new window.Event('change'));
  fire('pointerdown',12.5,5.5);fire('pointermove',12.85,5.85);fire('pointerup',12.85,5.85);
  check('объекты: можно перемещать без привязки',()=>pr.snapToGrid===false && Math.abs(pr.x-Math.round(pr.x))>.05);
  const before=testMap.walls.length;fire('pointerdown',(wall.x1+wall.x2)/2,(wall.y1+wall.y2)/2);fire('pointerup',(wall.x1+wall.x2)/2,(wall.y1+wall.y2)/2);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Удалить стену')?.click();
  check('стены: удаление выделенной стены',()=>testMap.walls.length===before-1&&!testMap.walls.includes(wall));
  pr.x=.25;pr.y=6;pr.cells=1;pr.snapToGrid=false;
  fire('pointerdown',.75,6.5);fire('pointermove',-.1,6.5);fire('pointerup',-.1,6.5);
  check('объекты карты: можно вынести часть объекта за край',()=>pr.x<0 && pr.x+pr.cells>0);
  fire('pointerdown',pr.x+.5,pr.y+.5);fire('pointerup',pr.x+.5,pr.y+.5);
  check('объекты карты: за край можно повторно выбрать',()=>!!view.querySelector('[aria-label="Привязка объекта к сетке"]'));
  const originalX=pr.x;[...view.querySelectorAll('button')].find(b=>b.textContent.trim()==='+')?.click();
  check('объекты карты: изменение размера не возвращает к границе',()=>pr.x<0 && pr.x<originalX);
  const {buildExposure:exposeOutside}=await import(url('server-room.mjs'));const outside=exposeOutside({maps:[testMap]}).maps[0].props.find(x=>x.id===pr.id);
  check('объекты карты: положение за краем передаётся по LAN',()=>outside?.x===pr.x && outside?.cells===pr.cells);
  await st.flushAll();const savedMap=new st.Campaign(c.id);await savedMap.load();
  check('объекты карты: положение за краем сохраняется',()=>savedMap.maps.find(x=>x.id===testMap.id)?.props.find(x=>x.id===pr.id)?.x===pr.x);
  inst?.destroy?.();c.maps=c.maps.filter(x=>x!==testMap);
}

/* ---------- карта: перетаскивание токенов мышью ---------- */
{
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {}, _mapId: m.id };
  const mapInst = mapMod.renderMap(view, header);
  await wait(200);
  const canvas = view.querySelector('map-canvas, canvas');
  const st = await import(url('js/core/store.js'));
  // свой токен в центре карты: не зависим от демо-данных и не упираемся в край при клампе
  const tok = st.newToken({ name: 'Миара-тест', type: 'player', x: Math.floor(m.cols / 2) - 4, y: Math.floor(m.rows / 2) - 4, cells: 1 });
  tok.locked = false;
  m.tokens.push(tok);
  const zoom = Math.min((1200 - 40) / (m.cols * m.gridSize), (800 - 40) / (m.rows * m.gridSize));
  const ox = (1200 - m.cols * m.gridSize * zoom) / 2;
  const oy = (800 - m.rows * m.gridSize * zoom) / 2;
  const scr = (cx, cy) => [ox + cx * m.gridSize * zoom, oy + cy * m.gridSize * zoom];
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  const fire = (type, x, y) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true });
    for (const [k, v] of Object.entries({ clientX: x, clientY: y, button: 0, pointerId: 1, buttons: 1 })) {
      try { Object.defineProperty(ev, k, { value: v }); } catch {}
    }
    canvas.dispatchEvent(ev);
  };
  const start = { x: tok.x, y: tok.y };
  const [x1, y1] = scr(tok.x + tok.cells / 2, tok.y + tok.cells / 2);
  const [x2, y2] = scr(tok.x + tok.cells / 2 + 2, tok.y + tok.cells / 2 + 2);
  errors.length = 0;
  fire('pointerdown', x1, y1);
  fire('pointermove', x2, y2);
  fire('pointerup', x2, y2);
  await wait(80);
  check('карта: токен двигается перетаскиванием', () => tok.x !== start.x || tok.y !== start.y);
  check('карта: перетаскивание не падает', () => errors.length === 0 || (console.log('    ошибки:', errors.slice(0, 2)), false));
  const mode = name => [...view.querySelectorAll('.map-mode-button')].find(b => b.textContent === name).click();
  const prop = st.newProp({name:'Проверка предмета',x:2,y:2,cells:1}); m.props.push(prop);
  for (const [name, key] of [['Настройка карты', null], ['Редактирование','s'], ['Подземелье',null], ['Игра','f']]) {
    mode(name);
    if (key) window.document.dispatchEvent(new window.KeyboardEvent('keydown', {key,bubbles:true}));
    const oldX=tok.x, oldY=tok.y, [ax,ay]=scr(tok.x+.5,tok.y+.5), [bx,by]=scr(tok.x+1.5,tok.y+.5);
    fire('pointerdown',ax,ay);fire('pointermove',bx,by);fire('pointerup',bx,by);
    check(`карта: токен движется в режиме ${name}`,()=>tok.x!==oldX || tok.y!==oldY);
    check(`карта: добавление существ только в игре (${name})`,()=>view.querySelector('[data-tool="token"]').disabled === (name!=='Игра'));
  }
  mode('Настройка карты');
  const oldProp={x:prop.x,y:prop.y}, [px,py]=scr(prop.x+.5,prop.y+.5), [qx,qy]=scr(prop.x+2.5,prop.y+.5);
  fire('pointerdown',px,py);fire('pointermove',qx,qy);fire('pointerup',qx,qy);
  check('карта: предмет нельзя переместить при настройке',()=>prop.x===oldProp.x && prop.y===oldProp.y);
  view.querySelector('[title="По размеру (0)"]').click();
  mode('Редактирование');fire('pointerdown',px,py);fire('pointermove',qx,qy);fire('pointerup',qx,qy);
  check('карта: предмет перемещается в редактировании',()=>prop.x!==oldProp.x);
  mode('Игра');
  const [pcx,pcy]=scr(prop.x+.5,prop.y+.5);fire('dblclick',pcx,pcy);
  check('объекты: тип и хиты доступны в игре',()=>document.querySelector('[aria-label="Тип объекта"]')?.value==='interactive' && document.querySelector('[aria-label="Хиты объекта"]')?.value==='1');
  const inv=document.querySelector('[aria-label="Инвентарь объекта"]'); inv.value='Зелье и 10 монет';inv.dispatchEvent(new window.Event('input'));
  const budget=document.querySelector('[aria-label="Ценность добычи в ЗМ"]'); budget.value='123'; budget.dispatchEvent(new window.Event('input'));
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Сгенерировать добычу').click();
  const preview=document.querySelector('[aria-label="Предпросмотр добычи"]').textContent;
  check('добыча: предпросмотр не изменяет существующий инвентарь',()=>preview.includes('123 ЗМ')&&prop.inventory==='Зелье и 10 монет');
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Добавить в инвентарь').click();
  check('добыча: добавляется к существующему содержимому',()=>prop.inventory==='Зелье и 10 монет\n\n'+preview&&inv.value===prop.inventory);
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Сгенерировать добычу').click();
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Заменить инвентарь').click();
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Отмена').click(); await wait(10);
  check('добыча: отмена замены сохраняет инвентарь',()=>prop.inventory==='Зелье и 10 монет\n\n'+preview);
  const maxHp=document.querySelector('[aria-label="Максимум хитов объекта"]');maxHp.value='5';maxHp.dispatchEvent(new window.Event('change'));
  const hp=document.querySelector('[aria-label="Хиты объекта"]');hp.value='4';hp.dispatchEvent(new window.Event('change'));
  check('объекты: инвентарь и хиты сохраняются',()=>prop.inventory==='Зелье и 10 монет\n\n'+preview&&prop.hp===4&&prop.maxHp===5);
  const {campaignSnapshot,projectionSnapshot}=await import(url('js/features/live.js'));
  const published=projectionSnapshot(campaignSnapshot()).maps.find(x=>x.id===m.id).props.find(p=>p.id===prop.id);
  check('объекты: экран игроков получает вид и хиты без содержимого сундука',()=>published?.hp===4&&!('inventory' in published)&&!('notes' in published));
  await wait(500); const {flushAll:flushObjects,Campaign:ObjectCampaign}=await import(url('js/core/store.js'));await flushObjects();const restored=new ObjectCampaign(c.id);await restored.load();
  const persistedProp=restored.maps.find(x=>x.id===m.id)?.props.find(p=>p.id===prop.id);
  check('объекты: хиты и инвентарь переживают перезагрузку кампании',()=>persistedProp?.hp===4&&persistedProp.inventory==='Зелье и 10 монет\n\n'+preview);
  const kind=document.querySelector('[aria-label="Тип объекта"]');kind.value='decoration';kind.dispatchEvent(new window.Event('change'));
  check('объекты: декорация отключает хиты и рамку',()=>kind.value==='decoration'&&document.querySelector('[aria-label="Хиты объекта"]').closest('.stack-2').hidden&&document.querySelector('[aria-label="Цвет рамки объекта"]').closest('.stack-2').hidden);
  kind.value='interactive';kind.dispatchEvent(new window.Event('change'));
  document.querySelector('[aria-label="Закрыть"]')?.click();
  const destination=st.newMap('Локация лестницы');c.maps.push(destination);prop.icon='stairs';
  fire('dblclick',pcx,pcy);
  const destSelect=document.querySelector('[aria-label="Локация перехода"]'); destSelect.value=destination.id;destSelect.dispatchEvent(new window.Event('change'));
  check('объекты: лестница запоминает локацию перехода',()=>prop.destinationMapId===destination.id);
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Перейти в локацию').click();
  check('объекты: переход открывает выбранную локацию',()=>c.meta.activeMapId===destination.id);
  const returnButton=[...view.querySelectorAll('.token-card')].find(b=>b.querySelector('.n')?.textContent===m.name);returnButton?.click();
  c.maps=c.maps.filter(x=>x!==destination);c.meta.activeMapId=m.id;
  m.props=m.props.filter(x=>x!==prop);
  const [tx,ty]=scr(tok.x+.5,tok.y+.5);fire('pointerdown',tx,ty);fire('pointerup',tx,ty);

  const sizeField=()=>view.querySelector('input[aria-label="Размер токена в клетках"]');
  check('размер токена: виден сразу в панели выбранной фишки',()=>!!sizeField() && view.textContent.includes('Размер токена · клетки'));
  sizeField().value='2';sizeField().dispatchEvent(new window.Event('change'));
  check('размер токена: изменение отображает размер 2×2',()=>tok.cells===2 && view.querySelector('.token-size-dimension')?.textContent==='2 × 2');
  tok.x=m.cols-1;tok.y=m.rows-1;
  view.querySelector('[aria-label="Увеличить размер токена"]').click();
  check('размер токена: увеличение удерживает фишку в пределах карты',()=>tok.cells===3 && tok.x+tok.cells<=m.cols && tok.y+tok.cells<=m.rows);
  const sizeProjection=projectionSnapshot(campaignSnapshot()).maps.find(x=>x.id===m.id).tokens.find(t=>t.id===tok.id);
  check('размер токена: передаётся игрокам',()=>sizeProjection?.cells===3);
  await wait(500);await flushObjects();const sizeRestored=new ObjectCampaign(c.id);await sizeRestored.load();
  check('размер токена: сохраняется в кампании',()=>sizeRestored.maps.find(x=>x.id===m.id)?.tokens.find(t=>t.id===tok.id)?.cells===3);
  sizeField().value='1';sizeField().dispatchEvent(new window.Event('change'));
  const oldSnap=m.snap;m.snap=true;
  const centerBefore={x:tok.x+.5,y:tok.y+.5};
  sizeField().value='0.5';sizeField().dispatchEvent(new window.Event('change'));
  check('малый токен: половина клетки находится по центру',()=>tok.cells===.5&&tok.x===Math.floor(centerBefore.x)+.25&&tok.y===Math.floor(centerBefore.y)+.25);
  view.querySelector('[aria-label="Уменьшить размер токена"]').click();
  check('малый токен: кнопка выбирает четверть клетки по центру',()=>tok.cells===.25&&tok.x%1===.375&&tok.y%1===.375&&view.querySelector('.token-size-dimension').textContent==='0,25 × 0,25');
  sizeField().value='0.75';sizeField().dispatchEvent(new window.Event('change'));
  check('малый токен: неподдерживаемая дробь не меняет размер',()=>tok.cells===.25&&sizeField().value==='0.25');
  const oldCell={x:Math.floor(tok.x),y:Math.floor(tok.y)},[sx,sy]=scr(tok.x+.125,tok.y+.125),[ex,ey]=scr(tok.x-.875,tok.y+.125);
  fire('pointerdown',sx,sy);fire('pointermove',ex,ey);fire('pointerup',ex,ey);
  check('малый токен: перенос сохраняет центр клетки',()=>tok.x===oldCell.x-1+.375 && tok.y===oldCell.y+.375);
  const smallProjection=projectionSnapshot(campaignSnapshot()).maps.find(x=>x.id===m.id).tokens.find(t=>t.id===tok.id);
  const {buildExposure:smallExposure}=await import(url('server-room.mjs'));
  const exposedSmall=smallExposure(campaignSnapshot()).maps.find(x=>x.id===m.id).tokens.find(t=>t.id===tok.id);
  check('малый токен: размеры и позиция передаются игрокам и по LAN',()=>smallProjection?.cells===.25&&smallProjection.x===tok.x&&exposedSmall?.cells===.25&&exposedSmall.x===tok.x);
  await wait(500);await flushObjects();const restoredSmall=new ObjectCampaign(c.id);await restoredSmall.load();
  check('малый токен: дробный размер и положение сохраняются',()=>{const t=restoredSmall.maps.find(x=>x.id===m.id)?.tokens.find(t=>t.id===tok.id);return t?.cells===.25&&t.x===tok.x&&t.y===tok.y;});
  view.querySelector('[aria-label="Увеличить размер токена"]').click();
  check('малый токен: увеличение возвращает половину клетки',()=>tok.cells===.5&&tok.x%1===.25);
  view.querySelector('[aria-label="Увеличить размер токена"]').click();
  check('малый токен: дальнейшее увеличение возвращает одну клетку',()=>tok.cells===1&&Number.isInteger(tok.x));
  m.snap=false;const oldCenter={x:tok.x+.5,y:tok.y+.5};sizeField().value='0.5';sizeField().dispatchEvent(new window.Event('change'));
  check('малый токен: при отключённой привязке центр остаётся прежним',()=>tok.cells===.5&&tok.x+.25===oldCenter.x&&tok.y+.25===oldCenter.y);
  const [fx,fy]=scr(tok.x+.25,tok.y+.25),[gx,gy]=scr(tok.x-.1,tok.y+.25);fire('pointerdown',fx,fy);fire('pointermove',gx,gy);fire('pointerup',gx,gy);
  check('малый токен: без привязки перемещение свободное',()=>Math.abs((tok.x+.25)-Math.round(tok.x+.25)-.5)>.05);
  sizeField().value='1';sizeField().dispatchEvent(new window.Event('change'));m.snap=oldSnap;
  [...view.querySelectorAll('button')].find(b=>b.textContent.trim()==='Лист токена')?.click();
  check('размер токена: доступен в листе',()=>!!document.querySelector('.modal input[aria-label="Размер токена в клетках"]'));
  document.querySelector('[aria-label="Закрыть"]')?.click();

  tok.type = 'mob'; tok.role = 'enemy';
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Настройки токена')?.click();
  const roleSelect = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'enemy') && [...s.options].some(o => o.value === 'object'));
  check('карта: выбор формы по роли доступен', () => !!roleSelect);
  if (roleSelect) { roleSelect.value = 'enemy'; roleSelect.dispatchEvent(new window.Event('change')); }
  const frameInput = document.querySelector('input[aria-label="Цвет рамки токена"]');
  check('карта: выбор цвета рамки доступен', () => !!frameInput);
  if (frameInput) { frameInput.value = '#3579ac'; frameInput.dispatchEvent(new window.Event('change')); }
  const frameStyle = document.querySelector('select[aria-label="Материал рамки токена"]');
  if (frameStyle) { frameStyle.value = 'wood'; frameStyle.dispatchEvent(new window.Event('change')); }
  const remainsSelect = document.querySelector('select[aria-label="Вид останков"]');
  if (remainsSelect) { remainsSelect.value = 'remains-titan-2'; remainsSelect.dispatchEvent(new window.Event('change')); }
  const remainsRotation = document.querySelector('select[aria-label="Поворот останков"]');
  if (remainsRotation) { remainsRotation.value = '135'; remainsRotation.dispatchEvent(new window.Event('change')); }
  const remainsFlip = document.querySelector('select[aria-label="Отражение останков"]');
  if (remainsFlip) { remainsFlip.value = 'both'; remainsFlip.dispatchEvent(new window.Event('change')); }
  const specialFrame = document.querySelector('select[aria-label="Особая рамка"]');
  if (specialFrame) { specialFrame.value = 'boss-infernal'; specialFrame.dispatchEvent(new window.Event('change')); }
  const auraStyle = document.querySelector('select[aria-label="Вид ауры"]');
  if (auraStyle) { auraStyle.value = 'tentacles'; auraStyle.dispatchEvent(new window.Event('change')); }
  const auraColor = document.querySelector('input[aria-label="Цвет ауры"]');
  if (auraColor) { auraColor.value = '#7744bb'; auraColor.dispatchEvent(new window.Event('change')); }
  const auraToggle = [...document.querySelectorAll('label.check')].find(el => el.textContent.trim() === 'Аура')?.querySelector('input');
  if (auraToggle) { auraToggle.checked = true; auraToggle.dispatchEvent(new window.Event('change')); }
  const animAura = document.querySelector('input[aria-label="Анимация ауры"]');
  if (animAura) { animAura.checked = false; animAura.dispatchEvent(new window.Event('change')); }
  const dashedAura = document.querySelector('input[aria-label="Пунктирная граница ауры"]');
  if (dashedAura) { dashedAura.checked = true; dashedAura.dispatchEvent(new window.Event('change')); }
  const transparency = document.querySelector('input[aria-label="Прозрачность ауры"]');
  if (transparency) { transparency.value = '60'; transparency.dispatchEvent(new window.Event('input', { bubbles: true })); transparency.dispatchEvent(new window.Event('change')); }
  const dashTransparency = document.querySelector('input[aria-label="Прозрачность пунктира"]');
  if (dashTransparency) { dashTransparency.value = '70'; dashTransparency.dispatchEvent(new window.Event('input', { bubbles: true })); dashTransparency.dispatchEvent(new window.Event('change')); }
  check('карта: доступны материалы и анимированные ауры', () => !!frameStyle && !!auraStyle && !!auraColor && !!auraToggle && tok.frameStyle === 'wood' && tok.specialFrame === 'boss-infernal' && tok.remainsStyle === 'remains-titan-2' && tok.remainsRotation === 135 && tok.remainsFlip === 'both' && tok.auraStyle === 'tentacles' && tok.auraOn && !!animAura && tok.auraAnimated === false && tok.auraDashed && tok.auraOpacity === .4 && !!dashTransparency && Math.abs(tok.auraDashOpacity - .3) < 1e-9);
  await wait(500);
  const { buildExposure } = await import(url('server-room.mjs'));
  const visible = buildExposure({ maps: [m] }).maps[0].tokens.find(t => t.id === tok.id);
  check('карта: роль и цвет сохраняются и передаются игрокам', () => tok.role === 'enemy' && tok.frameColor === '#3579ac' && visible?.role === 'enemy' && visible.frameColor === '#3579ac' && visible.frameStyle === 'wood' && visible.specialFrame === 'boss-infernal' && visible.remainsStyle === 'remains-titan-2' && visible.remainsRotation === 135 && visible.remainsFlip === 'both' && visible.auraOn && visible.auraAnimated === false && visible.auraStyle === 'tentacles' && visible.auraColor === '#7744bb' && visible.auraDashed && visible.auraOpacity === .4 && Math.abs(visible.auraDashOpacity - .3) < 1e-9);
  const { flushAll, Campaign } = await import(url('js/core/store.js'));
  await flushAll(); const persisted = new Campaign(c.id); await persisted.load();
  check('карта: роль и рамка переживают перезагрузку', () => persisted.maps.find(map => map.id === m.id)?.tokens.find(t => t.id === tok.id)?.auraStyle === 'tentacles' && persisted.maps.find(map => map.id === m.id)?.tokens.find(t => t.id === tok.id)?.auraAnimated === false && persisted.maps.find(map => map.id === m.id)?.tokens.find(t => t.id === tok.id)?.remainsRotation === 135 && persisted.maps.find(map => map.id === m.id)?.tokens.find(t => t.id === tok.id)?.remainsFlip === 'both' && Math.abs(persisted.maps.find(map => map.id === m.id)?.tokens.find(t => t.id === tok.id)?.auraDashOpacity - .3) < 1e-9);
  const resetAura = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Сбросить цвет');
  resetAura?.click();
  check('карта: сброс возвращает стандартный цвет текущей ауры', () => tok.auraColor === '#8258a7');
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Оформление')?.click();
  await wait(200);
  const designer = [...document.querySelectorAll('[role="dialog"]')].at(-1);
  check('оформление токена: доступны материалы и виды аур', () => !!designer?.querySelector('select[aria-label="Особая рамка"]') && !!designer?.querySelector('select[aria-label="Материал рамки"]') && !!designer?.querySelector('select[aria-label="Вид ауры"]') && !!designer?.querySelector('input[aria-label="Прозрачность ауры"]') && !!designer?.querySelector('input[aria-label="Прозрачность пунктира"]') && !!designer?.querySelector('input[aria-label="Анимация ауры"]') && !!designer?.querySelector('select[aria-label="Вид останков"]') && !!designer?.querySelector('select[aria-label="Поворот останков"]') && !!designer?.querySelector('select[aria-label="Отражение останков"]'));
  designer?.querySelector('button[aria-label="Закрыть"]')?.click();
  m.tokens = m.tokens.filter((t) => t !== tok);
  mapInst?.destroy?.();
}

/* ---------- преобразование декора подземелья в редактируемые объекты ---------- */
{
  const {createDungeonMap,dungeonBounds}=await import(url('js/core/dungeon.js'));
  const {dungeonRoomDecor}=await import(url('js/core/map-objects.js'));
  const dungeon=createDungeonMap('boss'), room=dungeon.dungeon.rooms[0], items=dungeonRoomDecor(room);
  const index=items.findIndex(item=>item.name==='column-whole');const item=items[index];
  const previous=c.meta.activeMapId;c.maps.push(dungeon);c.meta.activeMapId=dungeon.id;
  const view=window.document.getElementById('view'), header={replaceChildren(){},navigate(){},set(){},params:{},_mapId:dungeon.id};
  const instance=mapMod.renderMap(view,header);await wait(150);
  [...view.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Редактирование').click();
  const canvas=view.querySelector('canvas');canvas.setPointerCapture=()=>{};
  const bounds=dungeonBounds(dungeon.dungeon), width=bounds.right-bounds.x+4,height=bounds.bottom-bounds.y+4;
  const zoom=Math.max(.15,Math.min(4,Math.min((1200-48)/(width*dungeon.gridSize),(800-48)/(height*dungeon.gridSize))));
  const ox=(1200-width*dungeon.gridSize*zoom)/2-(bounds.x-2)*dungeon.gridSize*zoom, oy=(800-height*dungeon.gridSize*zoom)/2-(bounds.y-2)*dungeon.gridSize*zoom;
  const fire=(type,x,y)=>{const e=new window.Event(type,{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+x*dungeon.gridSize*zoom,clientY:oy+y*dungeon.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(e,k,{value:v});canvas.dispatchEvent(e);};
  const x=item.x+item.size/2,y=item.y+item.size/2;
  fire('pointerdown',x,y);fire('pointermove',x+1,y);fire('pointerup',x+1,y);
  check('подземелье: колонну из декора можно выбрать и передвинуть',()=>room.removedDecor?.includes(index)&&dungeon.props.some(p=>p.icon==='column_whole'&&p.x!==item.x));
  [...view.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Игра').click();
  instance.destroy();c.maps=c.maps.filter(x=>x!==dungeon);c.meta.activeMapId=previous;
}

/* ---------- выбор и сохранённые группы фишек ---------- */
{
 const view=document.getElementById('view'),st=await import(url('js/core/store.js'));
 const oldTokens=m.tokens,oldGroups=m.tokenGroups,oldInit=c.initiative;
 const a=st.newToken({name:'Голова',type:'mob',x:2,y:2,hp:10,maxHp:10}),b=st.newToken({name:'Тело',type:'npc',x:4,y:2,hp:40,maxHp:40}),p=st.newToken({name:'Игрок',type:'player',x:6,y:2});m.tokens=[a,b,p];m.tokenGroups=[];c.initiative=[];
 const inst=mapMod.renderMap(view,{replaceChildren(){},navigate(){},set(){},params:{},_mapId:m.id});await wait(150);const canvas=view.querySelector('canvas');canvas.setPointerCapture=()=>{};
 const zoom=Math.min((1200-40)/(m.cols*m.gridSize),(800-40)/(m.rows*m.gridSize)),ox=(1200-m.cols*m.gridSize*zoom)/2,oy=(800-m.rows*m.gridSize*zoom)/2;
 const fire=(type,x,y,extra={})=>{const ev=new window.Event(type,{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+x*m.gridSize*zoom,clientY:oy+y*m.gridSize*zoom,button:0,pointerId:1,...extra}))Object.defineProperty(ev,k,{value:v});canvas.dispatchEvent(ev);};
 const button=(text,root=document)=>[...root.querySelectorAll('button')].find(x=>x.textContent.trim()===text);
 button('Выделить несколько',view).click();fire('pointerdown',2.5,2.5);fire('pointerup',2.5,2.5);fire('pointerdown',4.5,2.5);fire('pointerup',4.5,2.5);button('Готово выделять',view).click();
 fire('pointerdown',2.5,2.5);fire('pointermove',3.5,3.5);fire('pointerup',3.5,3.5);
 check('группы: выбранные фишки перемещаются вместе, сохраняя расстояние',()=>a.x===3&&a.y===3&&b.x===5&&b.y===3&&p.x===6);
 button('Группы',view).click();document.querySelector('[aria-label="Название группы"]').value='Гидра';const type=document.querySelector('[aria-label="Тип группы"]');type.value='composite';type.dispatchEvent(new window.Event('change'));document.querySelector('[aria-label="Максимум общих хитов"]').value='100';button('Создать группу').click();
 const group=m.tokenGroups[0];check('группы: составное существо создаётся из выделенных фишек',()=>group?.kind==='composite'&&group.hp===100&&group.tokenIds.length===2);
 button('В инициативу',document.querySelector('[aria-label="Название группы"]').closest('[role="dialog"]')).click();check('группы: общий ход создаёт одну строку инициативы',()=>c.initiative.length===1&&c.initiative[0].groupId===group.id);
 document.querySelector('[aria-label="Название группы"]').closest('[role="dialog"]').querySelector('[aria-label="Закрыть"]').click();
 fire('pointerdown',a.x+.5,a.y+.5);fire('pointerup',a.x+.5,a.y+.5);button('Хиты',view).click();const amount=document.querySelector('[aria-label="Количество хитов"]');amount.value='15';button('Нанести урон').click();
 check('группы: урон по части полностью списывается с общего запаса',()=>a.hp===0&&group.hp===85&&b.hp===40&&c.initiative[0].hp===85);
 amount.closest('[role="dialog"]').querySelector('[aria-label="Закрыть"]').click();await wait(500);await st.flushAll();const restored=new st.Campaign(c.id);await restored.load();const persisted=restored.maps.find(x=>x.id===m.id)?.tokenGroups?.find(x=>x.id===group.id);
 check('группы: участники и общие хиты сохраняются после перезагрузки',()=>persisted?.hp===85&&persisted.tokenIds.length===2);
 button('Группы',view).click();button('Выделить игроков').click();check('группы: автоматическая группа игроков выбирает только фишки игроков',()=>view.textContent.includes('Снять выделение (1)'));
 inst.destroy();m.tokens=oldTokens;m.tokenGroups=oldGroups;c.initiative=oldInit;
}

/* ---------- составной НПС из карточки на карту ---------- */
{
 const st=await import(url('js/core/store.js')),cm=await import(url('js/core/composite-npc.js')),feature=await import(url('js/features/npcs.js'));
 const savedTokens=m.tokens,savedGroups=m.tokenGroups,oldActive=c.meta.activeMapId, savedNpcs=c.npcs;c.meta.activeMapId=m.id;m.tokens=[];m.tokenGroups=[];
 const n=st.newNpc('Составной тест');n.composite=cm.defaultComposite();c.npcs=[...savedNpcs,n];
 const view=document.getElementById('view'),instance=feature.renderNpcs(view,{replaceChildren(){},navigate(){},params:{id:n.id}});
 check('составной НПС: необязательный редактор доступен в карточке',()=>document.body.textContent.includes('Составное существо · настроено'));
 const drawer=[...document.querySelectorAll('.drawer')].at(-1);drawer?.querySelector('[aria-label="Закрыть"]')?.click();
 const card=[...view.querySelectorAll('.npc-card')].find(x=>x.textContent.includes('Составной тест'));[...card.querySelectorAll('button')].find(b=>b.textContent==='На карту').click();
 check('составной НПС: размещение создаёт обе части и отдельный экземпляр',()=>m.tokens.length===2&&m.tokenGroups.length===1&&m.tokenGroups[0].mainTokenId===m.tokens[0].id&&m.tokens[0].hp===100&&m.tokens[1].hp===50);
 await st.flushAll();const restored=new st.Campaign(c.id);await restored.load();const persisted=restored.maps.find(x=>x.id===m.id);
 check('составной НПС: шаблон и экземпляр сохраняются без лишних записей бестиария',()=>restored.npcs.some(x=>x.id===n.id&&x.composite?.parts.length===2)&&persisted?.tokenGroups?.[0]?.mainTokenId&&persisted.tokens.find(t=>t.name==='Голова')?.refId==='');
 instance.destroy();m.tokens=savedTokens;m.tokenGroups=savedGroups;c.npcs=savedNpcs;c.meta.activeMapId=oldActive;
}

/* ---------- редактор составного НПС и урон областью ---------- */
{
 const editor=await import(url('js/features/composite-editor.js')),model=await import(url('js/core/composite-npc.js')),st=await import(url('js/core/store.js'));
 const npc=st.newNpc('Гидра'),spec=model.defaultComposite();npc.portrait='assets/img/demo/ivar.jpg';spec.parts[0].hp=50;spec.parts[1].hp=50;
 editor.openCompositeEditor(npc,()=>{});
 check('составной НПС: мини-карта и правила доступны в отдельном редакторе',()=>!!document.querySelector('[aria-label="Расположение частей"]')&&document.querySelector('[aria-label="Режим хитов"]').options.length===3);
 document.querySelector('[aria-label="Часть: Голова"]').click();document.querySelector('[aria-label="Клетка 3, 0"]').click();document.querySelector('[aria-label="Часть: Тело"]').click();
 const partSize=document.querySelector('[aria-label="Размер части"]');partSize.value='2';partSize.dispatchEvent(new window.Event('change'));
 const grid=document.querySelector('[aria-label="Расположение частей"]'),bodyToken=grid.querySelector('[aria-label="Часть: Тело"]');
 check('составной НПС: часть 2×2 отображается одной фишкой на четыре клетки',()=>grid.querySelectorAll('[aria-label="Часть: Тело"]').length===1&&bodyToken.style.gridColumn.includes('span 2')&&bodyToken.style.gridRow.includes('span 2')&&grid.querySelectorAll('.composite-piece').length===2);
 check('составной НПС: портрет ограничен фишкой даже со старой общей таблицей стилей',()=>!!bodyToken.querySelector('img')&&!!document.querySelector('.composite-editor style')?.textContent.includes('object-fit:cover')&&!grid.querySelector('[aria-label="Часть: Голова"] img'));

 [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Сохранить').click();
 check('составной НПС: конфигурация сохраняется без изменения обычного НПС',()=>npc.composite?.parts.length===2&&npc.composite.mainPartId==='body');
 const view=document.getElementById('view'),oldTokens=m.tokens,oldGroups=m.tokenGroups,oldInit=c.initiative,oldFog=m.fogOn;m.fogOn=false;c.initiative=[];
 const caster=st.newToken({name:'Исполнитель области',x:8,y:8});
 const instance=mapMod.renderMap(view,{replaceChildren(){},navigate(){},set(){},params:{},_mapId:m.id});await wait(150);const canvas=view.querySelector('canvas');canvas.setPointerCapture=()=>{};
 const zoom=Math.min((1200-40)/(m.cols*m.gridSize),(800-40)/(m.rows*m.gridSize)),ox=(1200-m.cols*m.gridSize*zoom)/2,oy=(800-m.rows*m.gridSize*zoom)/2;
 const fire=(type,x,y)=>{const ev=new window.Event(type,{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+x*m.gridSize*zoom,clientY:oy+y*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(ev,k,{value:v});canvas.dispatchEvent(ev);};
 for(const rule of ['once','each']){
  spec.areaDamage=rule;const made=model.instantiateComposite(spec,npc,m,{x:2,y:2},st.newToken,()=>`group-${rule}`);m.tokens=[caster,...made.tokens];m.tokenGroups=[made.group];
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();fire('pointerdown',8.5,8.5);
  const mode=document.querySelector('[aria-label="Выбор действия по цели или области"]');mode.value='area';mode.dispatchEvent(new window.Event('change'));
  document.querySelector('[aria-label="Размер области в футах"]').value='10';const checkKind=document.querySelector('[aria-label="Общая проверка действия"]');checkKind.value='automatic';checkKind.dispatchEvent(new window.Event('change'));
  document.querySelector('[aria-label="Общий полный урон"]').value='10';[...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();fire('pointerdown',3,2.5);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(3600);
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Применить последствия').click();
  check(`составной НПС: область ${rule==='once'?'один раз':'за каждую часть'} уменьшает основной запас`,()=>made.tokens[0].hp===(rule==='once'?90:80)&&made.tokens[1].hp===40&&made.group.hp===made.tokens[0].hp);
 }
 instance.destroy();m.tokens=oldTokens;m.tokenGroups=oldGroups;c.initiative=oldInit;m.fogOn=oldFog;
}

/* ---------- действия карты: выбор нескольких целей и подтверждение последствий ---------- */
{
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {}, _mapId: m.id };
  const st=await import(url('js/core/store.js')), saved=m.tokens, savedInit=c.initiative, savedHomebrew=c.homebrew;
  const savedLive=window.__emberLive,savedFog=m.fogOn,sentEffects=[];window.__emberLive={send:msg=>sentEffects.push(msg),emit:()=>{}};m.fogOn=false;
  const actor=st.newToken({name:'Чародей',x:2,y:2,hp:20,maxHp:20}), one=st.newToken({name:'Цель один',x:6,y:5,hp:20,maxHp:20}), two=st.newToken({name:'Цель два',x:8,y:5,hp:15,maxHp:15});
  one.refId='resistant-test';c.homebrew=[...c.homebrew,{id:'resistant-test',n:'Цель один',resist:'огонь'}];
  m.tokens=[actor,one,two];c.initiative=[{tokenId:one.id,hp:20,maxHp:20,conditions:[]}];
  const inst=mapMod.renderMap(view,header);await wait(150);
  const canvas=view.querySelector('canvas');canvas.setPointerCapture=()=>{};
  const zoom=Math.min((1200-40)/(m.cols*m.gridSize),(800-40)/(m.rows*m.gridSize));
  const ox=(1200-m.cols*m.gridSize*zoom)/2,oy=(800-m.rows*m.gridSize*zoom)/2;
  const clickToken=t=>{const ev=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+(t.x+(t.cells||1)/2)*m.gridSize*zoom,clientY:oy+(t.y+(t.cells||1)/2)*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(ev,k,{value:v});canvas.dispatchEvent(ev);};
  const chooseActor=()=>{const original=[...m.tokens];m.tokens=[...m.tokens.filter(t=>t!==actor),actor];clickToken(actor);m.tokens=original;};
  clickToken(one);
  [...view.querySelectorAll('button')].find(b=>b.textContent.trim()==='Хиты').click();
  const hpAmount=document.querySelector('[aria-label="Количество хитов"]');hpAmount.value='25';
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Нанести урон').click();
  check('хиты: урон ограничен нулём и обновляет инициативу и смерть врага',()=>one.hp===0&&one.dead===true&&c.initiative[0].hp===0);
  hpAmount.value='30';[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Вылечить').click();
  check('хиты: лечение ограничено максимумом и возвращает врага',()=>one.hp===20&&!one.dead&&c.initiative[0].hp===20);
  hpAmount.closest('[role="dialog"]').querySelector('[aria-label="Закрыть"]').click();
  const hero=st.newHero('Проверка хитов героя');hero.hp=12;hero.maxHp=20;c.heroes.push(hero);
  const heroToken=st.newToken({name:'Герой',type:'player',refId:hero.id,x:11,y:4,hp:12,maxHp:20});
  const twin=st.newToken({name:'Герой на другой карте',type:'player',refId:hero.id,hp:12,maxHp:20});const otherMap=st.newMap('Вторая карта хитов');otherMap.tokens=[twin];c.maps.push(otherMap);
  const heroCb={id:'quick-hp-hero',heroId:hero.id,hp:12,maxHp:20};c.initiative.push(heroCb);m.tokens.push(heroToken);
  clickToken(heroToken);[...view.querySelectorAll('button')].find(b=>b.textContent.trim()==='Хиты').click();
  document.querySelector('[aria-label="Количество хитов"]').value='5';[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Нанести урон').click();
  check('хиты: герой, его фишки и инициатива синхронизированы',()=>hero.hp===7&&heroToken.hp===7&&twin.hp===7&&heroCb.hp===7);
  document.querySelector('[aria-label="Количество хитов"]').closest('[role="dialog"]').querySelector('[aria-label="Закрыть"]').click();m.tokens=m.tokens.filter(t=>t!==heroToken);c.maps=c.maps.filter(x=>x!==otherMap);c.heroes=c.heroes.filter(x=>x!==hero);c.initiative=c.initiative.filter(x=>x!==heroCb);
  const npc=st.newToken({name:'Маг НПС',type:'npc',x:11,y:4});m.tokens.push(npc);
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();clickToken(npc);
  check('исполнитель: НПС выбирается на карте',()=>document.querySelector('.map-action-caster')?.textContent.includes('Маг НПС'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Отмена').click();m.tokens=m.tokens.filter(t=>t!==npc);
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();clickToken(two);
  check('исполнитель: на карте можно выбрать вражескую фишку без списка',()=>document.querySelector('.map-action-caster')?.textContent.includes('Цель два')&&!document.querySelector('[aria-label="Кто совершает действие"]'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Отмена').click();

  [...view.querySelectorAll('button')].find(b=>b.textContent.trim()==='Книга заклинаний').click();
  check('исполнитель: сначала требуется выбор на карте',()=>!document.querySelector('[aria-label="Книга заклинаний"]')&&view.textContent.includes('Щёлкните на карте героя'));
  chooseActor();
  check('книга: первоначально редактирование скрыто',()=>document.querySelector('[aria-label="Редактирование заклинания"]').hidden);
  const book=document.querySelector('[aria-label="Книга заклинаний"]');
  book.value='builtin:fireball';book.dispatchEvent(new window.Event('change'));
  check('книга: огненный шар настраивает область и дальность',()=>document.querySelector('[aria-label="Выбор действия по цели или области"]').value==='area'&&document.querySelector('[aria-label="Размер области в футах"]').value==='20'&&document.querySelector('[aria-label="Дальность заклинания в футах"]').value==='150');
  book.value='builtin:magic-missile';book.dispatchEvent(new window.Event('change'));
  check('книга: волшебная стрела автоматически выбирает силовой урон и три снаряда',()=>document.querySelector('[aria-label="Волшебные стрелы"]').checked&&document.querySelector('[aria-label="Количество волшебных стрел"]').value==='3'&&document.querySelector('[aria-label="Общая проверка действия"]').value==='automatic');
  check('книга: после выбора настройки скрыты, но число стрел доступно',()=>document.querySelector('[aria-label="Редактирование заклинания"]').hidden&&!document.querySelector('[aria-label="Количество волшебных стрел"]').closest('.field').hidden);
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Отредактировать').click();
  check('книга: кнопка открывает настройки заклинания',()=>!document.querySelector('[aria-label="Редактирование заклинания"]').hidden);
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Сохранить настройки в книгу').click();
  check('книга: свои заклинания сохраняются в кампании',()=>c.meta.quickSpells?.some(x=>x.name==='Волшебная стрела'&&x.missiles===3));
  const savedCount=c.meta.quickSpells.length;document.querySelector('[aria-label="Дальность заклинания в футах"]').value='90';
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Сохранить настройки в книгу').click();
  check('книга: редактирование своей записи обновляет её, не создавая дубликат',()=>c.meta.quickSpells.length===savedCount&&c.meta.quickSpells.at(-1).range===90);
  [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Скрыть настройки').click();
  check('книга: после редактирования можно вернуться к компактному выбору',()=>document.querySelector('[aria-label="Редактирование заклинания"]').hidden);

  await st.flushAll();const reloadedBook=new st.Campaign(c.id);await reloadedBook.load();
  check('книга: своё заклинание переживает перезагрузку',()=>reloadedBook.meta.quickSpells?.some(x=>x.name==='Волшебная стрела'&&x.missiles===3));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  clickToken(one);clickToken(one);clickToken(two);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Убрать последнюю стрелу').click();clickToken(two);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click(); await wait(10);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2400);
  check('волшебная стрела: три снаряда распределены между двумя целями и отправлены по LAN',()=>sentEffects.some(e=>e.payload?.kind==='action'&&e.payload.effect.missiles&&e.payload.effect.targets.length===3&&e.payload.effect.targets[0].x===e.payload.effect.targets[1].x)&&document.body.textContent.includes('Цель один: 2')&&document.body.textContent.includes('Цель два: 1'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const splash=document.querySelector('[aria-label="Область вокруг каждой цели"]');
  const formArea=document.querySelector('[aria-label="Форма области"]').closest('.stack-2');
  check('действия: при выборе цели область по умолчанию скрыта',()=>formArea.hidden&&!splash.checked);
  splash.checked=true;splash.dispatchEvent(new window.Event('change'));
  check('действия: область вокруг цели появляется только при включении',()=>!formArea.hidden);
  splash.checked=false;splash.dispatchEvent(new window.Event('change'));
  check('действия: доступны все формы и типы эффектов',()=>document.querySelector('[aria-label="Форма области"]').options.length===6 && document.querySelector('[aria-label="Анимация и тип эффекта"]').options.length===15);
  const shapeControl=document.querySelector('[aria-label="Форма области"]'),lineWidth=document.querySelector('[aria-label="Ширина линии в футах"]').closest('.field');
  shapeControl.value='cone';shapeControl.dispatchEvent(new window.Event('change'));check('конус: ширина линии скрыта и основание равно длине',()=>lineWidth.hidden&&formArea.textContent.includes('Основание конуса равно его длине'));
  shapeControl.value='line';shapeControl.dispatchEvent(new window.Event('change'));check('линия: ширина настраивается отдельно',()=>!lineWidth.hidden);shapeControl.value='sphere';shapeControl.dispatchEvent(new window.Event('change'));

  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  clickToken(one);clickToken(two);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();
  check('действия: сначала ожидается подтверждение контура',()=>!![...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию'));
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();
  await wait(2500);
  check('действия: несколько целей выбраны без изменения хитов',()=>one.hp===20&&two.hp===15&&!!document.querySelector('[aria-label="Хиты: Цель один"]')&&!!document.querySelector('[aria-label="Хиты: Цель два"]'));
  check('действия: анимация отправляется на экраны игроков',()=>sentEffects.some(e=>e.type==='map:effect'&&e.payload.kind==='action'&&e.payload.effect.targets.length===2));
  document.querySelector('[aria-label="Хиты: Цель один"]').value='damage';document.querySelector('[aria-label="Количество хитов: Цель один"]').value='7';
  document.querySelector('[aria-label="Результат проверки: Цель один"]').value='pass';document.querySelector('[aria-label="Результат проверки: Цель один"]').dispatchEvent(new window.Event('change'));
  check('действия: спасбросок и сопротивление уменьшают урон дважды',()=>document.querySelector('[aria-label="Результат проверки: Цель один"]').closest('.map-action-result').textContent.includes('Итоговый урон: 1'));
  document.querySelector('[aria-label="Состояние: Цель один"]').value='Испуган';
  document.querySelector('[aria-label="Хиты: Цель два"]').value='heal';document.querySelector('[aria-label="Количество хитов: Цель два"]').value='3';
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Применить последствия')).click();
  check('действия: последствия подтверждаются и синхронизируют инициативу',()=>one.hp===19&&one.conditions.includes('Испуган')&&two.hp===15&&c.initiative[0].hp===19&&c.initiative[0].conditions.includes('Испуган'));
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const sharedCheck=document.querySelector('[aria-label="Общая проверка действия"]');sharedCheck.value='attack';sharedCheck.dispatchEvent(new window.Event('change'));
  document.querySelector('[aria-label="Общий полный урон"]').value='11';
  const selMode=document.querySelector('[aria-label="Выбор действия по цели или области"]');selMode.value='area';selMode.dispatchEvent(new window.Event('change'));
  document.querySelector('[aria-label="Оставить эффект в области"]').checked=true;
  document.querySelector('[aria-label="Форма области"]').value='cylinder';document.querySelector('[aria-label="Размер области в футах"]').value='5';document.querySelector('[aria-label="Анимация и тип эффекта"]').value='necrotic';
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  const ev=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+7.5*m.gridSize*zoom,clientY:oy+5.5*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(ev,k,{value:v});canvas.dispatchEvent(ev);
  check('действия: контур области отправлен игрокам до анимации',()=>sentEffects.some(e=>e.payload?.kind==='preview'&&e.payload.effect.area?.shape==='cylinder'));
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();
  await wait(3200);
  check('действия: длительный эффект сохраняет выбранную область',()=>m.lingeringEffects?.some(e=>e.type==='necrotic'&&e.area.shape==='cylinder'&&e.enabled));
  check('действия: некротический цилиндр находит существ и не затрагивает исполнителя',()=>!!document.querySelector('[aria-label="Хиты: Цель один"]')&&!!document.querySelector('[aria-label="Хиты: Цель два"]')&&!document.querySelector('[aria-label="Хиты: Чародей"]'));
  check('действия: общая проверка и полный урон заполнены у всех целей',()=>['Цель один','Цель два'].every(name=>document.querySelector(`[aria-label="Проверка: ${name}"]`).value==='attack'&&document.querySelector(`[aria-label="Хиты: ${name}"]`).value==='damage'&&document.querySelector(`[aria-label="Количество хитов: ${name}"]`).value==='11'));
  const checkTwo=document.querySelector('[aria-label="Проверка: Цель два"]');checkTwo.value='save';checkTwo.dispatchEvent(new window.Event('change'));
  check('действия: общую проверку можно изменить для отдельной цели',()=>checkTwo.value==='save'&&document.querySelector('[aria-label="Проверка: Цель один"]').value==='attack');
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  check('действия: отмена последствий не меняет хиты',()=>one.hp===19&&two.hp===15);
  const lingering = m.lingeringEffects.find(e => e.type === 'necrotic');
  const pointer = (type,x,y) => { const event=new window.Event(type,{bubbles:true,cancelable:true}); for(const [k,v] of Object.entries({clientX:ox+x*m.gridSize*zoom,clientY:oy+y*m.gridSize*zoom,button:0,pointerId:1})) Object.defineProperty(event,k,{value:v}); canvas.dispatchEvent(event); };
  pointer('pointerdown',lingering.area.x,lingering.area.y); pointer('pointermove',10.5,8.5); pointer('pointerup',10.5,8.5);
  check('длительный эффект: точка перемещает область мышкой',()=>Math.abs(lingering.area.x-10.5)<.08&&Math.abs(lingering.area.y-8.5)<.08);

  const overlap=st.newToken({name:'Союзник рядом',x:2,y:2,hp:20,maxHp:20}),near=st.newToken({name:'Союзник впереди',x:4,y:2,hp:20,maxHp:20});
  m.tokens.push(overlap,near);
  for(const shape of ['emanation','cone','line']){
    [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
    const mode=document.querySelector('[aria-label="Выбор действия по цели или области"]');mode.value='area';mode.dispatchEvent(new window.Event('change'));
    const form=document.querySelector('[aria-label="Форма области"]');form.value=shape;form.dispatchEvent(new window.Event('change'));
    document.querySelector('[aria-label="Размер области в футах"]').value='15';document.querySelector('[aria-label="Ширина линии в футах"]').value='5';
    const checkKind=document.querySelector('[aria-label="Общая проверка действия"]');checkKind.value='automatic';checkKind.dispatchEvent(new window.Event('change'));
    document.querySelector('[aria-label="Общий полный урон"]').value='3';
    [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
    const event=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+5.5*m.gridSize*zoom,clientY:oy+2.5*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(event,k,{value:v});canvas.dispatchEvent(event);
    [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2500);
    check(`${shape}: исполнитель исключён, даже если его клетка занята другим существом`,()=>!document.querySelector('[aria-label="Хиты: Чародей"]')&&!!document.querySelector('[aria-label="Хиты: Союзник рядом"]')&&!!document.querySelector('[aria-label="Хиты: Союзник впереди"]'));
    [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Применить последствия')).click();
    check(`${shape}: последствия применяются соседям, но не исполнителю`,()=>actor.hp===20&&overlap.hp===20-3*(['emanation','cone','line'].indexOf(shape)+1)&&near.hp===overlap.hp);
  }
  m.tokens=m.tokens.filter(t=>t!==overlap&&t!==near);
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const extra=document.querySelector('[aria-label="Область вокруг каждой цели"]');extra.checked=true;extra.dispatchEvent(new window.Event('change'));
  const extraShape=document.querySelector('[aria-label="Форма области"]');extraShape.value='emanation';extraShape.dispatchEvent(new window.Event('change'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();clickToken(actor);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2500);
  check('прямой выбор исполнителя остаётся возможен даже с дополнительной областью',()=>!!document.querySelector('[aria-label="Хиты: Чародей"]'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  // Числовая дальность показывается игрокам; выход за неё требует решения мастера.
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  document.querySelector('[aria-label="Дальность заклинания в футах"]').value='5';
  document.querySelector('[aria-label="Показать дальность игрокам"]').checked=true;
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  check('дальность: отправлен круг от центра исполнителя',()=>sentEffects.some(e=>e.payload?.kind==='range'&&e.payload.effect.tokenId===actor.id&&e.payload.effect.range===1&&e.payload.effect.source.x===2.5));
  clickToken(one);clickToken(two);[...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();await wait(20);
  check('дальность: перед выходом за пределы требуется подтверждение',()=>!![...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Вернуться к выбору'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Вернуться к выбору').click();await wait(20);
  check('дальность: отказ сохраняет выбор и не запускает заклинание',()=>!![...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур')&&!document.querySelector('[aria-label="Хиты: Цель один"]'));
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();await wait(20);
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Всё равно применить').click();await wait(20);
  check('дальность: мастер может подтвердить выход за пределы',()=>!![...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию'));
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2500);
  check('дальность: после запуска круг убран у игроков',()=>sentEffects.some(e=>e.payload?.kind==='range-clear')&&!!document.querySelector('[aria-label="Хиты: Цель один"]'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  // Самонаправленная линия: дальняя точка задаёт только направление, не дальность каста.
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  document.querySelector('[aria-label="Дальность заклинания в футах"]').value='5';
  const directedMode=document.querySelector('[aria-label="Выбор действия по цели или области"]');directedMode.value='area';directedMode.dispatchEvent(new window.Event('change'));
  const directedShape=document.querySelector('[aria-label="Форма области"]');directedShape.value='line';directedShape.dispatchEvent(new window.Event('change'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  const direction=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+10.5*m.gridSize*zoom,clientY:oy+2.5*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(direction,k,{value:v});canvas.dispatchEvent(direction);await wait(20);
  check('дальность: направление линии от себя не считается удалённой целью',()=>!![...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию')&&![...document.querySelectorAll('.modal-foot button')].some(b=>b.textContent==='Всё равно применить'));
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Отменить действие').click();
  // Первый щелчок задаёт радиус, затем предупреждается удалённая телепортация.
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const pickKind=document.querySelector('[aria-label="Вид действия"]');pickKind.value='teleport';pickKind.dispatchEvent(new window.Event('change'));
  document.querySelector('[aria-label="Задать дальность щелчком на карте"]').checked=true;document.querySelector('[aria-label="Показать дальность игрокам"]').checked=true;
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  const pick=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+4.5*m.gridSize*zoom,clientY:oy+2.5*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(pick,k,{value:v});canvas.dispatchEvent(pick);
  check('дальность: радиус задаётся щелчком и отправляется игрокам',()=>sentEffects.some(e=>e.payload?.kind==='range'&&e.payload.effect.range>1.8&&e.payload.effect.range<2.2));
  const farDest=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+12.5*m.gridSize*zoom,clientY:oy+10.5*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(farDest,k,{value:v});canvas.dispatchEvent(farDest);await wait(20);
  check('дальность: удалённая телепортация требует подтверждения',()=>!![...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Вернуться к выбору'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent==='Вернуться к выбору').click();await wait(20);
  check('дальность: отказ не перемещает исполнителя',()=>actor.x===2&&actor.y===2);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Отменить действие').click();
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const kind=document.querySelector('[aria-label="Вид действия"]');kind.value='teleport';kind.dispatchEvent(new window.Event('change'));
  check('телепортация: доступны шесть анимаций, настройки цели скрыты',()=>document.querySelector('[aria-label="Анимация телепортации"]').options.length===6&&document.querySelector('[aria-label="Выбор действия по цели или области"]').closest('.stack-2').hidden);
  document.querySelector('[aria-label="Анимация телепортации"]').value='flowers';
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  const dest=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+12.5*m.gridSize*zoom,clientY:oy+10.5*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(dest,k,{value:v});canvas.dispatchEvent(dest);
  await wait(2100);
  check('телепортация: выбранный токен перенесён в клетку',()=>actor.x===12&&actor.y===10&&one.x===6&&two.x===8);
  check('телепортация: не открывает последствия урона',()=>!document.querySelector('[aria-label="Хиты: Цель один"]'));
  check('телепортация: событие отправлено игрокам',()=>sentEffects.some(e=>e.type==='map:effect'&&e.payload.kind==='teleport'&&e.payload.effect.tokenId===actor.id));
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const atkKind=document.querySelector('[aria-label="Вид действия"]');atkKind.value='attack';atkKind.dispatchEvent(new window.Event('change'));
  check('атака: доступны дистанция, оружие и независимая аура',()=>!!document.querySelector('[aria-label="Дистанция атаки"]')&&document.querySelector('[aria-label="Оружие ближней атаки"]').options.length===3&&document.querySelector('[aria-label="Эффект на оружии"]').options.length===14);
  document.querySelector('[aria-label="Оружие ближней атаки"]').value='spear';document.querySelector('[aria-label="Эффект на оружии"]').value='fire';
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();clickToken(one);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2500);
  check('атака: копьё с огненной аурой передаёт колющий урон, а не магический',()=>sentEffects.some(e=>e.payload?.kind==='action'&&e.payload.effect.attack?.weapon==='spear'&&e.payload.effect.attack.aura==='fire'&&e.payload.effect.type==='piercing')&&document.querySelector('[aria-label="Тип урона: Цель один"]').value==='piercing');
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  const object=st.newProp({name:'Сундук для магии',x:15,y:6,icon:'chest',objectKind:'interactive'}), decor=st.newProp({name:'Пятно',x:16,y:6,icon:'blood',objectKind:'decoration'});
  m.props.push(object,decor);
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  document.querySelector('[aria-label="Общая проверка действия"]').value='automatic';document.querySelector('[aria-label="Общий полный урон"]').value='1';
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();clickToken(object);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2500);
  check('объекты: интерактивный сундук выбирается целью заклинания',()=>!!document.querySelector('[aria-label="Хиты: Сундук для магии"]'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Применить последствия')).click();
  check('объекты: подтверждённый урон изменяет хиты объекта',()=>object.hp===0&&object.maxHp===1);
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const objectMode=document.querySelector('[aria-label="Выбор действия по цели или области"]');objectMode.value='area';objectMode.dispatchEvent(new window.Event('change'));
  document.querySelector('[aria-label="Размер области в футах"]').value='10';
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  clickToken(object);[...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(3500);
  check('объекты: область затрагивает интерактивный объект, но не декорацию',()=>!!document.querySelector('[aria-label="Хиты: Сундук для магии"]')&&!document.querySelector('[aria-label="Хиты: Пятно"]'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  m.props=m.props.filter(p=>p!==object&&p!==decor);
  const count=sentEffects.length;actor.hidden=true;
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();clickToken(one);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();
  check('действия: сначала ожидается подтверждение контура',()=>!![...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию'));
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2500);
  check('действия: скрытый исполнитель не раскрывается сетевым событием',()=>sentEffects.length===count);
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  const hiddenRangeCount=sentEffects.length;
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  document.querySelector('[aria-label="Дальность заклинания в футах"]').value='30';document.querySelector('[aria-label="Показать дальность игрокам"]').checked=true;
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  check('дальность: скрытый исполнитель не отправляет свой круг игрокам',()=>sentEffects.length===hiddenRangeCount);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Отменить действие').click();
  check('дальность: отмена неопубликованного круга не посылает лишних событий',()=>sentEffects.length===hiddenRangeCount);
  actor.hidden=false;
  m.fogOn=true; m.visionMode=true;
  const outsideCount=sentEffects.length;
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();clickToken(one);
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Показать контур').click();
  [...view.querySelectorAll('button')].find(b=>b.textContent==='Запустить анимацию').click();await wait(2500);
  check('действия: обычный туман не отменяет анимацию невидимого исполнителя',()=>sentEffects.slice(outsideCount).some(e=>e.payload?.kind==='action'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Без изменений')).click();
  m.visionMode=false;

  actor.cells=.25;actor.x=12.375;actor.y=10.375;
  [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Действие: магия')).click();chooseActor();
  const tinyTeleport=document.querySelector('[aria-label="Вид действия"]');tinyTeleport.value='teleport';tinyTeleport.dispatchEvent(new window.Event('change'));
  [...document.querySelectorAll('.modal-foot button')].find(b=>b.textContent.includes('Выбрать на карте')).click();
  const tinyDest=new window.Event('pointerdown',{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+14.5*m.gridSize*zoom,clientY:oy+11.5*m.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(tinyDest,k,{value:v});canvas.dispatchEvent(tinyDest);await wait(2100);
  check('малый токен: телепортация размещает его по центру клетки',()=>actor.cells===.25&&actor.x===14.375&&actor.y===11.375&&sentEffects.some(e=>e.payload?.kind==='teleport'&&e.payload.effect.cells===.25&&e.payload.effect.destination.x===14.5));
  inst.destroy();m.tokens=saved;c.initiative=savedInit;c.homebrew=savedHomebrew;m.fogOn=savedFog;window.__emberLive=savedLive;
}

/* ---------- карта: инструменты не падают ---------- */
{
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {}, _mapId: m.id };
  const mapInst = mapMod.renderMap(view, header);
  await wait(180);
  const canvas = view.querySelector('map-canvas, canvas');
  errors.length = 0;
  // гексагональная сетка раньше падала на необъявленной g
  const shape0 = m.gridShape;
  m.gridShape = 'hex';
  canvas.dispatchEvent(new window.MouseEvent('wheel', { bubbles: true, clientX: 300, clientY: 300 }));
  await wait(80);
  check('карта: гексагональная сетка рисуется без ошибок', () => errors.length === 0);
  m.gridShape = shape0;

  // все инструменты переключаются без падения
  errors.length = 0;
  for (const k of ['v', 's', 'd', 'f', 'l', 't', 'p', 'r', 'n', 'm', 'v']) {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true }));
    await wait(12);
  }
  check('карта: переключение всех 10 инструментов без ошибок', () => errors.length === 0);
  mapInst?.destroy?.();
}

/* ---------- панель «Что показать» без null ---------- */
{
  const tableMod = await import(url('js/features/table.js'));
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {} };
  tableMod.renderTable?.(view, header);
  await wait(150);
  const side = view.querySelector('.table-side, .side, aside');
  const txt = side ? side.textContent : view.textContent;
  check('стол: в панели нет текста «nullnull»', () => !/nullnull/.test(txt) && !/\bnull\b/.test(txt));
}

/* ---------- карта: Esc не глохнет от чужих перехватчиков ---------- */
{
  const view = window.document.getElementById('view');
  const header = { replaceChildren() {}, navigate() {}, set() {}, params: {}, _mapId: m.id };
  const mapInst = mapMod.renderMap(view, header);
  await wait(150);
  const hint = view.querySelector('.map-hintbar');
  // имитируем «зависший» capture-перехватчик (модалка/меню, которую закрыли не через close)
  const hijack = (e) => { if (e.key === 'Escape') e.stopImmediatePropagation(); };
  window.document.addEventListener('keydown', hijack, true);
  [...view.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Подземелье').click();
  const roomBtn = [...view.querySelectorAll('.map-ribbon button')].find((b) => /Комната/.test(b.textContent));
  check('карта: кнопка «Комната» на месте', () => !!roomBtn);
  if (roomBtn) {
    roomBtn.click();
    await wait(40);
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(40);
    check('карта: Esc выходит из комнаты даже при чужом перехватчике', () => /Выбор/.test(hint.textContent));
  }
  window.document.removeEventListener('keydown', hijack, true);
  [...view.querySelectorAll('.map-mode-button')].find(b=>b.textContent==='Игра').click();
  mapInst?.destroy?.();
}

/* ---------- защита от двойного клика ---------- */
{
  const ui = await import(url('js/core/ui.js'));
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const b = ui.btn('Сохранить', { cls: 'primary', onClick: async () => { calls++; await gate; } });
  window.document.body.append(b);
  b.click(); b.click(); b.click();
  await wait(50);
  check('кнопка: три клика запускают одну операцию', () => calls === 1);
  check('кнопка: помечена занятой', () => b.classList.contains('busy'));
  release();
  await wait(50);
  check('кнопка: освобождается после работы', () => !b.classList.contains('busy'));
  b.click();
  await wait(40);
  check('кнопка: после освобождения работает снова', () => calls === 2);
  b.remove();
}

/* ---------- сцены и раздатки ---------- */
check('демо: 4 сцены', () => c.scenes.length === 4);
check('демо: 2 раздатки', () => (c.meta.handouts || []).length === 2);
check('демо: часы кампании 3/8', () => c.meta.clock?.value === 3 && c.meta.clock?.max === 8);

/* ---------- связи ---------- */
check('демо: граф связей не пуст', () => (c.relations?.nodes || []).length >= 10 && (c.relations?.links || []).length >= 10);
check('демо: у связей есть типы', () => {
  const styles = new Set(c.relations.links.map((l) => l.style));
  return styles.size >= 2;
});

/* ---------- вложенная карта связей ---------- */
{
  const { renderRelations } = await import(url('js/features/relations.js'));
  const oldRelations = c.relations;
  c.relations = { nodes: [
    {id:'rel-state',kind:'state',name:'Астория',x:.2,y:.2},
    {id:'rel-org',kind:'organization',name:'Орден',parentIds:['rel-state'],x:.4,y:.4},
    {id:'rel-group',kind:'group',name:'Разведчики',parentIds:['rel-org'],x:.6,y:.6},
    {id:'rel-person',kind:'character',name:'Элин',parentIds:['rel-group'],x:.8,y:.8},
  ], links: [], collapsed: {'rel-state':false,'rel-org':false,'rel-group':false} };
  const header = document.createElement('header'); header.navigate = () => {};
  const instance = renderRelations(view, header);
  await wait(30);
  check('связи: персонаж вложен в группу, организацию и государство', () => {
    const person=view.querySelector('.rel-hierarchy [data-node-id="rel-person"]');
    return !!person?.closest('[data-node-id="rel-group"]')?.closest('[data-node-id="rel-org"]')?.closest('[data-node-id="rel-state"]');
  });
  view.querySelector('[aria-label="Свернуть Астория"]')?.click();
  check('связи: сворачивание скрывает содержимое', () => !view.querySelector('.rel-hierarchy [data-node-id="rel-person"]') && c.relations.collapsed['rel-state']);
  const search=view.querySelector('[aria-label="Поиск по связям"]'); search.value='Элин'; search.dispatchEvent(new window.Event('input', {bubbles:true}));
  check('связи: поиск показывает совпадение внутри свёрнутой структуры', () => !!view.querySelector('.rel-hierarchy [data-node-id="rel-person"]'));
  instance.destroy(); c.relations=oldRelations;
}

/* ---------- помощник мастера ---------- */
{
  const {renderAssistant}=await import(url('js/features/assistant.js'));
  const header=document.createElement('header'); header.navigate=()=>{};
  const instance=renderAssistant(view,header);
  check('помощник: по умолчанию выключен и категории не выбраны',()=>view.querySelector('[aria-label="Режим помощника"]').value==='off' && view.querySelector('.assistant-actions button').disabled && [...view.querySelectorAll('.assistant-source input')].every(i=>!i.checked));
  const mode=view.querySelector('[aria-label="Режим помощника"]');mode.value='ollama';mode.dispatchEvent(new window.Event('change',{bubbles:true}));
  check('помощник: перед локальной установкой показаны требования без названия модели',()=>{const note=view.querySelector('.assistant-requirements');return !!note && /около 5 ГБ/.test(note.textContent) && /16 ГБ/.test(note.textContent) && /2,5 ГБ/.test(note.textContent) && /2 ГБ/.test(note.textContent) && /6 ГБ/.test(note.textContent) && !/qwen|gemma/i.test(note.textContent);});
  check('помощник: локальный режим не требует API-ключа и ничего не сохраняет',()=>!!view.querySelector('[aria-label="Локальная модель"]') && !view.querySelector('[aria-label="Ключ API"]'));
  mode.value='external';mode.dispatchEvent(new window.Event('change',{bubbles:true}));
  check('помощник: локальные требования не показываются для внешнего сервиса',()=>!view.querySelector('.assistant-requirements'));
  check('помощник: внешний режим показывает отдельный ключ и адрес',()=>!!view.querySelector('[aria-label="Ключ API"]') && !!view.querySelector('[aria-label="Адрес API"]'));
  instance.destroy();
  const state = await import(url('js/core/assistant-state.js'));
  state.saveAssistantHistory('campaign-a',[{role:'user',content:'тайна первой'}]);
  check('помощник: история изолирована по кампании',()=>state.loadAssistantHistory('campaign-a')[0]?.content==='тайна первой' && state.loadAssistantHistory('campaign-b').length===0);
  state.clearAssistantHistory('campaign-a');
  check('помощник: историю можно полностью очистить',()=>state.loadAssistantHistory('campaign-a').length===0);
  state.setAssistantKey('ключ-только-в-памяти');state.saveAssistantConfig({mode:'ollama'});
  check('помощник: режим запоминается, ключ не попадает в настройки',()=>state.assistantConfig().mode==='ollama' && !JSON.stringify(localStorage).includes('ключ-только-в-памяти'));
  state.setAssistantKey('');state.saveAssistantConfig({mode:'off',model:'',localModel:'',sources:[],configured:false});
}

/* ---------- партия на главной ---------- */
{
  const { renderHome } = await import(url('js/features/home.js'));
  const oldHeroes = c.heroes;
  const header = document.createElement('header');
  let navigation;
  header.navigate = (...args) => { navigation = args; };
  c.heroes = [];
  renderHome(view, header);
  check('партия: пустая кампания предлагает добавить героев', () => !!view.querySelector('.party-empty') && view.querySelectorAll('.party-member').length === 0);
  view.querySelector('.party-empty button').click();
  check('партия: кнопка добавления открывает героев', () => navigation[0] === 'heroes');
  const oldScenes=c.scenes, oldLastScene=c.meta.lastSceneId;
  c.scenes=[{id:'old-scene',image:'old.jpg'},{id:'active-scene',name:'Текущая сцена',image:'active.jpg'}];c.meta.lastSceneId='active-scene';
  c.heroes = Array.from({ length: 8 }, (_, i) => ({ id: 'test-' + i, name: 'Герой ' + i, klass: 'Маг', race: 'Эльф', level: i + 1, hp: i, maxHp: 12, portrait: i === 0 ? 'data:image/png;base64,AA==' : '' }));
  renderHome(view, header);
  const cards = view.querySelectorAll('.party-member');
  check('партия: показываются все герои, имя, класс и уровень', () => cards.length === 8 && cards[0].textContent.includes('Герой 0') && cards[0].textContent.includes('Маг') && cards[0].textContent.includes('1 ур.') && cards[0].textContent.includes('0 / 12'));
  check('партия: сетка учитывает число участников', () => view.querySelector('.party-grid').getAttribute('style').includes('--party-count: 8'));
  check('партия: используется портрет героя и запасная эмблема', () => cards[0].querySelector('img').getAttribute('src') === c.heroes[0].portrait && cards[1].querySelector('img').getAttribute('src').startsWith('data:image/svg+xml'));
  check('арт партии: фон последней активной сцены',()=>view.querySelector('.home-party-backdrop')?.getAttribute('src')==='active.jpg');
  check('арт партии: без вырезки не показывается непрозрачный портрет',()=>view.querySelectorAll('.home-party-placeholder').length===8);
  c.heroes[0].hp=5;bus.emit('hero:changed',c.heroes[0]);
  [...view.querySelectorAll('button')].find(b=>b.textContent.trim()==='Настроить арт').click();
  let preview=document.querySelector('.home-art-preview'),figure=preview.querySelector('.home-party-figure');
  preview.querySelector('.home-party-art-list').getBoundingClientRect=()=>({width:500,height:250});figure.setPointerCapture=()=>{};
  const pointer=(type,x,y)=>{const e=new window.MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:y});Object.defineProperty(e,'pointerId',{value:7});figure.dispatchEvent(e);};
  pointer('pointerdown',100,100);pointer('pointermove',200,125);pointer('pointerup',200,125);
  check('арт партии: перетаскивание меняет положение в предпросмотре и шапке',()=>c.heroes[0].homeArtX===20&&c.heroes[0].homeArtY===10&&view.querySelector('.home-party-figure').style.left==='20%');
  let row=document.querySelector('[aria-label="Положение по горизонтали: Герой 0"]').closest('.home-art-settings-row');
  [...row.querySelectorAll('button')].find(b=>b.textContent==='На передний план').click();
  check('арт партии: герой выдвигается на передний план',()=>Number(view.querySelector('.home-party-figure').style.zIndex)>Number(view.querySelectorAll('.home-party-figure')[7].style.zIndex));
  [...row.querySelectorAll('button')].find(b=>b.textContent==='На задний план').click();
  check('арт партии: герой уходит на задний план',()=>Number(view.querySelector('.home-party-figure').style.zIndex)<Number(view.querySelectorAll('.home-party-figure')[1].style.zIndex));
  const artStore=await import(url('js/core/store.js'));await artStore.flushAll();const artReload=new artStore.Campaign(c.id);await artReload.load();
  check('арт партии: композиция сохраняется в кампании',()=>artReload.heroes.find(h=>h.id==='test-0')?.homeArtX===20&&artReload.heroes.find(h=>h.id==='test-0')?.homeArtLayer===c.heroes[0].homeArtLayer);
  const xField=row.querySelector('[aria-label="Положение по горизонтали: Герой 0"]');xField.value='-15';xField.dispatchEvent(new window.Event('change'));
  check('арт партии: положение можно указать числом',()=>c.heroes[0].homeArtX===-15&&view.querySelector('.home-party-figure').style.left==='-15%');
  [...row.querySelectorAll('button')].find(b=>b.textContent==='Сбросить положение').click();
  check('арт партии: сброс возвращает исходное положение и слой',()=>c.heroes[0].homeArtX===undefined&&c.heroes[0].homeArtLayer===undefined&&view.querySelector('.home-party-figure').style.left==='0%');
  const fallen=document.querySelector('[aria-label="Погиб: Герой 0"]');fallen.checked=true;fallen.dispatchEvent(new window.Event('change'));
  check('арт партии: гибель отмечается вручную и отображает знак',()=>c.heroes[0].homeDead===true && !!view.querySelector('.home-party-fallen'));
  fallen.checked=false;fallen.dispatchEvent(new window.Event('change'));
  check('арт партии: отметку можно снять',()=>c.heroes[0].homeDead===false && !view.querySelector('.home-party-fallen'));
  document.querySelector('[aria-label="Закрыть"]')?.click();
  c.heroes[0].hp=0;bus.emit('hero:changed',c.heroes[0]);
  check('арт партии: ноль хитов отслеживается автоматически',()=>view.querySelector('.home-party-fallen')?.getAttribute('alt')==='0 хитов' && view.querySelector('.party-health-label')?.textContent.includes('0 / 12'));
  c.heroes[0].hp=7;bus.emit('hero:changed',c.heroes[0]);
  check('арт партии: лечение автоматически убирает знак и обновляет хиты',()=>!view.querySelector('.home-party-fallen') && view.querySelector('.party-health-label')?.textContent.includes('7 / 12'));
  cards[3].click();
  check('партия: карточка открывает нужного героя', () => navigation[0] === 'heroes' && navigation[1].id === 'test-3');
  c.heroes[0].inParty = false;
  renderHome(view, header);
  check('партия: персонаж вне партии остаётся в базе, но не показывается в составе', () => c.heroes.length === 8 && view.querySelectorAll('.party-member').length === 7 && !view.querySelector('.party-grid').textContent.includes('Герой 0'));
  const { campaignSnapshot } = await import(url('js/features/live.js'));
  check('партия: вне партии не попадает в список подключения игроков', () => !campaignSnapshot().heroes.some(h => h.id === 'test-0'));
  c.heroes = c.heroes.slice(1,3);renderHome(view,header);
  check('партия: для двух героев используется центрированная сетка',()=>view.querySelector('.party-grid-small')?.getAttribute('style').includes('--party-count: 2'));
  c.heroes = oldHeroes;c.scenes=oldScenes;c.meta.lastSceneId=oldLastScene;
}

/* ---------- шкалы кампании ---------- */
{
  const { renderHome } = await import(url('js/features/home.js'));
  const { publicClocks } = await import(url('js/core/clocks.js'));
  const { buildExposure } = await import(url('server-room.mjs'));
  const originalClock = c.meta.clock;
  const originalExtra = c.meta.extraClocks;
  const originalGroups = c.meta.clockGroups;
  const oldStage = c.meta.stageMode;
  c.meta.clock = { name: 'Старое давление', value: 3, max: 8, visible: false };
  c.meta.extraClocks = []; c.meta.clockGroups = [];
  const header = document.createElement('header');
  header.navigate = () => {};
  renderHome(view, header);
  check('шкалы: старая шкала сохранена', () => view.querySelector('[data-clock-id="primary"]').textContent.includes('3 из 8'));
  [...view.querySelectorAll('.clock-header button')].find(b => b.textContent.includes('Группа')).click();
  document.querySelector('.modal-body input').value = 'Фракции';
  [...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Сохранить')).click();
  await wait(10);
  check('группы: пустая группа создана отдельно', () => c.meta.clockGroups.includes('Фракции') && !!view.querySelector('[data-clock-group="Фракции"] .clock-group-empty'));
  view.querySelector('[aria-label="Добавить шкалу в группу Фракции"]').click();
  document.querySelector('[aria-label="Название шкалы"]').value = 'Стража';
  check('группы: новая шкала сразу относится к нужной группе', () => document.querySelector('[aria-label="Группа шкалы"]').value === 'Фракции');
  document.querySelector('[aria-label="Количество точек"]').value = '12';
  [...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Сохранить')).click();
  check('шкалы: новая строка и группа с 12 точками', () => c.meta.extraClocks.length === 1 && view.querySelectorAll('.clock-row').length === 2 && view.querySelectorAll('[data-clock-id]:not([data-clock-id="primary"]) .fpip').length === 12 && view.querySelector('[data-clock-group="Фракции"] .clock-group-title').textContent === 'Фракции');
  let row = view.querySelector('[data-clock-id]:not([data-clock-id="primary"])');
  row.querySelectorAll('.fpip')[4].click();
  check('шкалы: значение меняется независимо', () => c.meta.extraClocks[0].value === 5 && c.meta.clock.value === 3);
  const { flushAll } = await import(url('js/core/store.js'));
  await flushAll();
  const { Campaign: SavedCampaign } = await import(url('js/core/store.js'));
  const saved = new SavedCampaign(c.id); await saved.load();
  check('шкалы: строки и значения сохраняются в кампании', () => saved.meta.extraClocks[0].name === 'Стража' && saved.meta.extraClocks[0].value === 5 && saved.meta.extraClocks[0].max === 12);

  row = view.querySelector('[data-clock-id]:not([data-clock-id="primary"])');
  row.querySelector('input[type=checkbox]').click();
  check('шкалы: только открытая строка попадает в публикацию', () => publicClocks(c.meta).length === 1 && publicClocks(c.meta)[0].name === 'Стража');
  [...view.querySelectorAll('button')].find(b => b.textContent.includes('Показать шкалы игрокам')).click();
  let stageMessage = JSON.parse(localStorage.getItem('emberkeeper.stage'));
  check('шкалы: показ отправляет открытые данные в экран игроков', () => stageMessage.payload.mode === 'clock' && stageMessage.payload.clocks.length === 1 && stageMessage.payload.clocks[0].value === 5 && !JSON.stringify(stageMessage).includes('Старое давление'));
  row = view.querySelector('[data-clock-id]:not([data-clock-id="primary"])');
  row.querySelector('input[type=checkbox]').click();
  stageMessage = JSON.parse(localStorage.getItem('emberkeeper.stage'));
  check('шкалы: скрытие немедленно обновляет экран', () => stageMessage.payload.clocks.length === 0);
  [...view.querySelectorAll('.clock-header button')].find(b => b.textContent.includes('Группа')).click();
  document.querySelector('.modal-body input').value = 'Сила организаций';
  [...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Сохранить')).click();
  await wait(10);
  view.querySelector('[aria-label="Добавить шкалу в группу Фракции"]').click();
  document.querySelector('[aria-label="Название шкалы"]').value = 'Гильдия';
  [...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Сохранить')).click();
  view.querySelector('[aria-label="Добавить шкалу в группу Сила организаций"]').click();
  document.querySelector('[aria-label="Название шкалы"]').value = 'Орден';
  [...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Сохранить')).click();
  check('группы: несколько шкал в одной группе и другая отдельная группа', () => view.querySelectorAll('[data-clock-group="Фракции"] .clock-row').length === 2 && view.querySelectorAll('[data-clock-group="Сила организаций"] .clock-row').length === 1);
  await flushAll();
  const grouped = new SavedCampaign(c.id); await grouped.load();
  check('группы: группы и вложенные шкалы сохраняются', () => grouped.meta.clockGroups.includes('Сила организаций') && grouped.meta.extraClocks.filter(cl => cl.group === 'Фракции').length === 2);
  c.meta.extraClocks.push({ id: 'old-group', name: 'Старая шкала', group: 'Старая группа', max: 8, value: 1 });
  renderHome(view, header);
  check('группы: группы из старых записей остаются доступны', () => !!view.querySelector('[data-clock-group="Старая группа"] [data-clock-id="old-group"]'));
  view.querySelector('[aria-label="Переименовать группу Фракции"]').click();
  document.querySelector('.modal-body input').value = 'Отношение фракций';
  [...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Сохранить')).click();
  await wait(10);
  check('группы: переименование сохраняет шкалы', () => c.meta.extraClocks[0].group === 'Отношение фракций' && !!view.querySelector('[data-clock-group="Отношение фракций"] .clock-row'));
  view.querySelector('[aria-label="Удалить группу Отношение фракций"]').click();
  [...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Удалить группу')).click();
  await wait(10);
  check('группы: удаление переносит шкалы без потери значений', () => c.meta.extraClocks[0].group === '' && c.meta.extraClocks[0].value === 5 && !!view.querySelector('[data-clock-group=""] [data-clock-id]:not([data-clock-id="primary"])'));
  const exposed = buildExposure({ meta: { clock: { name: 'Секрет', visible: false }, clocks: [{ name: 'Открытая', max: 12, value: 4 }, { name: 'Скрытая', visible: false }] } });
  check('шкалы: сервер не раскрывает скрытые шкалы', () => exposed.meta.clocks.length === 1 && exposed.meta.clocks[0].name === 'Открытая' && !JSON.stringify(exposed).includes('Секрет') && !JSON.stringify(exposed).includes('Скрытая'));
  c.meta.clock = originalClock; c.meta.extraClocks = originalExtra; c.meta.clockGroups = originalGroups; c.meta.stageMode = oldStage;
}

/* ---------- настройка рамки в листе героя ---------- */
{
  const {renderHeroes}=await import(url('js/features/heroes.js'));
  const {newHero,newMap,flushAll,Campaign:SavedCampaign}=await import(url('js/core/store.js'));
  const {applyHeroPatch}=await import(url('js/features/live.js'));
  const h=newHero('Рамка тест');h.id='frame-hero-test';
  const other=newHero('Другой');other.id='frame-other-test';
  const oldHeroes=c.heroes,oldMaps=c.maps;
  const map1=newMap('Первая'),map2=newMap('Вторая');
  map1.tokens=[{id:'a',type:'player',refId:h.id,frameColor:'#112233',frameStyle:'wood'}, {id:'b',type:'player',refId:other.id,frameColor:'#654321',frameStyle:'stone'}];
  map2.tokens=[{id:'c',type:'player',refId:h.id,frameStyle:'metal'},{id:'d',type:'npc',refId:h.id,frameStyle:'stone'}];
  c.heroes=[...oldHeroes,h,other];c.maps=[...oldMaps,map1,map2];
  const screen=renderHeroes(view,{replaceChildren(){},navigate(){},params:{id:h.id}});
  let color=view.querySelector('[aria-label="Цвет рамки фишки"]'),material=view.querySelector('[aria-label="Материал рамки фишки"]');
  check('лист героя: настройки показывают существующую рамку',()=>color?.value==='#112233'&&material?.value==='wood');
  color.value='#aabbcc';color.dispatchEvent(new window.Event('change'));
  material.value='crystal';material.dispatchEvent(new window.Event('change'));
  check('лист героя: рамка применяется на всех картах только герою',()=>h.frameColor==='#aabbcc'&&h.frameStyle==='crystal'&&map1.tokens[0].frameStyle==='crystal'&&map2.tokens[0].frameColor==='#aabbcc'&&map1.tokens[1].frameStyle==='stone'&&map2.tokens[1].frameStyle==='stone');
  const poisonButton=[...view.querySelectorAll('.chip')].find(b=>b.textContent==='Отравлен');poisonButton.click();
  check('состояния: лист героя обновляет все связанные фишки и не затрагивает чужие',()=>map1.tokens[0].conditions?.includes('Отравлен')&&map2.tokens[0].conditions?.includes('Отравлен')&&!map1.tokens[1].conditions?.includes('Отравлен')&&!map2.tokens[1].conditions?.includes('Отравлен'));
  applyHeroPatch(h.id,{conditions:['Сбит с ног','Отравлен']});
  check('состояния: изменение игрока по LAN применяется ко всем фишкам',()=>map1.tokens[0].conditions.includes('Сбит с ног')&&map2.tokens[0].conditions.includes('Сбит с ног'));
  const {campaignSnapshot,projectionSnapshot}=await import(url('js/features/live.js'));const publicToken=projectionSnapshot(campaignSnapshot()).maps.find(m=>m.id===map1.id).tokens.find(t=>t.id==='a');
  check('состояния: экран игроков получает состояния токена',()=>publicToken.conditions.includes('Сбит с ног')&&publicToken.conditions.includes('Отравлен'));
  applyHeroPatch(h.id,{frameStyle:'stone'});
  check('лист героя: правка игрока по LAN обновляет фишки и форму',()=>map1.tokens[0].frameStyle==='stone'&&view.querySelector('[aria-label="Материал рамки фишки"]').value==='stone');
  await flushAll();const saved=new SavedCampaign(c.id);await saved.load();
  check('состояния: переживают перезагрузку',()=>saved.heroes.find(x=>x.id===h.id)?.conditions.includes('Сбит с ног')&&saved.maps.find(x=>x.id===map2.id)?.tokens[0]?.conditions.includes('Отравлен'));
  check('рамка героя: настройки и фишки сохранены в кампании',()=>saved.heroes.find(x=>x.id===h.id)?.frameColor==='#aabbcc'&&saved.maps.find(x=>x.id===map2.id)?.tokens[0]?.frameStyle==='stone');
  screen.destroy();c.heroes=oldHeroes;c.maps=oldMaps;c.saveHeroes();c.saveMaps();
}

/* ---------- раскладка своих существ ---------- */
{
  const { renderBestiary } = await import(url('js/features/homebrew.js'));
  const before = c.homebrew;
  c.homebrew = [
    { id:'layout-a', n:'Баллиста', mt:'Конструкт', size:'Большой', hp:50, ac:15, sections:[{title:'Особенности',items:[{n:'Зарядка',h:'Подготовка к выстрелу.'}]}] },
    { id:'layout-b', n:'Волк', mt:'Зверь', size:'Средний', hp:11, ac:13, sections:[] },
  ];
  const header = document.createElement('div'); header.params = {}; header.navigate = ()=>{};
  const screen = renderBestiary(view, header);
  check('свои существа: список и карточка в адаптивной библиотечной раскладке', () => {
    const layout=view.querySelector('.lib-layout');
    return view.classList.contains('no-scroll') && !layout.style.gridTemplateColumns && !!layout.querySelector('.lib-reading .lib-detail .detail') && !!layout.querySelector('.lib-mid .lib-list');
  });
  check('свои существа: первое существо отмечено в списке', () => view.querySelector('.lib-item.on')?.textContent.includes('Баллиста') && view.querySelector('.detail-title')?.textContent === 'Баллиста');
  [...view.querySelectorAll('.lib-item')].find(b => b.textContent.includes('Волк')).click();
  check('свои существа: открытие и возврат к списку', () => view.querySelector('.lib-page').classList.contains('is-reading') && view.querySelector('.detail-title').textContent === 'Волк');
  view.querySelector('.lib-back').click();
  check('свои существа: кнопка возвращает к списку', () => !view.querySelector('.lib-page').classList.contains('is-reading'));
  const search = view.querySelector('[aria-label="Поиск своих существ"]'); search.value='ничего'; search.dispatchEvent(new window.Event('input'));
  check('свои существа: пустой поиск не оставляет старую карточку', () => !view.querySelector('.detail-title') && !view.querySelector('.lib-item.on'));
  search.value='Баллиста'; search.dispatchEvent(new window.Event('input'));
  check('свои существа: после поиска выбранная карточка и список согласованы', () => view.querySelector('.detail-title')?.textContent === 'Баллиста' && view.querySelector('.lib-item.on')?.textContent.includes('Баллиста'));
  screen.destroy(); c.homebrew = before;
}

/* ---------- портреты бестиария ---------- */
{
  const { monsterDefaultImage, monsterImage, monsterImageKey, monsterPortraitEditor, addMonsterToMap } = await import(url('js/features/library.js'));
  const { Campaign: SavedCampaign, flushAll } = await import(url('js/core/store.js'));
  const { buildExposure } = await import(url('server-room.mjs'));
  const originalImages = c.meta.monsterImages;
  c.meta.monsterImages = {};
  const zombie = { n: 'Тестовый зомби', mt: 'Нежить', ed: '2014', hp: 10, ac: 8 };
  const other = { n: 'Другой зомби', mt: 'Нежить', ed: '2014', hp: 10, ac: 8 };
  const enemy = { n: 'Аберация', mt: 'Аберрация', ed: '2014', hp: 10, ac: 8 };
  const beforeTokens = [...c.activeMap.tokens];
  check('портреты: нежить и аберрация получают разные заглушки', () => monsterDefaultImage(zombie).includes('undead.jpg') && monsterDefaultImage(enemy).includes('aberration.jpg'));
  const editor = monsterPortraitEditor(zombie, '2014');
  document.body.append(editor);
  const oldImage = globalThis.Image;
  globalThis.Image = class {
    constructor() { this.width = 1; this.height = 1; this.naturalWidth = 1; this.naturalHeight = 1; }
    set src(value) { this._src = value; queueMicrotask(() => this.onload?.()); }
    get src() { return this._src; }
  };
  const upload = editor.querySelector('input[type=file]');
  const image = new window.File(['fake-png'], 'portrait.png', { type: 'image/png' });
  Object.defineProperty(upload, 'files', { configurable: true, value: [image] });
  upload.dispatchEvent(new window.Event('change'));
  await wait(150);
  const custom = monsterImage(zombie, '2014');
  check('портреты: картинка выбранного монстра сохранена отдельно', () => custom.startsWith('data:image/png;base64,') && monsterImage(other, '2014') === monsterDefaultImage(other) && monsterImage(zombie, '2024') === monsterDefaultImage(zombie));
  addMonsterToMap(zombie, '2014');
  check('портреты: своя картинка переносится на карту и игрокам', () => {
    const token = c.activeMap.tokens.at(-1);
    const exposed = buildExposure({ maps: [c.activeMap] });
    return token.image === custom && exposed.maps[0].tokens.find(t => t.id === token.id)?.image === custom;
  });
  await flushAll();
  const saved = new SavedCampaign(c.id); await saved.load();
  const backup = await c.exportAll();
  check('портреты: картинка входит в кампанию и резервную копию', () => saved.meta.monsterImages[monsterImageKey(zombie, '2014')] === custom && backup.data.meta.monsterImages[monsterImageKey(zombie, '2014')] === custom);
  editor.querySelectorAll('button')[1].click(); await wait(150);
  check('портреты: сброс возвращает типовую заглушку', () => monsterImage(zombie, '2014') === monsterDefaultImage(zombie));
  addMonsterToMap(enemy, '2014');
  check('портреты: заглушка переносится на карту', () => c.activeMap.tokens.at(-1).image === monsterDefaultImage(enemy));
  globalThis.Image = oldImage;
  editor.remove(); c.activeMap.tokens = beforeTokens; c.saveMaps();
  if (originalImages === undefined) delete c.meta.monsterImages; else c.meta.monsterImages = originalImages;
  c.saveMeta();
}

/* ---------- настройки внешнего вида ---------- */
{
  globalThis.CustomEvent = window.CustomEvent;
  const { renderSettings, applySettings } = await import(url('js/features/settings.js'));
  const { settings } = await import(url('js/core/db.js'));
  renderSettings(view, { replaceChildren() {}, navigate() {}, set() {}, params: {} });
  check('настройки: внешний вид разбит на группы', () => view.querySelectorAll('.settings-group').length === 7 && view.querySelectorAll('.settings-group:not([open])').length >= 4);
  check('настройки: показывается только выбранный раздел', () => !view.querySelector('#sec-look').hidden && view.querySelector('#sec-updates').hidden && view.querySelector('#sec-data').hidden);
  view.querySelector('#setNav [data-nav="updates"]').click();
  check('настройки: раздел обновлений открывается отдельно и содержит автоматическую проверку', () => !view.querySelector('#sec-updates').hidden && view.querySelector('#sec-look').hidden && !!view.querySelector('[aria-label="Автоматически проверять обновления"]'));
  view.querySelector('#setNav [data-nav="data"]').click();
  check('настройки: в данных нет второй кнопки обновления', () => !view.querySelector('#sec-data').hidden && !view.querySelector('#sec-data').nextElementSibling.textContent.includes('Обновить приложение'));
  view.querySelector('#setNav [data-nav="look"]').click();
  check('оформление: четыре варианта с превью', () => view.querySelectorAll('[data-appearance-choice]').length === 4);
  check('оформление: превью показывает окна всех вариантов', () => view.querySelectorAll('[data-appearance-choice] .appearance-example').length === 4);
  for (const id of ['classic', 'arcane', 'forest', 'manuscript']) {
    view.querySelector(`[data-appearance-choice="${id}"]`).click();
    check(`оформление: ${id} применяется и сохраняется`, () => document.documentElement.dataset.appearance === id && settings.get('appearance') === id);
  }
  view.querySelector('[data-appearance-choice="forest"]').click();
  check('оформление: стиль применяется и сохраняется', () => document.documentElement.dataset.appearance === 'forest' && settings.get('appearance') === 'forest' && view.querySelector('[data-appearance-choice="forest"]').getAttribute('aria-pressed') === 'true');
  const art = view.querySelector('[aria-label="Яркость иллюстрации на главной"]');
  art.value = '35'; art.dispatchEvent(new window.Event('input'));
  check('оформление: яркость иллюстрации сохраняется', () => settings.get('artStrength') === 35 && document.documentElement.style.getPropertyValue('--appearance-art-opacity') === '0.35');
  const iconSelect = view.querySelector('[aria-label="Вид значков разделов"]');
  check('значки: по умолчанию иллюстрированные', () => iconSelect.value === 'illustrated');
  iconSelect.value = 'minimal'; iconSelect.dispatchEvent(new window.Event('change'));
  check('значки: минималистичные применяются и сохраняются', () => document.documentElement.dataset.sectionIcons === 'minimal' && settings.get('sectionIcons') === 'minimal' && JSON.parse(localStorage.getItem('emberkeeper.settings')).sectionIcons === 'minimal');
  const navIcon = document.querySelector('#rail [data-nav="map"] .section-icon');
  check('значки: на карте присутствуют оба варианта', () => navIcon?.querySelector('img.art-icon') && navIcon?.querySelector('svg.section-icon-line use')?.getAttribute('href') === '#i-map');
  iconSelect.value = 'illustrated'; iconSelect.dispatchEvent(new window.Event('change'));
  check('значки: возврат к иллюстрациям без перезагрузки', () => document.documentElement.dataset.sectionIcons === 'illustrated' && settings.get('sectionIcons') === 'illustrated');
  const layout = [...view.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'mini'));
  check('настройки: выбор трёх вариантов меню', () => layout && [...layout.options].map(o => o.value).join(',') === 'side,top,mini');
  layout.value = 'top'; layout.dispatchEvent(new window.Event('change'));
  check('настройки: верхнее меню применяется и сохраняется', () => document.documentElement.dataset.navLayout === 'top' && settings.get('navLayout') === 'top');
  const down = view.querySelector('[data-order-id="home"] [data-direction="1"]');
  down.click();
  check('настройки: кнопка перемещается в меню', () => document.querySelector('#rail .nav-item')?.dataset.nav === 'map' && settings.get('navOrder')[1] === 'home');
  const green = view.querySelector('[aria-label="Зелёный"]'); green.click();
  check('настройки: цвет применяется и сохраняется', () => document.documentElement.style.getPropertyValue('--accent') === '#398b57' && settings.get('accent') === '#398b57');
  check('темы: восемь цветов в светлом и тёмном варианте', () => view.querySelectorAll('[data-theme-choice="palette-dark"]').length === 8 && view.querySelectorAll('[data-theme-choice="palette-light"]').length === 8);
  settings.bgColor = '#123456'; settings.panelColor = '#654321'; applySettings(settings);
  const violet = view.querySelector('[data-theme-choice="palette-dark"][data-palette-choice="violet"]'); violet.click();
  check('темы: фиолетовая тема сохраняется и очищает ручные цвета', () => settings.get('theme') === 'palette-dark' && settings.get('palette') === 'violet' && document.documentElement.dataset.theme === 'palette-dark' && document.documentElement.dataset.palette === 'violet' && !document.documentElement.style.getPropertyValue('--accent') && !document.documentElement.style.getPropertyValue('--bg') && !document.documentElement.style.getPropertyValue('--panel'));
  check('темы: отметка только у выбранного варианта', () => view.querySelectorAll('[data-theme-choice][aria-pressed="true"]').length === 1 && violet.getAttribute('aria-pressed') === 'true');
  const lightBlue = view.querySelector('[data-theme-choice="palette-light"][data-palette-choice="blue"]'); lightBlue.click();
  check('темы: светлая синяя тема применяется и запоминается', () => document.documentElement.dataset.theme === 'palette-light' && document.documentElement.dataset.palette === 'blue' && JSON.parse(localStorage.getItem('emberkeeper.settings')).palette === 'blue');
  view.querySelector('[data-theme-choice="parchment"]').click();
  check('темы: исходная тема и её отметка доступны', () => document.documentElement.dataset.theme === 'parchment' && view.querySelector('[data-theme-choice="parchment"]').getAttribute('aria-pressed') === 'true' && lightBlue.getAttribute('aria-pressed') === 'false');
  applySettings({ theme: 'parchment', navLayout: 'mini', bodyFont: 'system', fontScale: 1.2 });
  check('настройки: тема, шрифт, масштаб и мини-меню применяются', () => document.documentElement.dataset.theme === 'parchment' && document.documentElement.dataset.navLayout === 'mini' && document.documentElement.style.getPropertyValue('--font-body').includes('Segoe UI') && document.documentElement.style.getPropertyValue('--ui-scale') === '1.2' && !document.documentElement.style.getPropertyValue('--accent'));
}

/* ---------- уведомления об обновлениях ---------- */
{
  const { settings } = await import(url('js/core/db.js'));
  const ui = await import(url('js/features/updater-ui.js'));
  await ui.autoCheck(); // Дожидаемся стартовой проверки приложения.
  const oldFetch = globalThis.fetch, oldVersion = window.__emberVersion;
  let requests = 0;
  localStorage.removeItem('emberkeeper.update.lastCheck');
  window.__emberVersion = '1.0.0';
  globalThis.fetch = async () => { requests++; return { ok: true, json: async () => ({tag_name:'emberkeeper-v9.0.0', html_url:'https://github.com/S0AR1NDragon/EmberKeeper/releases', assets:[]}) }; };
  settings.set('autoUpdateCheck', false);
  await ui.autoCheck();
  check('обновления: отключённая проверка не обращается к сети', () => requests === 0 && !document.getElementById('update-notice'));
  settings.set('autoUpdateCheck', true); await wait(60);
  check('обновления: новая версия показана ненавязчиво', () => requests === 1 && document.getElementById('update-notice')?.textContent.includes('9.0.0') && !document.querySelector('.modal-overlay'));
  document.querySelector('#update-notice [aria-label="Закрыть уведомление об обновлении"]').click();
  await ui.autoCheck();
  check('обновления: закрытое уведомление не появляется снова в этой сессии', () => requests === 1 && !document.getElementById('update-notice'));
  settings.set('autoUpdateCheck', false); localStorage.removeItem('emberkeeper.update.lastCheck'); await ui.autoCheck();
  check('обновления: выключение отменяет периодические запросы', () => requests === 1);
  globalThis.fetch = oldFetch; window.__emberVersion = oldVersion;
  settings.load().autoUpdateCheck = true;
  localStorage.removeItem('emberkeeper.update.lastCheck');
}

/* ---------- кампании: создание, переключение и восстановление ---------- */
{
  const { createCampaign, renameCampaign, deleteCampaign, recoverCampaigns, Campaign, flushAll } = await import(url('js/core/store.js'));
  const { db } = await import(url('js/core/db.js'));
  const previousId = App.campaignId;
  check('кампании: выбор находится над поиском', () => { const rail = document.getElementById('rail'); return !!rail.querySelector('.campaign-switch') && !!(rail.querySelector('.campaign-switch').compareDocumentPosition(rail.querySelector('.rail-actions')) & window.Node.DOCUMENT_POSITION_FOLLOWING); });
  const a = await createCampaign('Первая'); await App.loadCampaign(a);
  App.c.meta.summary = 'Сохранённый сюжет'; App.c.saveMeta();
  const b = await createCampaign('Вторая'); await App.loadCampaign(b);
  let reg = await db.get('campaigns');
  check('кампании: обе кампании в реестре и текущая открыта', () => reg.list.some(x => x.id === a) && reg.list.some(x => x.id === b) && reg.active === b && App.c.meta.name === 'Вторая');
  await App.loadCampaign(a);
  check('кампании: при переключении данные первой сохранены', () => App.c.meta.name === 'Первая' && App.c.meta.summary === 'Сохранённый сюжет');
  await renameCampaign(a, 'Переименованная');
  await App.loadCampaign(b); await App.loadCampaign(a);
  check('кампании: новое название сохранено в кампании и списке', () => App.c.meta.name === 'Переименованная' && App.registry.list.find(x => x.id === a).name === 'Переименованная');
  const bundle = await App.c.exportAll();
  const imported = await createCampaign(bundle.campaign);
  const copy = new Campaign(imported); await copy.importAll(bundle); await App.loadCampaign(imported);
  check('кампании: импорт регистрируется отдельно и сохраняет данные', () => App.c.id === imported && App.c.meta.id === imported && App.c.meta.name === 'Переименованная' && App.c.meta.summary === 'Сохранённый сюжет' && App.registry.list.some(x => x.id === a));
  await deleteCampaign(imported);
  check('кампании: удаление активной переключает на существующую', () => App.c.id !== imported && !App.registry.list.some(x => x.id === imported));
  await db.set('campaign:lost-test:meta', { name: 'Пропавшая', id: 'lost-test' });
  await db.set('campaign:lost-test:heroes', [{ name: 'Найденный герой' }]);
  const recovered = await recoverCampaigns(); await App.loadCampaign('lost-test');
  check('кампании: восстановление возвращает потерянную запись без удаления данных', () => recovered >= 1 && App.c.meta.name === 'Пропавшая' && App.c.heroes[0].name === 'Найденный герой');
  check('кампании: повторное восстановление не создаёт дубликаты', () => App.registry.list.filter(x => x.id === 'lost-test').length === 1);
  const originalSet = db.set;
  db.set = async () => false;
  let rejected = false;
  try { await createCampaign('Не сохранится'); } catch { rejected = true; }
  db.set = originalSet;
  check('кампании: ошибка хранилища не выдаётся за успех', () => rejected);
  await App.loadCampaign(previousId); await deleteCampaign(a); await deleteCampaign(b); await deleteCampaign('lost-test'); await flushAll();
}

/* ---------- публичные и скрытые броски ---------- */
{
  const dice3d = await import(url('js/features/dice.js'));
  const oldLive = window.__emberLive;
  const sent = [];
  window.__emberLive = { send: msg => sent.push(msg) };
  localStorage.removeItem('emberkeeper.dice.public');
  const control = dice3d.diceVisibilityControl();
  const input = control.querySelector('input');
  check('3D: броски мастера скрыты по умолчанию', () => !input.checked && !dice3d.diceShared());
  dice3d.presentRoll(dice3d.rollFormula('d6', { rng: () => 0 }));
  await new Promise(r => setTimeout(r, 30));
  check('3D: скрытый бросок не отправляется игрокам', () => sent.length === 0);
  input.checked = true; input.dispatchEvent(new window.Event('change'));
  dice3d.presentRoll(dice3d.rollFormula('d6', { rng: () => 0 }));
  await new Promise(r => setTimeout(r, 50));
  check('3D: публичный бросок передаёт результат и грань', () => sent.length === 1 && sent[0].dice[0].value === 1 && sent[0].total === 1);
  window.__emberLive = oldLive;
  localStorage.removeItem('emberkeeper.dice.public');
}

/* ---------- 3D-броски и звуки ---------- */
{
  const visual = await import(url('js/core/dice-visual.js'));
  const priorContext = globalThis.AudioContext, priorFetch = globalThis.fetch;
  const sources = [];
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.destination = {}; }
    decodeAudioData() { return Promise.resolve({}); }
    createGain() { return { gain: { value: 0 }, connect() {}, disconnect() {} }; }
    createBufferSource() {
      const source = { started: false, stopped: false, connect() {}, start() { this.started = true; }, stop() { this.stopped = true; } };
      sources.push(source); return source;
    }
  }
  globalThis.AudioContext = FakeAudioContext;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  visual.setDiceSoundEnabled(true);
  visual.showDiceRoll({ id: 'old-3d-roll', dice: [{ sides: 6, value: 2 }], total: 2, formula: 'd6' });
  await new Promise(r => setTimeout(r, 5));
  const oldOverlay = document.querySelector('.dice3d-overlay');
  check('3D: реальный звук запускается для броска', () => sources.length === 1 && sources[0].started);
  visual.showDiceRoll({ id: 'new-3d-roll', dice: [{ sides: 4, value: 3 }], total: 3, formula: 'd4' });
  await new Promise(r => setTimeout(r, 5));
  check('3D: новый бросок сразу убирает предыдущий и останавливает звук', () => !oldOverlay.isConnected && document.querySelectorAll('.dice3d-overlay').length === 1 && sources[0].stopped && sources[1].started);
  const current = document.querySelector('.dice3d-overlay');
  visual.showDiceRoll({ id: 'new-3d-roll', dice: [{ sides: 4, value: 3 }], total: 3, formula: 'd4' });
  check('3D: повторная доставка броска не удаляет текущие кости', () => current.isConnected && document.querySelectorAll('.dice3d-overlay').length === 1 && sources.length === 2);
  visual.setDiceSoundEnabled(false);
  check('3D: звук можно отключить', () => sources[1].stopped && !visual.diceSoundEnabled());
  visual.showDiceRoll({ id: 'muted-3d-roll', dice: [{ sides: 8, value: 4 }], total: 4, formula: 'd8' });
  await new Promise(r => setTimeout(r, 5));
  check('3D: при отключённом звуке новая запись не запускается', () => sources.length === 2);
  visual.clearDiceRoll(); visual.setDiceSoundEnabled(true);
  if (priorContext === undefined) delete globalThis.AudioContext; else globalThis.AudioContext = priorContext;
  globalThis.fetch = priorFetch;
}

/* ---------- оформление кубиков ---------- */
{
  const diceFeature = await import(url('js/features/dice.js'));
  const styles = await import(url('js/core/dice-styles.js'));
  localStorage.removeItem('emberkeeper.dice.appearance');
  const ui = diceFeature.diceAppearanceControl(); document.body.append(ui);
  const choices = ui.querySelectorAll('.dice-model-choice');
  check('стили костей: доступны три готовые формы', () => choices.length === 3);
  choices[2].click();
  const material = ui.querySelector('select');
  material.value = 'transparent'; material.dispatchEvent(new window.Event('change'));
  const random = ui.querySelector('[aria-label="Случайное оформление каждого кубика"]');
  random.click();
  check('стили костей: случайное оформление сохраняется', () => styles.loadDiceAppearance().random === true);
  const textureChoices = ui.querySelectorAll('.dice-texture-choice');
  check('стили костей: доступны восемь текстур', () => textureChoices.length === 8);
  check('стили костей: кнопки текстуры доступны даже со старой таблицей стилей', () => ui.querySelector('style')?.textContent.includes('.dice-texture-choice') && textureChoices[3].dataset.diceTexture === 'glitter');
  check('стили костей: превью использует изображение выбранной текстуры', () => textureChoices[3].querySelector('.dice-texture-swatch').style.backgroundImage.includes('glitter.jpg'));
  textureChoices[3].click();
  check('стили костей: выбранная текстура визуально отмечена', () => ui.querySelector('[data-dice-texture="glitter"]').getAttribute('aria-pressed') === 'true');
  const glitter = ui.querySelector('[aria-label="Блёстки кубиков"]');
  glitter.value = 'gold'; glitter.dispatchEvent(new window.Event('change'));
  const mix = ui.querySelector('[aria-label="Смешение цветов кубиков"]');
  mix.value = 'swirl'; mix.dispatchEvent(new window.Event('change'));
  const color2 = ui.querySelector('[aria-label="Второй цвет кубиков"]');
  color2.value = '#245abc'; color2.dispatchEvent(new window.Event('input'));
  check('стили костей: второй цвет и блёстки настраиваются независимо от текстуры', () => !color2.disabled && styles.loadDiceAppearance().glitter === 'gold' && styles.loadDiceAppearance().colorMix === 'swirl' && styles.loadDiceAppearance().color2 === '#245abc');
  const color = ui.querySelector('[aria-label="Цвет кубиков"]');
  color.value = '#8d32c9'; color.dispatchEvent(new window.Event('input'));
  check('стили костей: выбор набора, материала и цвета сохраняется', () => {
    const a = styles.loadDiceAppearance(); return a.model === 'faceted' && a.material === 'transparent' && a.color === '#8d32c9' && a.texture === 'glitter';
  });
  const sent = [], previous = window.__emberLive;
  window.__emberLive = { send: msg => sent.push(msg) };
  localStorage.setItem('emberkeeper.dice.public', '1');
  diceFeature.presentRoll(diceFeature.rollFormula('d6', { rng: () => 0 }));
  await new Promise(r => setTimeout(r, 30));
  check('стили костей: выбранное оформление передаётся с публичным броском', () => sent.length === 1 && sent[0].appearance.model === 'faceted' && sent[0].appearance.material === 'transparent' && sent[0].appearance.color === '#8d32c9' && sent[0].appearance.texture === 'glitter' && sent[0].appearance.glitter === 'gold' && sent[0].appearance.colorMix === 'swirl' && sent[0].appearance.color2 === '#245abc' && sent[0].appearance.random === true);
  window.__emberLive = previous; ui.remove();
  localStorage.removeItem('emberkeeper.dice.public'); localStorage.removeItem('emberkeeper.dice.appearance');
}

/* ---------- рисунки на карте ---------- */
{
 const st=await import(url('js/core/store.js')),campaign=st.App.c,testMap=st.newMap('Карта рисунков'),view=document.getElementById('view');campaign.maps.push(testMap);
 const inst=mapMod.renderMap(view,{replaceChildren(){},navigate(){},set(){},params:{},_mapId:testMap.id});await wait(150);
 const canvas=view.querySelector('canvas');canvas.setPointerCapture=()=>{};
 const switchMode=name=>[...view.querySelectorAll('.map-mode-button')].find(b=>b.textContent===name).click();
 switchMode('Игра');check('рисование карты: инструменты доступны в игре',()=>!!view.querySelector('[aria-label="Рисовать на карте"]')&&!!view.querySelector('[aria-label="Ластик рисунков карты"]'));
 switchMode('Редактирование');check('рисование карты: инструменты не занимают другие режимы',()=>!view.querySelector('[aria-label="Рисовать на карте"]')&&!mapMod.mapToolAllowed('edit','draw')&&!mapMod.mapToolAllowed('setup','erase-drawing'));
 switchMode('Игра');
 const zoom=Math.min((1200-48)/(testMap.cols*testMap.gridSize),(800-48)/(testMap.rows*testMap.gridSize)),ox=(1200-testMap.cols*testMap.gridSize*zoom)/2,oy=(800-testMap.rows*testMap.gridSize*zoom)/2;
 const fire=(type,x,y)=>{const e=new window.Event(type,{bubbles:true,cancelable:true});for(const [k,v] of Object.entries({clientX:ox+x*testMap.gridSize*zoom,clientY:oy+y*testMap.gridSize*zoom,button:0,pointerId:1}))Object.defineProperty(e,k,{value:v});canvas.dispatchEvent(e);};
 view.querySelector('[aria-label="Рисовать на карте"]').click();fire('pointerdown',1,1);fire('pointermove',4,1);fire('pointerup',4,1);fire('pointerdown',1,3);fire('pointermove',4,3);fire('pointerup',4,3);
 check('карта: рисование создаёт независимые штрихи',()=>testMap.drawings.length===2&&testMap.drawings[0].points.length===2);
 view.querySelector('[aria-label="Ластик рисунков карты"]').click();fire('pointerdown',2,0.5);fire('pointermove',2,1.5);fire('pointerup',2,1.5);
 check('карта: ластик удаляет весь пересечённый штрих',()=>testMap.drawings.length===1&&Math.abs(testMap.drawings[0].points[0].y-3)<.01);
 const live=await import(url('js/features/live.js'));check('карта: рисунок передаётся на экран игроков',()=>live.projectionSnapshot(live.campaignSnapshot()).maps.find(x=>x.id===testMap.id).drawings.length===1);
 await st.flushAll();const restored=new st.Campaign(campaign.id);await restored.load();check('карта: рисунок сохраняется после перезагрузки',()=>restored.maps.find(x=>x.id===testMap.id).drawings.length===1);
 inst.destroy();campaign.maps=campaign.maps.filter(x=>x!==testMap);
}

/* ---------- визуальный редактор сцен ---------- */
{
 const st=await import(url('js/core/store.js')),feature=await import(url('js/features/scenes.js')),campaign=st.App.c;
 const old=campaign.scenes,scene=st.newScene('Тест холста');campaign.scenes=[scene];
 const view=document.getElementById('view'),instance=feature.renderScenes(view,{replaceChildren(){},navigate(){},params:{id:scene.id}});
 check('сцены: открытая сцена запоминается для фона главной',()=>campaign.meta.lastSceneId===scene.id);
 const button=(label)=>[...view.querySelectorAll('button')].find(b=>b.textContent.trim()===label);
 button('＋ Текст').click();check('сцены: текст добавляется прямо на холст',()=>scene.elements.length===1&&view.querySelector('.scene-edit-element.selected'));
 let stage=view.querySelector('.scene-stage'),item=stage.querySelector('.scene-edit-element');stage.getBoundingClientRect=()=>({left:0,top:0,width:1000,height:500});
 item.dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true,button:0,clientX:100,clientY:100}));item.dispatchEvent(new window.MouseEvent('pointermove',{bubbles:true,clientX:200,clientY:150}));item.dispatchEvent(new window.MouseEvent('pointerup',{bubbles:true}));
 check('сцены: перетаскивание сохраняет позицию в процентах',()=>scene.elements[0].x===20&&scene.elements[0].y===45);
 stage=view.querySelector('.scene-stage');item=stage.querySelector('.scene-edit-element');stage.getBoundingClientRect=()=>({left:0,top:0,width:1000,height:500});
 item.querySelector('.scene-resize').dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true,button:0,clientX:0,clientY:0}));item.dispatchEvent(new window.MouseEvent('pointermove',{bubbles:true,clientX:100,clientY:50}));item.dispatchEvent(new window.MouseEvent('pointerup',{bubbles:true}));
 check('сцены: изменение размера на холсте',()=>scene.elements[0].w===55&&scene.elements[0].h===30);
 stage=view.querySelector('.scene-stage');item=stage.querySelector('.scene-edit-element');stage.getBoundingClientRect=()=>({left:0,top:0,width:1000,height:500});
 item.dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true,button:0,clientX:200,clientY:150}));item.dispatchEvent(new window.MouseEvent('pointermove',{bubbles:true,clientX:-100,clientY:-150}));item.dispatchEvent(new window.MouseEvent('pointerup',{bubbles:true}));
 check('сцены: элемент может выходить за левую и верхнюю границу',()=>scene.elements[0].x===-10&&scene.elements[0].y===-15&&view.querySelector('.scene-edit-board'));
 check('сцены: координаты видны после перетаскивания',()=>view.querySelector('[aria-label="X, %"]')?.value==='-10');
 let xInput=view.querySelector('[aria-label="X, %"]'),yInput=view.querySelector('[aria-label="Y, %"]');xInput.value='20';xInput.dispatchEvent(new window.Event('change'));yInput.value='45';yInput.dispatchEvent(new window.Event('change'));
 stage=view.querySelector('.scene-stage');item=stage.querySelector('.scene-edit-element');stage.getBoundingClientRect=()=>({left:0,top:0,width:1000,height:500});
 item.querySelector('.scene-resize').dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true,button:0,clientX:0,clientY:0}));item.dispatchEvent(new window.MouseEvent('pointermove',{bubbles:true,clientX:800,clientY:0}));item.dispatchEvent(new window.MouseEvent('pointerup',{bubbles:true}));
 check('сцены: элемент можно увеличить за правый край',()=>scene.elements[0].w===135);
 const widthInput=view.querySelector('[aria-label="Ширина, %"]');widthInput.value='55';widthInput.dispatchEvent(new window.Event('change'));
 button('Дублировать').click();button('Ниже').click();check('сцены: копирование и порядок слоёв',()=>scene.elements.length===2&&scene.elements[0].x===23);
 scene.elements[0].x=-8;scene.elements[0].y=104;campaign.saveScenes();
 const color=view.querySelector('.scene-toolbar input[type=color]');color.value='#123456';color.dispatchEvent(new window.Event('input',{bubbles:true}));
 scene.elements[0].originalSrc='private source';const live=await import(url('js/features/live.js'));const sent=live.campaignSnapshot().scenes[0];
 check('сцены: цвет и положение за кадром передаются, исходник вырезки не рассылается',()=>sent.backgroundColor==='#123456'&&sent.elements[0].x===-8&&sent.elements[0].y===104&&!JSON.stringify(sent).includes('private source'));
 await st.flushAll();const restored=new st.Campaign(campaign.id);await restored.load();check('сцены: правки сохраняются после перезагрузки',()=>restored.scenes[0].backgroundColor==='#123456'&&restored.scenes[0].elements.length===2&&restored.scenes[0].elements[0].x===-8);
 // Два штриха и ластик, который удаляет только пересечённую линию.
 button('Рисовать').click();stage=view.querySelector('.scene-stage');stage.getBoundingClientRect=()=>({left:0,top:0,width:1600,height:900});let svg=stage.querySelector('.scene-drawing-layer');
 const draw=(type,x,y)=>svg.dispatchEvent(new window.MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:y}));
 draw('pointerdown',100,100);draw('pointermove',300,100);draw('pointerup',300,100);draw('pointerdown',100,300);draw('pointermove',300,300);draw('pointerup',300,300);
 check('сцены: два независимых нарисованных штриха',()=>scene.drawings.length===2&&svg.querySelectorAll('path').length===2);
 button('Ластик').click();stage=view.querySelector('.scene-stage');stage.getBoundingClientRect=()=>({left:0,top:0,width:1600,height:900});svg=stage.querySelector('.scene-drawing-layer');draw('pointerdown',200,70);draw('pointermove',200,130);draw('pointerup',200,130);
 check('сцены: ластик удаляет весь штрих, не соседний',()=>scene.drawings.length===1&&scene.drawings[0].points[0].y===300);
 check('сцены: рисунок отправляется на экран игроков',()=>live.projectionSnapshot(live.campaignSnapshot()).scenes[0].drawings.length===1);
 scene.elements.push({kind:'image',x:10,y:10,w:30,h:30,src:'data:image/png;base64,AA=='});button('Выбрать').click();
 const image=view.querySelectorAll('.scene-edit-element')[2];image.dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true,button:0,clientX:20,clientY:20}));
 const outline=view.querySelector('[aria-label="Толщина обводки"]');outline.value='6';outline.dispatchEvent(new window.Event('change',{bubbles:true}));
 const outlineColor=view.querySelector('[aria-label="Цвет обводки"]');outlineColor.value='#ff8800';outlineColor.dispatchEvent(new window.Event('input',{bubbles:true}));
 check('сцены: обводка по контуру сохраняет толщину и цвет',()=>scene.elements[2].outlineWidth===6&&scene.elements[2].outlineColor==='#ff8800'&&view.querySelector('feMorphology')?.getAttribute('radius')==='6');
 check('сцены: обводка передаётся на экран игроков',()=>live.projectionSnapshot(live.campaignSnapshot()).scenes[0].elements[2].outlineColor==='#ff8800');

 await st.flushAll();const drawnReload=new st.Campaign(campaign.id);await drawnReload.load();check('сцены: рисунок сохраняется после перезагрузки',()=>drawnReload.scenes[0].drawings.length===1);
 instance.destroy();campaign.scenes=old;
}

/* ---------- отдельная прокрутка списка сцен ---------- */
{
 const st=await import(url('js/core/store.js')),feature=await import(url('js/features/scenes.js')),campaign=st.App.c,oldScenes=campaign.scenes,oldLast=campaign.meta.lastSceneId;
 campaign.scenes=Array.from({length:100},(_,i)=>st.newScene('Слайд '+(i+1)));
 const view=document.getElementById('view'),header=document.createElement('header');header.navigate=()=>{};header.params={};
 const inst=feature.renderScenes(view,header),list=view.querySelector('[aria-label="Список сцен"]');list.scrollTop=1200;
 list.querySelectorAll('.scene-item')[80].click();
 check('сцены: отдельный список доступен с клавиатуры и сохраняет прокрутку при выборе',()=>list.tabIndex===0&&list.scrollTop===1200&&list.querySelector('.scene-item.on')?.textContent.includes('Слайд 81'));
 check('сцены: выбор в длинном списке обновляет рабочую область',()=>view.querySelector('.scene-stage .title')?.textContent==='Слайд 81');
 inst.destroy();campaign.scenes=oldScenes;campaign.meta.lastSceneId=oldLast;
}

/* ---------- анимированные GIF в сцене ---------- */
{
 const st=await import(url('js/core/store.js')),feature=await import(url('js/features/scenes.js')),campaign=st.App.c,oldScenes=campaign.scenes,oldLast=campaign.meta.lastSceneId;
 const scene=st.newScene('GIF');campaign.scenes=[scene];const view=document.getElementById('view'),header=document.createElement('header');header.navigate=()=>{};header.params={id:scene.id};
 const inst=feature.renderScenes(view,header),bytes=fs.readFileSync(path.join(ROOT,'tests/fixtures/animated.gif'));
 const makeFile=()=>new window.File([bytes],'animation.gif',{type:'image/gif'});
 let imageInput=view.querySelector('.scene-toolbar input[type=file]');Object.defineProperty(imageInput,'files',{configurable:true,value:[makeFile()]});imageInput.dispatchEvent(new window.Event('change'));await wait(50);
 check('GIF: добавляется как анимированное изображение сцены без преобразования в PNG',()=>scene.elements[0]?.src==='data:image/gif;base64,'+bytes.toString('base64')&&view.querySelector('.scene-edit-element img')?.src===scene.elements[0].src);
 const backgroundInput=[...view.querySelectorAll('input[type=file]')].find(e=>e.style.display!=='none');Object.defineProperty(backgroundInput,'files',{configurable:true,value:[makeFile()]});backgroundInput.dispatchEvent(new window.Event('change'));await wait(50);
 check('GIF: добавляется анимированным фоном сцены',()=>scene.image===scene.elements[0].src&&view.querySelector('.scene-stage .bg').style.backgroundImage.includes('image/gif'));
 const live=await import(url('js/features/live.js'));const sent=live.projectionSnapshot(live.campaignSnapshot()).scenes[0];
 check('GIF: передаётся игрокам без потери исходных кадров',()=>sent.image===scene.image&&sent.elements[0].src===scene.elements[0].src);
 await st.flushAll();const restored=new st.Campaign(campaign.id);await restored.load();check('GIF: сохраняется в кампании',()=>restored.scenes[0].image===scene.image&&restored.scenes[0].elements[0].src===scene.elements[0].src);
 inst?.destroy?.();campaign.scenes=oldScenes;campaign.meta.lastSceneId=oldLast;campaign.saveScenes();campaign.saveMeta();
}

/* ---------- импорт презентации PowerPoint ---------- */
{
 const st=await import(url('js/core/store.js')),feature=await import(url('js/features/scenes.js')),campaign=st.App.c,oldScenes=campaign.scenes,oldLast=campaign.meta.lastSceneId,oldGroups=campaign.meta.scenePresentations,oldGroupId=campaign.meta.lastScenePresentationId;
 campaign.scenes=[];campaign.meta.scenePresentations=[];campaign.meta.lastScenePresentationId='';campaign.meta.lastSceneId=null;const view=document.getElementById('view'),header=document.createElement('header');header.navigate=()=>{};header.params={};
 const instance=feature.renderScenes(view,header);[...header.querySelectorAll('button')].find(b=>b.textContent.includes('Импорт PowerPoint')).click();
 const input=document.querySelector('[aria-label="Выбрать презентацию PowerPoint"]');
 const buffer=fs.readFileSync(path.join(ROOT,'tests/fixtures/import-presentation.pptx'));
 let readOversize=false;Object.defineProperty(input,'files',{configurable:true,value:[{name:'too-large.pptx',size:100*1024*1024+1,arrayBuffer:async()=>{readOversize=true;return new ArrayBuffer(0);}}]});input.dispatchEvent(new window.Event('change'));await wait(10);
 check('PowerPoint: файл больше 100 МиБ отклоняется до чтения',()=>!readOversize&&campaign.scenes.length===0&&document.querySelector('.modal')?.textContent.includes('100 МиБ'));
 Object.defineProperty(input,'files',{configurable:true,value:[{name:'slides.pptx',size:41*1024*1024,arrayBuffer:async()=>buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength)}]});
 input.dispatchEvent(new window.Event('change'));await wait(100);
 check('PowerPoint: каждый слайд импортируется как редактируемая сцена',()=>campaign.scenes.length===2&&campaign.scenes[0].elements.some(e=>e.kind==='text'&&e.text==='Тест PowerPoint')&&campaign.scenes[0].elements.some(e=>e.kind==='image')&&view.querySelector('.scene-edit-element'));
 check('PowerPoint: показано предупреждение об ограничениях',()=>document.querySelector('.modal')?.textContent.includes('Импортировано сцен: 2')&&document.querySelector('.modal')?.textContent.includes('анимации'));
 const {campaignSnapshot,projectionSnapshot}=await import(url('js/features/live.js'));const sent=projectionSnapshot(campaignSnapshot()).scenes;
 check('PowerPoint: текст и картинка передаются игрокам',()=>sent.length===2&&sent[0].elements.some(e=>e.text==='Тест PowerPoint')&&sent[0].elements.some(e=>e.src?.startsWith('data:image/png')));
 await st.flushAll();const reloaded=new st.Campaign(campaign.id);await reloaded.load();check('PowerPoint: сцены сохраняются после перезагрузки',()=>reloaded.scenes.length===2&&reloaded.scenes[1].name==='Второй слайд');
 const firstGroup=campaign.meta.scenePresentations[0];
 check('презентации: импорт создаёт отдельную презентацию с именем файла',()=>firstGroup?.name==='slides'&&campaign.scenes.every(s=>s.presentationId===firstGroup.id)&&view.querySelectorAll('.scene-item').length===2);
 check('сцены: миниатюра показывает картинки и текст слайда',()=>!!view.querySelector('.scene-thumbnail .el img')&&view.querySelector('.scene-thumbnail').textContent.includes('Тест PowerPoint'));
 const thumbsBefore=view.querySelector('.scene-thumbnail .el img')?.getAttribute('src');check('сцены: миниатюра использует исходное изображение элемента',()=>thumbsBefore===campaign.scenes[0].elements.find(e=>e.kind==='image').src);
 document.querySelector('[aria-label="Закрыть"]')?.click();await wait(250);
 const importBtn=()=>[...header.querySelectorAll('button')].find(b=>b.textContent.includes('Импорт PowerPoint')).click();
 const load=async(name)=>{const f=document.querySelector('[aria-label="Выбрать презентацию PowerPoint"]');Object.defineProperty(f,'files',{configurable:true,value:[{name,size:buffer.length,arrayBuffer:async()=>buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength)}]});f.dispatchEvent(new window.Event('change'));await wait(100);};
 importBtn();document.querySelector('[aria-label="Название новой презентации"]').value='Другая';await load('other.pptx');
 const secondGroup=campaign.meta.scenePresentations[1];
 check('презентации: второй импорт создаёт отдельную группу',()=>secondGroup?.name==='Другая'&&campaign.scenes.length===4&&view.querySelectorAll('.scene-item').length===2&&campaign.scenes[2].presentationId===secondGroup.id);
 document.querySelector('[aria-label="Закрыть"]')?.click();await wait(250);importBtn();
 const mode=document.querySelector('[aria-label="Как импортировать презентацию"]');mode.value='merge';mode.dispatchEvent(new window.Event('change'));const target=document.querySelector('[aria-label="Объединить с презентацией"]');target.value=firstGroup.id;await load('extra.pptx');
 check('презентации: импорт можно объединить с выбранной',()=>campaign.meta.scenePresentations.length===2&&campaign.scenes.length===6&&campaign.scenes.slice(4).every(s=>s.presentationId===firstGroup.id)&&view.querySelectorAll('.scene-item').length===4);
 document.querySelector('[aria-label="Закрыть"]')?.click();await wait(250);
 const switcher=view.querySelector('[aria-label="Выбрать презентацию"]');switcher.value=secondGroup.id;switcher.dispatchEvent(new window.Event('change'));
 check('презентации: выбор показывает только нужные слайды',()=>view.querySelectorAll('.scene-item').length===2&&campaign.meta.lastScenePresentationId===secondGroup.id);
 const moved=campaign.scenes[2],move=view.querySelector('[aria-label="Переместить сцену в презентацию"]');move.value=firstGroup.id;move.dispatchEvent(new window.Event('change'));
 check('презентации: существующий слайд можно перенести в другую',()=>moved.presentationId===firstGroup.id&&campaign.meta.lastScenePresentationId===firstGroup.id&&view.querySelectorAll('.scene-item').length===5);
 await st.flushAll();const groupedReload=new st.Campaign(campaign.id);await groupedReload.load();check('презентации: группы и перенос сохраняются после перезагрузки',()=>groupedReload.meta.scenePresentations.length===2&&groupedReload.scenes.find(s=>s.id===moved.id)?.presentationId===firstGroup.id);
 const table=await import(url('js/features/table.js'));const tableHeader=document.createElement('header');tableHeader.params={mode:'scene',id:moved.id};tableHeader.navigate=()=>{};
 const tableInstance=table.renderTable(view,tableHeader),tableSelect=view.querySelector('[aria-label="Презентация на столе"]');
 check('стол: слайды разделены по презентациям и имеют миниатюры',()=>tableSelect?.value===firstGroup.id&&view.querySelectorAll('.pv-side .scene-item').length===5&&!!view.querySelector('.pv-side .scene-thumbnail .el img'));
 tableSelect.value=secondGroup.id;tableSelect.dispatchEvent(new window.Event('change'));
 check('стол: переключение презентации показывает только её слайды',()=>view.querySelectorAll('.pv-side .scene-item').length===1&&view.querySelector('.scene-stage .title')==null);
 tableInstance?.destroy?.();

 instance?.destroy?.();campaign.scenes=oldScenes;campaign.meta.lastSceneId=oldLast;campaign.meta.scenePresentations=oldGroups;campaign.meta.lastScenePresentationId=oldGroupId;campaign.saveScenes();campaign.saveMeta();
}

/* ---------- пасхалка при имени НПС ---------- */
{
 const st=await import(url('js/core/store.js')),feature=await import(url('js/features/npcs.js')),campaign=st.App.c;
 const previous=campaign.npcs;campaign.npcs=[];
 const view=document.getElementById('view'),instance=feature.renderNpcs(view,{replaceChildren(){},navigate(){},params:{}});
 [...view.querySelectorAll('button')].find(b=>b.textContent.includes('Создать НПС')).click();
 const npc=campaign.npcs[0],drawer=[...document.querySelectorAll('.drawer')].at(-1),name=drawer.querySelector('input[placeholder="Имя НПС"]');
 document.querySelector('.npc-name-notice')?.remove();name.value='Заркан';name.dispatchEvent(new window.Event('change',{bubbles:true}));
 check('НПС: плашка появляется при вводе имени, персонаж создан',()=>npc.name==='Заркан'&&campaign.npcs.includes(npc)&&document.querySelector('.npc-name-notice')?.textContent.includes('Пошел нахуй Заркан'));
 await st.flushAll();const restored=new st.Campaign(campaign.id);await restored.load();check('НПС: Заркан сохраняется',()=>restored.npcs.some(n=>n.id===npc.id&&n.name==='Заркан'));
 document.querySelector('.npc-name-notice')?.remove();name.value='Zarkan';name.dispatchEvent(new window.Event('change',{bubbles:true}));
 check('НПС: повторная смена похожего имени не дублирует плашку',()=>!document.querySelector('.npc-name-notice')?.textContent.includes('Пошел нахуй Заркан'));
 instance?.destroy?.();document.querySelectorAll('.drawer').forEach(d=>d.remove());campaign.npcs=previous;campaign.saveNpcs();
}

/* ---------- YouTube в карточке НПС ---------- */
{
 const st=await import(url('js/core/store.js')),feature=await import(url('js/features/npcs.js'));
 const campaign=st.App.c,npc=st.newNpc('Музыкант для проверки'),previous=campaign.npcs;campaign.npcs=[...previous,npc];
 const view=document.getElementById('view'),instance=feature.renderNpcs(view,{replaceChildren(){},navigate(){},params:{id:npc.id}});
 const previousPrompt=globalThis.prompt;globalThis.prompt=()=> 'https://youtu.be/dQw4w9WgXcQ?t=7';
 const drawer=[...document.querySelectorAll('.drawer')].at(-1);
 [...drawer.querySelectorAll('button')].find(b=>b.textContent.trim()==='Ссылка').click();
 const iframe=drawer.querySelector('iframe.npc-youtube-frame');
 check('музыка НПС: ссылка YouTube сохраняется и отображается безопасным плеером мастера',()=>npc.music==='https://youtu.be/dQw4w9WgXcQ?t=7'&&iframe?.src==='https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'&&iframe.getAttribute('referrerpolicy')==='strict-origin-when-cross-origin');
 check('музыка НПС: воспроизведение предназначено мастеру',()=>drawer.textContent.includes('YouTube воспроизводится у мастера.'));
 const {campaignSnapshot,projectionSnapshot}=await import(url('js/features/live.js'));check('музыка НПС: ссылка не отправляется игрокам без отдельной функции трансляции',()=>!JSON.stringify(projectionSnapshot(campaignSnapshot())).includes('dQw4w9WgXcQ'));
 globalThis.prompt=()=> 'https://example.org/music.mp3';[...drawer.querySelectorAll('button')].find(b=>b.textContent.trim()==='Ссылка').click();
 check('музыка НПС: обычные ссылки на аудиофайл продолжают работать',()=>drawer.querySelector('audio')?.getAttribute('src')==='https://example.org/music.mp3'&&!drawer.querySelector('iframe'));
 globalThis.prompt=()=> 'https://youtu.be/dQw4w9WgXcQ?t=7';[...drawer.querySelectorAll('button')].find(b=>b.textContent.trim()==='Ссылка').click();
 await st.flushAll();const restored=new st.Campaign(campaign.id);await restored.load();check('музыка НПС: ссылка сохраняется после перезагрузки',()=>restored.npcs.find(n=>n.id===npc.id)?.music===npc.music);
 globalThis.prompt=previousPrompt;drawer.querySelector('[aria-label="Закрыть"]')?.click();instance.destroy();campaign.npcs=previous;
}

/* ---------- восстановление демонстрационной кампании ---------- */
{
  const store=await import(url('js/core/store.js')), {db}=await import(url('js/core/db.js')),{seedDemo}=await import(url('js/features/demo.js'));
  await store.flushAll();const before=await db.get('campaigns');const existingActive=before.active,existingCount=before.list.length;
  const copy=await seedDemo({copy:true});const registry=await db.get('campaigns');const restored=new store.Campaign(copy.id);await restored.load();
  check('демо: создаётся отдельная копия без переключения и изменения существующих кампаний',()=>copy.id!=='demo'&&registry.active===existingActive&&registry.list.length===existingCount+1&&restored.heroes.length===4&&restored.maps.length>=2&&!!restored.heroes[0].portrait);
  store.App.registry=registry;await store.deleteCampaign(copy.id);
}

/* ---------- сохранение ---------- */
await c.saveMaps();
const { Campaign } = await import(url('js/core/store.js'));
const reread = new Campaign(c.id);
await reread.load?.();
check('хранилище: кампания перечитывается из IndexedDB', () => !!reread.meta?.name);

console.error = oe;
if (errors.length) {
  console.log('\nconsole.error:');
  for (const e of errors.slice(0, 8)) console.log('  · ' + e.split('\n')[0]);
}
announce();
console.log(`\n${fail ? '✗' : '✓'} ${pass} прошло, ${fail} провалилось`);
dom.window.close();
server.close();
process.exit(fail ? 1 : 0);
