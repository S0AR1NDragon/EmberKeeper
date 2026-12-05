// ============================================================
// EmberKeeper · настройки: темы, шрифты, раскладка, кампании,
// экспорт/импорт, сервисные действия
// ============================================================

import { el, icon, download, chooseFile, todayISO } from '../core/util.js';
import { btn, iconBtn, toast, toastOk, toastErr, toastWarn, openModal, confirmDialog, promptDialog, field, input, select, badge, segmented, emptyState } from '../core/ui.js';
import { App, bus, deleteCampaign, createCampaign, renameCampaign, loadRegistry, flushAll } from '../core/store.js';
import { db, settings as SettingsStore } from '../core/db.js';
import { createLicensePanel } from '../core/license.js';

// настройки — это SettingsStore из db.js
const getSettings = () => SettingsStore.load();
const saveSettings = (patch) => SettingsStore.patch(patch);
export const applySettings = (s) => {
  const root = document.documentElement;
  root.dataset.theme = s.theme || 'ember';
  if (s.accent) root.style.setProperty('--accent', s.accent);
  if (s.radius != null) root.style.setProperty('--radius', s.radius + 'px');
  if (s.bodyFont) root.dataset.body = s.bodyFont;
  if (s.emblemStyle === 'compact') root.dataset.icons = 'compact'; else delete root.dataset.icons;

  // кастомизация оболочки: ширина рейки, свои цвета, подложка
  const railW = Number(s.railWidth) || 248;
  root.style.setProperty('--rail', Math.max(180, Math.min(340, railW)) + 'px');
  if (s.bgColor) root.style.setProperty('--bg', s.bgColor); else root.style.removeProperty('--bg');
  if (s.panelColor) root.style.setProperty('--panel', s.panelColor); else root.style.removeProperty('--panel');
  if (s.bgImage) {
    root.style.setProperty('--bg-art', `url("${String(s.bgImage).replace(/"/g, '')}")`);
    root.dataset.bgArt = '1';
  } else {
    root.style.removeProperty('--bg-art');
    delete root.dataset.bgArt;
  }

  // плотность: cozy | compact — переключает вертикальные отступы
  if (s.density === 'compact') root.dataset.density = 'compact'; else delete root.dataset.density;

  // масштаб интерфейса и отдельно — экрана игроков
  const fs = Number(s.fontScale) || 1;
  if (Math.abs(fs - 1) > 0.01) root.style.setProperty('--ui-scale', String(fs)); else root.style.removeProperty('--ui-scale');
  const ts = Number(s.tableScale) || 1;
  if (Math.abs(ts - 1) > 0.01) root.style.setProperty('--table-scale', String(ts)); else root.style.removeProperty('--table-scale');

  // уважение к «уменьшить движение»: системная настройка или ручной флаг
  const reduce = !!s.honorMotion || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (reduce) root.dataset.reduce = '1'; else delete root.dataset.reduce;

  // CustomEvent берём из window: в тестах и во фреймах это другой realm
  const Ev = window.CustomEvent || CustomEvent;
  window.dispatchEvent(new Ev('emberkeeper:settings', { detail: s }));
};

// версия приложения: берём из package.json, чтобы не расходилась с релизом
export const APP_VERSION = (() => {
  try { return window.__emberVersion || '1.11.16'; } catch { return '1.11.16'; }
})();
// какой движок рисует окно — важно при жалобах на отображение
export function engineName() {
  const ua = navigator.userAgent || '';
  if (/Electron\/([\d.]+)/.test(ua)) return 'Electron ' + ua.match(/Electron\/([\d.]+)/)[1];
  if (/Edg\//.test(ua)) return 'Edge (WebView2)';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'браузер';
}

const THEMES = [
  { id: 'ember', name: 'Тлеющий очаг', desc: 'тёплый тёмный, пепел и латунь', colors: ['#15110e', '#241c16', '#d2542f', '#f0c27b'] },
  { id: 'parchment', name: 'Пергамент', desc: 'светлый, для чтения за столом', colors: ['#f4ecd9', '#efe3cc', '#a66b3c', '#7a4a24'] },
  { id: 'obsidian', name: 'Обсидиан', desc: 'холодный тёмный, бирюза', colors: ['#0c0e11', '#171b21', '#6fb0aa', '#a487c9'] },
];

const FONTS = [
  { id: 'display', label: 'Quicksand (дисплей)' },
  { id: 'body', label: 'Nunito (текст)' },
  { id: 'narr', label: 'Comfortaa (нарратив)' },
  { id: 'round', label: 'Fredoka (округлый)' },
  { id: 'serif', label: 'Playfair Display (сериф)' },
];

export function renderSettings(view, header) {
  let settings = getSettings();
  const c = App.c;

  const page = el('div', { class: 'page' },
    el('div', { class: 'page-head' },
      el('div', { class: 'grow' },
        el('h1', { class: 'page-title' }, 'Настройки'),
        el('p', { class: 'muted', style: { marginTop: '4px', fontSize: '12.5px' } }, 'Внешний вид, кампании, данные. Всё хранится локально в браузере.'),
      ),
      btn('Сохранить и применить', { icon: 'check', cls: 'primary', onClick: () => { saveSettings(settings); applySettings(settings); bus.emit('settings:changed'); toastOk('Настройки применены'); } }),
    ),
    el('div', { class: 'settings-grid' },
      el('div', {},
        el('div', { class: 'kicker', style: { marginBottom: '8px' } }, 'Разделы'),
        el('div', { class: 'stack-2', id: 'setNav' },
          ...[['look', 'Вид и темы'], ['updates', 'Обновления'], ['campaigns', 'Кампании'], ['data', 'Данные и резервные копии'], ['license', 'Лицензия'], ['about', 'О программе']].map(([id, label], i) =>
            el('button', { class: 'btn' + (i === 0 ? ' primary' : ''), style: { justifyContent: 'flex-start' }, 'data-nav': id, onclick: (e) => scrollTo(id, e.currentTarget) }, label)),
        ),
      ),
      el('div', { class: 'stack-3' },
        section('look', 'Вид'),
        el('div', { class: 'panel', style: { padding: '16px' } },
          el('div', { class: 'kicker' }, 'Тема'),
          el('div', { class: 'grid cols-3', style: { marginTop: '8px' } },
            ...THEMES.map(t => {
              const pv = el('div', { class: 'theme-preview' + (settings.theme === t.id ? ' on' : ''), onclick: () => {
                settings.theme = t.id;
                page.querySelectorAll('.theme-preview').forEach(x => x.classList.remove('on'));
                pv.classList.add('on');
                saveSettings(settings); applySettings(settings);
              } },
                el('div', { class: 'chrome' },
                  el('div', { class: 'a', style: { background: t.colors[0] } }),
                  el('div', { class: 'b', style: { background: t.colors[1] } }),
                  el('div', { class: 'c', style: { background: `linear-gradient(160deg, ${t.colors[2]}, ${t.colors[3]})` } }),
                ),
                el('div', { class: 'cap' }, el('span', {}, t.name), settings.theme === t.id ? icon('check') : null),
              );
              return pv;
            }),
          ),
          el('div', { class: 'divider' }),
          el('div', { class: 'grid cols-2' },
            field('Акцентный цвет', el('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
              el('input', { type: 'color', value: settings.accent || '#d2542f', style: { width: '46px', height: '34px', padding: '0', border: '1px solid var(--line)', borderRadius: '8px', background: 'var(--panel-2)', cursor: 'pointer' }, oninput: (e) => { settings.accent = e.target.value; saveSettings(settings); applySettings(settings); } }),
              el('span', { class: 'tiny' }, settings.accent || 'по теме'),
              btn('По теме', { size: 'sm', onClick: () => { delete settings.accent; saveSettings(settings); applySettings(settings); } }),
            )),
            field('Шрифт текста', select(FONTS.map(f => ({ value: f.id, label: f.label })).filter(f => f.value !== 'display'), settings.bodyFont || 'body', { onchange: (e) => { settings.bodyFont = e.target.value; saveSettings(settings); applySettings(settings); } })),
          ),
          el('div', { class: 'grid cols-2' },
            field('Скругление', el('input', { type: 'range', min: 0, max: 20, class: 'input', value: String(settings.radius ?? 12), oninput: (e) => { settings.radius = parseInt(e.target.value, 10); saveSettings(settings); applySettings(settings); } })),
            field('Плотность', segmented([{ id: 'cozy', label: 'Уютно' }, { id: 'compact', label: 'Компактно' }], { value: settings.density || 'cozy', onPick: (v) => { settings.density = v; saveSettings(settings); applySettings(settings); } })),
          ),
          el('div', { class: 'grid cols-2' },
            field('Масштаб интерфейса', (() => {
              const out = el('span', { class: 'tiny' });
              const inp = el('input', { type: 'range', min: 85, max: 130, step: 5, class: 'input', value: String(Math.round((settings.fontScale || 1) * 100)), oninput: (e) => {
                const v = parseInt(e.target.value, 10);
                settings.fontScale = v / 100; saveSettings(settings); applySettings(settings);
                out.textContent = v < 100 ? 'мельче обычного — если плохо видно, верните 100%' : v + '%';
              } });
              return el('div', {}, inp, out);
            })()),
            field('Масштаб экрана игроков', el('input', { type: 'range', min: 80, max: 140, step: 5, class: 'input', value: String(Math.round((settings.tableScale || 1) * 100)), oninput: (e) => { settings.tableScale = parseInt(e.target.value, 10) / 100; saveSettings(settings); applySettings(settings); } })),
          ),
          el('div', { class: 'grid cols-2' },
            field('Ширина меню, px', el('input', { type: 'range', min: 200, max: 320, step: 4, class: 'input', value: String(settings.railWidth || 248), oninput: (e) => { settings.railWidth = parseInt(e.target.value, 10); saveSettings(settings); applySettings(settings); } })),
            field('Свой фон интерфейса', (() => {
              const inp = el('input', { type: 'color', value: settings.bgColor || '#0e0b09', style: { width: '46px', height: '34px', padding: '0', border: '1px solid var(--line)', borderRadius: '8px', background: 'var(--panel-2)', cursor: 'pointer' } });
              const apply = (v) => { settings.bgColor = v; saveSettings(settings); applySettings(settings); };
              inp.addEventListener('input', (e) => { lbl.textContent = e.target.value; apply(e.target.value); });
              const lbl = el('span', { class: 'tiny' }, settings.bgColor || '#0e0b09');
              return el('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
                inp, lbl,
                btn('Сбросить', { size: 'sm', onClick: () => { delete settings.bgColor; saveSettings(settings); applySettings(settings); lbl.textContent = 'по теме'; } }));
            })()),
          ),
          el('div', { class: 'grid cols-2' },
            field('Свои панели', (() => {
              const inp = el('input', { type: 'color', value: settings.panelColor || '#191410', style: { width: '46px', height: '34px', padding: '0', border: '1px solid var(--line)', borderRadius: '8px', background: 'var(--panel-2)', cursor: 'pointer' } });
              const apply = (v) => { settings.panelColor = v; saveSettings(settings); applySettings(settings); };
              inp.addEventListener('input', (e) => { lbl.textContent = e.target.value; apply(e.target.value); });
              const lbl = el('span', { class: 'tiny' }, settings.panelColor || '#191410');
              return el('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
                inp, lbl,
                btn('Сбросить', { size: 'sm', onClick: () => { delete settings.panelColor; saveSettings(settings); applySettings(settings); lbl.textContent = 'по теме'; } }));
            })()),
            field('Движение', segmented([{ id: 'auto', label: 'Как в системе' }, { id: 'reduce', label: 'Меньше анимаций' }], { value: settings.honorMotion ? 'reduce' : 'auto', onPick: (v) => { settings.honorMotion = v === 'reduce'; saveSettings(settings); applySettings(settings); } })),
          ),
          el('div', { class: 'grid cols-2' },
            field('Подложка из галереи карт', (() => {
            // варианты берём из тех же карт, что и в галерее локации
            const MAP_BG = ['forest', 'dungeon', 'cave', 'field', 'house', 'basement'].flatMap((b) => [`assets/battlemaps/${b}-1.jpg`, `assets/battlemaps/${b}-2.jpg`]);
            return select([{ value: '', label: 'Без подложки' }, ...MAP_BG.map((v) => ({ value: v, label: v.split('/').pop().replace('.jpg', '') }))], {
              value: settings.bgImage && String(settings.bgImage).startsWith('assets/') ? settings.bgImage : '',
              onchange: (e) => { settings.bgImage = e.target.value; saveSettings(settings); applySettings(settings); },
            });
          })()),
            field('Подложка — своя картинка', el('input', { type: 'file', accept: 'image/*', class: 'input', style: { padding: '5px' }, onchange: async (e) => {
              const file = e.target.files?.[0]; if (!file) return;
              const { imageToDataURL } = await import('../core/util.js');
              const data = await imageToDataURL(file, 1600, 0.8);
              settings.bgImage = data; saveSettings(settings); applySettings(settings); toastOk('Подложка применена');
            } })),
            field('Убрать подложку', btn('Прозрачный фон', { icon: 'x', onClick: () => { settings.bgImage = ''; settings.bgColor = ''; settings.panelColor = ''; saveSettings(settings); applySettings(settings); toastOk('Цвета и подложка сброшены'); } })),
          ),
          field('Вернуть цвета темы', btn('Сбросить свои цвета', { icon: 'refresh', onClick: () => { delete settings.accent; delete settings.bgColor; delete settings.panelColor; settings.bgImage = ''; saveSettings(settings); applySettings(settings); } })),
          el('div', { class: 'grid cols-3' },
            field('Удаление', segmented([{ id: 'ask', label: 'Спрашивать' }, { id: 'fast', label: 'Сразу' }], { value: settings.confirmDelete === false ? 'fast' : 'ask', onPick: (v) => { settings.confirmDelete = v !== 'fast'; saveSettings(settings); applySettings(settings); } })),
            field('Стиль иконок', segmented([{ id: 'compact', label: 'Строгий' }, { id: 'rich', label: 'Рисованный' }], { value: settings.emblemStyle === 'compact' ? 'compact' : 'rich', onPick: (v) => { settings.emblemStyle = v; saveSettings(settings); applySettings(settings); } })),
          ),
          el('div', { class: 'tiny muted' }, 'У каждого игрока своя тема — она хранится локально.'),
        ),

        section('campaigns', 'Кампании'),
        el('div', { class: 'panel', style: { padding: '16px' } },
          el('div', { class: 'row between', style: { marginBottom: '8px' } },
            el('div', { class: 'kicker' }, 'Список'),
            el('div', { class: 'row tight' },
              btn('＋ Новая', { icon: 'plus', size: 'sm', onClick: createNew }),
              btn('Импорт', { icon: 'upload', size: 'sm', onClick: importCampaign }),
            ),
          ),
          el('div', { class: 'stack-2', id: 'campList' }),
        ),

        section('data', 'Данные'),
        el('div', { class: 'panel', style: { padding: '16px' } },
          el('div', { class: 'kicker' }, 'Резервная копия'),
          el('div', { class: 'tiny muted', style: { margin: '4px 0 10px' } }, 'Экспорт включает карты, героев, НПС, сцены, связи, хоумбрю и всю историю сессий.'),
          el('div', { class: 'row tight' },
            btn('Экспорт кампании', { icon: 'download', size: 'sm', cls: 'primary', onClick: exportCampaign }),
            btn('Импорт файла', { icon: 'upload', size: 'sm', onClick: importCampaign }),
            btn('Экспорт всех кампаний', { icon: 'download', size: 'sm', onClick: exportAll }),
          ),
          el('div', { class: 'divider' }),
          el('div', { class: 'kicker' }, 'Хранилище'),
          el('div', { class: 'tiny muted', id: 'storageInfo' }, 'считаем…'),
          el('div', { class: 'row tight', style: { marginTop: '8px' } },
            btn('Очистить кэш библиотеки', { icon: 'trash', size: 'sm', onClick: clearLibCache }),
            btn('Обновить приложение', { icon: 'refresh', size: 'sm', onClick: refreshApp }),
          ),
          el('div', { class: 'divider' }),
          el('div', { class: 'danger-zone' },
            el('div', { class: 'row between' },
              el('div', {},
                el('div', { style: { fontWeight: '700', fontSize: '13px' } }, 'Удалить эту кампанию'),
                el('div', { class: 'tiny muted' }, 'Действие необратимо, если нет резервной копии.'),
              ),
              btn('Удалить кампанию', { icon: 'trash', size: 'sm', cls: 'danger', onClick: deleteCurrent }),
            ),
          ),
        ),

        section('updates', 'Обновления'),
        el('div', { class: 'panel', style: { padding: '16px' } },
          el('div', { class: 'row', style: { gap: '12px', alignItems: 'center' } },
            icon('refresh', 'i', { width: '22px', height: '22px' }),
            el('div', { class: 'grow' },
              el('div', { style: { fontWeight: 800 } }, `Установлено: ${APP_VERSION}`),
              el('div', { class: 'tiny muted', id: 'updateState' }, 'Проверка обновлений — по кнопке или при запуске'),
            ),
          ),
          el('div', { class: 'divider' }),
          el('div', { class: 'small muted' },
            'Приложение проверит последний релиз на GitHub, скачает установщик и переустановит себя. ' +
            'Кампании, герои и настройки хранятся отдельно и при обновлении не удаляются. ' +
            'В браузере обновление доступно только ссылкой на установщик.'),
          el('div', { class: 'row tight', style: { marginTop: '10px' } },
            btn('Проверить обновление', { icon: 'refresh', size: 'sm', cls: 'primary', onClick: () => window.__openUpdater ? window.__openUpdater(null, { force: true }) : null }),
            btn('Страница релизов', { icon: 'external', size: 'sm', onClick: () => window.open('https://github.com/S0AR1NDragon/EmberKeeper/releases', '_blank') }),
          ),
        ),

        section('license', 'Лицензия'),
        el('div', { class: 'panel', style: { padding: '16px' } },
          createLicensePanel({ beforeRemove: flushAll, confirmRemove: (text) => confirmDialog({ title: 'Удалить лицензию?', text, danger: true, ok: 'Удалить' }) }),
        ),

        section('about', 'О программе'),
        el('div', { class: 'panel', style: { padding: '16px' } },
          el('div', { class: 'row', style: { gap: '14px', alignItems: 'center' } },
            el('img', { src: 'assets/img/logo.svg', style: { width: '54px', height: '54px' }, onerror: (e) => e.target.remove() }),
            el('div', {},
              el('div', { style: { fontFamily: 'var(--font-display)', fontSize: '22px' } }, 'EmberKeeper'),
              el('div', { class: 'tiny muted' }, `Версия ${APP_VERSION} · ${engineName()} · офлайн-инструмент мастера D&D 5e`),
            ),
          ),
          el('div', { class: 'divider' }),
          el('div', { class: 'small muted' },
            'Работает без интернета: библиотека 3 900+ статей упакована локально, данные кампании хранятся в IndexedDB.',
          ),
          el('div', { class: 'row tight', style: { marginTop: '10px' } },
            btn('Что нового', { icon: 'sparkles', size: 'sm', onClick: showChangelog }),
            btn('Горячие клавиши', { icon: 'keyboard', size: 'sm', onClick: showHotkeys }),
            btn('Диагностика', { icon: 'activity', size: 'sm', onClick: runDiagnostics }),
          ),
        ),
      ),
    ),
  );

  view.replaceChildren(page);
  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Настройки'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'вид и данные')),
    el('div', { class: 'spacer' }),
  );

  function section(id, label) {
    const h = el('h2', { id: 'sec-' + id, style: { fontFamily: 'var(--font-display)', fontSize: '22px', marginTop: '10px' } }, label);
    return h;
  }
  function scrollTo(id, navBtn) {
    page.querySelectorAll('#setNav .btn').forEach(b => b.classList.remove('primary'));
    navBtn.classList.add('primary');
    document.getElementById('sec-' + id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  function drawCampaigns() {
    const host = page.querySelector('#campList');
    const reg = App.registry || { list: [] };
    const list = reg.list || [];
    host.replaceChildren(...(list.length ? list.map(entry => {
      const active = entry.id === c?.id;
      return el('div', { class: 'campaign-row' + (active ? ' on' : '') },
        el('div', { class: 'dot', style: { background: entry.color || 'var(--accent)' } }),
        el('div', { class: 'grow', style: { minWidth: 0 } },
          el('div', { style: { fontWeight: '700', fontSize: '13px' } }, entry.name),
          el('div', { class: 'tiny muted' }, `${entry.updated ? new Date(entry.updated).toLocaleDateString('ru') : '—'}${active ? ' · открыта' : ''}`),
        ),
        active ? badge('текущая', 'gold') : btn('Открыть', { size: 'xs', onClick: async () => {
          await App.loadCampaign(entry.id);
          toastOk(`Открыта «${entry.name}»`);
          location.hash = '#/home'; location.reload();
        } }),
        iconBtn('edit', 'Переименовать', async () => {
          const name = await promptDialog({ title: 'Название', value: entry.name });
          if (name) { await renameCampaign(entry.id, name); drawCampaigns(); }
        }, 'ghost'),
        entry.id !== 'demo' ? iconBtn('trash', 'Удалить', async () => {
          if (await confirmDialog({ title: 'Удалить кампанию?', text: entry.name, danger: true, ok: 'Удалить' })) {
            await deleteCampaign(entry.id);
            await loadRegistry();
            if (entry.id === c?.id) location.reload();
            drawCampaigns();
          }
        }, 'ghost') : null,
      );
    }) : [emptyState({ icon: 'folder', title: 'Нет кампаний' })]));
  }

  async function createNew() {
    const name = await promptDialog({ title: 'Название новой кампании', value: 'Новая кампания' });
    if (!name) return;
    const id = await createCampaign(name);
    await App.loadCampaign(id);
    toastOk('Кампания создана');
    setTimeout(() => location.reload(), 300);
  }

  async function exportCampaign() {
    if (!c) return;
    const bundle = await c.exportAll();
    download(`${(c.meta.name || 'campaign').replace(/\s+/g, '-')}-${todayISO()}.ember.json`, JSON.stringify(bundle, null, 2));
    toastOk('Кампания выгружена в файл');
  }

  async function importCampaign() {
    const f = await chooseFile('.json,application/json');
    if (!f) return;
    try {
      const bundle = JSON.parse(await f.text());
      const campaign = new (await import('../core/store.js')).Campaign(crypto.randomUUID?.() || ('c_' + Date.now()));
      await campaign.importAll(bundle);
      await loadRegistry();
      toastOk('Импортировано! Откройте новую кампанию в списке');
      drawCampaigns();
      await App.loadCampaign(campaign.id);
      location.reload();
    } catch (e) { toastErr('Ошибка импорта: ' + e.message); }
  }

  async function exportAll() {
    const reg = App.registry || { list: [] };
    const out = { app: 'emberkeeper', kind: 'archive', version: 1, exported: new Date().toISOString(), campaigns: [] };
    for (const entry of reg.list || []) {
      try {
        const campaign = new (await import('../core/store.js')).Campaign(entry.id);
        await campaign.load();
        out.campaigns.push(await campaign.exportAll());
      } catch {}
    }
    download(`emberkeeper-archive-${todayISO()}.json`, JSON.stringify(out, null, 2));
    toastOk('Архив выгружен');
  }

  async function deleteCurrent() {
    if (!c) return;
    if (c.id === 'demo') { toastWarn('Демо-кампанию удалить нельзя — это ваша песочница'); return; }
    if (!(await confirmDialog({ title: 'Удалить кампанию?', text: 'Все данные этой кампании исчезнут безвозвратно.', danger: true, ok: 'Удалить навсегда' }))) return;
    await deleteCampaign(c.id);
    toast('Кампания удалена');
    setTimeout(() => location.hash = '#/home' || location.reload(), 400);
  }

  async function clearLibCache() {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
      toastOk('Кэш очищен — библиотека загрузится заново');
    } catch { toast('Кэш недоступен', { type: 'warn' }); }
  }

  async function refreshApp() {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.update()));
      toastOk('Проверено обновление; перезагрузите страницу');
    } else location.reload();
  }

  function showHotkeys() {
    const rows = [
      ['Ctrl/⌘ + K', 'Командная палитра'],
      ['G, потом H/M/I/R/L', 'переход: главная / карта / инициатива / герои / библиотека'],
      ['V S D F T P R L N M', 'инструменты карты'],
      ['Пробел + ЛКМ', 'панорама карты'],
      ['Колесо', 'зум карты'],
      ['Delete', 'удалить выбранное на карте'],
      ['Esc', 'закрыть меню / снять выделение'],
      ['?', 'показать эту шпаргалку'],
    ];
    openModal({
      title: 'Горячие клавиши', size: 'sm',
      body: el('table', { class: 'table' },
        el('tbody', {}, ...rows.map(([k, v]) => el('tr', {}, el('td', { style: { width: '40%' } }, el('code', { class: 'rollcode' }, k)), el('td', {}, v)))),
      ),
    });
  }

  function showChangelog() {
    openModal({
      title: 'Что нового', sub: 'EmberKeeper 1.0', size: 'sm',
      body: el('div', { class: 'prose' },
        el('p', { class: 'prose-p' }, el('b', {}, 'Библиотека без интернета: '), 'заклинания, предметы, черты, классы, виды, предыстории и 3 270 статблоков 2014 и 2024 — одним поиском.'),
        el('p', { class: 'prose-p' }, el('b', {}, 'Живой стол: '), 'карта с туманом и светом, инициатива, партия и раздатка на втором экране или по LAN.'),
        el('p', { class: 'prose-p' }, el('b', {}, 'Быстрее мастера: '), 'командная палитра, генераторы с ОП-бюджетом, граф связей, музыка к карточкам НПС.'),
        el('p', { class: 'prose-p' }, el('b', {}, 'Работает офлайн '), 'и устанавливается как приложение (PWA).'),
      ),
    });
  }

  async function runDiagnostics() {
    const info = [];
    info.push(['Приложение', APP_VERSION]);
    info.push(['Движок', engineName()]);
    const st = getSettings();
    info.push(['Экран', `${window.screen?.width || 0}×${window.screen?.height || 0}, масштаб ${Math.round((st.fontScale || 1) * 100)}%`]);
    info.push(['Браузер', navigator.userAgent.slice(0, 80)]);
    info.push(['Онлайн', navigator.onLine ? 'да' : 'нет']);
    info.push(['IndexedDB', 'idb' in window ? 'есть' : 'нет']);
    info.push(['BroadcastChannel', 'BroadcastChannel' in window ? 'есть' : 'нет']);
    info.push(['Service Worker', 'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'активен' : 'зарегистрирован') : 'нет']);
    try {
      const est = await navigator.storage?.estimate?.();
      if (est) info.push(['Занято', `${Math.round(est.usage / 1048576)} МБ из ${Math.round(est.quota / 1048576)} МБ`]);
    } catch {}
    info.push(['Кампания', c?.meta?.name || '—']);
    info.push(['Сущностей', `героев ${c?.heroes.length}, НПС ${c?.npcs.length}, карт ${c?.maps.length}`]);
    openModal({
      title: 'Диагностика', size: 'md',
      body: el('table', { class: 'table' }, el('tbody', {}, ...info.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, String(v)))))),
    });
  }

  // объём хранилища
  navigator.storage?.estimate?.().then(est => {
    const host = page.querySelector('#storageInfo');
    if (host && est) host.textContent = `занято ${Math.round(est.usage / 1048576)} МБ из доступных ${Math.round(est.quota / 1048576)} МБ`;
  }).catch(() => {});

  drawCampaigns();
  return { destroy() {} };
}
