// ============================================================
// EmberKeeper · обновление изнутри приложения
//  · в браузере — только сообщает о новой версии и даёт ссылку
//  · в настольном приложении (Windows) — скачивает установщик,
//    проверяет контрольную сумму и переустанавливает поверх сам
// Данные кампании живут в браузере/IndexedDB и при обновлении не теряются.
// ============================================================

const REPO = 'S0AR1NDragon/EmberKeeper';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const CHECK_KEY = 'emberkeeper.update.lastCheck';
const SHOWN_KEY = 'emberkeeper.update.shown';   // какую версию уже предлагали

// ---------- версии ----------

export function parseVersion(v) {
  const m = String(v || '').trim().replace(/^emberkeeper-/i, '').replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
}

/** >0 — a новее b, <0 — старше, 0 — одинаковые */
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export function isNewer(candidate, current) {
  return compareVersions(candidate, current) > 0;
}

// ---------- окружение ----------

let ctxCache = null;
export async function appContext() {
  if (ctxCache) return ctxCache;
  try {
    const r = await fetch('api/context', { cache: 'no-store' });
    ctxCache = r.ok ? await r.json() : { host: false, canUpdate: false };
  } catch {
    ctxCache = { host: false, canUpdate: false };
  }
  return ctxCache;
}

/** Сбросить запомненный контекст (например, после перезапуска в другом режиме). */
export function resetContext() {
  ctxCache = null;
}

export function currentVersion() {
  return window.__emberVersion || '0.0.0';
}

// ---------- проверка релиза ----------

function pickInstaller(assets = []) {
  // основной установщик (C#), не Electron
  return assets.find((a) => /Setup-x64\.exe$/i.test(a.name) && !/Electron/i.test(a.name)) || null;
}

function pickChecksum(assets = [], setup = null) {
  if (!setup) return null;
  const base = String(setup.name || '').replace(/\.exe$/i, '');
  return assets.find((a) => a.name === base + '.sha256' && a.browser_download_url) || null;
}

/** Контрольная сумма из файла вида «<hash>  <имя файла>». */
export function parseChecksum(text) {
  const m = String(text || '').trim().match(/^([a-f0-9]{64})\b/i);
  return m ? m[1].toLowerCase() : '';
}

/** Забрать текст .sha256 с релиза — необязательный шаг: без него обновление тоже работает. */
async function fetchChecksum(asset) {
  if (!asset?.browser_download_url) return '';
  try {
    const r = await fetch(asset.browser_download_url, { cache: 'no-store' });
    if (!r.ok) return '';
    return parseChecksum(await r.text());
  } catch { return ''; }
}

export async function checkForUpdate({ force = false, timeoutMs = 9000 } = {}) {
  const current = currentVersion();
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(CHECK_KEY) || 'null'); } catch { }

  // не чаще раза в час, если не просили принудительно
  if (!force && cached && !cached.offline && Date.now() - (cached.at || 0) < 3600e3) {
    // приложение могли обновить с тех пор — «новее ли» считаем заново
    return { ...cached, current, newer: isNewer(cached.latest, current), fresh: false };
  }

  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(API, {
      cache: 'no-store',
      headers: { accept: 'application/vnd.github+json' },
      signal: ctrl?.signal,
    });
    if (!res.ok) throw new Error(`GitHub ответил ${res.status}`);
    const rel = await res.json();
    const latest = String(rel.tag_name || rel.name || '').replace(/^emberkeeper-v/i, '').replace(/^v/i, '');
    const asset = pickInstaller(rel.assets);
    // файл с суммой лежит рядом в релизе; читаем его только при установке
    const shaAsset = pickChecksum(rel.assets, asset);
    const result = {
      at: Date.now(),
      latest,
      current,
      newer: isNewer(latest, current),
      notes: String(rel.body || '').split('\n').slice(0, 40).join('\n'),
      pageUrl: rel.html_url || `https://github.com/${REPO}/releases`,
      downloadUrl: asset?.browser_download_url || null,
      sizeBytes: asset?.size || 0,
      assetName: asset?.name || null,
      sha256Url: shaAsset?.browser_download_url || null,
    };
    try { localStorage.setItem(CHECK_KEY, JSON.stringify(result)); } catch { }
    return { ...result, fresh: true };
  } catch (e) {
    // нет интернета — не считаем ошибкой: приложение работает офлайн
    return { at: Date.now(), current, newer: false, offline: true, error: String(e?.message || e), fresh: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------- установка (только из окна приложения) ----------

/**
 * Передаёт серверу команду «обновиться». Дальше приложение само скачает
 * установщик, проверит sha256 и переустановит поверх. Данные сохраняются.
 */
export async function installUpdate(info) {
  const ctx = await appContext();
  if (!ctx.canUpdate) {
    return { ok: false, error: 'обновление в один клик доступно в настольной версии для Windows — откройте её или скачайте установщик вручную' };
  }
  if (!info?.downloadUrl) return { ok: false, error: 'в последнем релизе нет установщика' };
  // контрольная сумма с релиза: если файла нет, установщик всё равно стартует,
  // но тогда он проверит хотя бы размер
  const sha256 = info.sha256 || (await fetchChecksum({ browser_download_url: info.sha256Url }));
  try {
    const r = await fetch('api/update', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: info.downloadUrl, version: info.latest, sha256 }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ok) return { ok: false, error: data.error || `сервер ответил ${r.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}

// ---------- показ предложения ----------

/** Запомнить, что эту версию уже предлагали — чтобы не надоедать. */
export function markShown(version) {
  try { localStorage.setItem(SHOWN_KEY, String(version || '')); } catch { }
}
export function alreadyShown(version) {
  try { return localStorage.getItem(SHOWN_KEY) === String(version || ''); } catch { return false; }
}

export function humanSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' КБ';
  return (Math.round((n / 1048576) * 10) / 10) + ' МБ';
}
