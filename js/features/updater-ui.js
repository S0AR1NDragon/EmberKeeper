// ============================================================
// EmberKeeper · окно обновления
//  · тихая проверка при старте и показ окна один раз на версию
//  · ручная проверка из меню и «Настройки» → «Обновления»
//  · в окне приложения — установка в один клик, в браузере — ссылка
// ============================================================

import { el, icon } from '../core/util.js';
import { btn, openModal, toastErr, toastOk } from '../core/ui.js';
import * as up from '../core/updater.js';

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

/** Проверка при запуске: тихо, без окон, если нет новее или уже предлагали. */
export async function autoCheck() {
  try {
    const info = await up.checkForUpdate();
    window.__updateInfo = info;
    if (info?.newer && !up.alreadyShown(info.latest)) {
      up.markShown(info.latest);
      await openUpdater({ preloaded: info });
    }
    return info;
  } catch (e) {
    console.warn('проверка обновлений', e);
    return null;
  }
}
