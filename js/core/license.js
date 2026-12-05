import { p256, sha256 } from '../vendor/license-crypto.js';
import { LICENSE_ENABLED, LICENSE_PUBLIC_KEY } from './license-config.js';
import { checkRevocation, cachedRevocationInfo } from './revocation.js';

const CODE_PATTERN = /^EK1-[WAB]-[0-9A-F]{32}$/;
const TOKEN_PREFIX = 'EKL1';
const DEVICE_KEY = 'emberkeeper.license.installation';
const LICENSE_KEY = 'emberkeeper.license.token';
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
const fromHex = value => Uint8Array.from(value.match(/.{2}/g) || [], c => parseInt(c, 16));
function unbase64(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 4096) throw new Error('Неверный формат ключа');
  const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
export function licenseFingerprint(token) {
  return hex(sha256(encoder.encode(String(token || '').trim()))).slice(0, 16).toUpperCase();
}
export function deviceCode(kind, id) {
  if (!/^[WAB]$/.test(kind) || typeof id !== 'string' || !id) throw new Error('Не удалось определить устройство');
  return `EK1-${kind}-${hex(sha256(encoder.encode('EmberKeeper device v1:' + kind + ':' + id))).slice(0, 32).toUpperCase()}`;
}
export function verifyLicense(token, device, publicKey = LICENSE_PUBLIC_KEY, now = Date.now()) {
  try {
    if (!CODE_PATTERN.test(device) || typeof token !== 'string' || token.length > 4096 || !/^(04)[0-9a-f]{128}$/i.test(publicKey)) return { ok: false, reason: 'Неверный формат лицензии.' };
    const parts = token.trim().split('.');
    if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return { ok: false, reason: 'Неверный формат лицензии.' };
    const payloadBytes = unbase64(parts[1]);
    const signature = unbase64(parts[2]);
    if (signature.length !== 64 || !p256.verify(signature, sha256(encoder.encode(parts[0] + '.' + parts[1])), fromHex(publicKey), { lowS: false })) return { ok: false, reason: 'Подпись ключа не подтверждена.' };
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    if (!payload || payload.v !== 1 || payload.product !== 'EmberKeeper' || payload.device !== device) return { ok: false, reason: 'Ключ выпущен для другого устройства.' };
    if (payload.expires != null && (!Number.isSafeInteger(payload.expires) || payload.expires <= 0 || now >= payload.expires * 1000)) return { ok: false, reason: 'Срок лицензии истёк.' };
    return { ok: true, expires: payload.expires || null };
  } catch { return { ok: false, reason: 'Ключ повреждён или имеет неверный формат.' }; }
}
export async function currentDevice() {
  const cap = globalThis.Capacitor;
  if (cap?.getPlatform?.() === 'android') {
    if (!cap.Plugins?.Device?.getId) throw new Error('Не найден модуль идентификации Android. Обновите приложение.');
    const result = await cap.Plugins.Device.getId();
    if (!result?.identifier) throw new Error('Android не предоставил идентификатор устройства.');
    return deviceCode('A', result.identifier);
  }
  // В Windows-оболочках ошибка API не должна незаметно менять тип привязки.
  const desktopWindows = new URLSearchParams(globalThis.location?.search || '').get('licenseDesktop') === '1';
  // Сервер отдаёт только локальному окну код Windows, но не исходный идентификатор.
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    let res;
    try { res = await fetch('api/license-device', { cache: 'no-store', signal: controller.signal }); }
    finally { clearTimeout(timeout); }
    if (res.ok) {
      const info = await res.json();
      if (info.kind === 'windows' && CODE_PATTERN.test(info.code || '')) return info.code;
      if (info.kind === 'windows') throw new Error('Не удалось получить код Windows.');
      if (desktopWindows) throw new Error('Не удалось получить код Windows.');
    } else if (desktopWindows) throw new Error('Не удалось получить код Windows.');
  } catch (err) {
    if (desktopWindows || /код Windows/.test(err.message)) throw new Error('Не удалось получить код Windows. Перезапустите приложение и проверьте локальный сервер.');
  }
  let id = localStorage.getItem(DEVICE_KEY);
  if (!/^[0-9a-f]{32}$/.test(id || '')) {
    if (!globalThis.crypto?.getRandomValues) throw new Error('Браузер не поддерживает безопасное создание кода установки.');
    id = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    localStorage.setItem(DEVICE_KEY, id);
    if (localStorage.getItem(DEVICE_KEY) !== id) throw new Error('Браузер не сохранил код установки.');
  }
  return deviceCode('B', id);
}

let guardPromise = null;
let monitorTimer = null;
const MONITOR_MS = 60 * 1000;
let monitorEventsInstalled = false;
let monitorOptions = null;
function installMonitorEvents() {
  if (monitorEventsInstalled || !globalThis.window?.addEventListener || !globalThis.document?.addEventListener) return;
  monitorEventsInstalled = true;
  const recheck = () => {
    if (!monitorOptions || document.visibilityState === 'hidden' || document.querySelector('.license-overlay')) return;
    requireLicense(monitorOptions).catch(e => console.error('Проверка лицензии:', e));
  };
  window.addEventListener('online', recheck);
  window.addEventListener('focus', recheck);
  document.addEventListener('visibilitychange', recheck);
}
function stopLicenseMonitor() { if (monitorTimer !== null) clearTimeout(monitorTimer); monitorTimer = null; monitorOptions = null; }
function scheduleLicenseMonitor(options, offlineUntil) {
  stopLicenseMonitor();
  monitorOptions = options;
  installMonitorEvents();
  const interval = options.monitorIntervalMs;
  const delay = Number.isFinite(offlineUntil) ? Math.min(interval, Math.max(1000, offlineUntil - Date.now())) : interval;
  monitorTimer = setTimeout(() => {
    monitorTimer = null;
    requireLicense(options).catch(e => console.error('Проверка лицензии:', e));
  }, delay);
  monitorTimer?.unref?.(); // Node-тесты не должны удерживаться таймером
}
async function checkToken(token, device, options) {
  const signed = verifyLicense(token, device, options.publicKey);
  if (!signed.ok) return signed;
  if (!options.revocationEnabled) return signed;
  try { return await checkRevocation(token, { publicKey: options.publicKey, ...(options.revocationOptions || {}) }); }
  catch { return { ok: false, reason: 'Не удалось проверить лицензию. Проверьте интернет и локальное хранилище.' }; }
}
export async function requireLicense({ enabled = LICENSE_ENABLED, publicKey = LICENSE_PUBLIC_KEY, revocationEnabled = true, revocationOptions, monitorIntervalMs = MONITOR_MS } = {}) {
  if (!enabled) return;
  if (guardPromise) return guardPromise;
  const options = { enabled, publicKey, revocationEnabled, revocationOptions, monitorIntervalMs: Math.max(10, Number(monitorIntervalMs) || MONITOR_MS) };
  guardPromise = (async () => {
    let device;
    try { device = await currentDevice(); }
    catch (e) { return activationScreen('', e.message, options); }
    let saved = '';
    try { saved = localStorage.getItem(LICENSE_KEY) || ''; } catch { }
    let result = saved ? await checkToken(saved, device, options) : { ok: false, reason: '' };
    // Во время сетевой проверки лицензию могли удалить в настройках.
    try { if (saved && localStorage.getItem(LICENSE_KEY) !== saved) { saved = ''; result = { ok: false, reason: '' }; } } catch { saved = ''; result = { ok: false, reason: '' }; }
    if (!result.ok) result = await activationScreen(device, result.reason, options);
    if (revocationEnabled) scheduleLicenseMonitor(options, result.offlineUntil);
    return result;
  })();
  try { return await guardPromise; } finally { guardPromise = null; }
}
function activationScreen(device, problem, options) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'license-overlay';
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-labelledby', 'license-title');
    const card = document.createElement('div'); card.className = 'license-card';
    const title = document.createElement('h1'); title.id = 'license-title'; title.textContent = 'Активация EmberKeeper';
    const intro = document.createElement('p'); intro.textContent = 'Отправьте код устройства владельцу и вставьте полученный ключ. Для первой проверки и затем не реже раза в 3 дня нужен интернет.';
    const label = document.createElement('label'); label.textContent = 'Код устройства';
    const code = document.createElement('input'); code.className = 'license-code'; code.value = device || 'Недоступен'; code.readOnly = true;
    label.append(code);
    const copyButton = document.createElement('button'); copyButton.className = 'license-copy'; copyButton.textContent = 'Скопировать код';
    copyButton.onclick = async () => { try { await navigator.clipboard.writeText(device); copyButton.textContent = 'Скопировано'; } catch { code.focus(); code.select(); copyButton.textContent = 'Выделен — скопируйте вручную'; } };
    const keyLabel = document.createElement('label'); keyLabel.textContent = 'Ключ активации';
    const key = document.createElement('textarea'); key.rows = 3; key.placeholder = 'Вставьте ключ целиком'; key.autocomplete = 'off'; keyLabel.append(key);
    const message = document.createElement('p'); message.className = 'license-error'; message.setAttribute('aria-live', 'polite'); message.textContent = problem;
    const submit = document.createElement('button'); submit.className = 'license-submit'; submit.textContent = 'Активировать'; submit.disabled = !device;
    const retry = document.createElement('button'); retry.className = 'license-retry'; retry.textContent = 'Проверить снова'; retry.disabled = !device;
    let busy = false;
    const validate = async token => {
      if (busy) return;
      busy = true; submit.disabled = true; retry.disabled = true; message.textContent = 'Проверяем лицензию…';
      try {
        const result = await checkToken(token, device, options);
        if (!result.ok) { message.textContent = result.reason; return; }
        try { localStorage.setItem(LICENSE_KEY, token); if (localStorage.getItem(LICENSE_KEY) !== token) throw new Error(); }
        catch { message.textContent = 'Не удалось сохранить лицензию. Разрешите локальное хранилище.'; return; }
        overlay.remove(); resolve(result);
      } catch { message.textContent = 'Не удалось проверить лицензию. Попробуйте ещё раз.'; }
      finally { busy = false; submit.disabled = !device; retry.disabled = !device; }
    };
    submit.onclick = () => validate(key.value.trim());
    retry.onclick = () => { let saved = ''; try { saved = localStorage.getItem(LICENSE_KEY) || ''; } catch { } return validate(saved || key.value.trim()); };
    card.append(title, intro, label, copyButton, keyLabel, message, submit, retry); overlay.append(card); document.body.append(overlay);
  });
}

/** Только проверенные сведения, без отображения самого ключа. */
export async function licenseInfo({ enabled = LICENSE_ENABLED, publicKey = LICENSE_PUBLIC_KEY } = {}) {
  if (!enabled) return { enabled: false };
  try {
    const device = await currentDevice();
    const token = localStorage.getItem(LICENSE_KEY) || '';
    const result = verifyLicense(token, device, publicKey);
    const revocation = result.ok ? cachedRevocationInfo(token, { publicKey }) : null;
    return { enabled: true, device, hasToken: !!token, ...result, revocation, fingerprint: token ? licenseFingerprint(token) : null };
  } catch (e) { return { enabled: true, ok: false, error: e.message }; }
}

/** Удаляет только сохранённую активацию. Код установки и кампании остаются. */
export function removeLicense() {
  stopLicenseMonitor();
  localStorage.removeItem(LICENSE_KEY);
  if (localStorage.getItem(LICENSE_KEY) !== null) throw new Error('Не удалось удалить лицензию из хранилища.');
}

export function createLicensePanel({ confirmRemove, beforeRemove, enabled = LICENSE_ENABLED, publicKey = LICENSE_PUBLIC_KEY, revocationEnabled = true } = {}) {
  const root = document.createElement('div');
  root.className = 'license-info';
  const content = document.createElement('div');
  content.setAttribute('aria-live', 'polite');
  const actions = document.createElement('div'); actions.className = 'license-info-actions';
  const check = document.createElement('button'); check.type = 'button'; check.className = 'btn'; check.textContent = 'Проверить сейчас'; check.disabled = true;
  const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn danger'; remove.textContent = 'Удалить лицензию'; remove.disabled = true;
  actions.append(check, remove); root.append(content, actions);
  const line = (label, value) => {
    const row = document.createElement('div'); row.className = 'license-info-row';
    const heading = document.createElement('span'); heading.textContent = label;
    const text = document.createElement('strong'); text.textContent = value;
    row.append(heading, text); return row;
  };
  async function update() {
    content.textContent = 'Проверяем лицензию…'; remove.disabled = true; check.disabled = true;
    const info = await licenseInfo({ enabled, publicKey });
    if (!info.enabled) { content.textContent = 'Проверка лицензии отключена в этой сборке.'; return; }
    if (info.error) { content.textContent = 'Не удалось проверить лицензию: ' + info.error; return; }
    const type = { W: 'Компьютер Windows', A: 'Устройство Android', B: 'Установка браузера' }[info.device[4]] || 'Устройство';
    const expires = info.ok && info.expires ? new Date(info.expires * 1000 - 1000).toISOString().slice(0, 10).split('-').reverse().join('.') + ' включительно (UTC)' : info.ok ? 'Бессрочно' : '—';
    const status = info.revocation?.revoked ? 'Отозвана' : info.revocation?.expired ? 'Нужна проверка через интернет' : info.ok ? 'Активна' : (info.hasToken ? 'Недействительна' : 'Не активирована');
    content.replaceChildren(line('Статус', status), line('Привязка', type), line('Код устройства', info.device), line('Срок', expires));
    if (info.fingerprint) content.append(line('Метка ключа', info.fingerprint));
    if (info.revocation) {
      content.append(line('Последняя проверка', new Date(info.revocation.lastCheckedAt).toLocaleString('ru-RU')), line('Список опубликован', new Date(info.revocation.listIssuedAt * 1000).toLocaleString('ru-RU')), line('Офлайн до', new Date(info.revocation.offlineUntil).toLocaleString('ru-RU')));
    }
    const note = document.createElement('p'); note.className = 'license-info-note';
    note.textContent = 'Удаляется только ключ на этом устройстве. Кампании и код устройства сохранятся. Для входа потребуется повторная активация.';
    content.append(note); remove.disabled = !info.hasToken; check.disabled = !info.hasToken || !revocationEnabled;
  }
  check.onclick = async () => {
    if (check.disabled) return;
    check.disabled = true; remove.disabled = true;
    try {
      const result = await requireLicense({ enabled, publicKey, revocationEnabled });
      await update();
      const note = document.createElement('p'); note.className = 'license-info-note';
      note.textContent = result?.status === 'online' ? 'Список отзыва получен из сети.' : 'Нет соединения: используется сохранённый список.';
      content.append(note);
    } catch (e) { await update(); const note = document.createElement('p'); note.textContent = 'Ошибка проверки: ' + e.message; content.append(note); }
  };
  remove.onclick = async () => {
    if (remove.disabled) return;
    const message = 'Удалить сохранённую лицензию? Данные кампаний сохранятся, но для продолжения потребуется повторная активация.';
    try {
      const confirmed = confirmRemove ? await confirmRemove(message) : globalThis.confirm(message);
      if (!confirmed) return;
      remove.disabled = true;
      if (beforeRemove) await beforeRemove();
      removeLicense();
      // Экран появляется сразу, без перезагрузки и риска потерять несохранённые данные.
      await requireLicense({ enabled, publicKey, revocationEnabled });
      await update();
    } catch (e) { await update(); const error = document.createElement('p'); error.className = 'license-error'; error.textContent = 'Не удалось удалить лицензию: ' + e.message; content.append(error); }
  };
  update();
  return root;
}
