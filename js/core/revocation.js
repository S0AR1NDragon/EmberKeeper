import { p256, sha256 } from '../vendor/license-crypto.js';
import { LICENSE_PUBLIC_KEY } from './license-config.js';

// Файл создаётся владельцем в публичной ветке, но подписывается его секретным ключом.
export const REVOCATION_URL = 'https://raw.githubusercontent.com/S0AR1NDragon/EmberKeeper/arena/31ed79ae-emberkeeper/license-revocations.json';
export const REVOCATION_API_URL = 'https://api.github.com/repos/S0AR1NDragon/EmberKeeper/contents/license-revocations.json?ref=arena%2F31ed79ae-emberkeeper';
export const OFFLINE_GRACE_MS = 3 * 24 * 60 * 60 * 1000;
const API_INTERVAL_MS = 5 * 60 * 1000;
const CACHE_KEY = 'emberkeeper.license.revocation.v1';
const enc = new TextEncoder();
const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
function decode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > 500000) throw new Error('Неверное кодирование списка');
  const s = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
export function verifyRevocationList(text, publicKey = LICENSE_PUBLIC_KEY) {
  try {
    if (typeof text !== 'string' || text.length > 500000 || !/^04[0-9a-f]{128}$/i.test(publicKey)) return null;
    const doc = JSON.parse(text);
    if (doc.format !== 'EKR1') return null;
    const signature = decode(doc.signature);
    const key = Uint8Array.from(publicKey.match(/../g), x => parseInt(x, 16));
    if (signature.length !== 64 || !p256.verify(signature, sha256(enc.encode('EKR1.' + doc.payload)), key, { lowS: false })) return null;
    const data = JSON.parse(new TextDecoder().decode(decode(doc.payload)));
    if (data.v !== 1 || data.product !== 'EmberKeeper' || !Number.isSafeInteger(data.issuedAt) || data.issuedAt <= 0 || !Array.isArray(data.revoked) || data.revoked.length > 5000 || data.revoked.some(x => typeof x !== 'string' || !/^[0-9a-f]{64}$/.test(x))) return null;
    return data;
  } catch { return null; }
}

/** Сведения из последней подписанной проверки, без сетевого запроса. */
export function cachedRevocationInfo(token, { publicKey = LICENSE_PUBLIC_KEY, now = Date.now(), storage = globalThis.localStorage } = {}) {
  try {
    const cached = JSON.parse(storage.getItem(CACHE_KEY) || 'null');
    const list = verifyRevocationList(cached?.text, publicKey);
    if (!list || !Number.isSafeInteger(cached.lastOk) || cached.lastOk <= 0) return null;
    const hash = hex(sha256(enc.encode(token.trim())));
    return { lastCheckedAt: cached.lastOk, offlineUntil: cached.lastOk + OFFLINE_GRACE_MS, listIssuedAt: list.issuedAt,
      revoked: list.revoked.includes(hash), expired: now < cached.lastOk - 300000 || now - cached.lastOk >= OFFLINE_GRACE_MS };
  } catch { return null; }
}

/** Проверка не передаёт на сервер ни ключ, ни код устройства. */
export async function checkRevocation(token, { publicKey = LICENSE_PUBLIC_KEY, url = REVOCATION_URL, apiUrl = url === REVOCATION_URL ? REVOCATION_API_URL : null, now = Date.now(), fetcher = globalThis.fetch, storage = globalThis.localStorage } = {}) {
  let cached = null;
  try {
    const saved = JSON.parse(storage.getItem(CACHE_KEY) || 'null');
    const list = verifyRevocationList(saved?.text, publicKey);
    if (list && Number.isSafeInteger(saved.lastOk) && saved.lastOk > 0) cached = { ...saved, list };
  } catch { /* повреждённая копия не даёт офлайн-доступа */ }
  let fresh = false;
  const lastApiAttempt = Number.isSafeInteger(cached?.lastApiAttempt) ? cached.lastApiAttempt : 0;
  const useApi = !!apiUrl && (lastApiAttempt <= 0 || now < lastApiAttempt || now - lastApiAttempt >= API_INTERVAL_MS);
  const nextApiAttempt = useApi ? now : lastApiAttempt;
  async function fetchList(address, api) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const separator = address.includes('?') ? '&' : '?';
      const res = await fetcher(address + separator + 'v=' + now, { cache: 'no-store', signal: controller.signal, ...(api ? { headers: { Accept: 'application/vnd.github.raw+json' } } : {}) });
      if (!res.ok || Number(res.headers?.get?.('content-length') || 0) > 500000) return null;
      const text = await res.text();
      const list = verifyRevocationList(text, publicKey);
      return list ? { text, list } : null;
    } catch { return null; } finally { clearTimeout(timeout); }
  }
  try {
    // Независимые источники: API ограничен GitHub по частоте, поэтому его
    // используем не чаще раза в пять минут; при ошибке остаётся raw CDN.
    const candidates = await Promise.all([fetchList(url, false), ...(useApi ? [fetchList(apiUrl, true)] : [])]);
    const usable = candidates.filter(x => x && (!cached || x.list.issuedAt >= cached.list.issuedAt));
    usable.sort((a, b) => b.list.issuedAt - a.list.issuedAt);
    if (usable.length && !(cached && now < cached.lastOk - 300000)) {
      const { text, list } = usable[0];
      storage.setItem(CACHE_KEY, JSON.stringify({ text, lastOk: now, lastApiAttempt: nextApiAttempt }));
      cached = { text, lastOk: now, lastApiAttempt: nextApiAttempt, list }; fresh = true;
    } else if (cached && useApi) {
      // Не продлеваем офлайн-срок при сетевом сбое, но не спамим API.
      storage.setItem(CACHE_KEY, JSON.stringify({ text: cached.text, lastOk: cached.lastOk, lastApiAttempt: nextApiAttempt }));
      cached.lastApiAttempt = nextApiAttempt;
    }
  } catch { /* при сбое используем последнюю проверенную копию не более трёх дней */ }
  if (!cached) return { ok: false, reason: 'Для первой проверки лицензии подключитесь к интернету и нажмите «Проверить снова».', status: 'never-checked' };
  const hash = hex(sha256(enc.encode(token.trim())));
  if (cached.list.revoked.includes(hash)) return { ok: false, reason: 'Эта лицензия отозвана. Обратитесь к владельцу за новым ключом.', status: 'revoked', lastCheckedAt: cached.lastOk };
  if (now < cached.lastOk - 300000 || now - cached.lastOk >= OFFLINE_GRACE_MS) return { ok: false, reason: 'Прошло 3 дня без проверки лицензии или неверно установлены часы. Подключитесь к интернету и нажмите «Проверить снова».', status: 'offline-expired', lastCheckedAt: cached.lastOk };
  return { ok: true, status: fresh ? 'online' : 'offline', lastCheckedAt: cached.lastOk, offlineUntil: cached.lastOk + OFFLINE_GRACE_MS };
}
