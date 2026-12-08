import { sceneDrawingLayer } from './core/drawings.js';
import { sceneImage } from './core/scene-image.js';
import { dungeonBounds } from './core/dungeon.js';
// ============================================================
// EmberKeeper · приложение игрока (телефон/планшет)
//
// Своё приложение, а не зеркало стола: лист героя с правками,
// броски, синхронизация с мастером, его раздатки и просьбы
// бросить проверку, экран стола, библиотека, чат.
//
// Работает и без сервера: лист, кости и библиотека — локально,
// правки копятся и уходят мастеру при первом подключении.
// ============================================================

import { db, settings as SettingsStore } from './core/db.js';
import { el, clamp, artIcon } from './core/util.js';
import { createMapRenderer } from './features/map.js';
import { diceExpressions, classProgression, removeFlattenedClassTable, splitClassSubclasses, splitClassAttributes, classOptions } from './features/library.js';
import { cleanArticleText } from './core/library-clean.js';
import { requireLicense, createLicensePanel } from './core/license.js';
import { rollFormula, describeRoll, diceSoundControl, diceAppearanceControl } from './features/dice.js';
import { loadDiceAppearance } from './core/dice-styles.js';
import { diceFromResult, showDiceRoll, rollId } from './core/dice-visual.js';
import { heroFrameSettings } from './core/token-art.js';
import { heroFrameControls } from './features/hero-frame.js';

/* ================= состояние ================= */

const S = {
  connected: false,
  connecting: false,
  host: '',
  code: '',
  ws: null,
  me: null,                 // полный лист моего героя (с сервера)
  local: null,              // черновик листа в IndexedDB
  roster: [],               // герои кампании для выбора при входе
  party: [],                // визитки остальных героев
  handouts: [],
  scenes: [],
  meta: {},
  stage: null,              // что показывает мастер на «Столе»
  maps: [],                 // карты, присланные мастером (для вкладки «Стол»)
  mapsActiveId: null,       // какая карта активна у мастера
  mapView: null,            // полотно карты на текущей вкладке
  mapTick: 0,               // счётчик перерисовок: по нему понимаем, когда пересобрать
  chat: [],
  dice: [],
  unread: 0,
  tab: 'sheet',
  pending: {},              // правки, ещё не ушедшие мастеру
  lastPong: 0,
};

const KEY = {
  join: 'emberkeeper.player.join',       // {host, code, heroId}
  sheet: 'emberkeeper.player.sheet',     // полный лист локально
  pending: 'emberkeeper.player.pending', // неотправленные правки
  heroId: 'emberkeeper.player.heroId',   // выбранный герой кампании
  chat: 'emberkeeper.player.chat',       // история чата (последние 100)
};

/* ================= утилиты ================= */

const mod = (score) => Math.floor((Number(score || 10) - 10) / 2);
const signed = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
const icon = (name, cls = '') => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `ic ${cls}`.trim());
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
};

function toast(msg, type = 'info') {
  const host = document.getElementById('pa-toasts');
  const t = el('div', { class: `pa-toast ${type}` }, msg);
  host.append(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3100);
}

async function persist() {
  try {
    if (S.me) await db.set(KEY.sheet, S.me);
    await db.set(KEY.pending, S.pending);
  } catch { }
}

/* ================= кто я за столом ================= */

/**
 * Игрок без героя: либо берём сохранённого, либо просим выбрать
 * из списка кампании или ввести имя для нового героя.
 * Пока герой не выбран, мастер видит игрока безымянным — так быть не должно.
 */
function claimHero() {
  const savedId = localStorage.getItem(KEY.heroId);
  if (savedId) {
    const mine = S.roster.find((h) => h.id === savedId);
    if (mine) { adoptHero(mine); return; }
  }
  if (!S.roster.length && !S.heroName) return;

  const box = document.getElementById('pa-who');
  const sel = document.getElementById('pa-hero');
  const nameI = document.getElementById('pa-name');
  if (!box || !sel) return;
  box.hidden = false;
  const free = S.roster.filter((h) => !h.taken);
  sel.innerHTML = '';
  if (free.length) {
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = '— выбрать из кампании —';
    sel.append(ph);
    for (const h of free) {
      const o = document.createElement('option');
      o.value = h.id;
      o.textContent = [h.name, h.klass, h.level ? h.level + ' ур.' : ''].filter(Boolean).join(' · ');
      sel.append(o);
    }
    sel.hidden = false;
    sel.onchange = () => {
      const picked = free.find((h) => h.id === sel.value);
      if (picked) { adoptHero(picked); toast(`Вы играете за ${picked.name}`, 'ok'); }
    };
  } else {
    sel.hidden = true;
  }
  if (nameI) {
    nameI.onchange = () => {
      const name = nameI.value.trim().slice(0, 40);
      if (!name) return;
      S.heroName = name;
      const lid = 'p' + Math.random().toString(36).slice(2, 8);
      send({ type: 'hello', name: name, heroId: lid, create: true });
      adoptHero({ id: lid, name, level: 1, hp: 10, maxHp: 10, ac: 10, mine: true });
      toast('Герой создан — заполните лист', 'ok');
    };
  }
}

/** Привязываемся к герою кампании: дальше все правки идут в его лист. */
function adoptHero(hero) {
  S.me = { abilities: {}, saves: [], skills: {}, slots: [], attacks: [], spells: [], equipment: [], conditions: [], ...hero };
  S.heroName = S.me.name;
  localStorage.setItem(KEY.heroId, S.me.id);
  localStorage.setItem('emberkeeper.player.name', S.me.name || S.heroName || '');
  document.getElementById('pa-who').hidden = true;
  persist();
  // досылаем привязку, чтобы сервер раздал нам полный лист
  if (send({ type: 'hello', name: S.me.name || S.heroName, heroId: S.me.id })) {
    send({ type: 'hero', heroId: S.me.id, patch: { name: S.me.name } });
  }
  renderActive();
}

/* ================= подключение ================= */

function wsUrl() {
  const host = S.host.replace(/^wss?:\/\//, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const secure = /^https:/i.test(S.host) || location.protocol === 'https:';
  const proto = secure ? 'wss' : 'ws';
  const params = new URLSearchParams({ role: 'player', code: S.code });
  if (S.me?.id) params.set('hero', S.me.id);
  const name = S.me?.name || localStorage.getItem('emberkeeper.player.name') || '';
  if (name) params.set('name', name);
  return `${proto}://${host}/ws?${params}`;
}

function connect() {
  if (S.connecting) return;
  if (!S.host || !S.code) return;
  S.connecting = true;
  setStatus('connecting');
  let ws;
  try {
    ws = new WebSocket(wsUrl());
  } catch (e) {
    S.connecting = false;
    setStatus('offline');
    toast('Не удалось открыть соединение: ' + e.message, 'err');
    return;
  }
  S.ws = ws;

  const failTimer = setTimeout(() => {
    if (!S.connected) {
      S.connecting = false;
      setStatus('offline');
      toast('Стол не отвечает. Проверьте адрес и что мастер запустил сервер.', 'err');
    }
  }, 5000);

  ws.addEventListener('open', () => {
    clearTimeout(failTimer);
    S.connected = true;
    S.connecting = false;
    setStatus('online');
    flushPending();
    // догоняем мастер: у него могло не быть наших последних правок
    if (S.me?.id) send({ type: 'hello', name: S.me.name, heroId: S.me.id });
  });

  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    onMessage(msg);
  });

  ws.addEventListener('close', () => {
    clearTimeout(failTimer);
    S.connected = false;
    S.connecting = false;
    setStatus('offline');
    // переподключаемся, пока приложение открыто
    setTimeout(() => { if (!S.connected && S.host && S.code) connect(); }, 4000);
  });

  // держим соединение живым: сервер отвечает pong
  clearInterval(S.pingTimer);
  S.pingTimer = setInterval(() => {
    if (ws.readyState === 1) send({ type: 'ping' });
    else clearInterval(S.pingTimer);
  }, 20000);

  ws.addEventListener('error', () => {
    S.connected = false;
    S.connecting = false;
    setStatus('offline');
  });
}

function send(obj) {
  try {
    if (S.ws?.readyState === 1) { S.ws.send(JSON.stringify(obj)); return true; }
  } catch { }
  return false;
}

function onMessage(msg) {
  switch (msg.type) {
    case 'hello':
      S.connected = true;
      S.connecting = false;
      setStatus('online');
      break;

    case 'me':
      if (msg.payload) {
        const before = S.me ? JSON.stringify(S.me) : '';
        S.me = msg.payload;
        if (S.me.id) localStorage.setItem(KEY.heroId, S.me.id);
        if (before !== JSON.stringify(msg.payload)) persist();
        renderActive();
      }
      break;

    case 'campaign':
      S.party = msg.payload?.party || [];
      S.handouts = msg.payload?.handouts || [];
      S.scenes = Array.isArray(msg.payload?.scenes) ? msg.payload.scenes : [];
      S.meta = msg.payload?.meta || {};
      S.roster = msg.payload?.roster || [];
      // карты и активная карта: телефон не хранит их сам — только то, что прислал мастер
      if (Array.isArray(msg.payload?.maps)) S.maps = msg.payload.maps;
      if (msg.payload?.activeMapId) S.mapsActiveId = msg.payload.activeMapId;
      if (!S.me) claimHero();
      // на «Столе» карту не пересобираем с нуля: иначе она мигала бы на каждом
      // шаге токена у мастера. Достаточно перерисовать полотно.
      if (S.tab === 'table' && S.mapRedraw && S.stage?.mode !== 'scene') S.mapRedraw();
      else renderActive();
      break;

    case 'map:effect':
      if(S.tab==='table' && (!S.stage?.pause?.paused||['range-clear','preview-clear'].includes(msg.payload?.kind)))S.mapPlay?.(msg.payload);
      break;

    case 'party:update':
      if (msg.payload?.id) {
        S.party = S.party.map((h) => (h.id === msg.payload.id ? { ...h, ...msg.payload } : h));
        if (S.tab === 'table') renderActive();
      }
      break;

    case 'stage':
      S.stage = msg.payload;
      if (S.tab === 'table') renderActive();
      else if (msg.payload?.mode === 'handout') toast('Мастер прислал раздатку', 'ok');
      break;

    case 'handout':
      S.handouts = [msg.payload, ...S.handouts.filter((h) => h.id !== msg.payload.id)];
      toast('Новая раздатка: ' + (msg.payload.title || 'без названия'), 'ok');
      S.unread++;
      paintBadge();
      if (S.tab !== 'chat') bumpTab('table');
      renderActive();
      break;

    case 'chat:history':
      S.chat = msg.payload || [];
      saveChat();
      if (S.tab === 'chat') renderActive();
      break;

    case 'chat':
      S.chat.push(msg);
      if (S.chat.length > 200) S.chat.shift();
      saveChat();
      if (S.tab === 'chat') renderActive();
      else { S.unread++; paintBadge(); bumpTab('chat'); }
      break;

    case 'dice:history':
      S.dice = msg.payload || [];
      if (S.tab === 'dice') renderActive();
      break;

    case 'dice':
      showDiceRoll(msg);
      S.dice.push(msg);
      if (S.dice.length > 60) S.dice.shift();
      if (S.tab === 'dice') renderActive();
      else toast(`${msg.from}: ${msg.formula} → ${msg.total}`, 'info');
      break;

    case 'roll:request':
      onRollRequest(msg);
      break;

    case 'players':
      S.online = msg.online || [];
      if (S.tab === 'table') renderActive();
      break;

    case 'pong':
      S.lastPong = Date.now();
      break;

    case 'hero:changed':
      // мастер поправил лист — если это наш герой, обновляем поле
      if (S.me && msg.heroId === S.me.id) touchHero(msg.patch || {});
      break;
  }
}

function saveChat() {
  try { localStorage.setItem(KEY.chat, JSON.stringify(S.chat.slice(-100))); } catch { }
}

function onRollRequest(msg) {
  const who = msg.heroId ? (S.me?.id === msg.heroId ? 'вас' : 'игрока') : 'всех';
  toast(`Мастер просит бросить: ${msg.label || msg.kind}${msg.dc ? ` (СЛ ${msg.dc})` : ''} — ${who}`, 'warn');
  // мгновенно отправляем бросок, если это просьба мастеру ко всем или нам
  if (!msg.heroId || msg.heroId === S.me?.id) {
    S.request = msg;
    if (S.tab !== 'dice') bumpTab('dice');
    renderActive();
  }
}

/* ================= правки листа ================= */

/** Локально меняет поле героя и ставит правку в очередь мастеру. */
function updateHero(patch, { silent = false } = {}) {
  S.me = { ...(S.me || {}), ...patch };
  Object.assign(S.pending, patch);
  persist();
  if (!silent) paintSyncHint();
  if (send({ type: 'hero', heroId: S.me.id, patch })) {
    // ушло — очередь чистим после подтверждения сменой состояния
    setTimeout(() => flushPending(), 300);
  }
}

function flushPending() {
  if (!S.me?.id) return;
  if (!Object.keys(S.pending).length) return;
  if (!S.connected) return;
  const patch = { ...S.pending };
  if (send({ type: 'hero', heroId: S.me.id, patch })) {
    S.pending = {};
    persist();
    paintSyncHint();
  }
}

function touchHero(patch) {
  // пришло с сервера: не перетираем поля, которые мы только что правили
  const merged = { ...patch };
  for (const k of Object.keys(S.pending)) delete merged[k];
  if (Object.keys(merged).length) {
    S.me = { ...(S.me || {}), ...merged };
    persist();
    renderActive();
  }
}

function paintSyncHint() {
  const n = Object.keys(S.pending).length;
  const badge = document.getElementById('pa-status');
  if (!badge) return;
  if (n) badge.classList.add('dirty');
  else badge.classList.remove('dirty');
}

function setStatus(kind) {
  const box = document.getElementById('pa-status');
  if (!box) return;
  box.dataset.state = kind;
  const txt = box.querySelector('.pa-status-txt');
  if (txt) {
    txt.textContent = kind === 'online' ? 'на связи'
      : kind === 'connecting' ? 'подключаюсь…'
        : 'офлайн';
  }
  paintSyncHint();
}

/* ================= рендер ================= */

const MAIN = () => document.getElementById('pa-main');

function renderActive() {
  const main = MAIN();
  if (!main) return;
  main.scrollTop = 0;
  const tab = S.tab;
  document.querySelectorAll('.pa-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const title = document.getElementById('pa-title');
  const titles = { sheet: S.me?.name || 'Мой герой', dice: 'Кости', table: 'Стол', lib: 'Библиотека', chat: 'Чат' };
  if (title) title.textContent = titles[tab] || 'EmberKeeper';
  // При каждом полном обновлении вкладки освобождаем старый холст:
  // иначе анимированные состояния продолжают жить в отсоединённом DOM.
  if (S.mapView) { try { S.mapView(); } catch {} S.mapView = null; S.mapRedraw = null; }

  if (tab === 'sheet') return renderSheet(main);
  if (tab === 'dice') return renderDice(main);
  if (tab === 'table') return renderTable(main);
  if (tab === 'lib') return renderLibrary(main);
  if (tab === 'chat') return renderChat(main);
}

/* ---------- лист героя ---------- */

const ABIL = [
  ['str', 'Сила', 'СИЛ'], ['dex', 'Ловкость', 'ЛОВ'], ['con', 'Телосложение', 'ТЕЛ'],
  ['int', 'Интеллект', 'ИНТ'], ['wis', 'Мудрость', 'МДР'], ['cha', 'Харизма', 'ХАР'],
];

const SKILLS = [
  ['athletics', 'Атлетика', 'str'], ['acrobatics', 'Акробатика', 'dex'], ['sleight', 'Ловкость рук', 'dex'],
  ['stealth', 'Скрытность', 'dex'], ['arcana', 'Аркана', 'int'], ['history', 'История', 'int'],
  ['investigation', 'Расследование', 'int'], ['nature', 'Природа', 'int'], ['religion', 'Религия', 'int'],
  ['perception', 'Восприятие', 'wis'], ['insight', 'Проницательность', 'wis'], ['medicine', 'Медицина', 'wis'],
  ['survival', 'Выживание', 'wis'], ['animal', 'Животные', 'wis'], ['intimidation', 'Запугивание', 'cha'],
  ['deception', 'Обман', 'cha'], ['performance', 'Выступление', 'cha'], ['persuasion', 'Убеждение', 'cha'],
];

function section(title, ...children) {
  return el('section', { class: 'pa-section' },
    el('div', { class: 'pa-section-title' }, title),
    ...children,
  );
}

function numField(label, value, onInput, { min = -99, max = 999, suffix = '' } = {}) {
  const inp = el('input', {
    class: 'pa-num', type: 'number', inputmode: 'numeric', value: String(value ?? ''),
    min: String(min), max: String(max),
    onchange: (e) => {
      const v = clamp(parseInt(e.target.value, 10) || 0, min, max);
      e.target.value = String(v);
      onInput(v);
    },
  });
  return el('label', { class: 'pa-numfield' }, el('span', {}, label), inp, suffix ? el('i', {}, suffix) : null);
}

function renderSheet(main) {
  const h = S.me;
  if (!h) return renderNoHero(main);

  const hpPct = clamp((h.hp / Math.max(1, h.maxHp)) * 100, 0, 100);
  const nodes = [];

  // шапка героя
  nodes.push(el('div', { class: 'pa-hero-head' },
    el('div', { class: 'pa-portrait', style: h.portrait ? { backgroundImage: `url("${h.portrait}")` } : {} },
      h.portrait ? null : el('span', {}, (h.name || '?').slice(0, 1).toUpperCase())),
    el('div', { class: 'pa-hero-id' },
      el('input', {
        class: 'pa-name', value: h.name || '', placeholder: 'Имя героя',
        onchange: (e) => { updateHero({ name: e.target.value }); renderActive(); },
      }),
      el('div', { class: 'pa-hero-sub' },
        [h.klass || 'класс', h.level ? `${h.level} ур.` : '', h.race || 'вид'].filter(Boolean).join(' · ')),
      el('div', { class: 'pa-chips' },
        el('span', { class: 'pa-chip' }, `КД ${h.ac ?? 10}`),
        el('span', { class: 'pa-chip' }, `Иниц ${signed(h.initiative ?? 0)}`),
        el('span', { class: 'pa-chip' }, `Скорость ${h.speed ?? 30} фт`),
        h.passive ? el('span', { class: 'pa-chip' }, `Внимательность ${h.passive}`) : null,
      ),
    ),
  ));

  nodes.push(heroFrameControls(heroFrameSettings(h,S.maps), patch => updateHero(patch)));

  // хиты — главное, что трогают в бою
  nodes.push(el('div', { class: 'pa-hp-block' },
    el('div', { class: 'pa-hp-bar' }, el('i', { style: { width: hpPct + '%' } })),
    el('div', { class: 'pa-hp-row' },
      el('button', { class: 'pa-round', onclick: () => changeHp(-1) }, icon('minus')),
      el('div', { class: 'pa-hp-num' },
        el('input', {
          type: 'number', inputmode: 'numeric', value: String(h.hp ?? 0),
          onchange: (e) => updateHero({ hp: clamp(parseInt(e.target.value, 10) || 0, -99, 9999) }),
        }),
        el('span', {}, '/'),
        el('input', {
          type: 'number', inputmode: 'numeric', value: String(h.maxHp ?? 0),
          onchange: (e) => updateHero({ maxHp: clamp(parseInt(e.target.value, 10) || 1, 1, 9999) }),
        }),
      ),
      el('button', { class: 'pa-round', onclick: () => changeHp(+1) }, icon('plus')),
    ),
    el('div', { class: 'pa-hp-actions' },
      ...[1, 5, 10].map((n) => el('button', { class: 'pa-ghost', onclick: () => changeHp(-n) }, `−${n}`)),
      el('button', { class: 'pa-ghost', onclick: () => changeHp(+1) }, '+1'),
      el('button', { class: 'pa-ghost', onclick: () => changeHp(+5) }, '+5'),
      el('button', { class: 'pa-ghost', onclick: () => updateHero({ tempHp: (h.tempHp || 0) + 5 }) },
        `Временные ${h.tempHp || 0}`),
    ),
  ));

  // характеристики и спасброски
  nodes.push(section('Характеристики',
    el('div', { class: 'pa-abil-grid' }, ...ABIL.map(([k, label, short]) => {
      const score = h.abilities?.[k] ?? 10;
      const saveProf = Array.isArray(h.saves) && h.saves.includes(k);
      return el('div', { class: 'pa-abil' },
        el('div', { class: 'pa-abil-short' }, short),
        el('input', {
          class: 'pa-abil-score', type: 'number', inputmode: 'numeric', value: String(score),
          onchange: (e) => {
            const v = clamp(parseInt(e.target.value, 10) || 10, 1, 30);
            e.target.value = String(v);
            updateHero({ abilities: { ...(h.abilities || {}), [k]: v } });
            renderActive();
          },
        }),
        el('div', { class: 'pa-abil-mod' }, signed(mod(score))),
        el('button', {
          class: 'pa-save-btn' + (saveProf ? ' on' : ''),
          title: 'Спасбросок (нажмите, чтобы отметить владение)',
          onclick: () => {
            const saves = new Set(h.saves || []);
            saves.has(k) ? saves.delete(k) : saves.add(k);
            updateHero({ saves: [...saves] });
            renderActive();
          },
          oncontextmenu: (e) => { e.preventDefault(); rollSave(k, label, saveProf); },
        }, saveProf ? '•' : '·'),
        el('button', { class: 'pa-roll-btn', onclick: () => rollCheck(k, label, score, saveProf) }, icon('dice')),
      );
    })),
    el('div', { class: 'pa-hint' }, 'Серый кружок — владение спасброском. Кнопка с костью — бросок.'),
  ));

  // навыки
  nodes.push(section('Навыки',
    el('div', { class: 'pa-skills' }, ...SKILLS.map(([k, label, a]) => {
      const prof = !!(h.skills?.[k]);
      const total = mod(h.abilities?.[a] ?? 10) + (prof ? 2 : 0);
      return el('button', {
        class: 'pa-skill' + (prof ? ' on' : ''),
        onclick: () => {
          updateHero({ skills: { ...(h.skills || {}), [k]: !prof } });
          renderActive();
        },
        oncontextmenu: (e) => { e.preventDefault(); rollSkill(k, label, a, prof); },
      },
      el('span', { class: 'pa-skill-dot' }),
      el('span', { class: 'pa-skill-name' }, label),
      el('span', { class: 'pa-skill-val' }, signed(total)),
      );
    })),
    el('div', { class: 'pa-hint' }, 'Тап — владение, долгое нажатие (или долгий тап) — бросок.'),
  ));

  // бой
  nodes.push(section('Бой',
    el('div', { class: 'pa-grid-3' },
      numField('Инициатива', h.initiative ?? 0, (v) => updateHero({ initiative: v }), { min: -20, max: 60 }),
      numField('КД', h.ac ?? 10, (v) => updateHero({ ac: v }), { min: 1, max: 40 }),
      numField('Скорость', h.speed ?? 30, (v) => updateHero({ speed: v }), { min: 0, max: 300, suffix: 'фт' }),
    ),
    el('div', { class: 'pa-grid-3' },
      numField('Заклинания СЛ', h.spellDc ?? 0, (v) => updateHero({ spellDc: v }), { min: 0, max: 40 }),
      numField('Атака закл.', h.spellAtk ?? 0, (v) => updateHero({ spellAtk: v }), { min: -10, max: 40 }),
      numField('Внимательность', h.passive ?? 10, (v) => updateHero({ passive: v }), { min: 1, max: 40 }),
    ),
    h.conditions?.length ? el('div', { class: 'pa-chips', style: { marginTop: '8px' } },
      ...h.conditions.map((c) => el('span', { class: 'pa-chip warn' }, c))) : null,
    el('textarea', {
      class: 'pa-text', rows: 4, placeholder: 'Атаки: «Длинный меч +5, 1к8+3 рубящий»…',
      value: h.attacks || '',
      onchange: (e) => updateHero({ attacks: e.target.value }),
    }),
  ));

  // заклинания и снаряжение
  nodes.push(section('Заклинания',
    el('div', { class: 'pa-slots' }, ...(h.slots || []).slice(0, 6).map((n, i) => el('label', { class: 'pa-slot' },
      el('span', {}, `${i + 1} круг`),
      el('input', {
        type: 'number', inputmode: 'numeric', value: String(n || 0), min: '0', max: '20',
        onchange: (e) => {
          const slots = [...(h.slots || [0, 0, 0, 0, 0, 0, 0, 0, 0])];
          slots[i] = clamp(parseInt(e.target.value, 10) || 0, 0, 20);
          updateHero({ slots });
        },
      }),
    ))),
    el('textarea', {
      class: 'pa-text', rows: 5, placeholder: 'Заклинания: «Огненный шар, 8к6, Ловкость»…',
      value: h.spells || '',
      onchange: (e) => updateHero({ spells: e.target.value }),
    }),
  ));

  nodes.push(section('Снаряжение и деньги',
    el('textarea', {
      class: 'pa-text', rows: 4, placeholder: 'Снаряжение…', value: h.equipment || '',
      onchange: (e) => updateHero({ equipment: e.target.value }),
    }),
    el('input', {
      class: 'pa-text one', placeholder: 'Монеты: ЗМ 25, СМ 40…', value: h.currency || '',
      onchange: (e) => updateHero({ currency: e.target.value }),
    }),
  ));

  nodes.push(section('Заметки и цели',
    el('textarea', {
      class: 'pa-text', rows: 4, placeholder: 'Цели, связи, что важно помнить…',
      value: [h.goals, h.notes].filter(Boolean).join('\n\n'),
      onchange: (e) => updateHero({ notes: e.target.value }),
    }),
  ));

  nodes.push(el('div', { class: 'pa-footer-actions' },
    el('button', { class: 'pa-ghost', onclick: () => exportSheet() }, 'Выгрузить лист (JSON)'),
    el('button', { class: 'pa-ghost', onclick: () => rollInitiative() }, 'Бросок инициативы'),
  ));

  main.replaceChildren(...nodes);
}

function renderNoHero(main) {
  main.replaceChildren(el('div', { class: 'pa-empty' },
    icon('scroll', 'big'),
    el('h2', {}, 'Герой ещё не выбран'),
    el('p', {}, 'Подключитесь к столу мастера — ваши герои подтянутся сами. Или создайте лист здесь: он сохранится на телефоне и уйдёт мастеру, когда появится связь.'),
    el('button', { class: 'btn primary', onclick: createLocalHero }, 'Создать героя'),
    el('button', { class: 'btn', onclick: () => openJoin() }, 'Подключиться к столу'),
  ));
}

function createLocalHero() {
  const name = prompt('Имя героя?', 'Новый герой');
  if (!name) return;
  S.me = {
    id: 'local_' + Math.random().toString(36).slice(2, 10),
    name, klass: '', race: '', level: 1, hp: 10, maxHp: 10, ac: 10,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saves: [], skills: {}, slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], conditions: [],
  };
  persist();
  renderActive();
  toast('Лист создан на телефоне', 'ok');
}

function changeHp(delta) {
  if (!S.me) return;
  const hp = clamp((S.me.hp ?? 0) + delta, -99, S.me.maxHp ?? 9999);
  updateHero({ hp });
  renderActive();
}

function exportSheet() {
  const blob = new Blob([JSON.stringify(S.me, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `${(S.me?.name || 'hero').replace(/\s+/g, '_')}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

/* ================= кости ================= */

function rollDice(count, sides, { bonus = 0, label = '' } = {}) {
  const rolls = [];
  for (let i = 0; i < count; i++) rolls.push(1 + Math.floor(Math.random() * sides));
  const total = rolls.reduce((a, b) => a + b, 0) + bonus;
  const formula = `${count}к${sides}${bonus ? signed(bonus) : ''}`;
  S.lastRoll = { total, formula, label, at: Date.now() };
  const msg = { type: 'dice', id: rollId(), formula, total, rolls, label, dice: diceFromResult({ parts: [{ type: 'dice', sides, rolls }] }), appearance: loadDiceAppearance() };
  showDiceRoll({ ...msg, from: S.me?.name || 'Я' });
  send(msg);
  S.dice.push({ from: S.me?.name || 'Я', formula, total, rolls, label, at: Date.now(), self: true });
  if (S.dice.length > 60) S.dice.shift();
  animateRoll(total);
  if (S.tab === 'dice') renderActive();
  return total;
}

function animateRoll(total) {
  const box = document.getElementById('pa-roll-result');
  if (!box) return;
  box.textContent = String(total);
  box.classList.remove('pop');
  void box.offsetWidth;
  box.classList.add('pop');
}

function rollCheck(abil, label, score, prof) {
  const bonus = mod(score) + (prof ? 2 : 0);
  const total = rollDice(1, 20, { bonus, label: `${label} (спасбросок)` });
  toast(`${label}: d20${signed(bonus)} = ${total}`, 'ok');
}

function rollSave(abil, label, prof) {
  rollCheck(abil, label, S.me?.abilities?.[abil] ?? 10, prof);
}

function rollSkill(key, label, abil, prof) {
  const total = rollDice(1, 20, { bonus: mod(S.me?.abilities?.[abil] ?? 10) + (prof ? 2 : 0), label });
  toast(`${label}: ${total}`, 'ok');
}

function rollInitiative() {
  const bonus = S.me?.initiative ?? mod(S.me?.abilities?.dex ?? 10);
  const total = rollDice(1, 20, { bonus, label: 'инициатива' });
  toast(`Инициатива: ${total}`, 'ok');
}

function renderDice(main) {
  const req = S.request;
  const nodes = [
    req ? el('div', { class: 'pa-request' },
      el('div', { class: 'pa-request-k' }, 'Мастер просит бросок'),
      el('div', { class: 'pa-request-t' }, req.label || req.kind),
      req.dc ? el('div', { class: 'pa-request-d' }, `Сложность ${req.dc}`) : null,
      el('button', {
        class: 'btn primary', onclick: () => {
          const total = rollDice(1, 20, { bonus: req.dc ? 0 : 0, label: req.label || req.kind });
          if (req.dc) toast(total >= req.dc ? `Успех! ${total} против ${req.dc}` : `Провал: ${total} против ${req.dc}`, total >= req.dc ? 'ok' : 'err');
          S.request = null;
          renderActive();
        },
      }, 'Бросить d20'),
      el('button', { class: 'pa-ghost', onclick: () => { S.request = null; renderActive(); } }, 'Позже'),
    ) : null,

    el('div', { class: 'pa-roll-big' },
      el('div', { class: 'pa-roll-result' + (S.lastRoll ? ' pop' : ''), id: 'pa-roll-result' },
        S.lastRoll ? String(S.lastRoll.total) : '—'),
      el('div', { class: 'pa-roll-label' }, 'последний бросок'),
    ),

    diceSoundControl(),
    diceAppearanceControl(),
    el('div', { class: 'pa-dice-grid' },
      ...[4, 6, 8, 10, 12, 20, 100].map((s) => el('button', {
        class: 'pa-die', onclick: () => rollDice(1, s),
      }, `d${s}`)),
    ),

    el('div', { class: 'pa-dice-row' },
      el('label', {}, 'Количество',
        el('input', { id: 'pa-dcount', type: 'number', inputmode: 'numeric', value: '3', min: '0', max: '30' })),
      el('label', {}, 'Бонус',
        el('input', { id: 'pa-dbonus', type: 'number', inputmode: 'numeric', value: '0', min: '-30', max: '60' })),
      el('button', {
        class: 'btn primary', id: 'pa-droll', onclick: () => {
          const n = clamp(parseInt(document.getElementById('pa-dcount').value, 10) || 1, 1, 30);
          const b = clamp(parseInt(document.getElementById('pa-dbonus').value, 10) || 0, -30, 60);
          rollDice(n, 6, { bonus: b });
        },
      }, 'Бросить к6'),
    ),

    S.dice.length ? section('У стола',
      el('div', { class: 'pa-feed' }, ...[...S.dice].reverse().slice(0, 20).map((d) =>
        el('div', { class: 'pa-feed-row' + (d.self ? ' self' : '') },
          el('span', { class: 'pa-feed-who' }, d.self ? 'вы' : d.from),
          el('span', { class: 'pa-feed-what' }, d.label ? `${d.label}: ${d.formula}` : d.formula),
          el('span', { class: 'pa-feed-total' }, String(d.total)),
        ))),
    ) : null,
  ];
  main.replaceChildren(...nodes.filter(Boolean));
}

/* ================= стол ================= */

/**
 * Карта на телефоне: тот же рендерер, что у мастера, поэтому игроки видят
 * ровно то же самое — круги зрения, обрезанные стенами, и «краешек» токена
 * на границе видимости. Скрытые токены не рисуются, пропсы — тоже.
 */
function renderMap(main) {
  const pickMap = () => S.maps.find((m) => m.id === S.mapsActiveId)
    || S.maps.find((m) => m.id === S.stage?.mapId) || S.maps[0];
  const first = pickMap();
  if (!first) {
    main.replaceChildren(el('div', { class: 'pa-hint' }, 'Мастер ещё не открыл карту.'));
    return;
  }
  const board = el('div', { class: 'pa-map' });
  const canvas = el('canvas');
  board.append(canvas);
  const caption = el('div', { class: 'pa-hint' }, first.name || 'Карта');
  main.replaceChildren(board, caption);

  const view = { ox: 0, oy: 0, zoom: 1 };
  // doc берём каждый раз заново: мастер шлёт новые позиции токенов
  const rend = createMapRenderer(canvas, { doc: first, view, asPlayer: true });
  const fit = () => {
    const map = rend.state.doc || first;
    const r = board.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const b = dungeonBounds(map.dungeon), x = b ? b.x - 2 : 0, y = b ? b.y - 2 : 0;
    const width = b ? b.right - b.x + 4 : map.cols, height = b ? b.bottom - b.y + 4 : map.rows;
    const z = Math.min(r.width / (width * map.gridSize), r.height / (height * map.gridSize));
    view.zoom = z;
    view.ox = (r.width - width * map.gridSize * z) / 2 - x * map.gridSize * z;
    view.oy = (r.height - height * map.gridSize * z) / 2 - y * map.gridSize * z;
    rend.paint();
  };
  requestAnimationFrame(() => { rend.resize(); fit(); });
  const ro = new ResizeObserver(() => { rend.resize(); fit(); });
  ro.observe(board);
  S.mapPlay = payload => rend.playSharedEffect(payload);
  S.mapRedraw = () => {
    const fresh = pickMap();
    if (!fresh) return;
    rend.state.doc = fresh;
    caption.textContent = fresh.name || 'Карта';
    fit();
  };
  S.mapView = () => { rend.destroy(); ro.disconnect(); S.mapRedraw = null; S.mapPlay = null; };
}

function renderTable(main) {
  const st = S.stage || {};
  if (st.pause?.paused) {
    main.append(el('div', { class: 'pa-stage-card', style: { textAlign: 'center', padding: '32px', background: /^#[0-9a-f]{6}$/i.test(st.pause.color || '') ? st.pause.color : '#100d0c' } },
      el('div', { class: 'pa-stage-title' }, String(st.pause.title || 'Ждём мастера').slice(0, 100)),
      el('div', { class: 'pa-stage-text' }, String(st.pause.subtitle || '').slice(0, 180))));
    return;
  }
  const nodes = [];

  // карта — главное, что нужно видеть игрокам
  if (S.maps.length) {
    const mapBox = el('div', { class: 'pa-stage-card' });
    nodes.push(section('Карта', mapBox));
    // карту рисуем после вставки в DOM: до этого у полотна нет размеров
    setTimeout(() => { if (S.tab === 'table' && mapBox.isConnected) renderMap(mapBox); }, 0);
  }

  // раздатки от мастера — первым делом
  if (S.handouts.length) {
    nodes.push(section('От мастера',
      el('div', { class: 'pa-handouts' }, ...S.handouts.map((h) => el('button', {
        class: 'pa-handout', onclick: () => openHandout(h),
      },
      h.image ? el('span', { class: 'pa-handout-img', style: { backgroundImage: `url("${h.image}")` } }) : el('span', { class: 'pa-handout-ico' }, icon('scroll')),
      el('span', { class: 'pa-handout-t' }, h.title || 'Раздатка'),
      ))),
    ));
  }

  // партия
  if (S.party.length) {
    nodes.push(section('Партия',
      el('div', { class: 'pa-party' }, ...S.party.map((p) => el('div', {
        class: 'pa-partymate' + (p.id === S.me?.id ? ' me' : '') + (p.hp <= 0 ? ' dead' : ''),
      },
      el('div', { class: 'pa-pm-ava', style: p.portrait ? { backgroundImage: `url("${p.portrait}")` } : {} },
        p.portrait ? null : (p.name || '?').slice(0, 1)),
      el('div', { class: 'pa-pm-body' },
        el('div', { class: 'pa-pm-name' }, p.name || '—'),
        el('div', { class: 'pa-pm-sub' }, [p.klass, p.level ? `${p.level} ур.` : ''].filter(Boolean).join(' · ')),
        el('div', { class: 'pa-pm-hp' },
          el('i', { style: { width: clamp((p.hp / Math.max(1, p.maxHp)) * 100, 0, 100) + '%' } })),
      ),
      el('div', { class: 'pa-pm-num' }, `${p.hp}/${p.maxHp}`),
      )))),
    );
  }

  // что показывает мастер
  const mode = st.mode || 'map';
  const modeName = { map: 'карта', init: 'инициатива', heroes: 'партия', scene: 'сцена', handout: 'раздатка', clock: 'часы', relations: 'связи' }[mode] || mode;
  nodes.push(section('Экран мастера',
    el('div', { class: 'pa-stage-card' },
      el('div', { class: 'pa-stage-k' }, `сейчас: ${modeName}`),
      mode === 'scene' && sceneById(st.sceneId) ? renderPlayerScene(sceneById(st.sceneId)) : null,
      mode === 'clock' ? el('div', { class: 'pa-clocks' },
        ...(Array.isArray(st.clocks) && st.clocks.length ? st.clocks.map(cl => {
          const max = Math.max(1, Math.min(40, Math.trunc(Number(cl.max) || 8)));
          const value = Math.max(0, Math.min(max, Math.trunc(Number(cl.value) || 0)));
          return el('div', { class: 'pa-clock' },
            cl.group ? el('div', { class: 'pa-clock-group' }, cl.group) : null,
            el('strong', {}, cl.name || 'Шкала'),
            el('div', { class: 'pa-clock-pips' }, ...Array.from({ length: max }, (_, i) => el('span', { class: 'pa-clock-pip' + (i < value ? ' on' : '') }))),
            el('span', { class: 'pa-stage-k' }, `${value} / ${max}`));
        }) : [el('div', { class: 'pa-stage-k' }, 'Мастер пока не открыл шкалы.')]),
      ) : null,
      mode === 'handout' ? el('div', { class: 'pa-stage-k' }, 'раздатка открыта у всех') : null,
      el('button', { class: 'pa-ghost', onclick: () => { S.stage = null; renderActive(); } }, 'Скрыть'),
    ),
    el('div', { class: 'pa-hint' }, 'Полный экран стола — на большом экране: откройте /player.html с ноутбука или планшета.'),
  ));

  // инициатива
  const init = (S.initiative || []).slice(0, 12);
  if (init.length) {
    nodes.push(section('Инициатива',
      el('div', { class: 'pa-init' }, ...init.map((cb) => el('div', { class: 'pa-init-row' + (cb.id === S.meta?.activeCombatantId ? ' current' : '') },
        el('span', { class: 'pa-init-v' }, String(cb.init ?? '')),
        el('span', { class: 'pa-init-n' }, cb.name || ''),
        cb.maxHp ? el('span', { class: 'pa-init-hp' }, `${cb.hp}/${cb.maxHp}`) : null,
      ))),
    ));
  }

  if (!nodes.length) {
    nodes.push(el('div', { class: 'pa-empty' },
      icon('wifi', 'big'),
      el('h2', {}, 'Пока тихо'),
      el('p', {}, 'Здесь появятся раздатки, партия и то, что мастер показывает на столе. Подключитесь по коду приглашения.'),
      el('button', { class: 'btn primary', onclick: () => openJoin() }, 'Подключиться'),
    ));
  }
  main.replaceChildren(...nodes);
}

function renderPlayerScene(s) {
  const stage=el('div',{class:'pa-stage-scene',style:{background:s.backgroundColor || (s.theme==='dark'?'#141010':'#050403')}});
  if(s.image)stage.append(el('div',{class:'pa-scene-bg',style:{backgroundImage:`url("${s.image}")`}}));
  if(s.title)stage.append(el('div',{class:'pa-scene-title'},s.title));
  if(s.subtitle)stage.append(el('div',{class:'pa-scene-subtitle'},s.subtitle));
  if(s.text)stage.append(el('div',{class:'pa-scene-text'},s.text));
  for(const item of s.elements||[]){
    const wrap=el('div',{class:'pa-scene-el',style:{left:item.x+'%',top:item.y+'%',width:item.w+'%',height:item.h+'%',opacity:item.opacity??1,transform:`rotate(${item.rotate||0}deg)`}});
    if(item.kind==='image'&&item.src)wrap.append(...sceneImage(item));
    else if(item.kind==='text')wrap.append(el('div',{style:{fontFamily:item.font==='display'?'var(--font-display)':'var(--font-body)',fontSize:(item.size||4)+'cqw',color:item.color||'#f3e8d6',fontWeight:'600',whiteSpace:'pre-wrap'}},item.text||''));
    stage.append(wrap);
  }
  stage.append(sceneDrawingLayer(s.drawings || []));
  return stage;
}

function sceneById(id) {
  return (S.scenes || []).find((s) => s.id === id) || null;
}

function openHandout(h) {
  openModal(h.title || 'Раздатка', [
    h.image ? el('img', { src: h.image, class: 'pa-modal-img' }) : null,
    el('div', { class: 'pa-letter' }, h.text || ''),
  ]);
}

/* ================= библиотека ================= */

let LIB = null;

async function loadLibrary() {
  if (LIB) return LIB;
  const res = await fetch('data/library.json', { cache: 'force-cache' });
  if (!res.ok) throw new Error('библиотека недоступна');
  LIB = await res.json();
  return LIB;
}

function renderLibrary(main) {
  const cats = [
    ['spells', 'Заклинания'], ['bestiary', 'Бестиарий'], ['items', 'Предметы'],
    ['feats', 'Черты'], ['classes', 'Классы'], ['races', 'Виды'], ['backgrounds', 'Предыстории'],
  ];
  const catIcons = { spells: 'sparkles', bestiary: 'skull', items: 'chest', feats: 'star', classes: 'shield', races: 'user', backgrounds: 'scroll' };
  const state = S.lib || (S.lib = { cat: 'spells', ed: '2014', q: '', list: [], loaded: false });

  const searchI = el('input', {
    class: 'input pa-search', placeholder: 'Поиск: огненный шар, гоблин…', value: state.q,
    oninput: (e) => { state.q = e.target.value; drawList(); },
  });
  const listBox = el('div', { class: 'pa-lib-list' });
  const edSelect = el('div', { class: 'pa-seg' },
    ...['2014', '2024'].map((ed) => el('button', {
      class: state.ed === ed ? 'on' : '', onclick: () => { state.ed = ed; renderActive(); },
    }, ed)),
  );

  function drawList() {
    const d = LIB;
    if (!d) return;
    const list = d.editions?.[state.ed]?.[state.cat] || [];
    const q = state.q.trim().toLowerCase().replace(/ё/g, 'е');
    const found = (q ? list.filter((x) => String(x.n || '').toLowerCase().replace(/ё/g, 'е').includes(q)) : list).slice(0, 80);
    listBox.replaceChildren(...found.map((entry) => el('button', {
      class: 'pa-lib-item', onclick: () => openLibEntry(state.cat, entry),
    },
    el('span', { class: 'pa-lib-name' }, entry.n || entry.name || '—'),
    el('span', { class: 'pa-lib-meta' }, entry.lvl ? `${entry.lvl} круг` : entry.cr ? `ОП ${entry.cr}` : entry.type || ''),
    )));
    if (!found.length) listBox.append(el('div', { class: 'pa-muted' }, 'Ничего не нашлось'));
  }

  main.replaceChildren(
    el('div', { class: 'pa-lib-head' }, searchI),
    edSelect,
    el('div', { class: 'pa-lib-cats' }, ...cats.map(([id, label]) => el('button', {
      class: 'pa-cat' + (state.cat === id ? ' on' : ''),
      onclick: () => { state.cat = id; renderActive(); },
    }, artIcon(catIcons[id]), label))),
    listBox,
  );

  if (!LIB) {
    listBox.replaceChildren(el('div', { class: 'pa-loading' }, 'Загружаю библиотеку…'));
    loadLibrary().then(() => { state.loaded = true; if (S.tab === 'lib') drawList(); })
      .catch(() => listBox.replaceChildren(el('div', { class: 'pa-muted' }, 'Библиотека не загрузилась — нужен один раз интернет или сервер мастера.')));
  } else {
    drawList();
  }
}

function playerLibraryText(text) {
  text = String(text || '');
  const span = el('span');
  let last = 0;
  for (const item of diceExpressions(text)) {
    span.append(text.slice(last, item.index));
    span.append(el('button', { type: 'button', class: 'rollcode', title: 'Бросить ' + item.text,
      onclick: () => {
        const result = rollFormula(item.formula);
        if (!result) return;
        const rolls = result.parts.filter(p => p.type === 'dice').flatMap(p => p.rolls);
        const label = 'Библиотека';
        S.lastRoll = { total: result.total, formula: result.formula, label, at: Date.now() };
        const msg = { type: 'dice', id: rollId(), formula: result.formula, total: result.total, rolls, label, dice: diceFromResult(result), appearance: loadDiceAppearance() };
        showDiceRoll({ ...msg, from: S.me?.name || 'Я' });
        send(msg);
        S.dice.push({ from: S.me?.name || 'Я', formula: result.formula, total: result.total, rolls, label, at: Date.now(), self: true });
        if (S.dice.length > 60) S.dice.shift();
        toast(`${result.formula} = ${result.total} · ${describeRoll(result)}`, 'ok');
      },
    }, item.text));
    last = item.index + item.text.length;
  }
  span.append(text.slice(last));
  return span;
}

function openLibEntry(cat, entry) {
  const parts = [];
  if (entry.lvl != null) parts.push(entry.lvl ? `Круг ${entry.lvl}` : 'Заговор');
  if (entry.sch) parts.push(entry.sch);
  if (entry.cr) parts.push(`ОП ${entry.cr}`);
  if (entry.typ) parts.push(entry.typ);
  const content = [];
  const tableHost = el('div');
  function drawProgression(section = null) {
    if (!entry.tb?.length) return;
    const [head, ...rows] = classProgression(entry, section);
    const featureIndex = head.findIndex(h => /умения/i.test(h));
    tableHost.replaceChildren(el('div', { class: 'table-wrap class-table-wrap', tabindex: '0' }, el('table', { class: 'table class-table' },
      el('thead', {}, el('tr', {}, ...head.map((v, i) => el('th', { class: i === featureIndex ? 'class-table-features' : '' }, v)))),
      el('tbody', {}, ...rows.map(row => el('tr', {}, ...row.map((v, i) => el('td', { class: i === featureIndex ? 'class-table-features' : '' }, playerLibraryText(v || '—')))))),
    )));
  }
  if (cat === 'classes' && entry.tb?.length) { drawProgression(); content.push(tableHost); }
  const partsClass = cat === 'classes' ? splitClassSubclasses(entry, S.lib?.ed || '2014') : null;
  const body = [ ...(entry.p || []), entry.s, partsClass ? removeFlattenedClassTable(partsClass.base) : (entry.h || entry.text || entry.desc || '') ].filter(Boolean).join('\n\n');
  function formatted(text) {
    const host = el('div', { class: 'pa-letter' });
    const lines = cleanArticleText(text).split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const heading = /^Уровень\s+\d{1,2}:/.test(line) || (/^[А-ЯЁA-Z][^\n]{1,100}$/.test(line) && /^\d{1,2}(?:-й|-го)?\s+уровень,?\s+(?:опциональное\s+)?умение/i.test((lines[i + 1] || '').trim()));
      host.append(el(heading ? 'h4' : 'p', heading ? { class: 'class-feature-heading' } : {}, playerLibraryText(line)));
    }
    return host;
  }
  function formattedClassBody(text) {
    const parsed = splitClassAttributes(text, S.lib?.ed || '2014');
    const host = el('div');
    if (!parsed.attributes.length) host.append(el('div', { class: 'tiny faint' }, 'Ключевые атрибуты не выделены в имеющихся данных этой редакции.'));
    host.append(formatted(parsed.before));
    if (parsed.attributes.length) {
      host.append(el('h3', { class: 'class-section-heading' }, parsed.title));
      host.append(el('div', { class: 'class-attributes' }, ...parsed.attributes.map(field => el('div', { class: 'class-attribute' },
        el('b', {}, field.name), el('div', {}, ...field.value.split('\n').map(line => el('div', {}, playerLibraryText(line))))))));
      host.append(formatted(parsed.after));
    }
    return host;
  }
  const renderBody = partsClass ? formattedClassBody : formatted;
  if (partsClass?.subclasses.length) {
    const subHost = el('div');
    const picker = el('select', { class: 'input', 'aria-label': 'Подкласс или раздел' },
      el('option', { value: '' }, 'Без подкласса'),
      ...partsClass.subclasses.map((s, i) => el('option', { value: String(i) }, s.name)));
    picker.addEventListener('change', () => {
      const selected = picker.value === '' ? null : partsClass.subclasses[Number(picker.value)];
      subHost.replaceChildren(...(selected ? [el('h3', {}, selected.name), formatted(selected.text)] : []));
      drawProgression(selected);
    });
    content.unshift(el('div', { class: 'class-sub-picker' }, el('label', {}, 'Подкласс или раздел'), picker));
    content.push(renderBody(body || 'Описание отсутствует в офлайн-библиотеке.'), subHost);
  } else content.push(renderBody(body || 'Описание отсутствует в офлайн-библиотеке.'));

  if (cat === 'classes') {
    const options = classOptions(entry, S.lib?.ed || '2014');
    if (options.length) {
      const optionHost = el('div');
      const selector = el('select', { class: 'input', 'aria-label': 'Дополнительные разделы класса' },
        el('option', { value: '' }, 'Дополнительные разделы'),
        ...options.map((option, i) => el('option', { value: String(i) }, option.name)));
      selector.addEventListener('change', () => {
        const option = selector.value === '' ? null : options[Number(selector.value)];
        optionHost.replaceChildren();
        if (!option) return;
        optionHost.append(el('h3', {}, option.name));
        if (option.text) optionHost.append(formatted(option.text));
        else for (const item of option.items || []) optionHost.append(el('details', { class: 'sub-card' }, el('summary', {}, item.n), formatted(item.h)));
      });
      content.push(el('div', { class: 'class-sub-picker' }, selector), optionHost);
    }
  }
  openModal(entry.n || entry.name || 'Статья', [el('div', { class: 'pa-muted' }, parts.join(' · ')), ...content]);
}

/* ================= чат ================= */

function renderChat(main) {
  S.unread = 0;
  paintBadge();
  const feed = el('div', { class: 'pa-chat-feed' },
    ...(S.chat.length ? S.chat.map((m) => el('div', { class: `pa-msg ${m.role === 'dm' ? 'dm' : ''}` },
      el('div', { class: 'pa-msg-who' }, m.from || (m.role === 'dm' ? 'Мастер' : 'Игрок')),
      el('div', { class: 'pa-msg-text' }, m.text),
      el('div', { class: 'pa-msg-at' }, new Date(m.at || Date.now()).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })),
    )) : [el('div', { class: 'pa-muted' }, 'Пока никто не писал.')]),
  );

  const inp = el('input', {
    class: 'input pa-chat-inp', placeholder: S.connected ? 'Сообщение столу…' : 'Нет связи — сообщение уйдёт позже',
    onkeydown: (e) => { if (e.key === 'Enter') sendChat(inp); },
  });
  const sendBtn = el('button', { class: 'pa-send', onclick: () => sendChat(inp) }, icon('send'));

  main.replaceChildren(el('div', { class: 'pa-chat' }, feed, el('div', { class: 'pa-chat-bar' }, inp, sendBtn)));
  requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
}

function sendChat(inp) {
  const text = (inp.value || '').trim();
  if (!text) return;
  const msg = { type: 'chat', text, from: S.me?.name || 'Игрок', role: 'player', at: Date.now() };
  if (send({ type: 'chat', text })) {
    // сервер пришлёт обратно с ролями; локально показываем сразу
    S.chat.push(msg);
    saveChat();
  } else {
    S.chat.push({ ...msg, text: text + ' (не отправлено)' });
    toast('Нет связи со столом', 'warn');
  }
  inp.value = '';
  renderActive();
}

/* ================= модалки и мелочи ================= */

let modal = null;
function openModal(title, children) {
  closeModal();
  const host = document.getElementById('pa-modals');
  const box = el('div', { class: 'pa-modal' },
    el('div', { class: 'pa-modal-head' },
      el('div', { class: 'pa-modal-title' }, title),
      el('button', { class: 'pa-icon-btn', onclick: () => closeModal() }, icon('x')),
    ),
    el('div', { class: 'pa-modal-body' }, ...children),
  );
  const scrim = el('div', { class: 'pa-scrim', onclick: () => closeModal() });
  modal = el('div', { class: 'pa-modal-wrap' }, scrim, box);
  host.replaceChildren(modal);
}
function closeModal() {
  modal?.remove();
  modal = null;
}

function paintBadge() {
  const b = document.getElementById('pa-chat-badge');
  if (!b) return;
  if (S.unread > 0) { b.hidden = false; b.textContent = S.unread > 9 ? '9+' : String(S.unread); }
  else b.hidden = true;
}

function bumpTab(tab) {
  const btn = document.querySelector(`.pa-tab[data-tab="${tab}"]`);
  if (!btn) return;
  btn.classList.remove('pulse');
  void btn.offsetWidth;
  btn.classList.add('pulse');
}

/* ================= вход ================= */

function openJoin() {
  document.getElementById('pa-app').hidden = true;
  document.getElementById('pa-join').hidden = false;
  document.getElementById('pa-host').value = S.host;
  document.getElementById('pa-code').value = S.code;
}

async function boot() {
  await requireLicense();
  // локальные данные: лист и очередь правок
  try {
    const saved = await db.get(KEY.sheet);
    if (saved) S.me = saved;
    const pend = await db.get(KEY.pending);
    if (pend && typeof pend === 'object') S.pending = pend;
  } catch { }
  try {
    const join = JSON.parse(localStorage.getItem(KEY.join) || '{}');
    S.host = join.host || '';
    S.code = join.code || '';
  } catch { }
  try {
    S.chat = JSON.parse(localStorage.getItem(KEY.chat) || '[]');
  } catch { }

  // адрес по умолчанию — откуда открыли страницу
  const params = new URLSearchParams(location.search);
  if (params.get('host')) S.host = params.get('host');
  if (!S.host && location.protocol !== 'file:' && location.host) S.host = location.host;
  if (params.get('code')) S.code = params.get('code').toUpperCase();
  if (params.get('tab') && ['sheet', 'dice', 'table', 'lib', 'chat'].includes(params.get('tab'))) {
    S.tab = params.get('tab');
  }

  // тёмная тема телефона
  if (window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    document.documentElement.dataset.theme = 'parchment';
  }

  document.documentElement.dataset.sectionIcons = SettingsStore.get('sectionIcons') === 'minimal' ? 'minimal' : 'illustrated';
  for (const id of ['pa-icons', 'pa-icons-join']) {
    document.getElementById(id).addEventListener('click', () => {
      const select = el('select', { class: 'input', 'aria-label': 'Вид значков разделов', onchange: e => {
        SettingsStore.set('sectionIcons', e.target.value);
        document.documentElement.dataset.sectionIcons = e.target.value;
      } }, el('option', { value: 'illustrated' }, 'Иллюстрированные'), el('option', { value: 'minimal' }, 'Минималистичные'));
      select.value = document.documentElement.dataset.sectionIcons;
      openModal('Вид значков', [select]);
    });
  }
  wireJoin();
  wireTabs();
  for (const id of ['pa-license', 'pa-license-join']) {
    document.getElementById(id).addEventListener('click', () => openModal('Лицензия', [createLicensePanel({ beforeRemove: persist })]));
  }

  if (S.code && S.host) {
    enterApp();
    connect();
  } else if (params.get('auto') === '1') {
    enterApp();
  }
  setStatus('offline');
  renderActive();
}

function enterApp() {
  document.getElementById('pa-join').hidden = true;
  document.getElementById('pa-app').hidden = false;
  setStatus(S.connected ? 'online' : 'offline');
}

function wireJoin() {
  const go = document.getElementById('pa-go');
  const hostI = document.getElementById('pa-host');
  const codeI = document.getElementById('pa-code');
  const err = document.getElementById('pa-err');

  const attempt = () => {
    const host = hostI.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const code = codeI.value.trim().toUpperCase();
    if (!host) { err.textContent = 'Нужен адрес стола — его показывает мастер.'; return; }
    if (code.length < 4) { err.textContent = 'Код приглашения — 6 символов.'; return; }
    err.textContent = '';
    S.host = host;
    S.code = code;
    localStorage.setItem(KEY.join, JSON.stringify({ host, code }));
    enterApp();
    connect();
  };

  go.addEventListener('click', attempt);
  codeI.addEventListener('keydown', (e) => { if (e.key === 'Enter') attempt(); });
  hostI.addEventListener('keydown', (e) => { if (e.key === 'Enter') codeI.focus(); });
  document.getElementById('pa-back').addEventListener('click', () => {
    S.tab = 'sheet';
    renderActive();
  });
}

function wireTabs() {
  document.querySelectorAll('.pa-tab').forEach((b) => {
    b.addEventListener('click', () => {
      S.tab = b.dataset.tab;
      S.unread = S.tab === 'chat' ? 0 : S.unread;
      paintBadge();
      renderActive();
    });
  });
}

boot();

// для тестов и отладки
window.__pa = {
  S, updateHero, send, onMessage, connect,
  joinInfo: (host, code) => { S.host = host; S.code = code; enterApp(); connect(); },
  buildExposureFallback: () => S,
};
