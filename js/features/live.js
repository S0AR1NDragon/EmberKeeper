// ============================================================
// EmberKeeper · LAN-сессия: браузерные игроки подключаются по WebSocket
// к локальному серверу server.mjs, который пересылает состояние
// ============================================================

import { el, icon } from '../core/util.js';
import { btn, toast, toastOk, toastWarn, openModal, field, input, copy } from '../core/ui.js';
import { App, bus } from '../core/store.js';
import { publicClocks } from '../core/clocks.js';
import { linkedTokenImage, sanitizeHeroFramePatch, applyHeroFrameToTokens } from '../core/token-art.js';
import { applyHeroConditions } from '../core/token-conditions.js';
import { showDiceRoll } from '../core/dice-visual.js';
import { objectVisionWalls, dungeonObjectVisionWalls } from '../core/map-objects.js';


const LAN_KEY = 'emberkeeper.lan';

/** Снапшот кампании для сервера: сервер сам решит, что видно игрокам. */
export function campaignSnapshot() {
  const c = App?.c || null;
  if (!c) return null;
  return {
    meta: {
      name: c.meta.name,
      system: c.meta.system,
      edition: c.meta.edition,
      dm: c.meta.dm,
      summary: c.meta.summary,
      nextSession: c.meta.nextSession,
      round: c.meta.round,
      activeCombatantId: c.meta.activeCombatantId,
      initStarted: c.meta.initStarted,
      clocks: publicClocks(c.meta),
      handouts: (c.meta.handouts || []).map((h) => ({
        id: h.id, title: h.title, text: h.text, image: h.image, shared: !!h.shared,
      })),
      updated: c.meta.updated,
    },
    relations: c.meta.stageMode === 'relations' ? { nodes: (c.relations?.nodes || []).map(({ id, name }) => ({ id, name })), links: (c.relations?.links || []).map(({ a, b, label }) => ({ a, b, label })) } : null,
    heroes: c.heroes.filter(h => h.inParty !== false),
    initiative: c.initiative,
    scenes: c.scenes.map((s) => ({
      id: s.id, name: s.name, title: s.title === undefined ? s.name : s.title, subtitle: s.subtitle, text: s.text,
      image: s.image, elements: (s.elements || []).map(({originalSrc, ...item}) => item), drawings: s.drawings || [], backgroundColor: s.backgroundColor, theme: s.theme,
    })),
    // карты — для экрана игроков: без этого телефон видел только сцену
    activeMapId: c.meta.activeMapId || null,
    maps: (c.maps || []).map((m) => ({
      id: m.id, name: m.name, cols: m.cols, rows: m.rows,
      dungeon: m.dungeon ? { cells: m.dungeon.cells, rooms: (m.dungeon.rooms || []).map(({ module, cells, art, variant, removedDecor }) => ({ module, cells, art, ...(Number.isInteger(variant) ? {variant} : {}), ...(Array.isArray(removedDecor) ? {removedDecor} : {}) })), collapses: m.dungeon.collapses || [] } : null,
      gridSize: m.gridSize, feetPerCell: m.feetPerCell, gridVisible: m.gridVisible !== false, gridShape: m.gridShape || 'square',
      fogOn: m.fogOn, visionMode: m.visionMode, playerLight: m.playerLight,
      walls: m.walls, visionWalls: [...objectVisionWalls(m.props || []), ...dungeonObjectVisionWalls(m.dungeon)], fog: m.fog, explored: m.explored,
      lingeringEffects: m.lingeringEffects || [], drawings: m.drawings || [],
      tokens: (m.tokens || []).map(t => ({ ...t, image: linkedTokenImage(t, c) })), props: m.props, templates: m.templates,
      background: m.background || '', bgScale: m.bgScale || 0, bgCellPx: m.bgCellPx || 0,
      bgOffsetX: m.bgOffsetX || 0, bgOffsetY: m.bgOffsetY || 0,
      snap: m.snap !== false, layers: m.layers || {},
    })),
  };
}

// Same-origin projection receives only presentation data, not the master's
// private campaign sheets, hidden tokens or unshared handouts.
export function projectionSnapshot(snapshot = campaignSnapshot()) {
  if (!snapshot) return null;
  const meta = snapshot.meta || {};
  const allowedToken = ['id','name','type','x','y','cells','color','role','frameColor','frameStyle','specialFrame','remainsStyle','remainsFlip','remainsRotation','auraOn','auraAnimated','auraDashed','auraDashOpacity','auraOpacity','auraFt','auraColor','auraStyle','hp','maxHp','dead','visionFt','lightOn','lightFt','rotation','imgScale','flipX','flipY','image','alwaysVisible','conditions'];
  const safeToken = t => Object.fromEntries(allowedToken.filter(key => t[key] !== undefined).map(key => [key, t[key]]));
  return {
    meta: { name: meta.name, round: meta.round, activeCombatantId: meta.activeCombatantId, clocks: meta.clocks || [], handouts: (meta.handouts || []).filter(h => h.shared) },
    heroes: (snapshot.heroes || []).map(h => ({ id: h.id, name: h.name, klass: h.klass, level: h.level, race: h.race, portrait: h.portrait, hp: h.hp, maxHp: h.maxHp, ac: h.ac })),
    initiative: (snapshot.initiative || []).filter(x => !x.hidden).map(({ id, name, init, hp, maxHp, conditions }) => ({ id, name, init, hp, maxHp, conditions })),
    relations: snapshot.relations || null, scenes: snapshot.scenes || [], activeMapId: snapshot.activeMapId,
    maps: (snapshot.maps || []).map(m => ({ ...m, tokens: (m.tokens || []).filter(t => !t.hidden).map(safeToken), props: (m.props || []).filter(p => !p.hidden && p.alwaysVisible).map(({ id, x, y, cells, icon, image, color, frameColor, frameStyle, rotation, alwaysVisible, objectKind, hp, maxHp, blocksVision, open }) => ({ id, x, y, cells, icon, image, color, frameColor, frameStyle, rotation, alwaysVisible, objectKind, hp, maxHp, blocksVision, open })), templates: (m.templates || []).filter(t => !t.hidden), lingeringEffects: (m.lingeringEffects || []).filter(e => !e.hidden).map(({id,label,type,area,enabled})=>({id,label,type,area,enabled})) })),
  };
}

/**
 * Правка от игрока: меняем поле в листе его героя и сохраняем.
 * Игрок не может прислать чужой heroId — сервер пропускает только
 * свой, но и здесь проверяем, что герой существует.
 */
export function applyHeroPatch(heroId, patch) {
  const c = App?.c;
  if (!c || !heroId || !patch) return false;
  const hero = c.heroes.find((h) => h.id === heroId);
  if (!hero) return false;
  let changed = false;
  const framePatch = sanitizeHeroFramePatch(patch);
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'id' || ((k === 'frameColor' || k === 'frameStyle') && !(k in framePatch))) continue;
    if (JSON.stringify(hero[k]) === JSON.stringify(v)) continue;
    hero[k] = v;
    changed = true;
  }
  const conditionChanges = Array.isArray(patch.conditions) ? applyHeroConditions(c,heroId,patch.conditions) : {maps:false,initiative:false};
  const mapsChanged = applyHeroFrameToTokens(c.maps,heroId,framePatch) || conditionChanges.maps;
  if(conditionChanges.initiative){c.saveInitiative();bus.emit('init:changed');}
  if (!changed && !mapsChanged) return false;
  if (changed) c.saveHeroes();
  if (mapsChanged) { c.saveMaps(); bus.emit('map:changed'); for (const map of c.maps || []) bus.emit('map:external',map); }
  bus.emit('hero:changed', hero);
  toast(`Лист обновлён: ${hero.name}`, { type: 'ok', ms: 1600 });
  return true;
}

/** Отправляет снапшот кампании всем игрокам (если мастер подключён). */
// table.js зовёт этот хук, чтобы не тянуть импорт из live.js (циклическая зависимость)
window.__emberSyncCampaign = campaignSnapshot;

export function publishCampaign() {
  const live = window.__emberLive;
  const snap = campaignSnapshot();
  if (!snap) return false;
  if (live?.ws?.readyState === 1) {
    live.ws.send(JSON.stringify({ type: 'campaign', payload: snap }));
    return true;
  }
  return false;
}

export function lanSettings() {
  try { return JSON.parse(localStorage.getItem(LAN_KEY) || '{}') || {}; } catch { return {}; }
}
export function saveLanSettings(s) {
  localStorage.setItem(LAN_KEY, JSON.stringify({ ...lanSettings(), ...s }));
}

/**
 * Панель мастера «Листы игроков»: кто в сети и что у него на листе.
 * Данные — те же, что пришли в правках от игроков (hero:changed),
 * плюс визитки из кампании.
 */
export function openPlayerSheets() {
  const c = App?.c;
  if (!c) return;
  const live = window.__emberLive;
  const online = new Set(live?.online || []);
  const players = c.heroes.filter(h => h.inParty !== false);

  const card = (h) => el('div', { class: 'live-sheet' },
    el('div', { class: 'row tight', style: { alignItems: 'center' } },
      el('span', { class: 'dot pa-online-dot' + (online.has(h.id) ? ' on' : '') }),
      el('b', null, h.name || 'Без имени'),
      el('span', { class: 'tiny muted' }, h.player ? '· ' + h.player : '· без игрока'),
      el('span', { style: { flex: '1' } }),
      online.has(h.id)
        ? el('span', { class: 'tiny' }, 'в сети')
        : el('span', { class: 'tiny faint' }, 'не в сети'),
    ),
    el('div', { class: 'tiny muted', style: { margin: '2px 0 5px' } },
      [h.klass, h.race, h.level ? h.level + ' ур.' : ''].filter(Boolean).join(' · ') || 'класс не указан'),
    el('div', { class: 'pa-hp-mini' }, el('i', { style: { width: Math.round((Math.max(0, Math.min(Number(h.maxHp) || 1, Number(h.hp) || 0)) / (Number(h.maxHp) || 1)) * 100) + '%' } })),
    el('div', { class: 'tiny', style: { marginTop: '3px' } },
      `ХП ${h.hp ?? '—'}/${h.maxHp ?? '—'}`,
      h.tempHp ? ` (+${h.tempHp} вр.)` : '',
      h.ac ? ` · КД ${h.ac}` : '',
      (h.conditions || []).length ? ` · ${h.conditions.join(', ')}` : ''),
    el('div', { class: 'row tight', style: { marginTop: '6px' } },
      btn('Открыть лист', { size: 'xs', onClick: () => { m.close(); location.hash = '#/heroes/' + h.id; } }),
      btn('Просить бросок', { size: 'xs', icon: 'd20', onClick: () => requestRoll(h) }),
    ),
  );

  const body = el('div', { class: 'stack-2' },
    el('div', { class: 'tiny muted' },
      'Игроки сами ведут листы на телефоне — здесь видно их ХП, состояние и броски в реальном времени.'),
    players.length
      ? el('div', { class: 'stack-2' }, ...players.map(card))
      : el('div', { class: 'empty', style: { padding: '18px' } },
        el('div', { class: 'tiny muted' }, 'Пока никто не подключился. Игроки открывают адрес сервера на телефоне и вводят код приглашения.')),
    el('div', { class: 'divider' }),
    el('div', { class: 'tiny faint' }, 'Правки, которые игроки делают на телефоне, приходят сюда сразу и сохраняются в кампании.'),
  );

  const m = openModal({ title: 'Листы игроков', sub: 'живой стол', size: 'md', body });
}

/**
 * Мастер отправляет раздатку (текст/картинку) всем игрокам сразу.
 * Раздатки кампании живут в meta.handouts — берём их, либо создаём новую.
 */
export function pushHandout() {
  const c = App?.c;
  if (!c) return;
  const live = window.__emberLive;
  if (live?.ws?.readyState !== 1) { toastWarn('Сначала подключите стол к серверу'); return; }
  const list = (c.meta.handouts || []).slice(0, 30);
  const options = list.map((h) => ({ id: h.id, label: h.title || 'Без названия' }));

  const pick = el('div', { class: 'stack-2' },
    el('div', { class: 'tiny muted' }, 'Игроки получат её сразу на телефон — с текстом и картинкой, если она есть.'),
    options.length
      ? el('select', { class: 'input', id: 'ho-pick' },
        ...options.map((o) => el('option', { value: o.id }, o.label)))
      : el('div', { class: 'tiny faint' }, 'В кампании пока нет раздаток — создайте их в разделе «Стол».'),
    el('div', { class: 'divider' }),
    el('input', { class: 'input', id: 'ho-title', placeholder: 'Заголовок новой раздатки' }),
    el('textarea', { class: 'input', id: 'ho-text', rows: '4', placeholder: 'Текст, который увидят игроки' }),
  );

  let m;
  const send = () => {
    const id = document.getElementById('ho-pick')?.value;
    const title = document.getElementById('ho-title')?.value?.trim();
    const text = document.getElementById('ho-text')?.value?.trim();
    let payload = list.find((h) => h.id === id);
    if (title || text) {
      payload = { id: 'ho' + Math.random().toString(36).slice(2, 8), title: title || 'Раздатка', text: text || '' };
      c.meta.handouts = c.meta.handouts || [];
      c.meta.handouts.push({ ...payload, shared: true });
      c.saveMeta();
      bus.emit('meta:changed');
    }
    if (!payload) { toastWarn('Нечего отправлять'); return; }
    live.ws.send(JSON.stringify({ type: 'handout', payload }));
    toastOk('Раздатка отправлена игрокам');
    m.close();
  };

  m = openModal({ title: 'Раздатка игрокам', sub: 'текст и картинки на телефоны', size: 'sm', body: pick,
    foot: [el('button', { class: 'btn primary', onclick: send }, 'Отправить'), el('button', { class: 'btn ghost', onclick: () => m.close() }, 'Отмена')] });
}

/** Мастер просит героя бросить проверку — просьба всплывёт у игрока. */
export function requestRoll(hero) {
  const live = window.__emberLive;
  if (live?.ws?.readyState !== 1) { toastWarn('Сначала подключите стол к серверу'); return; }
  const label = prompt?.('Что бросаем?', 'Проверка Восприятия') || 'Проверка';
  const dcRaw = prompt?.('Сложность (СЛ), можно оставить пустым', '') || '';
  const dc = Number(dcRaw) || undefined;
  live.ws.send(JSON.stringify({ type: 'roll:request', heroId: hero.id, label, dc }));
  toastOk(`Просьба отправлена: ${hero.name}`);
}

function openLanDialog() {
  const s = lanSettings();
  const hostI = input(s.host || 'localhost:8080', { placeholder: 'localhost:8080' });
  const codeI = input(s.code || '', { placeholder: 'код приглашения (из консоли сервера)' });
  const roleSeg = el('div', { class: 'seg' },
    el('button', { class: 'on' }, 'Мастер'),
    el('button', { onclick: () => toast('Гостевой режим — откройте player.html на другом устройстве') }, 'Игрок'),
  );

  const status = el('div', { class: 'panel', style: { padding: '10px', fontSize: '12px' } }, 'Статус: не подключено');

  const connect = () => {
    const host = hostI.value.replace(/^wss?:\/\//, '');
    saveLanSettings({ host, code: codeI.value });
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws;
    try { ws = new WebSocket(`${proto}://${host}/ws?role=dm&code=${encodeURIComponent(codeI.value)}`); }
    catch (e) { status.textContent = 'Не удалось создать соединение: ' + e.message; return; }
    status.textContent = 'Подключение…';
    const live = window.__emberLive;
    ws.addEventListener('open', () => {
      status.innerHTML = `<b style="color:var(--sage)">Подключено</b> к ${host}. Трансляция на игроков идёт.`;
      toastOk('LAN-сессия запущена');
      live.ws = ws;
      ws.send(JSON.stringify({ type: 'hello', name: 'Мастер' }));
      // догоняем опоздавших и тех, кто переподключился
      if (live.last) ws.send(JSON.stringify({ type: 'stage', payload: live.last }));
      if (typeof window.__emberSyncCampaign === 'function') {
        const full = window.__emberSyncCampaign();
        if (full) ws.send(JSON.stringify({ type: 'campaign', payload: full }));
        ws.send(JSON.stringify({ type: 'roster', payload: (App?.c?.heroes || []).map((h) => ({ id: h.id, name: h.name, klass: h.klass, level: h.level })) }));
      }
      const snap = campaignSnapshot();
      if (snap) ws.send(JSON.stringify({ type: 'campaign', payload: snap }));
      bus.emit('live:online', true);
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'players') {
          live.players = msg.count;
          live.invite = msg.invite || live.invite;
          status.innerHTML = `<b>${msg.count ?? 0}</b> игроков подключено · код <b>${live.invite || codeI.value || '—'}</b>`;
        } else if (msg.type === 'stage') {
          // сервер пересылает состояние игроков мастеру (чат и т.п.) — показываем в тосте
          if (msg.payload?.chat) toast(`${msg.payload.from}: ${msg.payload.text}`);
        } else if (msg.type === 'state') {
          live.emit(msg);
        } else if (msg.type === 'chat') {
          toast(`${msg.from}: ${msg.text}`);
        } else if (msg.type === 'hero:changed') {
          applyHeroPatch(msg.heroId, msg.patch || {});
        } else if (msg.type === 'dice') {
          showDiceRoll(msg);
          toast(`🎲 ${msg.from}: ${msg.label ? msg.label + ' — ' : ''}${msg.formula} = ${msg.total}`);
        }
      } catch {}
    });
    ws.addEventListener('close', () => {
      status.textContent = 'Соединение закрыто.';
      if (live.ws === ws) live.ws = null;
    });
    ws.addEventListener('error', () => { status.textContent = 'Сервер не отвечает. Запустите `node server.mjs` в папке проекта.'; });
  };

  const m = openModal({
    title: 'LAN-сессия', sub: 'игроки подключаются со своих устройств', size: 'md',
    body: el('div', { class: 'stack-2' },
      el('div', { class: 'kicker' }, '1. Запустите сервер'),
      el('div', { class: 'codeblock' }, 'node server.mjs\n# адрес и код приглашения печатаются в консоли:\n# По сети:  http://192.168.x.x:8080/player.html\n# Код:      4F5836'),
      el('div', { class: 'kicker', style: { marginTop: '8px' } }, '2. Подключите «Стол» к серверу'),
      el('div', { class: 'grid cols-2' }, field('Адрес сервера', hostI), field('Код приглашения', codeI)),
      el('div', { class: 'row tight' },
        btn('Подключиться', { icon: 'wifi', cls: 'primary', size: 'sm', onClick: connect }),
        btn('Код с сервера', { icon: 'key', size: 'sm', onClick: async () => {
          const host = hostI.value.replace(/^wss?:\/\//, '').replace(/\/$/, '');
          try {
            const info = await fetch(`${location.protocol === 'https:' ? 'https' : 'http'}://${host}/api/info`).then(r => r.json());
            codeI.value = info.invite || '';
            status.innerHTML = `<b>Код:</b> ${info.invite} · игроков ${info.players}/${info.max}`;
            toastOk('Код приглашения получен');
          } catch { toastWarn('Сервер не ответил — проверьте адрес'); }
        } }),
        btn('Скопировать адрес', { icon: 'copy', size: 'sm', onClick: () => copy(`http://${hostI.value}/player.html`) }),
      ),
      status,
      el('div', { class: 'divider' }),
      el('div', { class: 'kicker' }, '3. Раздайте игрокам'),
      el('div', { class: 'tiny muted' }, 'Игроки открывают player.html с планшета или телефона и вводят код. Экран обновляется автоматически: карта, туман, инициатива, раздатка.'),
      el('div', { class: 'row tight' },
        btn('Открыть «окно игрока»', { icon: 'screen', size: 'sm', onClick: () => { m.close(); window.open(location.href.split('#')[0] + '#/player', 'emberkeeper-player', 'popup=yes,width=1280,height=800'); } }),
        btn('Проверить соединение', { size: 'sm', onClick: () => { if (window.__emberLive?.ws?.readyState === 1) toastOk('Соединение активно'); else toastWarn('Нет соединения — проверьте сервер'); } }),
        btn('Листы игроков', { icon: 'users', size: 'sm', onClick: () => openPlayerSheets() }),
        btn('Раздатка игрокам', { icon: 'scroll', size: 'sm', onClick: () => pushHandout() }),
      ),
      el('div', { class: 'divider' }),
      el('div', { class: 'tiny faint' }, 'Без интернета работает и так: просто откройте «Стол» на втором мониторе — синхронизация идёт между окнами браузера через BroadcastChannel.'),
    ),
    foot: [el('button', { class: 'btn primary', onclick: () => m.close() }, 'Готово')],
  });
}
