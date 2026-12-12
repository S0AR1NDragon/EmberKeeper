import { sceneDrawingLayer } from '../core/drawings.js';
import { sceneImage, sceneTextStyle, sceneThumbnail } from '../core/scene-image.js';
// ============================================================
// EmberKeeper · «Стол»: экран игроков, живая синхронизация
// (BroadcastChannel + LAN WebSocket, если сервер запущен)
// ============================================================

import { el, icon, clamp, debounce, throttle } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import { dungeonBounds } from '../core/dungeon.js';
import { publicClocks } from '../core/clocks.js';
import { btn, toast, toastOk, badge, copy, openModal, field, select } from '../core/ui.js';
import { App, bus } from '../core/store.js';
import { createMapRenderer, keyOf, seesPoint } from './map.js';

const STAGE_KEY = 'emberkeeper.stage';

export function liveBus() {
  if (!window.__emberLive) {
    const listeners = new Map();
    window.__emberLive = {
      bc: 'BroadcastChannel' in window ? new BroadcastChannel('emberkeeper.live') : null,
      ws: null, code: '', host: false,
      last: null,
      send(msg) {
        if (msg?.type === 'stage') this.last = msg.payload;
        if (this.bc) this.bc.postMessage(msg);
        if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
        if (msg?.type === 'stage') try { localStorage.setItem(STAGE_KEY, JSON.stringify({ ...msg, ts: Date.now() })); } catch {}
      },
      on(fn) { listeners.set(fn, true); return () => listeners.delete(fn); },
      emit(msg) { listeners.forEach((_, fn) => fn(msg)); },
    };
    window.__emberLive.bc?.addEventListener('message', (e) => window.__emberLive.emit(e.data));
    // внешние вкладки, слушающие localStorage
    window.addEventListener('storage', (e) => {
      if (e.key === STAGE_KEY && e.newValue) {
        try { window.__emberLive.emit(JSON.parse(e.newValue)); } catch {}
      }
    });
  }
  return window.__emberLive;
}

const PAUSE_KEY = 'emberkeeper.projection.pause';
export function projectionPause() {
  try {
    const p = JSON.parse(localStorage.getItem(PAUSE_KEY) || '{}');
    return { paused: p.paused === true, title: typeof p.title === 'string' ? p.title.slice(0, 100) : 'Ждём мастера', subtitle: typeof p.subtitle === 'string' ? p.subtitle.slice(0, 180) : 'Игра скоро продолжится', color: /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#100d0c' };
  } catch { return { paused: false, title: 'Ждём мастера', subtitle: 'Игра скоро продолжится', color: '#100d0c' }; }
}
export function setProjectionPause(patch) {
  const old = projectionPause();
  try { localStorage.setItem(PAUSE_KEY, JSON.stringify({ ...old, ...patch })); } catch {}
  const pause = projectionPause();
  const c = App.c, previous = liveBus().last || {};
  publishStage({ ...previous, mode: previous.mode || c?.meta?.stageMode || 'map', mapId: previous.mapId || c?.activeMap?.id || null });
  bus.emit('projection:pause', pause);
  return pause;
}
export function openProjectionPauseSettings() {
  const p = projectionPause();
  const title = el('input', { class: 'input', value: p.title, maxlength: '100', 'aria-label': 'Заголовок экрана ожидания' });
  const subtitle = el('input', { class: 'input', value: p.subtitle, maxlength: '180', 'aria-label': 'Текст экрана ожидания' });
  const color = el('input', { type: 'color', value: p.color, 'aria-label': 'Цвет экрана ожидания' });
  let modal;
  modal = openModal({ title: 'Экран ожидания', sub: 'Эти настройки увидят игроки, когда экран поставлен на стоп.', body: el('div', { class: 'stack-3' }, field('Заголовок', title), field('Подпись', subtitle), field('Цвет фона', color)), foot: [btn('Отмена', { onClick: () => modal.close() }), btn('Сохранить', { cls: 'primary', onClick: () => { setProjectionPause({ title: title.value, subtitle: subtitle.value, color: color.value }); modal.close(); } })] });
}
export function openProjectionWindow() {
  const w = window.open(location.href.split('#')[0] + '#/player', 'emberkeeper-player', 'popup=yes,width=1280,height=800');
  if (w) toastOk('Перетащите окно на второй монитор и разверните его');
  else toast('Браузер заблокировал окно — разрешите всплывающие окна', { type: 'warn' });
  return w;
}

// Installed once in the master's window, not only while the Table tab is open.
// BroadcastChannel carries large snapshots without localStorage size limits.
export function startProjectionSync(snapshot, exposedSnapshot) {
  if (window.__emberProjectionStarted) return;
  window.__emberProjectionStarted = true;
  const live = liveBus();
  const sync = throttle(() => {
    if (location.hash.startsWith('#/player')) return;
    const full = snapshot();
    if (!full) return;
    try { live.bc?.postMessage({ type: 'campaign', payload: exposedSnapshot(full) }); } catch (e) { console.warn('Экран игроков: не удалось передать состояние', e); }
    if (live.ws?.readyState === 1) try { live.ws.send(JSON.stringify({ type: 'campaign', payload: full })); } catch {}
  }, 100);
  const stage = () => {
    if (location.hash.startsWith('#/player')) return;
    const c = App.c; if (!c) return;
    const last = live.last || {};
    publishStage({ ...last, mode: c.meta.stageMode || last.mode || 'map', mapId: c.activeMap?.id || null, clocks: publicClocks(c.meta) });
    sync();
  };
  for (const event of ['map:changed', 'map:external', 'init:changed', 'hero:changed', 'saved']) bus.on(event, sync);
  for (const event of ['campaign:loaded', 'meta:changed']) bus.on(event, stage);
  live.on(msg => { if (msg?.type === 'projection:request') { stage(); sync(); } });
  stage();
}

/** отправка состояния на экран игроков */
export function publishStage(payload) {
  liveBus().send({ type: 'stage', payload: { ...payload, pause: projectionPause() } });
}

/**
 * Отдаёт игрокам всё, что должно у них быть: состояние «Стола»
 * и снапшот кампании (листы, инициатива, раздатки, сцены).
 * Сама функция тихая: если сервера нет, ничего не происходит.
 */
function syncToPlayers(selection = {}) {
  const c = App?.c;
  if (!c) return;
  const live = liveBus();
  publishStage({
    mode: selection.mode || c.meta.stageMode || 'map',
    sceneId: Object.hasOwn(selection, 'sceneId') ? selection.sceneId : (live.last?.sceneId || c.scenes?.[0]?.id || null),
    handoutId: selection.handoutId || live.last?.handoutId || (c.meta.handouts || []).find((h) => h.shared)?.id || null,
    mapId: c.activeMap?.id,
    clocks: publicClocks(c.meta),
  });
  if (live.ws?.readyState !== 1) return;
  const snap = window.__emberSyncCampaign?.();
  if (!snap) return;
  // не гоняем 20 МБ библиотеки и карты по WS: только то, что нужно телефону
  const light = {
    meta: snap.meta,
    heroes: snap.heroes,
    initiative: snap.initiative,
    scenes: snap.scenes, relations: snap.relations,
    // карта нужна экрану игрока (player.html на телефоне) — иначе он видит только сцену
    activeMapId: snap.activeMapId,
    maps: snap.maps,
    roster: (snap.heroes || []).map((h) => ({ id: h.id, name: h.name, klass: h.klass, level: h.level })),
  };
  try {
    live.ws.send(JSON.stringify({ type: 'campaign', payload: light }));
    live.ws.send(JSON.stringify({ type: 'roster', payload: light.roster }));
  } catch { /* связь пропала — переподключимся в live.js */ }
}

// Обновления шкал отправляются и с пульта, когда раздел «Стол» не открыт.
export function publishClockUpdate() {
  const c = App?.c;
  if (!c) return;
  if (c.meta.stageMode === 'clock') publishStage({ mode: 'clock', clocks: publicClocks(c.meta) });
  const live = liveBus();
  const snap = window.__emberSyncCampaign?.();
  if (snap && live.ws?.readyState === 1) {
    try { live.ws.send(JSON.stringify({ type: 'campaign', payload: snap })); } catch { /* отключение */ }
  }
}

export function renderTable(view, header) {
  const c = App.c;
  const mode = header.params?.mode || c.meta.stageMode || 'map';
  const last = liveBus().last || {};
  const state = { mode, sceneId: header.params?.id || last.sceneId || c.scenes[0]?.id || null, handoutId: last.handoutId || c.meta.handouts?.find(h => h.shared)?.id || null };
  state.presentationId = c.scene(state.sceneId)?.presentationId || '';
  c.meta.stageMode = mode;

  const board = el('div', { class: 'pv-board' });
  const sideHost = el('div', { class: 'pv-side' });
  const inner = el('div', { class: 'player-view', style: { height: 'calc(100vh - 132px)' } },
    board, sideHost,
  );
  const bar = el('div', { class: 'projection-bar' });
  const page = el('div', { class: 'page' }, bar, inner);
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Стол'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'экран игроков')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Новое окно', { icon: 'screen', size: 'sm', onClick: () => openPlayerWindow() }),
      btn('LAN', { icon: 'wifi', size: 'sm', onClick: () => openLanDialog() }),
      btn('Скрыть панель', { icon: 'eye', size: 'sm', cls: 'ghost', onClick: () => { sideHost.style.display = sideHost.style.display === 'none' ? '' : 'none'; } }),
    ),
  );

  // ---------- панель режимов ----------
  const MODES = [
    { id: 'map', label: 'Карта', icon: 'map' },
    { id: 'init', label: 'Инициатива', icon: 'clash' },
    { id: 'heroes', label: 'Партия', icon: 'users' },
    { id: 'scene', label: 'Сцена', icon: 'screen' },
    { id: 'handout', label: 'Раздатка', icon: 'scroll' },
    { id: 'relations', label: 'Связи', icon: 'link' },
    { id: 'clock', label: 'Часы', icon: 'clock' },
  ];
  const modeSeg = el('div', { class: 'seg' }, ...MODES.map(m => el('button', {
    class: state.mode === m.id ? 'on' : '', 'data-mode': m.id,
    onclick: () => { state.mode = m.id; c.meta.stageMode = m.id; c.saveMeta(); draw(); },
  }, m.label)));
  const live = liveBus();
  const stop = btn('', { size: 'xs', onClick: () => setProjectionPause({ paused: !projectionPause().paused }) });
  const refreshStop = () => { stop.textContent = projectionPause().paused ? 'Продолжить' : 'Стоп'; stop.classList.toggle('primary', projectionPause().paused); };
  const offPause = bus.on('projection:pause', () => { refreshStop(); draw(); });
  refreshStop();
  bar.replaceChildren(
    el('div', { class: 'live-dot' }),
    el('div', { class: 't' }, 'Живой экран'),
    el('span', { class: 'tiny muted' }, live.code ? `код ${live.code}` : 'работает в этом браузере'),
    el('span', { class: 'spacer' }),
    stop, btn('Заставка', { size: 'xs', cls: 'ghost', onClick: openProjectionPauseSettings }),
    modeSeg,
    btn('Копировать ссылку', { size: 'xs', cls: 'ghost', onClick: () => { copy(location.href.split('#')[0] + '#/player'); toastOk('Ссылка для игроков скопирована'); } }),
  );

  let renderer = null;
  let offInit = null;

  function draw() {
    offInit?.();
    offInit = null;
    renderer?.destroy?.();
    renderer = null;
    board.replaceChildren();
    modeSeg.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === state.mode));
    if (projectionPause().paused) {
      const p = projectionPause();
      board.append(el('div', { class: 'projection-wait', style: { backgroundColor: p.color } }, el('span', { class: 'theme-logo', 'aria-hidden': 'true' }), el('h1', {}, p.title || 'Ждём мастера'), el('p', {}, p.subtitle)));
    } else if (state.mode === 'map') drawMap();
    else if (state.mode === 'init') drawInit();
    else if (state.mode === 'heroes') drawParty();
    else if (state.mode === 'scene') { if(state.sceneId && c.meta.lastSceneId!==state.sceneId){c.meta.lastSceneId=state.sceneId;c.saveMeta();} drawScene(); }
    else if (state.mode === 'handout') drawHandout();
    else if (state.mode === 'relations') drawRelations();
    else drawClock();
    drawSide();
    // публикация
    syncToPlayers(state);
  }

  // ---------- карта на экране игроков ----------
  function drawMap() {
    const map = c.activeMap;
    if (!map) { board.append(el('div', { class: 'muted', style: { padding: '24px' } }, 'Нет активной карты')); return; }
    const canvas = el('canvas');
    board.append(canvas);
    const v = { ox: 0, oy: 0, zoom: 1 };
    const rend = createMapRenderer(canvas, {
      doc: map, view: v, asPlayer: true,
    });
    renderer = rend;
    // видимость: непрерывные круги зрения со стенами (рисуются прямо в paint)
    const compute = debounce(() => {
      const vis = new Map();
      for (const s of rend.state.sight || []) {
        const minX = Math.max(0, Math.floor(s.x - s.radius));
        const maxX = Math.min(map.cols - 1, Math.ceil(s.x + s.radius));
        const minY = Math.max(0, Math.floor(s.y - s.radius));
        const maxY = Math.min(map.rows - 1, Math.ceil(s.y + s.radius));
        for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
          if (seesPoint(s, x + 0.5, y + 0.5)) vis.set(keyOf(x, y), true);
        }
      }
      if (map.fogOn && (map.visionMode || Object.keys(map.fog || {}).length)) {
        for (const k of Object.keys(map.fog || {})) vis.set(k, true);
        rend.state.lastVis = vis;
      } else {
        rend.state.lastVis = null;
      }
      rend.paint();
    }, 120);
    compute();

    const fit = () => {
      const r = board.getBoundingClientRect();
      const bounds = dungeonBounds(map.dungeon), x = bounds ? bounds.x - 2 : 0, y = bounds ? bounds.y - 2 : 0;
      const width = bounds ? bounds.right - bounds.x + 4 : map.cols, height = bounds ? bounds.bottom - bounds.y + 4 : map.rows;
      const zx = r.width / (width * map.gridSize), zy = r.height / (height * map.gridSize);
      v.zoom = Math.min(zx, zy);
      v.ox = (r.width - width * map.gridSize * v.zoom) / 2 - x * map.gridSize * v.zoom;
      v.oy = (r.height - height * map.gridSize * v.zoom) / 2 - y * map.gridSize * v.zoom;
      rend.paint();
    };
    requestAnimationFrame(fit);
    const ro = new ResizeObserver(() => { rend.resize(); fit(); });
    ro.observe(board);
    const offMap = bus.on('map:changed', () => compute());
    const offInit2 = bus.on('init:changed', () => { rend.state.currentTurn = window.__emberCurrentTurn || null; rend.paint(); });
    offInit = () => { offMap(); offInit2(); ro.disconnect(); rend.destroy(); };
  }

  // ---------- инициатива ----------
  function drawInit() {
    const list = [...c.initiative].sort((a, b) => b.init - a.init);
    const cur = list.find(x => x.id === c.meta.activeCombatantId) || list[0];
    board.append(el('div', { style: { padding: '22px', width: '100%', height: '100%', overflow: 'auto' } },
      el('div', { class: 'row between', style: { marginBottom: '14px' } },
        el('div', { class: 'kicker' }, `Раунд ${c.meta.round || 1}`),
        cur ? el('div', { style: { textAlign: 'right' } },
          el('div', { class: 'tiny muted' }, 'Сейчас ходит'),
          el('div', { style: { fontFamily: 'var(--font-display)', fontSize: '28px', color: 'var(--gold)' } }, cur.name),
        ) : null,
      ),
      el('div', { class: 'pv-init' },
        ...list.map(cb => el('div', { class: 'row-i' + (cb.id === cur?.id ? ' current' : '') },
          el('div', { class: 'v', style: { width: '30px' } }, String(cb.init)),
          el('div', { class: 'grow', style: { minWidth: 0 } },
            el('div', { style: { fontWeight: cb.id === cur?.id ? '800' : '600', fontSize: '14px' } }, cb.name),
            cb.conditions?.length ? el('div', { class: 'tiny muted' }, cb.conditions.join(' · ')) : null,
          ),
          cb.maxHp ? el('div', { style: { width: '120px' } },
            el('div', { class: 'hp-bar' }, el('i', { style: { width: clamp(cb.hp / Math.max(1, cb.maxHp) * 100, 0, 100) + '%' } })),
            el('div', { class: 'tiny muted', style: { textAlign: 'right' } }, `${cb.hp}/${cb.maxHp}`),
          ) : null,
        )),
      ),
    ));
  }

  // ---------- партия ----------
  function drawParty() {
    board.append(el('div', { style: { padding: '22px', width: '100%', height: '100%', overflow: 'auto' } },
      el('div', { class: 'typescale', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', display: 'grid', gap: '14px' } },
        ...c.heroes.filter(h => h.inParty !== false).map(h => el('div', { class: 'panel', style: { padding: '16px' } },
          el('div', { class: 'row', style: { gap: '12px' } },
            el('div', { class: 'avatar', style: { width: '58px', height: '58px', backgroundImage: `url("${h.portrait || portraitDataURL(h.name)}")`, backgroundSize: 'cover', border: '2px solid var(--line)' } }),
            el('div', { class: 'grow' },
              el('div', { style: { fontFamily: 'var(--font-display)', fontSize: '20px' } }, h.name),
              el('div', { class: 'tiny muted' }, [h.klass, h.level ? h.level + ' ур.' : '', h.race].filter(Boolean).join(' · ')),
              el('div', { class: 'row tight', style: { marginTop: '4px' } },
                badge(`КД ${h.ac}`, ''), badge(`♥ ${h.hp}/${h.maxHp}`, h.hp / Math.max(1, h.maxHp) < 0.34 ? 'rose' : 'sage'),
              ),
            ),
          ),
          el('div', { class: 'hp-bar', style: { marginTop: '10px' } }, el('i', { style: { width: clamp(h.hp / Math.max(1, h.maxHp) * 100, 0, 100) + '%' } })),
        )),
      ),
    ));
  }

  // ---------- сцена ----------
  function drawScene() {
    const s = c.scene(state.sceneId);
    if (!s) { board.append(el('div', { class: 'muted', style: { padding: '24px' } }, 'Нет сцен')); return; }
    const host = el('div', { style: { width: '100%', height: '100%' } }, renderSlideFull(s));
    board.append(host);
  }

  function renderSlideFull(s) {
    const r = el('div', { class: 'scene-stage', style: { position: 'absolute', inset: '0', borderRadius: '0', aspectRatio: 'auto', background: s.backgroundColor || (s.theme === 'dark' ? '#141010' : '#050403') } });
    if (s.image) r.append(el('div', { class: 'bg', style: { backgroundImage: `url("${s.image}")` } }));
    if (s.title === undefined ? s.name : s.title) r.append(el('div', { class: 'title' }, s.title === undefined ? s.name : s.title));
    if (s.subtitle) r.append(el('div', { class: 'subtitle' }, s.subtitle));
    if (s.text) r.append(el('div', { class: 'text' }, s.text));
    for (const e2 of s.elements || []) {
      const wrap = el('div', {
        class: 'el', style: { left: e2.x + '%', top: e2.y + '%', width: e2.w + '%', height: e2.h + '%', opacity: e2.opacity ?? 1, transform: `rotate(${e2.rotate || 0}deg)` },
      });
      if (e2.kind === 'image' && e2.src) wrap.append(...sceneImage(e2));
      else if (e2.kind === 'text') wrap.append(el('div', { style: sceneTextStyle(e2) }, e2.text || ''));
      r.append(wrap);
    }
    r.append(sceneDrawingLayer(s.drawings || []));
    return r;
  }

  // ---------- раздатка ----------
  function drawHandout() {
    const ho = (c.meta.handouts || []).find(h => h.id === state.handoutId) || (c.meta.handouts || [])[0];
    if (!ho) { board.append(el('div', { class: 'muted', style: { padding: '24px' } }, 'Нет раздатки')); return; }
    board.append(el('div', { style: { position: 'absolute', inset: '0', padding: '6% 8%', background: 'linear-gradient(160deg,#1a1410,#0d0a08)', overflow: 'auto' } },
      el('div', { style: { fontFamily: 'var(--font-display)', fontSize: 'clamp(20px,3.4cqw,42px)', color: 'var(--gold)', marginBottom: '14px' } }, ho.title),
      ho.image ? el('img', { src: ho.image, style: { maxWidth: '100%', borderRadius: '12px', marginBottom: '14px' } }) : null,
      el('div', { style: { fontSize: 'clamp(11px,1.4cqw,17px)', lineHeight: '1.7', color: '#efe3d2', whiteSpace: 'pre-wrap', maxWidth: '70ch' } }, ho.text || ''),
    ));
  }

  // ---------- связи ----------
  function drawRelations() {
    const rel = c.relations || { nodes: [], links: [] };
    board.append(el('div', { style: { padding: '18px', width: '100%', height: '100%', overflow: 'auto' } },
      el('div', { class: 'kicker', style: { marginBottom: '10px' } }, 'Связи'),
      el('div', { class: 'glossary-grid' },
        ...rel.nodes.map(n => el('div', { class: 'cond-card' },
          el('div', { class: 't' }, n.name),
          el('div', { class: 'd' }, rel.links.filter(l => l.a === n.id || l.b === n.id).map(l => {
            const other = rel.nodes.find(x => x.id === (l.a === n.id ? l.b : l.a));
            return `${other?.name || '?'} (${l.label || 'связь'})`;
          }).join(' · ') || 'связей нет'),
        )),
      ),
    ));
  }

  // ---------- часы ----------
  function drawClock() {
    const clocks = publicClocks(c.meta);
    board.append(el('div', { class: 'clock-screen' },
      clocks.length ? clocks.map(cl => el('div', { class: 'clock-screen-row' },
        cl.group ? el('div', { class: 'clock-screen-group' }, cl.group) : null,
        el('div', { class: 'clock-screen-name' }, cl.name),
        el('div', { class: 'clock-screen-pips' }, ...Array.from({ length: cl.max }, (_, i) => el('span', { class: 'clock-screen-pip' + (i < cl.value ? ' on' : '') }))),
        el('div', { class: 'clock-screen-count' }, `${cl.value} / ${cl.max}`),
      )) : el('div', { class: 'clock-screen-empty' }, 'Нет открытых шкал. Включите «на экране» на пульте.'),
    ));
  }

  // ---------- боковая панель ----------
  function drawSide() {
    const priorScroll=sideHost.querySelector('.scene-list')?.scrollTop || 0;
    // null в replaceChildren превращается в текст «null» — отбрасываем пустые узлы
    const nodes = [
      el('div', { class: 'panel', style: { padding: '12px' } },
        el('div', { class: 'kicker' }, 'Что показать'),
        el('div', { class: 'stack-2', style: { gap: '4px' } },
          ...MODES.map(m => el('button', {
            class: 'btn sm' + (state.mode === m.id ? ' primary' : ''),
            style: { justifyContent: 'flex-start' },
            onclick: () => { state.mode = m.id; c.meta.stageMode = m.id; c.saveMeta(); draw(); },
          }, icon(m.icon), m.label)),
        ),
      ),
      state.mode === 'scene' ? el('div', { class: 'panel', style: { padding: '12px' } },
        el('div', { class: 'kicker' }, 'Сцены'),
        field('Презентация',select([{value:'',label:'Без презентации'},...(c.meta.scenePresentations || []).map(g=>({value:g.id,label:g.name}))],state.presentationId,{'aria-label':'Презентация на столе',onchange:e=>{state.presentationId=e.target.value;state.sceneId=c.scenes.find(s=>(s.presentationId||'')===state.presentationId)?.id || null;const list=sideHost.querySelector('.scene-list');if(list)list.scrollTop=0;draw();}})),
        el('div', { class: 'scene-list',tabindex:'0',role:'region','aria-label':'Список сцен на столе' }, ...c.scenes.filter(s=>(s.presentationId||'')===state.presentationId).map(s => el('div', {
          class: 'scene-item' + (s.id === state.sceneId ? ' on' : ''),
          onclick: () => { state.sceneId = s.id; draw(); },
        }, sceneThumbnail(s),el('div', { style: { fontSize: '12px', fontWeight: '700' } }, s.name))),
        ),
      ) : null,
      state.mode === 'handout' ? el('div', { class: 'panel', style: { padding: '12px' } },
        el('div', { class: 'kicker' }, 'Раздатка'),
        ...(c.meta.handouts || []).filter(h => h.shared).map(h => el('button', {
          class: 'btn sm' + (h.id === state.handoutId ? ' primary' : ''),
          style: { justifyContent: 'flex-start', marginBottom: '4px' },
          onclick: () => { state.handoutId = h.id; draw(); },
        }, h.title || 'Раздатка')),
      ) : null,
      el('div', { class: 'panel', style: { padding: '12px', marginTop: 'auto' } },
        el('div', { class: 'kicker' }, 'Подключение'),
        el('div', { class: 'tiny muted' }, 'Выберите материал для трансляции. Откройте окно игрока и перетащите его на второй монитор; стоп заменит материал заставкой. LAN доступен при запущенном сервере.'),
        el('div', { class: 'stack-2', style: { marginTop: '8px' } },
          btn('Открыть окно игрока', { icon: 'screen', size: 'sm', onClick: openPlayerWindow }),
          btn('Настройки LAN', { icon: 'wifi', size: 'sm', onClick: openLanDialog }),
        ),
      ),
    ];
    sideHost.replaceChildren(...nodes.filter(Boolean));
    const sceneList=sideHost.querySelector('.scene-list');if(sceneList)sceneList.scrollTop=priorScroll;
  }

  function openPlayerWindow() {
    openProjectionWindow();
  }

  function openLanDialog() {
    import('./live.js').then(m => m.openLanDialog());
  }

  draw();
  const offEffect=liveBus().on(msg=>{if(msg?.type==='map:effect' && state.mode==='map' && (!projectionPause().paused||['range-clear','preview-clear'].includes(msg.payload?.kind)))renderer?.playSharedEffect?.(msg.payload);});
  const off = bus.on('map:changed', () => { if (state.mode === 'map') renderer?.paint?.(); });
  // листы героев и мета меняются в других разделах — экран игроков должен ожить
  const offHero = bus.on('hero:changed', () => { draw(); syncToPlayers(); });
  const offMeta = bus.on('meta:changed', () => syncToPlayers());
  const off2 = bus.on('init:changed', () => { if (state.mode === 'init') draw(); });
  const off3 = bus.on('meta:changed', () => { if (state.mode === 'clock') draw(); });

  return {
    destroy() {
      offEffect(); offPause(); offInit?.(); off?.(); off2?.(); off3?.(); offHero?.(); offMeta?.();
      renderer?.destroy?.();
    },
  };
}
