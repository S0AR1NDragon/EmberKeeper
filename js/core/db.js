// ============================================================
// EmberForge · хранилище (IndexedDB + localStorage-настройки)
// ============================================================

const DB_NAME = 'emberforge';
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      // сюда добавляются будущие миграции: event.oldVersion → новая схема
      db.onversionchange = () => { try { db.close(); } catch {} dbPromise = null; };
    };
    req.onsuccess = () => {
      const db = req.result;
      // другая вкладка обновила схему — отпускаем соединение, чтобы не блокировать
      db.onversionchange = () => { try { db.close(); } catch {} dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
    req.onblocked = () => console.warn('IndexedDB: обновление заблокировано другой вкладкой');
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try { out = fn(s); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out && out.__req ? out.__req.result : out);
    t.onerror = () => reject(t.error);
  }));
}

const wrap = req => ({ __req: req });

export const db = {
  async get(key, fallback = undefined) {
    try {
      const v = await tx('kv', 'readonly', s => wrap(s.get(key)));
      return v === undefined ? fallback : v;
    } catch (e) { console.warn('db.get', e); return fallback; }
  },
  async set(key, value) {
    try { await tx('kv', 'readwrite', s => wrap(s.put(value, key))); return true; }
    catch (e) { console.warn('db.set', e); return false; }
  },
  async del(key) {
    try { await tx('kv', 'readwrite', s => wrap(s.delete(key))); return true; }
    catch (e) { return false; }
  },
  async keys(prefix = '') {
    try {
      const keys = await tx('kv', 'readonly', s => new Promise(res => {
        const out = [];
        const req = s.openKeyCursor();
        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) { res(out); return; }
          if (String(cur.key).startsWith(prefix)) out.push(cur.key);
          cur.continue();
        };
      }));
      return keys;
    } catch { return []; }
  },
  async getMany(keys) {
    const out = {};
    await Promise.all(keys.map(async k => { out[k] = await db.get(k); }));
    return out;
  },
  async blob(id) {
    try { return await tx('blobs', 'readonly', s => wrap(s.get(id))); }
    catch { return null; }
  },
  async putBlob(id, blob, meta = {}) {
    try { await tx('blobs', 'readwrite', s => wrap(s.put({ blob, ...meta }, id))); return true; }
    catch (e) { console.warn('db.putBlob', e); return false; }
  },
  async delBlob(id) {
    try { await tx('blobs', 'readwrite', s => wrap(s.delete(id))); return true; }
    catch { return false; }
  },
  async blobKeys() {
    try {
      const keys = await tx('blobs', 'readonly', s => new Promise(res => {
        const out = [];
        const req = s.openKeyCursor();
        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) { res(out); return; }
          out.push(cur.key);
          cur.continue();
        };
      }));
      return keys;
    } catch { return []; }
  },
};

// ---------- настройки (синхронные, localStorage) ----------
const LS_KEY = 'emberforge.settings';

export const settings = {
  defaults: {
    theme: 'ember',        // ember | parchment | obsidian
    density: 'comfort',    // comfort | compact
    rail: true,            // показывать подписи в рейке
    honorMotion: false,
    sound: false,
    diceSound: true,
    playerName: '',
    dmName: 'Мастер',
    screen: { width: 1920, height: 1080 },
    lastMode: 'explorer',
    showGrid: true,
    confirmDelete: true,
    fontScale: 1,
    tableScale: 1,
  },
  _data: null,
  load() {
    if (this._data) return this._data;
    try { this._data = { ...this.defaults, ...JSON.parse(localStorage.getItem(LS_KEY) || '{}') }; }
    catch { this._data = { ...this.defaults }; }
    return this._data;
  },
  get(k) { return this.load()[k]; },
  set(k, v) {
    const d = this.load();
    d[k] = v;
    try { localStorage.setItem(LS_KEY, JSON.stringify(d)); } catch {}
    window.dispatchEvent(new CustomEvent('emberforge:settings', { detail: { key: k, value: v } }));
  },
  patch(obj) { Object.entries(obj).forEach(([k, v]) => this.set(k, v)); },
};
