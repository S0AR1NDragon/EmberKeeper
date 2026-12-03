// ============================================================
// EmberKeeper · точка входа: рейка, шапка, палитра команд, роутер
// ============================================================

import { el, icon, clamp, uid } from './core/util.js';
import { settings as SettingsStore, db } from './core/db.js';
import { toast, toastOk, toastErr, openModal, promptDialog, btn, emptyState, input, badge } from './core/ui.js';
import {
  App, bus, newMap, newScene, newHero, newNpc, newToken, newWall, newProp, newTemplate,
  newLight, createCampaign, loadRegistry, flushAll,
} from './core/store.js';
import { Router, route } from './core/router.js';

// модели для библиотеки/карты
window.__emberModel = {
  uid,
  newToken, newWall, newProp, newTemplate, newLight, newMap, newScene, newHero, newNpc,
};

// ---------------- описание разделов ----------------

const NAV = [
  { id: 'home', label: 'Пульт', icon: 'home', group: 'Стол' },
  { id: 'map', label: 'Карта', icon: 'map', group: 'Стол' },
  { id: 'initiative', label: 'Инициатива', icon: 'clash', group: 'Стол' },
  { id: 'table', label: 'Экран игроков', icon: 'screen', group: 'Стол' },
  { id: 'heroes', label: 'Герои', icon: 'user', group: 'Персонажи' },
  { id: 'npcs', label: 'НПС', icon: 'users', group: 'Персонажи' },
  { id: 'relations', label: 'Связи', icon: 'link', group: 'Персонажи' },
  { id: 'library', label: 'Библиотека', icon: 'book', group: 'Знания' },
  { id: 'bestiary', label: 'Бестиарий', icon: 'skull', group: 'Знания' },
  { id: 'glossary', label: 'Справочник', icon: 'scroll', group: 'Знания' },
  { id: 'generator', label: 'Генераторы', icon: 'sparkles', group: 'Творчество' },
  { id: 'scenes', label: 'Сцены', icon: 'image', group: 'Творчество' },
  { id: 'dice', label: 'Кости', icon: 'dice', group: 'Творчество' },
  { id: 'sessions', label: 'Журнал', icon: 'clock', group: 'Творчество' },
  { id: 'settings', label: 'Настройки', icon: 'settings', group: '—' },
];

const MOBILE = ['home', 'map', 'initiative', 'heroes', 'library'];

// ---------------- разметка оболочки ----------------

const rail = document.getElementById('rail');
const header = document.getElementById('header');
const view = document.getElementById('view');
const mobilebar = document.getElementById('mobilebar');
const boot = document.getElementById('boot');

function buildRail() {
  const groups = [];
  for (const item of NAV) {
    if (item.group === '—') continue;
    if (!groups.includes(item.group)) groups.push(item.group);
  }
  const active = Router.parse().path;
  rail.replaceChildren(
    el('div', { class: 'rail-brand', onclick: () => Router.go('home'), style: { cursor: 'pointer' } },
      el('img', { src: 'assets/img/logo.svg', alt: '', onerror: (e) => e.target.replaceWith(el('span', { style: { fontSize: '24px' } }, '🔥')) }),
      el('div', {},
        el('div', { class: 'name' }, 'EmberKeeper'),
        el('div', { class: 'sub' }, 'стол мастера'),
      ),
    ),
    el('div', { class: 'rail-actions' },
      el('button', { class: 'btn sm soft grow', title: 'Командная палитра (Ctrl+K)', 'aria-label': 'Открыть палитру команд', onclick: openPalette },
        icon('search'), el('span', { class: 'grow', style: { textAlign: 'left' } }, 'Найти…'), el('span', { class: 'kbd' }, '⌘K')),
    ),
    ...groups.flatMap(g => [
      el('div', { class: 'kicker', style: { padding: '12px 8px 4px' } }, g),
      ...NAV.filter(n => n.group === g).map(n => el('button', {
        class: 'nav-item' + (active === n.id ? ' active' : ''),
        'aria-current': active === n.id ? 'page' : null,
        'data-nav': n.id,
        onclick: () => { Router.go(n.id); closeRail(); },
        title: n.label,
      }, icon(n.icon), el('span', { class: 'lbl' }, n.label))),
    ]),
    el('div', { class: 'rail-foot' },
      el('div', { class: 'divider' }),
      el('button', { class: 'nav-item', onclick: () => { Router.go('settings'); closeRail(); } }, icon('settings'), el('span', { class: 'lbl' }, 'Настройки')),
      el('div', { class: 'row' },
        el('button', { class: 'btn sm ghost grow', style: { justifyContent: 'flex-start' }, onclick: campaignSwitcher, title: 'Сменить кампанию' },
          icon('folder'), el('span', { class: 'ver', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, (App.c?.meta?.name || 'Кампания').slice(0, 18)),
        ),
      ),
      el('div', { class: 'row', style: { alignItems: 'center', gap: '6px', marginTop: '2px' } },
        el('div', { class: 'ver grow' }, 'v' + (window.__emberVersion || '—') + ' · офлайн'),
        el('button', { class: 'btn sm ghost icon', title: 'Проверить обновление', 'data-update-btn': '1', onclick: () => window.__openUpdater ? window.__openUpdater(null, { force: true }) : null }, icon('refresh')),
      ),
    ),
  );
}

function buildMobileBar() {
  mobilebar.replaceChildren(...MOBILE.map(id => {
    const n = NAV.find(x => x.id === id);
    return el('button', { onclick: () => Router.go(id), 'data-nav': id }, icon(n.icon), el('span', {}, n.label));
  }));
  mobilebar.append(el('button', { onclick: openPalette }, icon('search'), el('span', {}, 'Найти')));
}

function markActive(path) {
  document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('active', b.dataset.nav === path));
}

// ---------------- рейка на мобильных ----------------

function openRail() {
  if (document.querySelector('.rail-scrim')) return;
  const scrim = el('div', { class: 'rail-scrim', onclick: closeRail });
  document.body.append(scrim);
  rail.classList.add('open');
}
function closeRail() {
  rail.classList.remove('open');
  document.querySelector('.rail-scrim')?.remove();
}

// ---------------- заголовок раздела ----------------

function makeHeader() {
  const api = {
    params: {},
    navigate(path, params = {}) { Router.go(path, params); },
    set(params) { this.params = params || {}; },
    replaceChildren(...nodes) {
      header.replaceChildren(...nodes);
      if (window.innerWidth <= 900) {
        header.prepend(el('button', { class: 'btn sm icon ghost', style: { marginRight: '4px' }, onclick: openRail }, icon('menu')));
      }
      header.append(el('button', { class: 'btn sm icon ghost', title: 'Палитра команд (Ctrl+K)', style: { marginLeft: '4px' }, onclick: openPalette }, icon('search')));
    },
    el: header,
  };
  return api;
}

const HEAD = makeHeader();

// ---------------- страницы (ленивые) ----------------

const viewCleaners = [];
function cleanupView() {
  while (viewCleaners.length) {
    try { viewCleaners.pop()?.(); } catch (e) { console.warn(e); }
  }
}

function mount(path, loader, { keepScroll = false } = {}) {
  route(path, {
    async render(params) {
      cleanupView();
      HEAD.set(params);
      view.classList.remove('no-scroll');
      const scrollTop = view.scrollTop;
      if (!keepScroll) view.scrollTop = 0;
      try {
        const mod = await loader();
        const pick = Object.keys(mod).find(k => k.startsWith('render'));
        const fn = typeof mod.default === 'function' ? mod.default : (pick ? mod[pick] : null);
        if (!fn) throw new Error('нет функции рендера в модуле ' + path);
        view.replaceChildren(el('div', { class: 'boot-inline muted' }, '…'));
        const inst = await fn(view, HEAD || params);
        if (inst?.destroy) viewCleaners.push(inst.destroy);
      } catch (e) {
        console.error('render ' + path, e);
        view.replaceChildren(emptyState({
          icon: 'flame', title: 'Раздел не открылся', text: String(e?.message || e),
          actions: [btn('На главную', { cls: 'primary', onClick: () => Router.go('home') })],
        }));
      }
      markActive(path);
    },
  });
}

// на случай если модуль вернул не default, а именованную функцию — оборачиваем
const L = (p) => () => import(p);

mount('home', L('./features/home.js'));
mount('map', L('./features/map.js'));
mount('initiative', L('./features/initiative.js'));
mount('heroes', L('./features/heroes.js'));
mount('npcs', L('./features/npcs.js'));
mount('relations', L('./features/relations.js'));
mount('library', L('./features/library.js'));
mount('bestiary', L('./features/homebrew.js'));
mount('glossary', L('./features/glossary.js'));
mount('generator', L('./features/generator.js'));
mount('scenes', L('./features/scenes.js'));
mount('sessions', L('./features/sessions.js'));
mount('dice', L('./features/dice.js'));
mount('settings', L('./features/settings.js'));
mount('table', L('./features/table.js'));
mount('player', L('./features/player.js'));

// ---------------- палитра команд ----------------

const COMMANDS = [
  { id: 'go-home', title: 'Пульт кампании', group: 'Перейти', icon: 'home', run: () => Router.go('home') },
  { id: 'go-map', title: 'Карта и туман', group: 'Перейти', icon: 'map', run: () => Router.go('map') },
  { id: 'go-init', title: 'Инициатива', group: 'Перейти', icon: 'clash', run: () => Router.go('initiative') },
  { id: 'go-heroes', title: 'Герои', group: 'Перейти', icon: 'user', run: () => Router.go('heroes') },
  { id: 'go-lib', title: 'Библиотека', group: 'Перейти', icon: 'book', run: () => Router.go('library') },
  { id: 'go-best', title: 'Бестиарий', group: 'Перейти', icon: 'skull', run: () => Router.go('bestiary') },
  { id: 'go-npc', title: 'НПС', group: 'Перейти', icon: 'users', run: () => Router.go('npcs') },
  { id: 'go-rel', title: 'Связи', group: 'Перейти', icon: 'link', run: () => Router.go('relations') },
  { id: 'go-gen', title: 'Генераторы', group: 'Перейти', icon: 'sparkles', run: () => Router.go('generator') },
  { id: 'go-sets', title: 'Настройки', group: 'Перейти', icon: 'settings', run: () => Router.go('settings') },
  { id: 'go-table', title: 'Экран игроков', group: 'Перейти', icon: 'screen', run: () => Router.go('table') },
  { id: 'dice', title: 'Бросить кости', group: 'Кости', icon: 'dice', run: () => Router.go('dice') },
  { id: 'd20', title: 'Бросок d20', group: 'Кости', icon: 'dice', run: () => import('./features/dice.js').then(m => m.quickRoll('d20', 'Проверка')) },
  { id: 'd20adv', title: 'Бросок d20 с преимуществом', group: 'Кости', icon: 'dice', run: () => import('./features/dice.js').then(m => m.quickRoll('d20adv', 'Преимущество')) },
  { id: 'roll-init', title: 'Бросить инициативу за всех', group: 'Бой', icon: 'clash', run: () => Router.go('initiative') },
  { id: 'new-hero', title: 'Новый герой', group: 'Создать', icon: 'user', run: () => makeHero() },
  { id: 'new-npc', title: 'Новый НПС', group: 'Создать', icon: 'users', run: () => makeNpc() },
  { id: 'new-map', title: 'Новая локация', group: 'Создать', icon: 'map', run: () => makeMap() },
  { id: 'new-scene', title: 'Новая сцена', group: 'Создать', icon: 'image', run: () => makeScene() },
  { id: 'new-camp', title: 'Новая кампания', group: 'Создать', icon: 'folder', run: () => makeCampaign() },
  { id: 'toggle-theme', title: 'Сменить тему (очаг → пергамент → обсидиан)', group: 'Вид', icon: 'sun', run: toggleTheme },
  { id: 'fullscreen', title: 'Полный экран', group: 'Вид', icon: 'screen', run: toggleFullscreen },
];

let paletteOpen = false;
function openPalette() {
  if (paletteOpen) return;
  paletteOpen = true;
  const q = input('', { placeholder: 'Команда, раздел или поиск по библиотеке…', style: { width: '100%', fontSize: '16px', height: '46px' } });
  const list = el('div', { class: 'stack-1', style: { maxHeight: '52vh', overflow: 'auto', marginTop: '8px' } });
  const foot = el('div', { class: 'tiny faint center', style: { marginTop: '8px' } }, '↑↓ выбрать · Enter открыть · Esc закрыть · Ctrl+K');
  const body = el('div', {}, q, list, foot);
  const m = openModal({ title: 'Палитра команд', size: 'md', body, className: 'palette' });

  let index = 0;
  let filtered = COMMANDS;
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    filtered = COMMANDS.filter(c => !term || (c.title + ' ' + c.group).toLowerCase().includes(term));
    if (term.length > 1) {
      filtered = [...filtered, {
        id: 'lib-search', title: `Искать «${q.value.trim()}» в библиотеке`, group: 'Поиск', icon: 'search',
        run: () => { m.close(); Router.go('library', { q: q.value.trim() }); },
      }];
    }
    if (!filtered.length) { list.replaceChildren(el('div', { class: 'muted', style: { padding: '18px' } }, 'Ничего не найдено')); return; }
    index = clamp(index, 0, filtered.length - 1);
    list.replaceChildren(...filtered.map((c, i) => el('button', {
      class: 'pal-row' + (i === index ? ' on' : ''),
      onclick: () => { m.close(); c.run(); },
      onmouseenter: () => { index = i; },
    },
      el('span', { class: 'pal-ic' }, icon(c.icon || 'sparkles')),
      el('span', { class: 'grow' }, c.title),
      el('span', { class: 'tiny faint' }, c.group),
    )));
  };
  q.addEventListener('input', () => { index = 0; draw(); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); index++; if (index >= filtered.length) index = 0; draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); index--; if (index < 0) index = filtered.length - 1; draw(); }
    if (e.key === 'Enter') { e.preventDefault(); const c = filtered[index]; if (c) { m.close(); c.run(); } }
  });
  draw();
  requestAnimationFrame(() => q.focus());
  const origClose = m.close;
  m.close = (...a) => { paletteOpen = false; origClose(...a); };
}

// ---------------- горячие клавиши ----------------

const HOTKEYS = [
  { g: 'Навигация', rows: [
    ['Ctrl / ⌘ + K', 'Палитра команд: разделы, действия, поиск'],
    ['g затем h', 'Пульт кампании'],
    ['g затем m', 'Карта'],
    ['g затем i', 'Инициатива'],
    ['g затем l', 'Библиотека'],
    ['?', 'Этот список'],
  ] },
  { g: 'Карта', rows: [
    ['V', 'Выбор и перемещение'],
    ['Пробел или Alt + ЛКМ', 'Панорама'],
    ['S / D', 'Стена / дверь'],
    ['F', 'Туман войны'],
    ['L / T', 'Свет / шаблон заклинания'],
    ['P / N', 'Предмет / токен'],
    ['R', 'Линейка'],
    ['M', 'Метка на карте'],
    ['Del', 'Удалить выделенное'],
    ['Esc', 'Снять выделение, закрыть панель'],
  ] },
  { g: 'Бой', rows: [
    ['Enter', 'Следующий ход в инициативе'],
    ['+ / −', 'Изменить хиты выделенного'],
  ] },
  { g: 'Повсюду', rows: [
    ['Esc', 'Закрыть окно или меню'],
    ['Ctrl / ⌘ + Enter', 'Сохранить в форме'],
  ] },
];

function openHotkeys() {
  const wrap = el('div', { class: 'hotkeys' },
    ...HOTKEYS.map(sec => el('div', { class: 'hk-group' },
      el('div', { class: 'kicker' }, sec.g),
      ...sec.rows.map(([k, d]) => el('div', { class: 'hk-row' },
        el('kbd', { class: 'kbd' }, k),
        el('span', { class: 'hk-desc' }, d),
      )),
    )),
  );
  openModal({ title: 'Горячие клавиши', size: 'md', body: wrap });
}

// ---------------- быстрые действия ----------------

async function makeHero() {
  const name = await promptDialog({ title: 'Новый герой', label: 'Имя персонажа', value: 'Новый герой' });
  if (!name) return;
  const { default: _ } = await import('./features/heroes.js');
  const h = newHero(name);
  App.c.heroes.push(h); App.c.saveHeroes();
  toastOk('Герой создан');
  Router.go('heroes', { id: h.id });
}

async function makeNpc() {
  const name = await promptDialog({ title: 'Новый НПС', label: 'Имя', value: 'Новый НПС' });
  if (!name) return;
  const n = newNpc(name);
  App.c.npcs.push(n); App.c.saveNpcs();
  toastOk('НПС создан');
  Router.go('npcs', { id: n.id });
}

async function makeMap() {
  const name = await promptDialog({ title: 'Новая локация', label: 'Название', value: 'Локация ' + (App.c.maps.length + 1) });
  if (!name) return;
  const m = newMap(name);
  App.c.maps.push(m); App.c.meta.activeMapId = m.id;
  App.c.saveMaps(); App.c.saveMeta();
  Router.go('map');
}

async function makeScene() {
  const name = await promptDialog({ title: 'Новая сцена', label: 'Название', value: 'Сцена ' + (App.c.scenes.length + 1) });
  if (!name) return;
  const s = newScene(name);
  App.c.scenes.push(s); App.c.saveScenes();
  Router.go('scenes', { id: s.id });
}

async function makeCampaign() {
  const name = await promptDialog({ title: 'Новая кампания', label: 'Название', value: 'Новая кампания' });
  if (!name) return;
  const id = await createCampaign(name);
  await App.loadCampaign(id);
  await loadRegistry2();
  buildRail();
  toastOk('Кампания создана');
  Router.go('home');
}

function toggleTheme() {
  const order = ['ember', 'parchment', 'obsidian'];
  const cur = SettingsStore.get('theme') || 'ember';
  const next = order[(order.indexOf(cur) + 1) % order.length];
  SettingsStore.set('theme', next);
  document.documentElement.dataset.theme = next;
  toast('Тема: ' + { ember: 'Тлеющий очаг', parchment: 'Пергамент', obsidian: 'Обсидиан' }[next]);
}

function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.();
}

async function campaignSwitcher() {
  const reg = await db.get('campaigns', null) || { list: [] };
  const list = reg.list || [];
  const body = el('div', { class: 'stack-2' },
    ...list.map(c2 => el('button', {
      class: 'btn' + (c2.id === App.c?.id ? ' primary' : ''),
      style: { justifyContent: 'space-between' },
      onclick: async () => {
        await App.loadCampaign(c2.id);
        buildRail();
        m.close();
        Router.go('home');
        toastOk('Открыта «' + c2.name + '»');
      },
    }, el('span', {}, c2.name), c2.id === App.c?.id ? badge('открыта', 'gold') : null)),
    el('div', { class: 'divider' }),
    btn('＋ Создать кампанию', { icon: 'plus', onClick: () => { m.close(); makeCampaign(); } }),
    btn('Импорт из файла', { icon: 'upload', onClick: () => { m.close(); Router.go('settings'); } }),
  );
  const m = openModal({ title: 'Кампании', sub: 'данные хранятся локально', size: 'sm', body });
}

async function loadRegistry2() {
  const reg = await loadRegistry();
  App.registry = reg;
}

// ---------------- горячие клавиши ----------------

let gPressed = 0;
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const tag = document.activeElement?.tagName;
  const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || document.activeElement?.isContentEditable;

  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape') { closeRail(); return; }
  if (typing) return;

  if (e.key === '?') { e.preventDefault(); openHotkeys(); return; }
  if (e.key === 'F1') { e.preventDefault(); openHotkeys(); return; }
  if (e.key.toLowerCase() === 'g') { gPressed = Date.now(); return; }
  if (Date.now() - gPressed < 900) {
    const map = { h: 'home', m: 'map', i: 'initiative', r: 'heroes', l: 'library', n: 'npcs', s: 'scenes', g: 'generator', d: 'dice', t: 'table', b: 'bestiary' };
    const p = map[e.key.toLowerCase()];
    if (p) { e.preventDefault(); Router.go(p); gPressed = 0; }
  }
});

// ---------------- запуск ----------------

// Если старт затянулся, окно не должно оставаться тёмной заставкой без выхода.
// Через 8 секунд показываем кнопки, через 20 — объясняем причину.
function armBootWatchdog() {
  const help = document.getElementById('boot-help');
  const sub = document.getElementById('boot-sub');
  const errLine = document.getElementById('boot-err');
  const started = Date.now();
  window.__bootStage = 'сборка оболочки';
  const showHelp = (msg) => {
    if (!document.getElementById('boot')) return;
    if (sub) sub.textContent = 'что-то пошло не так';
    if (errLine && msg) errLine.textContent = msg;
    if (help) help.hidden = false;
  };
  setTimeout(() => { if (document.getElementById('boot') && !document.body.dataset.booted) showHelp(); }, 8000);
  setTimeout(() => {
    if (!document.getElementById('boot') || document.body.dataset.booted) return;
    showHelp(`Этап: ${window.__bootStage || 'неизвестно'} · прошло ${Math.round((Date.now() - started) / 1000)} с`);
  }, 20000);
  window.addEventListener('error', (e) => {
    if (!document.getElementById('boot')) return;
    showHelp('Ошибка: ' + (e.message || e.error?.message || 'неизвестная') + ' — ' + (e.filename || '').split('/').pop());
  });
  window.addEventListener('unhandledrejection', (e) => {
    if (!document.getElementById('boot')) return;
    showHelp('Сбой загрузки: ' + (e.reason?.message || String(e.reason)));
  });
}
armBootWatchdog();

// ---------- окно обновления ----------
async function openUpdater({ force = false, preloaded = null } = {}) {
  const [{ btn, icon, openModal, toast, toastOk, toastErr }, up] = await Promise.all([
    import('./core/ui.js'), import('./core/updater.js'),
  ]);
  const { el } = await import('./core/util.js');
  const ctx = await up.appContext();
  const state = { info: preloaded || window.__updateInfo || null, busy: false };

  const bodyHost = el('div', { class: 'stack-2' });
  const foot = el('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } });
  const m = openModal({
    title: 'Обновление EmberKeeper',
    sub: `Установлено ${up.currentVersion()}${ctx.host ? ' · настольное приложение' : ' · браузер'}`,
    size: 'md',
    body: el('div', { class: 'stack-2' }, bodyHost),
    foot,
  });

  const row = (k, v) => el('div', { class: 'row', style: { justifyContent: 'space-between', gap: '12px' } },
    el('span', { class: 'muted' }, k), el('b', {}, v));

  function draw() {
    const info = state.info;
    bodyHost.replaceChildren();
    foot.replaceChildren();

    if (!info) {
      bodyHost.append(el('div', { class: 'muted' }, 'Проверяю обновления…'));
      foot.append(btn('Закрыть', { size: 'sm', onClick: () => m.close() }));
      return;
    }
    if (info.offline) {
      bodyHost.append(
        el('p', {}, 'Не удалось связаться с GitHub — похоже, нет интернета. Приложение продолжает работать офлайн.'),
        el('p', { class: 'tiny faint' }, 'Причина: ' + (info.error || 'сеть недоступна')),
      );
      foot.append(
        btn('Проверить снова', { icon: 'refresh', size: 'sm', cls: 'primary', onClick: () => runCheck(true) }),
        btn('Скачать вручную', { size: 'sm', onClick: () => window.open(info.pageUrl || 'https://github.com/S0AR1NDragon/EmberKeeper/releases', '_blank') }),
        btn('Закрыть', { size: 'sm', onClick: () => m.close() }),
      );
      return;
    }
    if (!info.newer) {
      bodyHost.append(
        el('p', {}, 'У вас последняя версия. Обновляться не нужно.'),
        row('Установлено', up.currentVersion()),
        row('Последняя', info.latest || '—'),
      );
      foot.append(
        btn('Проверить снова', { icon: 'refresh', size: 'sm', onClick: () => runCheck(true) }),
        btn('Готово', { size: 'sm', cls: 'primary', onClick: () => m.close() }),
      );
      return;
    }

    // есть новая версия
    bodyHost.append(
      el('p', {}, el('b', {}, `Доступна версия ${info.latest}.`), ' Данные кампаний при обновлении сохраняются.'),
      row('Установлено', up.currentVersion()),
      row('Новая версия', info.latest),
      info.assetName ? row('Файл', `${info.assetName} · ${up.humanSize(info.sizeBytes)}`) : null,
      el('div', { class: 'divider' }),
    );
    if (!ctx.canUpdate) {
      bodyHost.append(el('p', { class: 'small muted' },
        'Вы открыли приложение в браузере — установить обновление прямо отсюда нельзя. ' +
        'Скачайте установщик и запустите его поверх старой версии: ярлыки и данные останутся на месте.'));
      foot.append(
        btn('Скачать установщик', { icon: 'download', cls: 'primary', onClick: () => window.open(info.downloadUrl || info.pageUrl, '_blank') }),
        btn('Страница релиза', { size: 'sm', onClick: () => window.open(info.pageUrl, '_blank') }),
        btn('Позже', { size: 'sm', onClick: () => m.close() }),
      );
      return;
    }
    if (state.busy) {
      bodyHost.append(el('p', { class: 'muted' }, 'Передаю команду установки… Приложение закроется, установит новую версию и запустится снова.'));
      return;
    }
    bodyHost.append(el('p', { class: 'small muted' },
      'Нажмите «Обновить сейчас»: приложение скачает установщик (' + up.humanSize(info.sizeBytes) + '), ' +
      'проверит подпись файла и переустановит себя. Окно закроется на минуту — это нормально.'));
    foot.append(
      btn('Обновить сейчас', { icon: 'download', cls: 'primary', onClick: doInstall }),
      btn('Скачать вручную', { size: 'sm', onClick: () => window.open(info.downloadUrl || info.pageUrl, '_blank') }),
      btn('Позже', { size: 'sm', onClick: () => m.close() }),
    );
  }

  async function runCheck(force) {
    state.info = null; draw();
    state.info = await up.checkForUpdate({ force });
    window.__updateInfo = state.info;
    draw();
  }

  async function doInstall() {
    state.busy = true; draw();
    const r = await up.installUpdate(state.info);
    if (!r.ok) {
      state.busy = false; draw();
      toastErr('Не удалось начать обновление: ' + r.error);
      return;
    }
    bodyHost.replaceChildren(el('p', {}, 'Обновление запущено. Приложение сейчас закроется — откройте его снова через минуту.'));
    foot.replaceChildren();
    toastOk('Обновление запущено');
  }

  draw();
  // если окно открыли для ручной проверки — сразу проверяем
  if (!preloaded && !window.__updateInfo) runCheck(force);
  else if (force) runCheck(true);
  return m;
}
window.__openUpdater = (info, opts = {}) => openUpdater({ preloaded: info, ...opts });

async function bootApp() {
  const t0 = performance.now();
  // версия приложения — с сервера, чтобы «О программе» не расходилось с релизом
  fetch('api/info', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null))
    .then((info) => { if (info?.version) window.__emberVersion = info.version; })
    .catch(() => {});
  // тема
  const theme = SettingsStore.get('theme') || 'ember';
  document.documentElement.dataset.theme = theme;
  const bodyFont = SettingsStore.get('bodyFont');
  if (bodyFont) document.documentElement.dataset.body = bodyFont;
  // остальные настройки (плотность, масштабы, движение) — из того же applySettings
  window.__bootStage = 'импорт настроек';
  const { applySettings } = await import('./features/settings.js');
  try { applySettings(SettingsStore.load()); } catch (e) { console.warn('settings', e); }

  try {
    window.__bootStage = 'открытие хранилища';
    await App.init();
    if (!App.c) throw new Error('кампания не загрузилась');
    // демо-кампания при первом запуске
    if (!App.registry.list.some(x => x.id === 'demo') && !localStorage.getItem('emberkeeper.welcomed')) {
      const { seedDemo } = await import('./features/demo.js');
      await seedDemo();
      await App.loadCampaign('demo');
      await loadRegistry2();
      localStorage.setItem('emberkeeper.welcomed', '1');
    }
  } catch (e) {
    console.error('boot failed', e);
    document.body.dataset.booted = '1';
    view.replaceChildren(emptyState({
      icon: 'flame', title: 'Не удалось запустить',
      text: 'Браузер мог заблокировать IndexedDB (приватный режим?). Попробуйте обычное окно или откройте через localhost.',
      actions: [btn('Перезагрузить', { cls: 'primary', onClick: () => location.reload() })],
    }));
    boot?.remove();
    return;
  }

  window.__bootStage = 'построение меню';
  buildRail();
  buildMobileBar();

  // глобальные события
  bus.on('campaign:loaded', () => { buildRail(); });
  bus.on('route', ({ path }) => markActive(path));
  bus.on('route:error', (e) => toastErr('Ошибка раздела: ' + e.message));

  // онлайн/офлайн
  window.addEventListener('offline', () => toast('Офлайн-режим: всё продолжает работать', { type: 'warn' }));
  window.addEventListener('online', () => toastOk('Соединение восстановлено'));

  // сохранение при уходе
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });
  window.addEventListener('beforeunload', () => { flushAll(); });

  // service worker
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  window.__bootStage = 'открытие раздела';
  Router.start();
  document.body.dataset.booted = '1';
  const dt = Math.round(performance.now() - t0);
  // скрываем заставку
  setTimeout(() => {
    boot?.classList.add('done');
    setTimeout(() => boot?.remove(), 450);
  }, Math.max(0, 260 - dt));
  console.log(`%cEmberKeeper готов за ${dt} мс`, 'color:#f0c27b;font-weight:bold');

  // обновления: проверяем не чаще раза в час, окно показываем один раз на версию
  try {
    const up = await import('./core/updater.js');
    const info = await up.checkForUpdate();
    if (info?.newer && !up.alreadyShown(info.latest)) {
      up.markShown(info.latest);
      if (typeof window.__openUpdater === 'function') window.__openUpdater(info);
    }
    window.__updateInfo = info;
    // подпись в настройках: когда проверяли в последний раз
    const mark = document.getElementById('updateState');
    if (mark) mark.textContent = info?.newer
      ? `Доступна версия ${info.latest} — нажмите «Проверить обновление»`
      : info?.offline ? 'Проверить не удалось: нет связи с GitHub (работа офлайн продолжается)'
        : `Последняя проверка: ${new Date().toLocaleTimeString('ru-RU')} — обновлений нет`;
  } catch (e) { console.warn('проверка обновлений', e); }
}

bootApp();

// экспорт для отладки
window.EmberKeeper = { App, Router, bus, openPalette };
