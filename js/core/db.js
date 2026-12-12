// ============================================================
// EmberKeeper · хранилище (IndexedDB + localStorage-настройки)
// ============================================================

// база и настройки раньше назывались «emberforge» — при первом запуске
// после возврата имени переносим их, чтобы кампании и герои не пропали
const DB_NAME = 'emberkeeper';
const DB_NAME_OLD = 'emberforge';
const DB_VERSION = 1;

let dbPromise = null;

// перенос данных из старой базы «emberforge»: копируем все записи в новую,
// если новая ещё пустая и старая существует
async function migrateOldDB(database) {
  if (typeof indexedDB.databases !== 'function') return;
  try {
    const list = await indexedDB.databases();
    if (!list.some(d => d.name === DB_NAME_OLD)) return;
    const count = await new Promise((resolve, reject) => {
      const tx = database.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (count !== 0) return;
    await new Promise(resolve => {
      const req = indexedDB.open(DB_NAME_OLD);
      req.onerror = () => resolve();
      req.onsuccess = () => {
        const old = req.result;
        if (!old.objectStoreNames.contains('kv')) { old.close(); resolve(); return; }
        const t = old.transaction('kv', 'readonly');
        const store = t.objectStore('kv');
        const keys = store.getAllKeys(), values = store.getAll();
        t.oncomplete = () => {
          old.close();
          const write = database.transaction('kv', 'readwrite');
          const target = write.objectStore('kv');
          // Не затираем значения, если другая вкладка уже начала работу.
          keys.result.forEach((key, i) => {
            const existing = target.get(key);
            existing.onsuccess = () => { if (existing.result === undefined) target.put(values.result[i], key); };
          });
          write.oncomplete = write.onerror = write.onabort = () => resolve();
        };
        t.onerror = t.onabort = () => { old.close(); resolve(); };
      };
    });
  } catch (e) { console.warn('Не удалось перенести старую базу', e); }
}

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
      migrateOldDB(db).then(() => resolve(db), () => resolve(db));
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
const LS_KEY = 'emberkeeper.settings';
const LS_KEY_OLD = 'emberforge.settings';
function migrateOldSettings() {
  try {
    if (localStorage.getItem(LS_KEY) == null && localStorage.getItem(LS_KEY_OLD) != null) {
      localStorage.setItem(LS_KEY, localStorage.getItem(LS_KEY_OLD));
    }
  } catch {}
}
migrateOldSettings();

export const settings = {
  defaults: {
    theme: 'ember',        // ember | parchment | obsidian
    sectionIcons: 'illustrated', // illustrated | minimal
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
    autoUpdateCheck: true,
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
    window.dispatchEvent(new CustomEvent('emberkeeper:settings', { detail: { key: k, value: v } }));
  },
  patch(obj) { Object.entries(obj).forEach(([k, v]) => this.set(k, v)); },
};
