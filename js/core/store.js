// ============================================================
// EmberKeeper · хранилище приложения и состояние
// Кампании: campaigns/{id}/...  Библиотека: data/index.json
// ============================================================

import { db, settings } from './db.js';
import { uid, deepClone, nowISO } from './util.js';

const listeners = new Map();

export const bus = {
  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt)?.delete(fn);
  },
  emit(evt, payload) {
    listeners.get(evt)?.forEach(fn => { try { fn(payload); } catch (e) { console.error(e); } });
    listeners.get('*')?.forEach(fn => { try { fn(evt, payload); } catch {} });
  },
};

const SAVE_DEBOUNCE = 450;
const pending = new Map();

async function saveSoon(key, value) {
  pending.set(key, value);
  scheduleFlush(key);
}

const timers = new Map();
function scheduleFlush(key) {
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => flush(key), SAVE_DEBOUNCE));
}

export async function flush(key) {
  if (key) {
    if (!pending.has(key)) return;
    const v = pending.get(key);
    pending.delete(key);
    await db.set(key, v);
    bus.emit('saved', key);
    return;
  }
  for (const k of [...pending.keys()]) await flush(k);
}

export async function flushAll() { await flush(); }

// ---------- кампании ----------
const REG_KEY = 'campaigns';

export async function loadRegistry() {
  const reg = await db.get(REG_KEY, null);
  if (reg) return reg;
  const first = await createCampaign('Моя кампания', { silent: true });
  return db.get(REG_KEY);
}

export async function createCampaign(name, { silent = false } = {}) {
  const reg = (await db.get(REG_KEY, null)) || { list: [], active: '' };
  const id = uid('c_');
  const info = { id, name: name || 'Новая кампания', created: nowISO(), updated: nowISO(), color: pickColor(reg.list.length) };
  reg.list.push(info);
  reg.active = id;
  await db.set(REG_KEY, reg);
  await db.set(`campaign:${id}:meta`, { id, createdAt: nowISO() });
  if (!silent) bus.emit('campaign:changed', reg);
  return id;
}

function pickColor(i) {
  const colors = ['#d99b4a', '#8fae7d', '#6fb0aa', '#c96a6a', '#a487c9', '#7b9dd4', '#c9a227'];
  return colors[i % colors.length];
}

export async function renameCampaign(id, name) {
  const reg = await db.get(REG_KEY, null);
  if (!reg) return;
  const c = reg.list.find(x => x.id === id);
  if (!c) return;
  c.name = name;
  c.updated = nowISO();
  await db.set(REG_KEY, reg);
  bus.emit('campaign:changed', reg);
}

export async function deleteCampaign(id) {
  const reg = await db.get(REG_KEY, null);
  if (!reg || reg.list.length <= 1) return false;
  reg.list = reg.list.filter(x => x.id !== id);
  if (reg.active === id) reg.active = reg.list[0].id;
  await db.set(REG_KEY, reg);
  for (const k of await db.keys(`campaign:${id}:`)) await db.del(k);
  bus.emit('campaign:changed', reg);
  return true;
}

export async function setActiveCampaign(id) {
  const reg = await db.get(REG_KEY, null);
  if (!reg || !reg.list.some(x => x.id === id)) return;
  reg.active = id;
  await db.set(REG_KEY, reg);
  await App.loadCampaign(id);
}

// ---------- глобальное состояние приложения ----------
export const App = {
  registry: { list: [], active: '' },
  campaign: null,   // объект Campaign (см. ниже)
  campaignId: '',
  async init() {
    this.registry = await loadRegistry();
    if (!this.registry.list.length) this.registry = await loadRegistry();
    const id = this.registry.active || this.registry.list[0]?.id;
    await this.loadCampaign(id);
    return this;
  },
  async loadCampaign(id) {
    await flushAll();
    this.campaignId = id;
    this.registry.active = id;
    try {
      await db.set('campaigns', { ...this.registry, active: id });
    } catch {}
    this.campaign = new Campaign(id);
    await this.campaign.load();
    bus.emit('campaign:loaded', this.campaign);
    return this.campaign;
  },
  get c() { return this.campaign; },
  activeInfo() {
    return this.registry.list.find(c => c.id === this.registry.active) || this.registry.list[0] || null;
  },
};

export function pickCampaignColor(c) {
  return c?.color || '#d99b4a';
}

// ---------- модель кампании ----------
const DEFAULT_META = {
  name: 'Кампания',
  system: 'D&D 5e',
  edition: '2014',
  banner: '',
  summary: '',
  dm: '',
  nextSession: '',
  sessionNotes: '',
  xpTotal: 0,
  levelStart: 1,
  sessionLog: [],        // [{id, date, title, notes, xp}]
  clock: { name: 'Давление', value: 0, max: 8, visible: false },
  initStarted: false,
  round: 1,
  activeCombatantId: null,
  activeIndex: 0,
  handouts: [],          // [{id, title, text, image, shared}]
};

export class Campaign {
  constructor(id) {
    this.id = id;
    this.meta = deepClone(DEFAULT_META);
    this.maps = [];
    this.heroes = [];
    this.npcs = [];
    this.scenes = [];
    this.initiative = [];
    this.relations = { nodes: [], links: [] };
    this.homebrew = [];
    this.bestiary = [];
    this.sessions = [];
    this.clues = [];
    this.date = { date: '', time: '', weather: '', note: '' };
  }

  async load() {
    const pre = `campaign:${this.id}:`;
    const [meta, maps, heroes, npcs, scenes, init, relations, homebrew, bestiary, sessions, clues, date] =
      await Promise.all([
        db.get(pre + 'meta'), db.get(pre + 'maps'), db.get(pre + 'heroes'), db.get(pre + 'npcs'),
        db.get(pre + 'scenes'), db.get(pre + 'initiative'), db.get(pre + 'relations'),
        db.get(pre + 'homebrew'), db.get(pre + 'bestiary'), db.get(pre + 'sessions'),
        db.get(pre + 'clues'), db.get(pre + 'date'),
      ]);
    this.meta = { ...deepClone(DEFAULT_META), ...(meta || {}) };
    this.maps = maps || [newMap('Локация 1')];
    this.heroes = heroes || [];
    this.npcs = npcs || [];
    this.scenes = scenes || [newScene('Сцена 1')];
    this.initiative = init || [];
    this.relations = relations || { nodes: [], links: [] };
    this.homebrew = homebrew || [];
    this.bestiary = bestiary || [];
    this.sessions = sessions || [];
    this.clues = clues || [];
    this.date = date || { date: '', time: '', weather: '', note: '' };
  }

  _save(key, value) {
    this[key] = value;
    return saveSoon(`campaign:${this.id}:${key}`, value);
  }
  saveMeta() { return this._save('meta', this.meta); }
  saveMaps() { return this._save('maps', this.maps); }
  saveHeroes() { return this._save('heroes', this.heroes); }
  saveNpcs() { return this._save('npcs', this.npcs); }
  saveScenes() { return this._save('scenes', this.scenes); }
  saveInitiative() { return this._save('initiative', this.initiative); }
  saveRelations() { return this._save('relations', this.relations); }
  saveHomebrew() { return this._save('homebrew', this.homebrew); }
  saveBestiary() { return this._save('bestiary', this.bestiary); }
  saveSessions() { return this._save('sessions', this.sessions); }
  saveClues() { return this._save('clues', this.clues); }
  saveDate() { return this._save('date', this.date); }

  map(id) { return this.maps.find(m => m.id === id); }
  hero(id) { return this.heroes.find(h => h.id === id); }
  npc(id) { return this.npcs.find(n => n.id === id); }
  scene(id) { return this.scenes.find(s => s.id === id); }

  get activeMap() {
    return this.map(this.meta.activeMapId) || this.maps[0];
  }

  touch() {
    this.meta.updated = nowISO();
    const c = App.registry.list.find(x => x.id === this.id);
    if (c) { c.updated = nowISO(); }
  }

  async exportAll() {
    await flushAll();
    const pre = `campaign:${this.id}:`;
    const keys = await db.keys(pre);
    const data = {};
    for (const k of keys) data[k.slice(pre.length)] = await db.get(k);
    return {
      app: 'emberkeeper',
      version: 1,
      exported: nowISO(),
      campaign: this.meta.name,
      id: this.id,
      data,
    };
  }

  async importAll(bundle) {
    if (!bundle || bundle.app !== 'emberkeeper' || !bundle.data) throw new Error('Это не файл кампании EmberKeeper');
    const pre = `campaign:${this.id}:`;
    for (const [k, v] of Object.entries(bundle.data)) {
      await db.set(pre + k, v);
    }
    if (bundle.data.meta?.name) {
      this.meta.name = bundle.data.meta.name;
      const reg = await db.get(REG_KEY, null);
      const c = reg?.list.find(x => x.id === this.id);
      if (c) { c.name = bundle.data.meta.name + ' (импорт)'; c.updated = nowISO(); await db.set(REG_KEY, reg); }
    }
    await this.load();
    bus.emit('campaign:loaded', this);
  }
}

// ---------- фабрики ----------

export function newMap(name = 'Новая локация', opts = {}) {
  return {
    id: uid('m_'),
    name,
    cols: opts.cols ?? 32,
    rows: opts.rows ?? 22,
    gridSize: opts.gridSize ?? 64,
    feetPerCell: opts.feetPerCell ?? 5,
    gridShape: 'square',
    gridVisible: true,
    gridOffX: 0,
    gridOffY: 0,
    snap: true,
    background: opts.background ?? '',
    bgScale: 0,              // 0 = автоматический масштаб, иначе — масштаб изображения при зуме 100%
    bgCellPx: 0,             // шаг клетки на самой картинке (px); 0 = неизвестен → вписать
    bgOffsetX: 0,            // сдвиг фона в клетках сетки
    bgOffsetY: 0,
    fogOn: true,
    visionMode: true,
    playerLight: 0,          // футов света, которые дают все герои (0 = только их собственные)
    fog: {},                 // "c,r": true — вручную открыто
    explored: {},            // "c,r": true — уже видели
    layers: { walls: true, props: true, templates: true, tokens: true, lights: true },
    tokens: [],
    walls: [],
    props: [],
    templates: [],
    lights: [],
    pins: [],
    notes: '',
    weather: '',
    ambience: '',            // id звуковой сцены
  };
}

export function newScene(name = 'Новая сцена') {
  return {
    id: uid('s_'),
    name,
    subtitle: '',
    text: '',
    image: '',
    notes: '',
    theme: 'ember',
    elements: [],
    sound: '',
  };
}

export function newHero(name = 'Новый герой') {
  return {
    id: uid('h_'),
    name,
    player: '',
    race: '',
    klass: '',
    subclass: '',
    background: '',
    alignment: '',
    level: 1,
    xp: 0,
    ac: 10,
    hp: 10,
    maxHp: 10,
    tempHp: 0,
    initiative: 0,
    speed: 30,
    darkvision: 0,
    passive: 10,
    hitDice: '1к8',
    hitDiceCurrent: 1,
    hitDiceMax: 1,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saves: [],
    skills: {},
    spellDc: 13,
    spellAtk: 5,
    slots: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    attacks: '',
    spells: '',
    equipment: '',
    currency: '',
    features: '',
    feats: '',
    allies: '',
    goals: '',
    notes: '',
    traits: '',
    portrait: '',
    tokenImage: '',
    faction: '',
    city: '',
    org: '',
    tags: [],
    conditions: [],
    color: '#d99b4a',
    source: null,   // {cat, edition, name} — если создан из библиотеки
  };
}

export function newNpc(name = 'Новый НПС') {
  return {
    id: uid('n_'),
    name,
    race: '',
    klass: '',
    role: '',            // торговец, стражник...
    hp: 10,
    ac: 10,
    level: 1,
    faction: '',
    city: '',
    org: '',
    location: '',
    tags: [],
    voice: '',
    motive: '',
    secret: '',
    quote: '',
    appearance: '',
    notes: '',
    music: '',
    portrait: '',
    color: '#8fae7d',
    relations: [],       // [{targetType:'npc'|'hero', targetId, label}]
  };
}

export function newToken(partial = {}) {
  const colors = ['#d99b4a', '#7c2a2c', '#70a3a2', '#7fa66e', '#8a6fa8', '#8d7a66', '#c9a227', '#c96a6a', '#6fb0aa', '#7b9dd4'];
  return {
    id: uid('t_'),
    name: 'Токен',
    x: 0, y: 0,
    cells: 1,
    color: colors[Math.floor(Math.random() * colors.length)],
    type: 'mob',
    refId: '',
    image: '',
    rotation: 0,
    flipX: false, flipY: false,
    auraOn: false, auraFt: 10, auraColor: '#70a3a2',
    lightOn: false, lightFt: 30, lightColor: '#ffd79b',
    visionFt: 0,
    hp: 10, maxHp: 10,
    init: 0, ac: 10,
    speed: '',
    notes: '',
    hidden: false,
    locked: false,
    dead: false,
    elevation: 0,
    ...partial,
  };
}

export function newWall(partial = {}) {
  return {
    id: uid('w_'),
    x1: 0, y1: 0, x2: 0, y2: 0,
    kind: 'wall',       // wall | door | window | secret
    open: false,
    blocksVision: undefined, // по умолчанию: wall/door(closed) блокируют
    blocksMove: undefined,
    ...partial,
  };
}

export function newProp(partial = {}) {
  return {
    id: uid('p_'),
    x: 0, y: 0, cells: 1,
    icon: 'chest',
    name: 'Сундук',
    color: '#b08948',
    alwaysVisible: false,
    hidden: false,
    notes: '',
    ...partial,
  };
}

export function newTemplate(partial = {}) {
  return {
    id: uid('tp_'),
    kind: 'circle',
    x: 0, y: 0,
    sizeFt: 30,
    angle: 0,
    color: '#d99b4a',
    label: '',
    alwaysVisible: false,
    hidden: false,
    ...partial,
  };
}

export function newLight(partial = {}) {
  return {
    id: uid('li_'),
    x: 0, y: 0,
    ft: 20,
    color: '#ffd79b',
    intensity: 1,
    hidden: false,
    label: '',
    animated: true,
    ...partial,
  };
}

export const PROP_ICONS = [
  { id: 'chest', label: 'Сундук' },
  { id: 'door', label: 'Дверь' },
  { id: 'stairs', label: 'Лестница' },
  { id: 'bed', label: 'Кровать' },
  { id: 'fire', label: 'Костёр' },
  { id: 'barrel', label: 'Бочка' },
  { id: 'potion', label: 'Зелье' },
  { id: 'weapon', label: 'Оружие' },
  { id: 'trap', label: 'Ловушка' },
  { id: 'quest', label: 'Метка квеста' },
  { id: 'note', label: 'Заметка' },
  { id: 'grave', label: 'Могила' },
];

export { settings };
