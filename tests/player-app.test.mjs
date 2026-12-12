#!/usr/bin/env node
// ============================================================
// Приложение игрока в браузерной среде: jsdom + настоящий WebSocket.
//   node tests/player-app.test.mjs
//
// Проверяет то, что видит игрок на телефоне: вход по коду, выбор
// своего героя, правку хитов, бросок и чат — и то, что всё это
// действительно доходит до сервера.
// Нужны jsdom + fake-indexeddb (npm run deps).
// ============================================================

import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import { createPrivateKey, sign } from 'node:crypto';
import { deviceCode } from '../js/core/license.js';
import fs from 'node:fs';
import path from 'node:path';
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

const PORT = 8320 + Math.floor(Math.random() * 60);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + String(e.message).split('\n')[0]); }
};
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

/* ---------- сервер ---------- */

const server = spawn(process.execPath, ['server.mjs', '--port', String(PORT), '--quiet'], {
  cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

async function waitServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/info`);
      if (res.ok) return res.json();
    } catch { /* ещё поднимается */ }
    await wait(100);
  }
  throw new Error('сервер не поднялся:\n' + serverLog);
}
const info = await waitServer();
const INVITE = info.invite;

/* ---------- мастер присылает кампанию ---------- */

const CAMPAIGN = {
  meta: { name: 'Угли Врат', edition: '2014', handouts: [{ id: 'ho1', title: 'Письмо', text: 'Приходите в таверну', shared: true }] },
  heroes: [
    { id: 'heroA', name: 'Арина', player: 'Катя', klass: 'Волшебница', level: 4, hp: 12, maxHp: 20, ac: 15, notes: 'моя тайна', abilities: { str: 8, dex: 14, int: 17 } },
    { id: 'heroB', name: 'Торн', player: 'Миша', klass: 'Воин', level: 3, hp: 30, maxHp: 34, ac: 17, notes: 'чужая тайна' },
  ],
  initiative: [{ id: 'i1', name: 'Гоблин', init: 15, hp: 5, maxHp: 7 }],
  scenes: [{ id: 's1', name: 'Таверна', title: 'Таверна', text: 'Пахнет элем' }],
  activeMapId:'m1', maps:[{id:'m1',cols:20,rows:20,gridSize:50,tokens:[{id:'tA',type:'player',refId:'heroA',x:1,y:1,frameColor:'#123456',frameStyle:'wood'},{id:'tB',type:'player',refId:'heroB',x:2,y:1,frameColor:'#abcdef',frameStyle:'stone'}]},{id:'m2',cols:20,rows:20,gridSize:50,tokens:[{id:'tA2',type:'player',refId:'heroA',x:2,y:2}]}],
};

const master = new WebSocket(`ws://127.0.0.1:${PORT}/ws?role=dm&code=${INVITE}`);
await new Promise((res, rej) => {
  master.addEventListener('open', res, { once: true });
  master.addEventListener('error', () => rej(new Error('мастер не подключился')), { once: true });
});
master.send(JSON.stringify({ type: 'campaign', payload: CAMPAIGN }));
await wait(200);

/* ---------- телефон игрока ---------- */

const dom = new JSDOM(fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8'), {
  url: `http://127.0.0.1:${PORT}/app`, pretendToBeVisual: true,
});
const w = dom.window;
w.indexedDB = indexedDB;
w.IDBKeyRange = IDBKeyRange;
w.matchMedia = () => ({ matches: false, addEventListener() { }, removeEventListener() { } });
w.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, {
  get: (_, k) => k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({addColorStop(){}}) : k === 'measureText' ? () => ({width:10}) : () => {}, set: () => true,
});
w.WebSocket = WebSocket;
w.fetch = (u, o) => fetch(new URL(u, `http://127.0.0.1:${PORT}`), o);
const errors = [];
w.addEventListener('error', (e) => errors.push(e.message));

for (const g of ['window', 'document', 'navigator', 'location', 'localStorage', 'HTMLElement', 'Element', 'Node',
  'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle', 'requestAnimationFrame',
  'matchMedia', 'ResizeObserver', 'indexedDB', 'IDBKeyRange', 'Blob', 'URL', 'URLSearchParams', 'structuredClone', 'WebSocket', 'fetch']) {
  if (w[g] !== undefined && globalThis[g] === undefined) {
    try { Object.defineProperty(globalThis, g, { value: w[g], configurable: true, writable: true }); } catch { }
  }
}
globalThis.self = w;

// Тестовый ключ подставляется только загрузчиком license-test-loader.mjs.
// Приложение проходит реальную проверку подписи, не отключая защиту.
const testJwk = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/license-test-key.json'), 'utf8'));
const installation = '0123456789abcdef0123456789abcdef';
w.localStorage.setItem('emberkeeper.license.installation', installation);
const device = deviceCode('B', installation);
const prefix = 'EKL1.' + Buffer.from(JSON.stringify({ v: 1, product: 'EmberKeeper', device })).toString('base64url');
const signature = sign('sha256', Buffer.from(prefix), { key: createPrivateKey({ key: testJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
w.localStorage.setItem('emberkeeper.license.token', prefix + '.' + signature);

await import(pathToFileURL(path.join(ROOT, 'js/player-app.js')).href);
await wait(250);
const S = w.__pa.S;

await test('на пустом телефоне виден экран входа, а не пустой лист', () => {
  assert(!w.document.getElementById('pa-join').hidden, 'экран входа скрыт');
  assert(w.document.getElementById('pa-app').hidden, 'приложение открыто раньше времени');
  assert(w.document.querySelectorAll('.pa-tab').length === 5, 'должно быть пять вкладок');
});

await test('игрок: выбор значков сохраняется и применяется к вкладкам', () => {
  globalThis.CustomEvent = w.CustomEvent;
  w.document.getElementById('pa-icons-join').click();
  const select = w.document.querySelector('[aria-label="Вид значков разделов"]');
  assert(select);
  select.value = 'minimal'; select.dispatchEvent(new w.Event('change'));
  assert(w.document.documentElement.dataset.sectionIcons === 'minimal');
  assert(JSON.parse(w.localStorage.getItem('emberkeeper.settings')).sectionIcons === 'minimal');
  assert(w.document.querySelector('.pa-tab .section-icon img'));
  assert(w.document.querySelector('.pa-tab .section-icon svg'));
  select.value = 'illustrated'; select.dispatchEvent(new w.Event('change'));
  assert(w.document.documentElement.dataset.sectionIcons === 'illustrated');
  w.document.querySelector('.pa-modal-head button').click();
});

await test('экран игрока показывает информацию о лицензии', async () => {
  w.document.getElementById('pa-license-join').click();
  await wait(100);
  const modal = w.document.querySelector('.pa-modal');
  assert(modal && /Лицензия/.test(modal.textContent), 'окно лицензии не открылось');
  assert(/Активна/.test(modal.textContent), 'активная лицензия не показана');
  assert(modal.textContent.includes(device), 'код устройства не показан');
  assert(/Удалить лицензию/.test(modal.textContent), 'нет удаления лицензии');
  modal.querySelector('.pa-modal-head button').click();
});

await test('телефон подключается по адресу и коду', async () => {
  await w.__pa.joinInfo(`127.0.0.1:${PORT}`, INVITE);
  await wait(700);
  assert(S.connected, 'соединение не установилось');
  assert(!w.document.getElementById('pa-join').hidden === false, 'вход не закрылся');
});

await test('телефон предлагает выбрать героя из кампании', () => {
  assert(!w.document.getElementById('pa-who').hidden, 'выбор героя не показан');
  const options = [...w.document.querySelectorAll('#pa-hero option')].map((o) => o.value).filter(Boolean);
  assert(options.includes('heroA') && options.includes('heroB'), 'в списке нет героев кампании: ' + options);
});

await test('после выбора героя приходит его полный лист', async () => {
  const sel = w.document.getElementById('pa-hero');
  sel.value = 'heroA';
  sel.dispatchEvent(new w.Event('change'));
  await wait(400);
  assert(S.me?.name === 'Арина', 'герой не выбран');
  assert(S.me.notes === 'моя тайна', 'свой лист пришёл без личных заметок');
  assert(S.me.abilities?.int === 17, 'характеристики не пришли');
});

await test('сервер видит, что за столом именно Арина', async () => {
  const live = await (await fetch(`http://127.0.0.1:${PORT}/api/info`)).json();
  assert(live.online.some((o) => o.heroId === 'heroA' && o.name === 'Арина'),
    'сервер не привязал игрока к герою: ' + JSON.stringify(live.online));
});

await test('сцена с цветом и слоями доходит до телефона игрока', async () => {
 const updated={...CAMPAIGN,scenes:[{id:'s1',name:'Таверна',title:'',subtitle:'Ночь',backgroundColor:'#123456',elements:[{kind:'text',x:10,y:20,w:40,h:20,text:'Странник',size:5,color:'#ffffff'},{kind:'image',x:40,y:30,w:20,h:20,src:'data:image/png;base64,aGVsbG8=',originalSrc:'secret-original',outlineWidth:5,outlineColor:'#ffffff'}],drawings:[{width:8,color:'#ff0000',points:[{x:10,y:20},{x:500,y:20}]}]}],maps:CAMPAIGN.maps.map((m,i)=>i===0?{...m,drawings:[{width:.08,color:'#ff0000',points:[{x:1,y:1},{x:2,y:2}]}]}:m)};
 master.send(JSON.stringify({type:'campaign',payload:updated}));master.send(JSON.stringify({type:'stage',payload:{mode:'scene',sceneId:'s1'}}));await wait(400);
 w.document.querySelector('.pa-tab[data-tab="table"]').click();await wait(100);
 const slide=w.document.querySelector('.pa-stage-scene');assert(slide,'нет слайда: '+JSON.stringify({stage:S.stage,scenes:S.scenes,tab:S.tab,html:w.document.getElementById('pa-main').textContent.slice(0,200)}));assert(slide.style.background==='rgb(18, 52, 86)','фон: '+slide.style.background);assert(slide.querySelector('.pa-scene-subtitle')?.textContent==='Ночь','нет подзаголовка');assert(slide.querySelectorAll('.pa-scene-el').length===2,'нет элементов');assert(slide.textContent.includes('Странник'),'нет текста');assert(!slide.querySelector('.pa-scene-title'),'лишний заголовок');assert(!JSON.stringify(S.scenes).includes('secret-original'),'исходник передан');assert(slide.querySelector('.scene-drawing-layer path'),'рисунок сцены не показан');assert(slide.querySelector('feMorphology')?.getAttribute('radius')==='5','обводка не показана');assert(S.maps[0]?.drawings?.length===1,'рисунок карты не передан');
 master.send(JSON.stringify({type:'campaign',payload:CAMPAIGN}));await wait(200);
});

await test('экран героя показывает лист и поле хитов', () => {
  w.__pa.S.tab = 'sheet';
  w.document.querySelector('.pa-tab[data-tab="sheet"]').click();
  const main = w.document.getElementById('pa-main');
  assert(main.querySelectorAll('.pa-section').length >= 4, 'секций листа слишком мало');
  assert(main.querySelector('.pa-hp-num input'), 'нет поля текущих хитов');
  // имя живёт в <input value=…>, а не в тексте — проверяем оба места
  const nameInput = main.querySelector('.pa-name');
  assert(nameInput?.value === 'Арина', 'нет имени героя в шапке листа');
});

let received;
master.addEventListener('message', (ev) => {
  try {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'hero:changed' && msg.patch?.hp !== undefined) received = msg;
  } catch { }
});

await test('игрок меняет цвет и материал рамки в листе, изменения доходят до карт и мастера', async () => {
  let changes=[];
  const onMessage=ev=>{const msg=JSON.parse(ev.data);if(msg.type==='hero:changed' && (msg.patch?.frameColor||msg.patch?.frameStyle))changes.push(msg);};
  master.addEventListener('message',onMessage);
  const color=w.document.querySelector('[aria-label="Цвет рамки фишки"]');
  const material=w.document.querySelector('[aria-label="Материал рамки фишки"]');
  assert(color?.value==='#123456'&&material?.value==='wood','существующая рамка не показана');
  color.value='#2a7bc1';color.dispatchEvent(new w.Event('change'));
  await wait(500);
  const selector=w.document.querySelector('[aria-label="Материал рамки фишки"]');selector.value='crystal';selector.dispatchEvent(new w.Event('change'));
  await wait(700);
  assert(changes.some(m=>m.heroId==='heroA'&&m.patch.frameColor==='#2a7bc1')&&changes.some(m=>m.patch.frameStyle==='crystal'),'мастер не получил правки рамки');
  assert(S.me.frameColor==='#2a7bc1'&&S.me.frameStyle==='crystal','лист не сохранил настройки');
  const a=S.maps.find(m=>m.id==='m1')?.tokens.find(t=>t.id==='tA'),a2=S.maps.find(m=>m.id==='m2')?.tokens.find(t=>t.id==='tA2'),b=S.maps.find(m=>m.id==='m1')?.tokens.find(t=>t.id==='tB');
  assert(a?.frameColor==='#2a7bc1'&&a.frameStyle==='crystal'&&a2?.frameColor==='#2a7bc1'&&a2.frameStyle==='crystal','фишки героя не обновились');
  assert(b?.frameColor==='#abcdef'&&b.frameStyle==='stone','затронута чужая фишка');
  master.removeEventListener('message',onMessage);
});

await test('состояния героя синхронизируются с фишками и мастером по LAN', async () => {
  let change;const handler=ev=>{const msg=JSON.parse(ev.data);if(msg.type==='hero:changed' && msg.patch?.conditions)change=msg;};master.addEventListener('message',handler);
  w.__pa.updateHero({conditions:['Отравлен','Сбит с ног']});
  await wait(800);master.removeEventListener('message',handler);
  assert(change?.heroId==='heroA' && change.patch.conditions.includes('Отравлен'),'мастер не получил состояние');
  assert(S.me.conditions?.includes('Сбит с ног'),'состояние не вернулось в лист');
  const a=S.maps.find(m=>m.id==='m1')?.tokens.find(t=>t.id==='tA'),a2=S.maps.find(m=>m.id==='m2')?.tokens.find(t=>t.id==='tA2'),b=S.maps.find(m=>m.id==='m1')?.tokens.find(t=>t.id==='tB');
  assert(a?.conditions?.includes('Отравлен')&&a2?.conditions?.includes('Сбит с ног'),'состояния не дошли до карт');
  assert(!b?.conditions?.includes('Отравлен'),'состояние применилось к чужому герою');
});

await test('правка хитов на телефоне доходит до мастера', async () => {
  w.__pa.updateHero({ hp: 7 });
  await wait(500);
  assert(received?.patch?.hp === 7, 'мастер не получил новые хиты');
  assert(received.heroId === 'heroA', 'правка ушла не в того героя');
});

await test('хиты списываются кнопкой −', async () => {
  w.document.querySelector('.pa-tab[data-tab="sheet"]').click();
  const before = S.me.hp;
  const minus = [...w.document.querySelectorAll('.pa-hp-actions button')].find((b) => b.textContent === '−5');
  assert(minus, 'нет кнопки «−5»');
  minus.click();
  await wait(300);
  assert(S.me.hp === before - 5, `хиты не изменились: ${before} → ${S.me.hp}`);
});

await test('кость бросается и результат виден на экране', async () => {
  w.document.querySelector('.pa-tab[data-tab="dice"]').click();
  await wait(120);
  const die = w.document.querySelector('.pa-die');
  assert(die, 'нет кнопок костей');
  die.click();
  await wait(300);
  const shown = w.document.getElementById('pa-roll-result').textContent;
  assert(/^\d+$/.test(shown), 'результат броска не показан: ' + shown);
  assert(S.lastRoll?.total === Number(shown), 'показанный результат не совпадает с броском');
});

await test('игрок бросает d100 как две кости и тот же итог передаётся мастеру', async () => {
  const die = [...w.document.querySelectorAll('.pa-die')].find(b => b.textContent === 'd100');
  assert(die, 'нет кнопки d100');
  const received = new Promise(resolve => {
    const handler = ev => { try { const msg = JSON.parse(ev.data); if (msg.type === 'dice' && msg.formula.startsWith('1к100')) { master.removeEventListener('message', handler); resolve(msg); } } catch {} };
    master.addEventListener('message', handler);
  });
  die.click();
  const msg = await Promise.race([received, wait(2500).then(() => null)]);
  assert(msg && msg.dice?.length === 2, 'мастер не получил две кости');
  assert(msg.dice[0].kind === 'percent-tens' && msg.dice[1].kind === 'percent-ones', 'неверные типы d100');
  assert(msg.dice[0].value + msg.dice[1].value === msg.total && msg.total === S.lastRoll.total, 'грани не совпадают с результатом');
});

await test('чат отправляет сообщение и показывает ответ мастера', async () => {
  w.document.querySelector('.pa-tab[data-tab="chat"]').click();
  await wait(120);
  const input = w.document.querySelector('.pa-chat-inp');
  input.value = 'Я готова';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await wait(400);
  assert(S.chat.some((m) => m.text === 'Я готова'), 'своё сообщение не попало в ленту');

  const fromMaster = new Promise((res) => {
    master.addEventListener('message', (ev) => {
      try { if (JSON.parse(ev.data).type === 'chat') res(); } catch { }
    });
  });
  master.send(JSON.stringify({ type: 'chat', text: 'Начинаем через пять минут' }));
  await fromMaster;
  await wait(250);
  assert(S.chat.some((m) => m.text === 'Начинаем через пять минут'), 'сообщение мастера не дошло');
});

await test('раздатка от мастера появляется в приложении', async () => {
  master.send(JSON.stringify({ type: 'handout', payload: { id: 'ho2', title: 'Карта подземелья', text: 'Смотрите план' } }));
  await wait(400);
  assert(S.handouts.some((h) => h.id === 'ho2'), 'раздатка не появилась');
  w.document.querySelector('.pa-tab[data-tab="table"]').click();
  await wait(150);
  assert(w.document.getElementById('pa-main').textContent.includes('Карта подземелья'), 'раздатка не видна на «Столе»');
});

await test('мастер просит бросить проверку — телефон показывает просьбу', async () => {
  master.send(JSON.stringify({ type: 'roll:request', heroId: 'heroA', label: 'Восприятие', dc: 12 }));
  await wait(400);
  assert(S.request?.label === 'Восприятие', 'просьба не дошла');
  w.document.querySelector('.pa-tab[data-tab="dice"]').click();
  await wait(150);
  const box = w.document.getElementById('pa-main');
  assert(box.textContent.includes('Восприятие'), 'просьба не показана на вкладке костей');
});

await test('библиотека открывается и ищет заклинания', async () => {
  w.document.querySelector('.pa-tab[data-tab="lib"]').click();
  await wait(700);
  const search = w.document.querySelector('.pa-search');
  assert(search, 'нет строки поиска в библиотеке');
  const items = w.document.querySelectorAll('.pa-lib-item, .pa-cat');
  assert(items.length > 0, 'библиотека пуста даже без поиска');
});

await test('приложение не падало по ходу работы', () => {
  assert(!errors.length, 'ошибки: ' + errors.slice(0, 2).join('; '));
});

/* ---------- итог ---------- */

try { master.close(); } catch { }
server.kill('SIGKILL');
await wait(200);

console.log(`\n${failed ? '✗' : '✓'} ${passed} прошло, ${failed} провалилось`);
if (failed) {
  console.log('\nлог сервера:\n' + serverLog.slice(-1500));
  process.exit(1);
}
