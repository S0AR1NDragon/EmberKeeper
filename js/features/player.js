// ============================================================
// EmberKeeper · экран игрока: отдельная вкладка/устройство.
// Слушает BroadcastChannel/localStorage (и WebSocket в LAN-режиме)
// и показывает карту, инициативу, партию, сцены и раздатка.
// ============================================================

import { el, clamp } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import { App, bus } from '../core/store.js';
import { createMapRenderer, seesPoint, keyOf } from './map.js';
import { showDiceRoll } from '../core/dice-visual.js';

const STAGE_KEY = 'emberkeeper.stage';

export function renderPlayer(view, header) {
  // страница игрока полностью самостоятельная — без рейки
  document.body.classList.add('player-mode');
  const shell = document.getElementById('rail');
  if (shell) shell.style.display = 'none';
  document.getElementById('mobilebar')?.style.setProperty('display', 'none');
  document.getElementById('header')?.style.setProperty('display', 'none');

  view.classList.add('no-scroll');
  view.style.padding = '0';

  const state = {
    mode: 'map',
    sceneId: null,
    handoutId: null,
    mapId: null,
    connected: false,
    lastMessage: null,
    maps: [],          // карты, присланные мастером (у телефона своей базы нет)
    activeMapId: null,
  };
  const mapById = (id) => state.maps.find((m) => m.id === id) || null;

  const stage = el('div', { class: 'player-full' });
  const overlay = el('div', { class: 'player-overlay' });
  const badgeEl = el('div', { class: 'player-conn' });
  view.replaceChildren(stage, overlay, badgeEl);

  // ---------- подключение ----------
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('emberkeeper.live') : null;
  const wsUrl = new URLSearchParams(location.search).get('ws');

  function onMessage(msg) {
    state.connected = true;
    drawConn();
    if (msg?.type === 'stage') {
      state.lastMessage = msg.payload;
      const p = msg.payload || {};
      if (p.mode) state.mode = p.mode;
      if (p.sceneId) state.sceneId = p.sceneId;
      if (p.handoutId) state.handoutId = p.handoutId;
      if (p.mapId) state.mapId = p.mapId;
      draw();
    }
    if (msg?.type === 'campaign') {
      const p = msg.payload || {};
      if (Array.isArray(p.maps)) state.maps = p.maps;
      if (p.activeMapId) state.activeMapId = p.activeMapId;
      // активная карта мастера — то, что должны видеть игроки
      if (state.activeMapId) state.mapId = state.activeMapId;
      bus.emit('live:campaign', p);
      draw();
    }
    if (msg?.type === 'state') { onMessage({ type: 'stage', payload: msg.payload }); }
    if (msg?.type === 'flash') flash(msg.payload);
    if (msg?.type === 'dice') showDiceRoll(msg);
  }
  bc?.addEventListener('message', e => onMessage(e.data));
  window.addEventListener('storage', (e) => {
    if (e.key === STAGE_KEY && e.newValue) {
      try { onMessage(JSON.parse(e.newValue)); } catch {}
    }
  });

  let ws = null;
  if (window.__emberWS) {
    ws = window.__emberWS;                 // соединение поднято на странице входа
    try { ws.addEventListener('message', (ev) => { try { onMessage(JSON.parse(ev.data)); } catch {} }); ws.send(JSON.stringify({ type: 'hello', role: 'player' })); } catch {}
  }
  if (!ws && wsUrl) {
    try {
      ws = new WebSocket(wsUrl);
      ws.addEventListener('open', () => { state.connected = true; drawConn(); ws.send(JSON.stringify({ type: 'hello', role: 'player' })); });
      ws.addEventListener('message', (ev) => { try { onMessage(JSON.parse(ev.data)); } catch {} });
      ws.addEventListener('close', () => { state.connected = false; drawConn(); });
    } catch {}
  }

  function drawConn() {
    badgeEl.className = 'player-conn' + (state.connected ? ' on' : '');
    badgeEl.innerHTML = '';
    badgeEl.append(
      el('span', { class: 'dot' }),
      el('span', { class: 'txt' }, state.connected ? 'синхронизировано' : 'ожидание мастера…'),
    );
  }

  function flash(payload) {
    const n = el('div', { class: 'flash-card' },
      el('div', { class: 'fc-name' }, payload?.name || ''),
      payload?.maxHp ? el('div', { class: 'fc-hp' }, `${payload.hp} / ${payload.maxHp} хитов`) : null,
    );
    overlay.replaceChildren(n);
    setTimeout(() => n.classList.add('out'), 1600);
    setTimeout(() => n.remove(), 2200);
  }

  // ---------- отрисовка ----------
  let destroyMap = null;
  function draw() {
    destroyMap?.();
    destroyMap = null;
    stage.replaceChildren();
    if (state.mode === 'map') return drawMap();
    if (state.mode === 'init') return drawInit();
    if (state.mode === 'heroes') return drawHeroes();
    if (state.mode === 'scene') return drawScene();
    if (state.mode === 'handout') return drawHandout();
    if (state.mode === 'clock') return drawClock();
    if (state.mode === 'relations') return drawRelations();
    drawMap();
  }

  function drawMap() {
    // телефон не хранит кампанию: карта приходит от мастера по сети
    const map = mapById(state.mapId) || mapById(state.activeMapId) || state.maps[0]
      || App.c?.map(state.mapId) || App.c?.activeMap;
    if (!map) return stage.append(el('div', { class: 'muted', style: { padding: '30px' } }, 'Мастер ещё не выбрал карту'));
    const board = el('div', { class: 'pv-board', style: { position: 'absolute', inset: '0' } });
    const canvas = el('canvas');
    board.append(canvas);
    stage.append(board);
    const v = { ox: 0, oy: 0, zoom: 1 };
    const rend = createMapRenderer(canvas, { doc: map, view: v, asPlayer: true });
    // видимость: открытые мастерителем клетки + свет героев
    const compute = () => {
      // базовый слой: то, что мастер уже открыл (map.fog)
      const visible = new Map();
      for (const k of Object.keys(map.fog || {})) visible.set(k, true);
      // перерисовать, чтобы рендерер пересчитал круги зрения под текущую карту
      rend.paint();
      // круги зрения игроков — непрерывные и со стенами (как у мастера);
      // берём те, что только что посчитал рендерер
      for (const s of rend.state.sight || []) {
        const minX = Math.max(0, Math.floor(s.x - s.radius));
        const maxX = Math.min(map.cols - 1, Math.ceil(s.x + s.radius));
        const minY = Math.max(0, Math.floor(s.y - s.radius));
        const maxY = Math.min(map.rows - 1, Math.ceil(s.y + s.radius));
        for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
          if (seesPoint(s, x + 0.5, y + 0.5)) visible.set(keyOf(x, y), true);
        }
      }
      rend.state.lastVis = map.fogOn ? visible : null;
      rend.paint();
    };
    const fit = () => {
      const r = board.getBoundingClientRect();
      const z = Math.min(r.width / (map.cols * map.gridSize), r.height / (map.rows * map.gridSize));
      v.zoom = z;
      v.ox = (r.width - map.cols * map.gridSize * z) / 2;
      v.oy = (r.height - map.rows * map.gridSize * z) / 2;
      rend.paint();
    };
    requestAnimationFrame(() => { rend.resize(); fit(); compute(); });
    const ro = new ResizeObserver(() => { rend.resize(); fit(); compute(); });
    ro.observe(board);
    // мастер двигает токен — карта перерисовывается у игрока сразу (мягко, без мигания)
    const offCamp = bus.on('live:campaign', () => {
      const fresh = mapById(map.id);
      if (fresh && fresh !== map) draw();
      else compute();
    });
    const off = bus.on('map:changed', () => compute());
    destroyMap = () => { ro.disconnect(); off(); offCamp(); rend.destroy(); };
  }

  function drawInit() {
    const c = App.c;
    const list = [...c.initiative].sort((a, b) => b.init - a.init);
    const cur = list.find(x => x.id === c.meta.activeCombatantId) || list[0];
    stage.append(el('div', { class: 'pv-wrap' },
      el('div', { class: 'pv-round' },
        el('span', { class: 'k' }, 'Раунд'),
        el('span', { class: 'n' }, String(c.meta.round || 1)),
        cur ? el('span', { class: 'who' }, 'ходит: ' + cur.name) : null,
      ),
      el('div', { class: 'pv-init big' }, ...list.map(cb => el('div', { class: 'row-i' + (cb.id === cur?.id ? ' current' : '') },
        el('span', { class: 'v' }, String(cb.init)),
        el('span', { class: 'grow nm' }, cb.name),
        cb.conditions?.length ? el('span', { class: 'tiny muted' }, cb.conditions.join(', ')) : null,
        cb.maxHp ? el('span', { class: 'hp-inline' },
          el('span', { class: 'hp-bar', style: { width: '120px' } }, el('i', { style: { width: clamp(cb.hp / Math.max(1, cb.maxHp) * 100, 0, 100) + '%' } })),
          el('span', { class: 'tiny' }, `${cb.hp}`),
        ) : null,
      ))),
    ));
  }

  function drawHeroes() {
    const c = App.c;
    stage.append(el('div', { class: 'pv-wrap' },
      el('div', { class: 'pv-grid' }, ...c.heroes.map(h => el('div', { class: 'pv-hero' },
        el('div', { class: 'ava', style: { backgroundImage: `url("${h.portrait || portraitDataURL(h.name)}")` } }),
        el('div', { class: 'nm' }, h.name),
        el('div', { class: 'sub' }, [h.klass, h.level ? h.level + ' ур.' : '', h.race].filter(Boolean).join(' · ')),
        el('div', { class: 'hp-bar', style: { height: '8px' } }, el('i', { style: { width: clamp(h.hp / Math.max(1, h.maxHp) * 100, 0, 100) + '%' } })),
        el('div', { class: 'nums' }, el('b', {}, `${h.hp}`), ` / ${h.maxHp}`, el('span', { class: 'ac' }, 'КД ' + h.ac)),
      ))),
    ));
  }

  function drawScene() {
    const c = App.c;
    const s = c.scene(state.sceneId) || c.scenes[0];
    if (!s) return stage.append(el('div', { class: 'muted', style: { padding: '30px' } }, 'Сцена не выбрана'));
    const r = el('div', { class: 'pv-scene' });
    if (s.image) r.append(el('div', { class: 'bg', style: { backgroundImage: `url("${s.image}")` } }));
    r.append(el('div', { class: 'title' }, s.title || s.name));
    if (s.subtitle) r.append(el('div', { class: 'subtitle' }, s.subtitle));
    if (s.text) r.append(el('div', { class: 'text' }, s.text));
    for (const e2 of s.elements || []) {
      const wrap = el('div', { class: 'el', style: { left: e2.x + '%', top: e2.y + '%', width: e2.w + '%', height: e2.h + '%', opacity: e2.opacity ?? 1, transform: `rotate(${e2.rotate || 0}deg)` } });
      if (e2.kind === 'image' && e2.src) wrap.append(el('img', { src: e2.src }));
      if (e2.kind === 'text') wrap.append(el('div', { style: { fontFamily: e2.font === 'display' ? 'var(--font-display)' : 'var(--font-body)', fontSize: (e2.size || 4) + 'cqw', color: e2.color || '#f3e8d6', whiteSpace: 'pre-wrap' } }, e2.text || ''));
      r.append(wrap);
    }
    stage.append(r);
  }

  function drawHandout() {
    const c = App.c;
    const ho = (c.meta.handouts || []).find(h => h.id === state.handoutId) || (c.meta.handouts || [])[0];
    if (!ho) return stage.append(el('div', { class: 'muted', style: { padding: '30px' } }, 'Раздатка не выбрана'));
    stage.append(el('div', { class: 'pv-wrap narrow' },
      el('div', { class: 'pv-letter' },
        el('div', { class: 'lt' }, ho.title),
        ho.image ? el('img', { src: ho.image }) : null,
        el('div', { class: 'lb' }, ho.text || ''),
      ),
    ));
  }

  function drawClock() {
    // Список уже отфильтрован мастером; локальная база игрока не используется.
    const clocks = Array.isArray(state.lastMessage?.clocks) ? state.lastMessage.clocks : [];
    stage.append(el('div', { class: 'clock-screen' },
      clocks.length ? clocks.map(cl => el('div', { class: 'clock-screen-row' },
        cl.group ? el('div', { class: 'clock-screen-group' }, cl.group) : null,
        el('div', { class: 'clock-screen-name' }, cl.name || 'Шкала'),
        el('div', { class: 'clock-screen-pips' }, ...Array.from({ length: Math.max(1, Math.min(40, Number(cl.max) || 8)) }, (_, i) => el('span', { class: 'clock-screen-pip' + (i < Number(cl.value) ? ' on' : '') }))),
        el('div', { class: 'clock-screen-count' }, `${cl.value || 0} / ${cl.max}`),
      )) : el('div', { class: 'clock-screen-empty' }, 'Мастер пока не открыл шкалы.'),
    ));
  }

  function drawRelations() {
    const rel = App.c.relations || { nodes: [], links: [] };
    stage.append(el('div', { class: 'pv-wrap' },
      el('div', { class: 'pv-grid' }, ...rel.nodes.map(n => el('div', { class: 'pv-hero' },
        el('div', { class: 'nm' }, n.name),
        el('div', { class: 'sub' }, rel.links.filter(l => l.a === n.id || l.b === n.id).map(l => {
          const o = rel.nodes.find(x => x.id === (l.a === n.id ? l.b : l.a));
          return (o?.name || '?') + ' — ' + (l.label || 'связь');
        }).join('; ') || '—'),
      ))),
    ));
  }

  // приветствие, пока нет синхронизации
  if (!state.connected) {
    setTimeout(() => {
      if (!state.connected) {
        stage.replaceChildren(el('div', { class: 'pv-welcome' },
          el('div', { class: 'mark' }, el('span', { class: 'theme-logo', 'aria-hidden': 'true' })),
          el('h1', {}, 'EmberKeeper · экран игрока'),
          el('p', {}, 'Этот экран показывает то, что мастер выводит на «Стол». Откройте «Стол» на устройстве мастера и выберите режим.'),
          el('div', { class: 'tiny muted' }, 'Соединение: BroadcastChannel внутри браузера или WebSocket по LAN.'),
        ));
      }
    }, 900);
  }

  // Вновь открытое окно получает последнее состояние, даже если мастер уже переключил экран.
  try { const last = JSON.parse(localStorage.getItem(STAGE_KEY) || 'null'); if (last?.type === 'stage') onMessage(last); } catch {}
  drawConn();
  if (App.c) draw();
  else setTimeout(draw, 600);

  const offInit = bus.on('init:changed', () => { if (state.mode === 'init') draw(); });
  const offMap = bus.on('map:changed', () => { if (state.mode === 'map') draw(); });
  const offMeta = bus.on('meta:changed', () => { if (state.mode === 'clock') draw(); });

  return {
    destroy() {
      offInit(); offMap(); offMeta();
      destroyMap?.();
      document.body.classList.remove('player-mode');
      document.getElementById('rail')?.style.removeProperty('display');
      document.getElementById('mobilebar')?.style.removeProperty('display');
      document.getElementById('header')?.style.removeProperty('display');
    },
  };
}
