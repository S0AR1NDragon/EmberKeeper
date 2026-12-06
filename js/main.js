// ============================================================
// EmberKeeper · точка входа: рейка, шапка, палитра команд, роутер
// ============================================================

import { el, icon, artIcon, clamp, uid } from './core/util.js';
import { dimDiagnostics, reportDim } from './core/dim.js';
import { settings as SettingsStore, db } from './core/db.js';
import { toast, toastOk, toastErr, openModal, promptDialog, btn, emptyState, input, badge, closeMenus } from './core/ui.js';
import {
  App, bus, newMap, newScene, newHero, newNpc, newToken, newWall, newProp, newTemplate,
  newLight, createCampaign, flushAll,
} from './core/store.js';
import { Router, route } from './core/router.js';
import { requireLicense } from './core/license.js';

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
  { id: 'table', label: 'Управление экраном', icon: 'screen', group: 'Стол' },
  { id: 'heroes', label: 'Герои', icon: 'user', group: 'Персонажи' },
  { id: 'npcs', label: 'НПС', icon: 'users', group: 'Персонажи' },
  { id: 'relations', label: 'Связи', icon: 'link', group: 'Персонажи' },
  { id: 'library', label: 'Библиотека', icon: 'book', group: 'Знания' },
  { id: 'bestiary', label: 'Бестиарий', icon: 'skull', group: 'Знания' },
  { id: 'glossary', label: 'Справочник', icon: 'scroll', group: 'Знания' },
  { id: 'assistant', label: 'Помощник мастера', icon: 'sparkles', group: 'Творчество' },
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

let renderedNavOrder = '';
function buildRail() {
  renderedNavOrder = JSON.stringify(SettingsStore.get('navOrder') || []);
  const order = SettingsStore.get('navOrder');
  const movable = NAV.filter(n => n.id !== 'settings');
  const ordered = Array.isArray(order) ? [...new Set(order)].map(id => movable.find(n => n.id === id)).filter(Boolean) : [];
  const items = [...ordered, ...movable.filter(n => !ordered.includes(n))];
  const customOrder = ordered.length > 0;
  const groups = [];
  for (const item of items) {
    if (item.group === '—') continue;
    if (!groups.includes(item.group)) groups.push(item.group);
  }
  const active = Router.parse().path;
  rail.replaceChildren(
    el('div', { class: 'rail-brand', onclick: () => Router.go('home'), style: { cursor: 'pointer' } },
      el('span', { class: 'theme-logo', 'aria-hidden': 'true' }),
      el('div', {},
        el('div', { class: 'name' }, 'EmberKeeper'),
        el('div', { class: 'sub' }, 'стол мастера'),
      ),
    ),
    el('button', { class: 'campaign-switch', title: 'Выбрать кампанию', 'aria-label': 'Выбрать кампанию', onclick: campaignSwitcher },
      icon('folder'),
      el('span', { class: 'campaign-switch-text' }, el('span', { class: 'campaign-switch-caption' }, 'Кампания'), el('strong', {}, App.c?.meta?.name || App.activeInfo()?.name || 'Кампания')),
      icon('chevron-down'),
    ),
    el('div', { class: 'rail-actions' },
      el('button', { class: 'btn sm soft grow', title: 'Командная палитра (Ctrl+K)', 'aria-label': 'Открыть палитру команд', onclick: openPalette },
        icon('search'), el('span', { class: 'grow', style: { textAlign: 'left' } }, 'Найти…'), el('span', { class: 'kbd' }, '⌘K')),
    ),
    ...(customOrder ? [null] : groups).flatMap(g => [
      ...(g ? [el('div', { class: 'kicker', style: { padding: '12px 8px 4px' } }, g)] : []),
      ...items.filter(n => !g || n.group === g).map(n => el('button', {
        class: 'nav-item' + (active === n.id ? ' active' : ''),
        'aria-current': active === n.id ? 'page' : null,
        'data-nav': n.id,
        onclick: () => { Router.go(n.id); closeRail(); },
        title: n.label,
      }, artIcon(n.icon), el('span', { class: 'lbl' }, n.label))),
    ]),
    el('div', { class: 'rail-foot' },
      el('div', { class: 'divider' }),
      el('button', { class: 'nav-item' + (active === 'settings' ? ' active' : ''), 'data-nav': 'settings', title: 'Настройки', onclick: () => { Router.go('settings'); closeRail(); } }, artIcon('settings'), el('span', { class: 'lbl' }, 'Настройки')),
      el('div', { class: 'row', style: { alignItems: 'center', gap: '6px', marginTop: '2px' } },
        el('div', { class: 'ver grow' }, 'v' + (window.__emberVersion || '—') + ' · офлайн'),
        el('button', { class: 'btn sm ghost icon', title: 'Проверить обновление', 'data-update-btn': '1', onclick: checkUpdatesNow }, icon('refresh')),
      ),
    ),
  );
}

function buildMobileBar() {
  mobilebar.replaceChildren(...MOBILE.map(id => {
    const n = NAV.find(x => x.id === id);
    return el('button', { onclick: () => Router.go(id), 'data-nav': id }, artIcon(n.icon), el('span', {}, n.label));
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
mount('assistant', L('./features/assistant.js'));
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
  try {
    const id = await createCampaign(name);
    await App.loadCampaign(id);
    buildRail();
    toastOk('Кампания создана');
    Router.go('home');
  } catch (e) { toastErr('Не удалось создать кампанию: ' + e.message); }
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
        try {
          await App.loadCampaign(c2.id);
          buildRail();
          m.close();
          Router.go('home');
          toastOk('Открыта «' + c2.name + '»');
        } catch (e) { toastErr('Не удалось открыть кампанию: ' + e.message); }
      },
    }, el('span', {}, c2.name), c2.id === App.c?.id ? badge('открыта', 'gold') : null)),
    el('div', { class: 'divider' }),
    btn('＋ Создать кампанию', { icon: 'plus', onClick: () => { m.close(); makeCampaign(); } }),
    btn('Импорт из файла', { icon: 'upload', onClick: () => { m.close(); Router.go('settings'); } }),
  );
  const m = openModal({ title: 'Кампании', sub: 'данные хранятся локально', size: 'sm', body });
}

// ---------------- горячие клавиши ----------------

let gPressed = 0;
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const tag = document.activeElement?.tagName;
  const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || document.activeElement?.isContentEditable;

  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape') { closeMenus(); closeRail(); return; }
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
// кнопка «проверить обновление»: модуль окна грузим по требованию
async function checkUpdatesNow() {
  try {
    if (!window.__openUpdater) {
      const ui = await import('./features/updater-ui.js');
      window.__openUpdater = ui.openUpdaterFor;
    }
    window.__openUpdater(null, { force: true });
  } catch (e) {
    console.warn('окно обновления', e);
  }
}

async function bootApp() {
  await requireLicense();
  armBootWatchdog();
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

  // The projection publisher belongs to the master, not to the display/preview.
  if (!location.hash.startsWith('#/player')) {
    const [{ startProjectionSync }, { campaignSnapshot, projectionSnapshot }] = await Promise.all([
      import('./features/table.js'), import('./features/live.js'),
    ]);
    startProjectionSync(campaignSnapshot, projectionSnapshot);
  }

  window.__bootStage = 'построение меню';
  buildRail();
  buildMobileBar();

  // глобальные события
  bus.on('campaign:loaded', () => { buildRail(); });
  bus.on('campaign:changed', () => { buildRail(); });
  window.addEventListener('emberkeeper:settings', (e) => { if (e.detail?.key === 'navOrder' && JSON.stringify(e.detail.value || []) !== renderedNavOrder) buildRail(); });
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
    // После обновления приложения в кэше остаются старые css/js. Когда новый
    // service worker перехватывает управление, перезагружаем страницу один раз —
    // иначе «обновил, а ничего не изменилось».
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // на старте проверяем свежий sw.js и просим новый сразу вступить в силу
      reg.update?.().catch(() => {});
      if (reg.waiting) reg.waiting.postMessage('skip-waiting');
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) {
            w.postMessage('skip-waiting');
          }
        });
      });
    }).catch(() => {});
  }

  // «тёмный экран»: если что-то занижает яркость — снимаем и объясняем причину
  try {
    const d = dimDiagnostics();
    if (d.fixes.length) {
      console.warn('EmberKeeper: интерфейс затемнён', d);
      reportDim(d);
    }
    window.__dimReport = d;
    setTimeout(() => {
      const again = dimDiagnostics();
      if (again.fixes.length && !document.querySelector('.dim-report')) {
        console.warn('EmberKeeper: затемнение появилось позже', again);
        reportDim(again);
      }
    }, 1500);
  } catch (e) { console.warn('диагностика яркости', e); }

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

  // обновления: тихая проверка (не чаще раза в час), окно — один раз на версию
  try {
    const ui = await import('./features/updater-ui.js');
    window.__openUpdater = ui.openUpdaterFor;   // кнопки меню и настроек зовут это
    const info = await ui.autoCheck();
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
