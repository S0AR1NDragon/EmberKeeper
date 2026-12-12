// ============================================================
// EmberKeeper · «комната» живого стола (без зависимостей)
//
// Один модуль для двух серверов: server.mjs (LAN, машина мастера)
// и server-player.mjs (облачный хост для телефонов игроков).
// Держит состояние стола, маршрутизирует сообщения и хранит
// авторитетное зеркало кампании: игроки получают только свою
// экспозицию — свой лист, раздатки, партию, библиотеку, чат.
// ============================================================

import crypto from 'node:crypto';
import { normalizeDiceAppearance } from './js/core/dice-styles.js';
import { validVisualDice } from './js/core/dice-data.js';
import { applyHeroConditions } from './js/core/token-conditions.js';
import { sanitizeMapEffect } from './js/core/map-actions.js';
import { heroFrameSettings, sanitizeHeroFramePatch, applyHeroFrameToTokens } from './js/core/token-art.js';

export const LIMITS = {
  players: 12,
  bodyBytes: 8 * 1024 * 1024,
  chatHistory: 200,
  diceHistory: 60,
  drafts: 12,
  draftBytes: 512 * 1024,
};

/* ---------------- WebSocket-кадры вручную ---------------- */

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export function acceptKey(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}

export function encodeFrame(opcode, payload) {
  const len = payload.length;
  let header;
  if (len < 126) header = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

/** Инкрементальный разбор кадров: кормите кусками, получаете сообщения. */
export class FrameReader {
  constructor() { this.buf = Buffer.alloc(0); }

  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    const out = [];
    for (;;) {
      if (this.buf.length < 2) break;
      const opcode = this.buf[0] & 0x0f;
      const masked = (this.buf[1] & 0x80) !== 0;
      let len = this.buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) { if (this.buf.length < 4) break; len = this.buf.readUInt16BE(2); offset = 4; }
      else if (len === 127) { if (this.buf.length < 10) break; len = Number(this.buf.readBigUInt64BE(2)); offset = 10; }
      const maskOffset = offset;
      if (masked) offset += 4;
      if (this.buf.length < offset + len) break;
      let payload = Buffer.from(this.buf.subarray(offset, offset + len));
      if (masked) {
        const mask = this.buf.subarray(maskOffset, maskOffset + 4);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = this.buf.subarray(offset + len);
      out.push({ opcode, payload });
      if (payload.length > LIMITS.bodyBytes) break;
    }
    return out;
  }
}

/* ---------------- экспозиция кампании для игрока ----------------
   Мастер присылает снапшот кампании (без карты — она тяжёлая и
   приходит отдельным сообщением). Игрок не должен видеть чужие
   секреты: секреты НПС, заметки мастера, чужие листы целиком. */

/**
 * @param {object} campaign  снапшот от мастера
 * @returns {{meta: object, heroes: object[], party: object[], handouts: object[], scenes: object[]}}
 */
export function buildExposure(campaign) {
  const c = campaign || {};
  const meta = c.meta || {};
  const heroes = Array.isArray(c.heroes) ? c.heroes : [];
  const maps = Array.isArray(c.maps) ? c.maps : [];

  // полный лист — только самому игроку (по его heroId), остальным — визитка
  const sheetOf = (h) => ({
    id: h.id,
    name: h.name,
    player: h.player || '',
    klass: h.klass || '',
    subclass: h.subclass || '',
    race: h.race || '',
    background: h.background || '',
    alignment: h.alignment || '',
    level: h.level ?? 1,
    xp: h.xp ?? 0,
    ac: h.ac ?? 10,
    hp: h.hp ?? 10,
    maxHp: h.maxHp ?? 10,
    tempHp: h.tempHp ?? 0,
    initiative: h.initiative ?? 0,
    speed: h.speed ?? 30,
    darkvision: h.darkvision ?? 0,
    passive: h.passive ?? 10,
    hitDice: h.hitDice || '',
    hitDiceCurrent: h.hitDiceCurrent ?? 0,
    hitDiceMax: h.hitDiceMax ?? 0,
    abilities: { ...(h.abilities || {}) },
    saves: Array.isArray(h.saves) ? [...h.saves] : [],
    skills: { ...(h.skills || {}) },
    spellDc: h.spellDc ?? 13,
    spellAtk: h.spellAtk ?? 5,
    slots: Array.isArray(h.slots) ? [...h.slots] : [],
    attacks: h.attacks || '',
    spells: h.spells || '',
    equipment: h.equipment || '',
    currency: h.currency || '',
    features: h.features || '',
    feats: h.feats || '',
    allies: h.allies || '',
    goals: h.goals || '',
    notes: h.notes || '',
    traits: h.traits || '',
    portrait: h.portrait || '',
    color: h.color || '#d99b4a',
    ...heroFrameSettings(h,maps),
    conditions: Array.isArray(h.conditions) ? [...h.conditions] : [],
    tags: Array.isArray(h.tags) ? [...h.tags] : [],
  });

  const cardOf = (h) => ({
    id: h.id, name: h.name, player: h.player || '', klass: h.klass || '', race: h.race || '',
    level: h.level ?? 1, hp: h.hp ?? 0, maxHp: h.maxHp ?? 0, ac: h.ac ?? 10,
    portrait: h.portrait || '', conditions: Array.isArray(h.conditions) ? [...h.conditions] : [],
    color: h.color || '#d99b4a',
    // чужие листы не раскрываем — только визитка для партии
  });

  const activeMap = maps.find(m => m.id === c.activeMapId);
  const exposedMaps = activeMap && maps.indexOf(activeMap) >= 8 ? [...maps.slice(0, 7), activeMap] : maps.slice(0, 8);

  const handouts = (Array.isArray(meta.handouts) ? meta.handouts : [])
    .filter((h) => h && h.shared)                      // только открытые мастерителем
    .map((h) => ({ id: h.id, title: h.title || '', text: h.text || '', image: h.image || '', at: h.at || null }));

  return {
    meta: {
      name: meta.name || 'Кампания',
      system: meta.system || 'D&D 5e',
      edition: meta.edition || '2014',
      dm: meta.dm || '',
      summary: meta.summary || '',
      nextSession: meta.nextSession || '',
      round: meta.round ?? 1,
      activeCombatantId: meta.activeCombatantId ?? null,
      initStarted: !!meta.initStarted,
      clocks: (Array.isArray(meta.clocks) ? meta.clocks : (meta.clock?.visible ? [meta.clock] : []))
        .filter(c => c && c.visible !== false).map(c => ({ name: String(c.name || 'Шкала').slice(0, 100), group: String(c.group || '').slice(0, 100), max: Math.max(1, Math.min(40, Math.trunc(Number(c.max) || 8))), value: Math.max(0, Math.min(Math.max(1, Math.min(40, Math.trunc(Number(c.max) || 8))), Math.trunc(Number(c.value) || 0))) })),
      updated: meta.updated || null,
    },
    heroes: heroes.map(sheetOf),
    party: heroes.map(cardOf),
    // «кто за столом»: имя и занятость, без листов — чтобы телефон предложил выбор
    roster: heroes.map((h) => ({
      id: h.id,
      name: h.name || 'Без имени',
      klass: h.klass || '',
      level: h.level ?? 1,
      taken: false,
    })),
    handouts,
    relations: c.relations ? { nodes: (c.relations.nodes || []).map(({ id, name }) => ({ id, name })), links: (c.relations.links || []).map(({ a, b, label }) => ({ a, b, label })) } : null,
    initiative: (Array.isArray(c.initiative) ? c.initiative : []).map((cb) => ({
      id: cb.id, name: cb.name, init: cb.init, hp: cb.hp, maxHp: cb.maxHp,
      conditions: Array.isArray(cb.conditions) ? [...cb.conditions] : [],
      type: cb.type || 'mob', hidden: !!cb.hidden,
    })).filter((cb) => !cb.hidden),
    scenes: (Array.isArray(c.scenes) ? c.scenes : []).map((s) => ({
      id: s.id, name: s.name, title: s.title === undefined ? s.name : s.title, subtitle: s.subtitle || '',
      text: s.text || '', image: s.image || '', elements: Array.isArray(s.elements) ? s.elements.map(({originalSrc, ...item}) => item) : [], backgroundColor: s.backgroundColor || '', theme: s.theme || '', drawings: Array.isArray(s.drawings) ? s.drawings : [],
    })),
    // Явно скрытые мастером токены не отправляем; остальные клиент обрезает
    // по полю зрения, включая частично видимые у края.
    maps: exposedMaps.map((m) => ({
      id: m.id, name: m.name || 'Карта', cols: m.cols, rows: m.rows,
      dungeon: m.dungeon && Array.isArray(m.dungeon.cells) ? { cells: m.dungeon.cells, rooms: (Array.isArray(m.dungeon.rooms) ? m.dungeon.rooms : []).map(({ module, cells, art, variant, removedDecor }) => ({ module, cells, art, ...(Number.isInteger(variant) ? {variant} : {}), ...(Array.isArray(removedDecor) ? {removedDecor: removedDecor.filter(Number.isInteger)} : {}) })), collapses: Array.isArray(m.dungeon.collapses) ? m.dungeon.collapses : [] } : null,
      gridSize: m.gridSize, feetPerCell: m.feetPerCell || 5,
      // подложка и её подгонка: без этого у игроков фон «плыл» относительно сетки
      background: m.background || '', bgScale: m.bgScale || 0, bgCellPx: m.bgCellPx || 0,
      bgOffsetX: m.bgOffsetX || 0, bgOffsetY: m.bgOffsetY || 0,
      gridVisible: m.gridVisible !== false, gridShape: m.gridShape || 'square',
      fogOn: !!m.fogOn, visionMode: !!m.visionMode, playerLight: m.playerLight || 0,
      walls: Array.isArray(m.walls) ? m.walls : [],
      visionWalls: Array.isArray(m.visionWalls) ? m.visionWalls.filter(w => [w.x1,w.y1,w.x2,w.y2].every(Number.isFinite)).map(({x1,y1,x2,y2})=>({x1,y1,x2,y2,kind:'wall'})) : [],
      // открытое мастерителем: без этого игроки не увидят уже исследованное
      fog: m.fog || {},
      explored: m.explored || {},
      tokens: (Array.isArray(m.tokens) ? m.tokens : [])
        .filter((t) => !t.hidden)
        .map((t) => ({
          id: t.id, name: t.name || '', type: t.type || 'npc',
          x: t.x, y: t.y, cells: t.cells || 1, color: t.color || '#d99b4a',
          role: t.role || '', frameColor: t.frameColor || '', frameStyle: t.frameStyle || 'metal', specialFrame: t.specialFrame || 'none', remainsStyle: t.remainsStyle || '', remainsFlip: ['none', 'horizontal', 'vertical', 'both'].includes(t.remainsFlip) ? t.remainsFlip : '', remainsRotation: typeof t.remainsRotation === 'number' && Number.isFinite(t.remainsRotation) ? t.remainsRotation : null,
          auraOn: !!t.auraOn, auraAnimated: t.auraAnimated !== false, auraDashed: !!t.auraDashed, auraDashOpacity: typeof t.auraDashOpacity === 'number' && Number.isFinite(t.auraDashOpacity) ? Math.max(0, Math.min(1, t.auraDashOpacity)) : 1, auraOpacity: typeof t.auraOpacity === 'number' && Number.isFinite(t.auraOpacity) ? Math.max(0, Math.min(1, t.auraOpacity)) : 1, auraFt: t.auraFt || 10, auraColor: t.auraColor || '#70a3a2', auraStyle: t.auraStyle || 'magic',
          hp: t.hp, maxHp: t.maxHp, dead: !!t.dead, hidden: !!t.hidden, conditions: Array.isArray(t.conditions) ? t.conditions.filter(c=>typeof c==='string').slice(0,32).map(c=>c.slice(0,80)) : [],
          visionFt: t.visionFt || 0, lightOn: !!t.lightOn, lightFt: t.lightFt || 0,
          rotation: t.rotation || 0, imgScale: t.imgScale || 1, flipX: !!t.flipX, flipY: !!t.flipY,
          image: t.image || '',
        })),
      props: (Array.isArray(m.props) ? m.props : []).filter(p => !p.hidden && p.alwaysVisible).map(p => ({
        id: p.id, x: p.x, y: p.y, cells: p.cells || 1, icon: p.icon || 'chest',
        image: p.image || '', color: p.color || '#b08948', frameColor: p.frameColor || '', frameStyle: p.frameStyle || 'metal', rotation: Number.isFinite(p.rotation) ? p.rotation : 0, alwaysVisible: !!p.alwaysVisible, objectKind: p.objectKind, hp: p.hp, maxHp: p.maxHp, blocksVision: p.blocksVision, open: !!p.open,
      })),
      templates: Array.isArray(m.templates) ? m.templates.filter((t) => !t.hidden) : [],
      drawings: Array.isArray(m.drawings) ? m.drawings : [],
      lingeringEffects: Array.isArray(m.lingeringEffects) ? m.lingeringEffects.filter(e=>!e.hidden).map(({id,label,type,area,enabled})=>({id,label,type,area,enabled})) : [],
    })),
    activeMapId: c.activeMapId || null,
  };
}

/**
 * Накладывает правки игрока на его героя в снапшоте мастера.
 * Возвращает список изменённых? Нет: мутирует копию и отдаёт её.
 * Разрешены только поля листа — нельзя править id, чужих героев или мету.
 */
const PLAYER_FIELDS = new Set([
  'name', 'player', 'klass', 'subclass', 'race', 'background', 'alignment', 'level', 'xp',
  'ac', 'hp', 'maxHp', 'tempHp', 'initiative', 'speed', 'darkvision', 'passive',
  'hitDice', 'hitDiceCurrent', 'hitDiceMax', 'abilities', 'saves', 'skills',
  'spellDc', 'spellAtk', 'slots', 'attacks', 'spells', 'equipment', 'currency',
  'features', 'feats', 'allies', 'goals', 'notes', 'traits', 'portrait', 'color',
  'conditions', 'tags', 'frameColor', 'frameStyle',
]);

export function sanitizeHeroPatch(patch) {
  const out = {};
  if (!patch || typeof patch !== 'object') return out;
  for (const [k, v] of Object.entries(patch)) {
    if (!PLAYER_FIELDS.has(k)) continue;
    if (k === 'conditions') { if(Array.isArray(v)) out.conditions = v.filter(x=>typeof x==='string').map(x=>x.slice(0,80)).slice(0,32); continue; }
    if (k === 'frameColor' || k === 'frameStyle') { Object.assign(out,sanitizeHeroFramePatch({[k]:v})); continue; }
    // защита от гигантских строк и вложенных объектов-бомб
    if (typeof v === 'string') out[k] = v.slice(0, 20000);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
    else if (Array.isArray(v)) out[k] = v.slice(0, 40).map((x) => (typeof x === 'string' ? x.slice(0, 500) : x));
    else if (v && typeof v === 'object' && (k === 'abilities' || k === 'skills')) {
      const o = {};
      for (const [kk, vv] of Object.entries(v)) {
        if (typeof vv === 'number' || typeof vv === 'boolean' || typeof vv === 'string') o[kk] = vv;
      }
      out[k] = o;
    }
  }
  return out;
}

/* ---------------- комната ---------------- */

export class Room {
  /**
   * @param {(msg: string) => void} log
   */
  constructor(log = () => {}) {
    this.log = log;
    this.invite = randomCode();
    this.clients = new Set();     // { socket, role, name, heroId, id, alive }
    this.host = null;
    this.stage = null;            // что показывает «Стол»
    this.campaign = null;         // снапшот кампании от мастера
    this.chat = [];
    this.dice = [];
    this.players = new Map();     // heroId → { heroId, name, joinedAt, lastSeen }
    this.drafts = new Map();      // key → { v, total, parts, at } (резерв, если нет WS)
  }

  get playerSockets() {
    return [...this.clients].filter((c) => c.role === 'player');
  }

  get count() { return this.playerSockets.length; }

  info(extra = {}) {
    return {
      app: 'emberkeeper',
      mode: 'table',
      version: this.version || '0.0.0',
      invite: this.invite,
      players: this.count,
      max: LIMITS.players,
      online: this.playerSockets.map((c) => ({ heroId: c.heroId || null, name: c.name || '' })),
      ...extra,
    };
  }

  /* ---------- подключение ---------- */

  attach(req, socket, url) {
    const role = url.searchParams.get('role') === 'dm' ? 'dm' : 'player';
    const code = (url.searchParams.get('code') || '').toUpperCase();
    const name = String(url.searchParams.get('name') || '').slice(0, 40);
    const heroId = String(url.searchParams.get('hero') || '').slice(0, 64);

    if (role === 'player') {
      if (code !== this.invite) return reject(socket, 401, 'неверный код приглашения');
      if (this.count >= LIMITS.players) return reject(socket, 429, 'слишком много игроков');
    } else if (this.host) {
      try { this.host.socket.destroy(); } catch { /* старый мастер отвалился */ }
    }

    const key = req.headers['sec-websocket-key'];
    if (!key) return socket.destroy();

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
    );
    socket.setNoDelay(true);

    const client = { socket, role, name, heroId, alive: true, joinedAt: Date.now() };
    this.clients.add(client);
    if (role === 'dm') this.host = client;

    send(socket, { type: 'hello', role, invite: this.invite, players: this.count, max: LIMITS.players, heroId });
    if (role === 'player' && heroId) {
      this.bindHero(heroId, name);
    }
    // отдаём новому клиенту всё, что уже накопилось
    if (this.stage) send(socket, { type: 'stage', payload: this.stage });
    if (this.campaign) {
      send(socket, { type: 'campaign', payload: buildExposure(this.campaign) });
      if (role === 'player') send(socket, this.ownHeroMessage(heroId));
    }
    if (role === 'player') {
      send(socket, { type: 'chat:history', payload: this.chat.slice(-60) });
      send(socket, { type: 'dice:history', payload: this.dice.slice(-20) });
    }
    this.broadcastPresence();

    const reader = new FrameReader();
    socket.on('data', (chunk) => {
      for (const frame of reader.push(chunk)) {
        if (frame.opcode === 0x8) return this.detach(client, 1000);
        if (frame.opcode === 0x9) { try { socket.write(encodeFrame(0xA, frame.payload)); } catch { } continue; }
        if (frame.opcode !== 0x1) continue;
        let msg;
        try { msg = JSON.parse(frame.payload.toString('utf8')); } catch { continue; }
        this.handle(client, msg);
      }
    });
    socket.on('close', () => this.detach(client));
    socket.on('error', () => this.detach(client));
    this.log(`+ ${role}${heroId ? ' у героя ' + heroId : ''} (игроков ${this.count})`);
  }

  bindHero(heroId, name) {
    const prev = this.players.get(heroId);
    this.players.set(heroId, {
      heroId,
      name: name || prev?.name || '',
      joinedAt: prev?.joinedAt || Date.now(),
      lastSeen: Date.now(),
    });
  }

  detach(client, code) {
    if (!client.alive) return;
    client.alive = false;
    this.clients.delete(client);
    if (this.host === client) this.host = null;
    try { if (code) close(client.socket, code); } catch { }
    this.broadcastPresence();
    this.log(`- ${client.role} (осталось игроков ${this.count})`);
  }

  broadcastPresence() {
    const online = [...new Set(this.playerSockets.map((c) => c.heroId).filter(Boolean))];
    const msg = { type: 'players', count: this.count, max: LIMITS.players, invite: this.invite, online };
    for (const c of this.clients) send(c.socket, msg);
  }

  ownHeroMessage(heroId) {
    const hero = (this.campaign?.heroes || []).find((h) => h.id === heroId);
    return { type: 'me', payload: hero ? buildExposure({ heroes: [hero], maps:this.campaign?.maps || [] }).heroes[0] : null };
  }

  /* ---------- протокол ---------- */

  handle(client, msg) {
    if (!msg || typeof msg !== 'object') return;
    const type = String(msg.type || '');

    switch (type) {
      case 'hello': {
        client.name = String(msg.name || client.name || '').slice(0, 40);
        if (msg.heroId) {
          client.heroId = String(msg.heroId).slice(0, 64);
          this.bindHero(client.heroId, client.name);
        }
        send(client.socket, this.ownHeroMessage(client.heroId));
        this.broadcastPresence();
        return;
      }

      case 'ping':
        send(client.socket, { type: 'pong', at: Date.now() });
        return;

      case 'chat': {
        const text = String(msg.text || '').slice(0, 500).trim();
        if (!text) return;
        const out = {
          type: 'chat',
          from: client.role === 'dm' ? (client.name || 'Мастер') : (client.name || 'Игрок'),
          heroId: client.heroId || null,
          role: client.role,
          text,
          at: Date.now(),
        };
        this.chat.push(out);
        if (this.chat.length > LIMITS.chatHistory) this.chat.shift();
        this.toAll(out);
        return;
      }

      case 'dice': {
        const formula = String(msg.formula || '').slice(0, 120);
        const total = Number(msg.total);
        if (!formula || !Number.isFinite(total)) return;
        const out = {
          type: 'dice',
          from: client.name || (client.role === 'dm' ? 'Мастер' : 'Игрок'),
          heroId: client.heroId || null,
          formula, total,
          id: String(msg.id || '').slice(0, 80),
          appearance: normalizeDiceAppearance(msg.appearance),
          dice: validVisualDice(msg.dice),
          rolls: Array.isArray(msg.rolls) ? msg.rolls.slice(0, 40) : [],
          label: String(msg.label || '').slice(0, 80),
          at: Date.now(),
        };
        this.dice.push(out);
        if (this.dice.length > LIMITS.diceHistory) this.dice.shift();
        this.toAll(out);
        return;
      }

      case 'roll:request': {
        // мастер просит конкретного героя (или всех) бросить проверку
        if (client.role !== 'dm') return;
        const out = {
          type: 'roll:request',
          heroId: msg.heroId ? String(msg.heroId).slice(0, 64) : null,
          kind: String(msg.kind || 'check').slice(0, 40),
          label: String(msg.label || '').slice(0, 80),
          dc: Number.isFinite(Number(msg.dc)) ? Number(msg.dc) : null,
          at: Date.now(),
        };
        for (const p of this.playerSockets) {
          if (out.heroId && p.heroId !== out.heroId) continue;
          send(p.socket, out);
        }
        return;
      }
    }

    // правка своего листа: игрок может менять ТОЛЬКО своего героя
    if (type === 'hero' && client.role === 'player') {
      const heroId = String(msg.heroId || client.heroId || '');
      if (!heroId) return;
      // привязка: первый раз игрок называет героя, дальше — только он же
      if (client.heroId && client.heroId !== heroId) {
        send(client.socket, { type: 'error', code: 'foreign-hero', text: 'Можно править только своего героя' });
        return;
      }
      if (!client.heroId) { client.heroId = heroId; this.bindHero(heroId, client.name); }
      const patch = sanitizeHeroPatch(msg.patch);
      if (!Object.keys(patch).length) return;
      const ok = this.applyHeroPatch(heroId, patch);
      if (ok) {
        this.fanoutHero(heroId, patch);
        this.log(`~ лист ${heroId}: ${Object.keys(patch).join(', ')}`);
      }
      return;
    }

    if (client.role !== 'dm') return;   // дальше — только мастеские команды

    switch (type) {
      case 'map:effect': {
        const payload=sanitizeMapEffect(msg.payload);
        if(!payload)return;
        const map=this.campaign?.maps?.find(m=>m.id===payload.mapId);
        if(!map || this.campaign.activeMapId!==payload.mapId)return;
        if(payload.kind==='teleport' && !(map.tokens||[]).some(t=>t.id===payload.effect.tokenId&&!t.hidden))return;
        if(payload.kind==='range' && !(map.tokens||[]).some(t=>t.id===payload.effect.tokenId&&!t.hidden && Math.abs((Number(t.x)+(Number(t.cells)||1)/2)-payload.effect.source.x)<1e-8 && Math.abs((Number(t.y)+(Number(t.cells)||1)/2)-payload.effect.source.y)<1e-8))return;
        for(const p of this.playerSockets)send(p.socket,{type:'map:effect',payload});
        return;
      }
      case 'stage':
        this.stage = msg.payload || null;
        for (const p of this.playerSockets) send(p.socket, { type: 'stage', payload: this.stage });
        return;

      case 'campaign':
        this.campaign = msg.payload || null;
        for (const p of this.playerSockets) {
          send(p.socket, { type: 'campaign', payload: buildExposure(this.campaign) });
          send(p.socket, this.ownHeroMessage(p.heroId));
        }
        return;

      case 'hero': {
        // мастер правит лист героя (из своего приложения)
        const heroId = String(msg.heroId || '');
        const patch = sanitizeHeroPatch(msg.patch);
        this.applyHeroPatch(heroId, patch);
        this.fanoutHero(heroId, patch);
        return;
      }

      case 'handout': {
        const ho = msg.payload || {};
        this.toAll({ type: 'handout', payload: { id: ho.id, title: ho.title || '', text: ho.text || '', image: ho.image || '', at: Date.now() } });
        return;
      }

      case 'roster':
        // мастер прислал список героев: кто с кем сидит за столом
        if (Array.isArray(msg.payload)) {
          this.players.clear();
          for (const h of msg.payload.slice(0, 40)) {
            if (h?.id) this.players.set(String(h.id), { heroId: String(h.id), name: String(h.name || ''), joinedAt: Date.now(), lastSeen: Date.now() });
          }
          this.broadcastPresence();
        }
        return;
    }
  }

  applyHeroPatch(heroId, patch) {
    if (!this.campaign || !heroId) return false;
    const hero = (this.campaign.heroes || []).find((h) => h.id === heroId);
    if (!hero) return false;
    Object.assign(hero, patch);
    applyHeroFrameToTokens(this.campaign.maps,heroId,patch);
    if(Array.isArray(patch.conditions))applyHeroConditions(this.campaign,heroId,patch.conditions);
    return true;
  }

  /** изменение героя: владельцу — полный лист, остальным и мастеру — визитка */
  fanoutHero(heroId, patch) {
    if (!this.campaign) return;
    const hero = (this.campaign.heroes || []).find((h) => h.id === heroId);
    if (!hero) return;
    const me = buildExposure({ heroes: [hero], maps:this.campaign?.maps || [] }).heroes[0];
    const card = buildExposure({ heroes: [hero] }).party[0];
    for (const p of this.playerSockets) {
      if (p.heroId === heroId) send(p.socket, { type: 'me', payload: me });
      else send(p.socket, { type: 'party:update', payload: card });
    }
    if (this.host) send(this.host.socket, { type: 'hero:changed', heroId, patch });
    if (Object.keys(sanitizeHeroFramePatch(patch)).length || Array.isArray(patch.conditions)) for (const p of this.playerSockets) send(p.socket,{type:'campaign',payload:buildExposure(this.campaign)});
  }

  /* ---------- HTTP-резерв для правок листа ---------- */

  http(method, url, body, res) {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('content-type', 'application/json; charset=utf-8');

    if (url.pathname === '/api/info') {
      res.end(JSON.stringify(this.info()));
      return true;
    }

    if (url.pathname === '/api/join' && method === 'POST') {
      let data = {};
      try { data = JSON.parse(body || '{}'); } catch { }
      if (String(data.code || '').toUpperCase() !== this.invite) {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'неверный код приглашения' }));
        return true;
      }
      res.end(JSON.stringify({ ok: true, handout: this.stage?.handoutId || null, players: this.count }));
      return true;
    }

    if (url.pathname === '/api/hero' && method === 'POST') {
      let data = {};
      try { data = JSON.parse(body || '{}'); } catch { }
      if (String(data.code || '').toUpperCase() !== this.invite) {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'неверный код приглашения' }));
        return true;
      }
      const heroId = String(data.heroId || '');
      const patch = sanitizeHeroPatch(data.patch);
      if (!heroId || !Object.keys(patch).length) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'нужны heroId и patch' }));
        return true;
      }
      const ok = this.applyHeroPatch(heroId, patch);
      this.bindHero(heroId, patch.name || '');
      this.fanoutHero(heroId, patch);
      res.end(JSON.stringify({ ok, applied: Object.keys(patch) }));
      return true;
    }

    if (url.pathname === '/api/ping') {
      res.end(JSON.stringify({ ok: true, at: Date.now() }));
      return true;
    }

    return false;
  }

  toAll(msg) {
    for (const c of this.clients) send(c.socket, msg);
  }
}

/* ---------------- утилиты ---------------- */

export function randomCode() {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function reject(socket, code, text) {
  socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

export function send(socket, obj) {
  try { if (socket.writable) socket.write(encodeFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8'))); } catch { }
}

export function close(socket, code = 1000, reason = '') {
  try {
    const body = Buffer.alloc(2 + Buffer.byteLength(reason));
    body.writeUInt16BE(code, 0);
    body.write(reason, 2);
    socket.write(encodeFrame(0x8, body));
  } catch { }
  socket.end();
}
