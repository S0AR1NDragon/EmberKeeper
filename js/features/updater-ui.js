// ============================================================
// EmberKeeper · окно обновления
//  · тихая проверка при старте и показ окна один раз на версию
//  · ручная проверка из меню и «Настройки» → «Обновления»
//  · в окне приложения — установка в один клик, в браузере — ссылка
// ============================================================

import { el, icon } from '../core/util.js';
import { btn, openModal, toastErr, toastOk } from '../core/ui.js';
import * as up from '../core/updater.js';
import { settings } from '../core/db.js';

export async function openUpdater({ force = false, preloaded = null } = {}) {
  const ctx = await up.appContext();
  const state = { info: preloaded || window.__updateInfo || null, busy: false };

  const bodyHost = el('div', { class: 'stack-2' });
  const foot = el('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } });
  const m = openModal({
    title: 'Обновление EmberKeeper',
    sub: `Установлено ${up.currentVersion()}${ctx.host ? ' · настольное приложение' : ' · браузер'}`,
    size: 'md',
    body: el('div', { class: 'stack-2' }, bodyHost),
    foot,
  });

  const row = (k, v) => el('div', { class: 'row', style: { justifyContent: 'space-between', gap: '12px' } },
    el('span', { class: 'muted' }, k), el('b', {}, v));

  function draw() {
    const info = state.info;
    bodyHost.replaceChildren();
    foot.replaceChildren();

    if (!info) {
      bodyHost.append(el('div', { class: 'muted' }, 'Проверяю обновления…'));
      foot.append(btn('Закрыть', { size: 'sm', onClick: () => m.close() }));
      return;
    }
    if (info.offline) {
      bodyHost.append(
        el('p', {}, 'Не удалось связаться с GitHub — похоже, нет интернета. Приложение продолжает работать офлайн.'),
        el('p', { class: 'tiny faint' }, 'Причина: ' + (info.error || 'сеть недоступна')),
      );
      foot.append(
        btn('Проверить снова', { icon: 'refresh', size: 'sm', cls: 'primary', onClick: () => runCheck(true) }),
        btn('Скачать вручную', { size: 'sm', onClick: () => window.open(info.pageUrl || 'https://github.com/S0AR1NDragon/EmberKeeper/releases', '_blank') }),
        btn('Закрыть', { size: 'sm', onClick: () => m.close() }),
      );
      return;
    }
    if (!info.newer) {
      bodyHost.append(
        el('p', {}, 'У вас последняя версия. Обновляться не нужно.'),
        row('Установлено', up.currentVersion()),
        row('Последняя', info.latest || '—'),
      );
      foot.append(
        btn('Проверить снова', { icon: 'refresh', size: 'sm', onClick: () => runCheck(true) }),
        btn('Готово', { size: 'sm', cls: 'primary', onClick: () => m.close() }),
      );
      return;
    }

    // есть новая версия
    bodyHost.append(
      el('p', {}, el('b', {}, `Доступна версия ${info.latest}.`), ' Данные кампаний при обновлении сохраняются.'),
      row('Установлено', up.currentVersion()),
      row('Новая версия', info.latest),
      info.assetName ? row('Файл', `${info.assetName} · ${up.humanSize(info.sizeBytes)}`) : null,
      el('div', { class: 'divider' }),
    );
    if (!ctx.canUpdate) {
      bodyHost.append(el('p', { class: 'small muted' },
        'Вы открыли приложение в браузере — установить обновление прямо отсюда нельзя. ' +
        'Скачайте установщик и запустите его поверх старой версии: ярлыки и данные останутся на месте.'));
      foot.append(
        btn('Скачать установщик', { icon: 'download', cls: 'primary', onClick: () => window.open(info.downloadUrl || info.pageUrl, '_blank') }),
        btn('Страница релиза', { size: 'sm', onClick: () => window.open(info.pageUrl, '_blank') }),
        btn('Позже', { size: 'sm', onClick: () => m.close() }),
      );
      return;
    }
    if (state.busy) {
      bodyHost.append(el('p', { class: 'muted' }, 'Передаю команду установки… Приложение закроется, установит новую версию и запустится снова.'));
      return;
    }
    bodyHost.append(el('p', { class: 'small muted' },
      'Нажмите «Обновить сейчас»: приложение скачает установщик (' + up.humanSize(info.sizeBytes) + '), ' +
      'проверит подпись файла и переустановит себя. Окно закроется на минуту — это нормально.'));
    foot.append(
      btn('Обновить сейчас', { icon: 'download', cls: 'primary', onClick: doInstall }),
      btn('Скачать вручную', { size: 'sm', onClick: () => window.open(info.downloadUrl || info.pageUrl, '_blank') }),
      btn('Позже', { size: 'sm', onClick: () => m.close() }),
    );
  }

  async function runCheck(force) {
    state.info = null; draw();
    state.info = await up.checkForUpdate({ force });
    window.__updateInfo = state.info;
    updateStatus(state.info);
    if (!state.info?.newer) document.getElementById('update-notice')?.remove();
    draw();
  }

  async function doInstall() {
    state.busy = true; draw();
    const r = await up.installUpdate(state.info);
    if (!r.ok) {
      state.busy = false; draw();
      toastErr('Не удалось начать обновление: ' + r.error);
      return;
    }
    bodyHost.replaceChildren(el('p', {}, 'Обновление запущено. Приложение сейчас закроется — откройте его снова через минуту.'));
    foot.replaceChildren();
    toastOk('Обновление запущено');
  }

  draw();
  // если окно открыли для ручной проверки — сразу проверяем
  if (!preloaded && !window.__updateInfo) runCheck(force);
  else if (force) runCheck(true);
  return m;
}
export function openUpdaterFor(info, opts = {}) {
  return openUpdater({ preloaded: info, ...opts });
}

let dismissedVersion = '';
let checking = null;
let autoTimer = null;

function updateStatus(info) {
  const mark = document.getElementById('updateState');
  if (mark) mark.textContent = info?.newer ? `Доступна версия ${info.latest}` : info?.offline
    ? 'Не удалось проверить: нет связи с GitHub'
    : info ? `Последняя проверка: ${new Date(info.at).toLocaleTimeString('ru-RU')} — обновлений нет` : 'Автоматическая проверка отключена';
}

function showUpdateNotice(info) {
  document.getElementById('update-notice')?.remove();
  if (!info?.newer || dismissedVersion === info.latest || settings.get('autoUpdateCheck') === false) return;
  const notice = el('div', { class: 'update-notice', id: 'update-notice', role: 'status' },
    el('div', { class: 'update-notice-text' }, el('strong', {}, 'Вышло обновление'), el('span', {}, `Доступна версия ${info.latest}`)),
    btn('Обновить', { cls: 'primary', size: 'sm', onClick: () => openUpdater({ preloaded: info }) }),
    el('button', { type: 'button', class: 'btn sm ghost', 'aria-label': 'Закрыть уведомление об обновлении', onclick: () => { dismissedVersion = info.latest; notice.remove(); } }, '×'));
  document.body.append(notice);
}

/** Автоматическая проверка не открывает модальных окон и не блокирует работу офлайн. */
export async function autoCheck() {
  if (settings.get('autoUpdateCheck') === false) return null;
  if (checking) return checking;
  checking = (async () => {
    try {
      const info = await up.checkForUpdate();
      if (settings.get('autoUpdateCheck') === false) return null;
      window.__updateInfo = info;
      updateStatus(info);
      if (info?.newer) showUpdateNotice(info);
      else if (!info?.offline) document.getElementById('update-notice')?.remove();
      return info;
    } catch (e) { console.warn('проверка обновлений', e); return null; }
  })();
  try { return await checking; } finally { checking = null; }
}

export function startAutoUpdates() {
  if (autoTimer) return;
  window.addEventListener('emberkeeper:settings', e => {
    if (e.detail?.key !== 'autoUpdateCheck') return;
    if (e.detail.value === false) {
      document.getElementById('update-notice')?.remove();
      updateStatus(null);
    } else autoCheck();
  });
  autoTimer = setInterval(() => autoCheck(), 3600e3);
  autoCheck();
}
