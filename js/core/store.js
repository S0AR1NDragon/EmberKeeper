// ============================================================
// EmberKeeper · хранилище приложения и состояние
// Кампании: campaigns/{id}/...  Библиотека: data/index.json
// ============================================================

import { db, settings } from './db.js';
import { uid, deepClone, nowISO } from './util.js';

// Preserve old maps: reconstruct missing campaign records instead of losing tokens.
export function linkLegacyMapTokens(c) {
  let changed = false;
  for (const map of c.maps || []) for (const t of map.tokens || []) {
    if(t.compositeInstanceId && t.type==='mob' && !t.refId)continue;
    const type = t.type === 'player' ? 'player' : t.type === 'npc' ? 'npc' : 'mob';
    const list = type === 'player' ? c.heroes : type === 'npc' ? c.npcs : c.homebrew;
    let record = list.find(x => x.id === t.refId);
    if (!record && type === 'mob') record = list.find(x => x.n === (t.refId || t.name));
    if (!record) {
      if (type === 'player') record = { ...newHero(t.name), hp:t.hp, maxHp:t.maxHp, ac:t.ac, portrait:t.image || '' };
      else if (type === 'npc') record = { ...newNpc(t.name), hp:t.hp, ac:t.ac, portrait:t.image || '' };
      else record = { id:uid('hb_'), n:t.name || 'Существо', mt:'Монстр', size:'Средний', cr:'0', hp:t.maxHp || t.hp || 10, ac:t.ac || 10, init:t.init || 0, image:t.image || '', sections:[] };
      list.push(record); changed = true;
    }
    if (t.type !== type || t.refId !== record.id) { t.type=type; t.refId=record.id; changed=true; }
  }
  // Older generator lists held free-form creatures; turn them into reusable records.
  for (const map of c.maps || []) for (const entry of map.dungeon?.settings?.creatureList || []) {
    if (!entry?.name) continue;
    let record = c.homebrew.find(m => m.id === entry.refId) || c.homebrew.find(m => m.n === entry.name);
    if (!record) { record = {id:uid('hb_'), n:entry.name, mt:'Монстр', size:'Средний', cr:'0', hp:entry.hp || 10, ac:entry.ac || 10, image:entry.image || '', sections:[]}; c.homebrew.push(record); changed=true; }
    if (entry.refId !== record.id) { entry.refId=record.id; changed=true; }
  }
  return changed;
}
export function hasMapToken(c, type, id) {
  return (c.maps || []).some(m => (m.tokens || []).some(t => t.type === type && t.refId === id));
}

// Одноразовое обновление только встроенной демонстрационной кампании.
const DEMO_PORTRAITS = {
  'Серена Дюбуа': 'assets/img/demo/serena.jpg',
  'Тарн Каменный Флаг': 'assets/img/demo/tarn.jpg',
  'Лира Совиный Ветер': 'assets/img/demo/lyra.jpg',
  'Олли Гром': 'assets/img/demo/ollie.jpg',
};
export function applyDemoPortraits(campaign) {
  if (campaign.id !== 'demo' || campaign.meta.demoPortraitsInstalled) return false;
  for (const hero of campaign.heroes) {
    if (!hero.portrait && DEMO_PORTRAITS[hero.name]) hero.portrait = DEMO_PORTRAITS[hero.name];
  }
  campaign.meta.demoPortraitsInstalled = true;
  return true;
}

const DEMO_NPC_PORTRAITS = {
  'Староста Ивар': 'assets/img/demo/ivar.jpg',
  'Бран Бронзовый': 'assets/img/demo/bran.jpg',
  'Мира': 'assets/img/demo/mira.jpg',
  'Сестра Вейн': 'assets/img/demo/vayne.jpg',
  'Соловей': 'assets/img/demo/nightingale.jpg',
};
export function applyDemoNpcPortraits(campaign) {
  if (campaign.id !== 'demo' || campaign.meta.demoNpcPortraitsInstalled) return false;
  for (const npc of campaign.npcs) {
    if (!npc.portrait && DEMO_NPC_PORTRAITS[npc.name]) npc.portrait = DEMO_NPC_PORTRAITS[npc.name];
  }
  campaign.meta.demoNpcPortraitsInstalled = true;
  return true;
}

const DEMO_MONSTER_PORTRAITS = {
  'Гоблин-разведчик': 'assets/img/ui-art/user.png',
  'Скелет-страж': 'assets/img/bestiary/undead.jpg',
  'Гигантская крыса': 'assets/img/bestiary/beast.jpg',
};
export function applyDemoMapPortraits(campaign) {
  if (campaign.id !== 'demo' || campaign.meta.demoMapPortraitsInstalled) return false;
  for (const map of campaign.maps) for (const token of map.tokens || []) {
    if (token.type === 'mob' && !token.image && DEMO_MONSTER_PORTRAITS[token.name]) token.image = DEMO_MONSTER_PORTRAITS[token.name];
  }
  campaign.meta.demoMapPortraitsInstalled = true;
  return true;
}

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
const revisions = new Map();

async function saveSoon(key, value) {
  pending.set(key, value);
  revisions.set(key, (revisions.get(key) || 0) + 1);
  scheduleFlush(key);
}

const timers = new Map();
function scheduleFlush(key) {
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => { flush(key).catch(e => console.error('Не удалось сохранить данные кампании', e)); }, SAVE_DEBOUNCE));
}

export async function flush(key) {
  if (key) {
    if (!pending.has(key)) return;
    const v = pending.get(key);
    const revision = revisions.get(key);
    if (!await db.set(key, v)) throw new Error('Не удалось сохранить данные кампании. Проверьте доступ к хранилищу.');
    if (revisions.get(key) === revision) { pending.delete(key); revisions.delete(key); }
    bus.emit('saved', key);
    return;
  }
  while (pending.size) for (const k of [...pending.keys()]) await flush(k);
}

export async function flushAll() { await flush(); }

// ---------- кампании ----------
const REG_KEY = 'campaigns';

export async function loadRegistry() {
  const reg = await db.get(REG_KEY, null);
  if (reg?.list?.length) return reg;
  if (reg) throw new Error('Список кампаний пуст или повреждён. Восстановите данные из резервной копии.');
  await createCampaign('Моя кампания', { silent: true });
  return db.get(REG_KEY);
}

export async function createCampaign(name, { silent = false } = {}) {
  const reg = (await db.get(REG_KEY, null)) || { list: [], active: '' };
  const id = uid('c_');
  const title = String(name || '').trim() || 'Новая кампания';
  const created = nowISO();
  const info = { id, name: title, created, updated: created, color: pickColor(reg.list.length) };
  // Сначала данные, потом запись в списке: не показываем кампанию, если её не удалось сохранить.
  if (!await db.set(`campaign:${id}:meta`, { id, name: title, createdAt: created })) throw new Error('Не удалось сохранить кампанию. Проверьте доступ к хранилищу.');
  const next = { ...reg, list: [...reg.list, info], active: id };
  if (!await db.set(REG_KEY, next)) {
    await db.del(`campaign:${id}:meta`);
    throw new Error('Не удалось сохранить список кампаний.');
  }
  App.registry = next;
  if (!silent) bus.emit('campaign:changed', next);
  return id;
}

function pickColor(i) {
  const colors = ['#d99b4a', '#8fae7d', '#6fb0aa', '#c96a6a', '#a487c9', '#7b9dd4', '#c9a227'];
  return colors[i % colors.length];
}

export async function renameCampaign(id, name) {
  const title = String(name || '').trim();
  if (!title) return false;
  await flushAll();
  const reg = await db.get(REG_KEY, null);
  const entry = reg?.list.find(x => x.id === id);
  if (!entry) return false;
  const meta = await db.get(`campaign:${id}:meta`, {});
  if (!await db.set(`campaign:${id}:meta`, { ...meta, name: title })) throw new Error('Не удалось переименовать кампанию.');
  entry.name = title;
  entry.updated = nowISO();
  if (!await db.set(REG_KEY, reg)) {
    await db.set(`campaign:${id}:meta`, meta);
    throw new Error('Не удалось сохранить список кампаний.');
  }
  App.registry = reg;
  if (App.c?.id === id) App.c.meta.name = title;
  bus.emit('campaign:changed', reg);
  return true;
}

export async function deleteCampaign(id) {
  await flushAll();
  const reg = await db.get(REG_KEY, null);
  if (!reg || reg.list.length <= 1 || !reg.list.some(x => x.id === id)) return false;
  const next = { ...reg, list: reg.list.filter(x => x.id !== id) };
  if (next.active === id) next.active = next.list[0].id;
  if (!await db.set(REG_KEY, next)) throw new Error('Не удалось обновить список кампаний.');
  App.registry = next;
  if (App.campaignId === id) await App.loadCampaign(next.active);
  for (const k of await db.keys(`campaign:${id}:`)) await db.del(k);
  bus.emit('campaign:changed', next);
  return true;
}

// В старых версиях запись в реестре могла потеряться, а данные остаться в IndexedDB.
export async function recoverCampaigns() {
  await flushAll();
  const reg = await db.get(REG_KEY, null);
  if (!reg?.list) throw new Error('Список кампаний недоступен.');
  const known = new Set(reg.list.map(c => c.id));
  const keys = await db.keys('campaign:');
  const ids = [...new Set(keys.map(k => /^campaign:([^:]+):/.exec(k)?.[1]).filter(Boolean))];
  const recovered = [];
  for (const id of ids) {
    if (known.has(id)) continue;
    const meta = await db.get(`campaign:${id}:meta`, null);
    if (!meta || typeof meta !== 'object') continue;
    const name = String(meta.name || '').trim() || 'Восстановленная кампания';
    recovered.push({ id, name, created: meta.createdAt || nowISO(), updated: nowISO(), color: pickColor(reg.list.length + recovered.length) });
  }
  if (recovered.length) {
    reg.list.push(...recovered);
    if (!await db.set(REG_KEY, reg)) throw new Error('Не удалось сохранить восстановленные кампании.');
    App.registry = reg;
    bus.emit('campaign:changed', reg);
  }
  return recovered.length;
}

export async function setActiveCampaign(id) {
  return App.loadCampaign(id);
}

// ---------- глобальное состояние приложения ----------
export const App = {
  registry: { list: [], active: '' },
  campaign: null,   // объект Campaign (см. ниже)
  campaignId: '',
  async init() {
    this.registry = await loadRegistry();
    const id = this.registry.list.some(c => c.id === this.registry.active) ? this.registry.active : this.registry.list[0]?.id;
    await this.loadCampaign(id);
    return this;
  },
  async loadCampaign(id) {
    await flushAll();
    // Реестр мог измениться при создании, импорте или в другой вкладке.
    const reg = await db.get(REG_KEY, null);
    if (!reg?.list?.some(c => c.id === id)) throw new Error('Кампания не найдена в списке.');
    const campaign = new Campaign(id);
    await campaign.load();
    const heroesUpdated = applyDemoPortraits(campaign);
    const npcsUpdated = applyDemoNpcPortraits(campaign);
    const mapsUpdated = applyDemoMapPortraits(campaign);
    if (heroesUpdated) campaign.saveHeroes();
    if (npcsUpdated) campaign.saveNpcs();
    if (mapsUpdated) campaign.saveMaps();
    if (heroesUpdated || npcsUpdated || mapsUpdated) campaign.saveMeta();
    const next = { ...reg, active: id };
    if (!await db.set(REG_KEY, next)) throw new Error('Не удалось сохранить выбранную кампанию.');
    this.registry = next;
    this.campaignId = id;
    this.campaign = campaign;
    bus.emit('campaign:loaded', campaign);
    return campaign;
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
    if (linkLegacyMapTokens(this)) { this.saveMaps(); this.saveHeroes(); this.saveNpcs(); this.saveHomebrew(); }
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
      if (!await db.set(pre + k, k === 'meta' ? { ...v, id: this.id } : v)) throw new Error('Не удалось сохранить импортированные данные.');
    }
    if (bundle.data.meta?.name) {
      this.meta.name = bundle.data.meta.name;
      const reg = await db.get(REG_KEY, null);
      const c = reg?.list.find(x => x.id === this.id);
      if (c) { c.name = bundle.data.meta.name; c.updated = nowISO(); await db.set(REG_KEY, reg); }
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
    lingeringEffects: [],
    drawings: [],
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
    drawings: [],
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
    auraOn: false, auraAnimated: true, auraFt: 10, auraColor: '#70a3a2', auraOpacity: 1, auraDashOpacity: 1,
    lightOn: false, lightFt: 30, lightColor: '#ffd79b',
    visionFt: 0,
    hp: 10, maxHp: 10,
    init: 0, ac: 10,
    speed: '',
    notes: '',
    hidden: false,
    locked: false,
    dead: false,
    conditions: [],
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
    alwaysVisible: true,
    hidden: false,
    hp: 1, maxHp: 1,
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
