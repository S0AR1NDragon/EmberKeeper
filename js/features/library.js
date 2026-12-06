// ============================================================
// EmberKeeper · библиотека dnd.su: поиск, фильтры, статьи, статблоки
// ============================================================

import { el, icon, artIcon, debounce, imageToDataURL, uid } from '../core/util.js';
import { btn, iconBtn, badge, chips, segmented, emptyState, openModal, toast, copy, select, input } from '../core/ui.js';
import { App, bus, flush } from '../core/store.js';
import { quickRoll, parseFormula } from './dice.js';
import { cleanArticleText } from '../core/library-clean.js';

export const CATS = [
  { id: 'spells', label: 'Заклинания', icon: 'sparkles' },
  { id: 'items', label: 'Предметы', icon: 'chest' },
  { id: 'feats', label: 'Черты', icon: 'star' },
  { id: 'classes', label: 'Классы', icon: 'shield' },
  { id: 'races', label: 'Виды', icon: 'user' },
  { id: 'backgrounds', label: 'Предыстории', icon: 'scroll' },
  { id: 'bestiary', label: 'Бестиарий', icon: 'skull' },
];

export const MTYPES = ['Аберрация', 'Великан', 'Гуманоид', 'Гоблиноид', 'Дракон', 'Животное', 'Зверь',
  'Исчадие', 'Конструкт', 'Нежить', 'Небожитель', 'Планарий', 'Растение', 'Слизь', 'Фея', 'Элементаль', 'Монстр'];

export const MONSTER_COLORS = {
  'Нежить': '#5a5f6b', 'Зверь': '#4d5a3c', 'Животное': '#4d5a3c', 'Растение': '#3f6b3f',
  'Гуманоид': '#7c2a2c', 'Гоблиноид': '#7c5a2c', 'Великан': '#8a5a32', 'Аберрация': '#5c3d6e',
  'Исчадие': '#7a2230', 'Элементаль': '#2f5f7a', 'Конструкт': '#6b6b63', 'Слизь': '#4a6b3a',
  'Фея': '#2f6b5f', 'Дракон': '#7a4a1f', 'Небожитель': '#b08b3a', 'Планарий': '#6a5a9a',
  'Монстр': '#6b4a3a',
};

// Изображения-заглушки хранятся в оболочке и доступны без сети.
export const MONSTER_PORTRAITS = {
  'Нежить': 'undead.jpg', 'Аберрация': 'aberration.jpg', 'Дракон': 'dragon.jpg',
  'Зверь': 'beast.jpg', 'Животное': 'beast.jpg', 'Монстр': 'beast.jpg',
  'Великан': 'giant.jpg', 'Гоблиноид': 'giant.jpg', 'Исчадие': 'fiend.jpg',
  'Конструкт': 'construct.jpg', 'Растение': 'plant.jpg', 'Элементаль': 'elemental.jpg',
  'Небожитель': 'celestial.jpg', 'Фея': 'celestial.jpg', 'Планарий': 'celestial.jpg', 'Слизь': 'ooze.svg',
};
export function monsterImageKey(m, edition = '') {
  return m.id ? JSON.stringify(['homebrew', String(m.id)]) : JSON.stringify(['official', String(edition || m.ed || '2014'), String(m.n || '')]);
}
export function monsterDefaultImage(m) {
  if (m.mt === 'Гуманоид') return 'assets/img/ui-art/user.png';
  return 'assets/img/bestiary/' + (MONSTER_PORTRAITS[m.mt] || 'beast.jpg');
}
export function monsterImage(m, edition = '', campaign = App.c) {
  const stored = campaign?.meta?.monsterImages?.[monsterImageKey(m, edition)];
  return typeof stored === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(stored) ? stored : (m.image || monsterDefaultImage(m));
}

// Картинки принадлежат кампании, входят в резервную копию и не меняют справочник.
export function monsterPortraitEditor(m, edition = '') {
  const campaign = App.c;
  const key = monsterImageKey(m, edition);
  const preview = el('img', { class: 'monster-portrait-image', src: monsterImage(m, edition, campaign), alt: `Изображение: ${m.n || 'существо'}` });
  const status = el('div', { class: 'tiny muted', 'aria-live': 'polite' });
  const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'monster-portrait-file', 'aria-label': 'Выбрать изображение существа' });
  const updateStatus = () => { status.textContent = campaign?.meta?.monsterImages?.[key] ? 'Своя картинка · сохранена в кампании' : 'Заглушка по типу · можно заменить'; };
  async function save(value) {
    if (!campaign) return;
    const images = campaign.meta.monsterImages || (campaign.meta.monsterImages = {});
    const old = images[key];
    if (value) images[key] = value; else delete images[key];
    try {
      await campaign.saveMeta();
      await flush(`campaign:${campaign.id}:meta`);
      preview.src = monsterImage(m, edition, campaign);
      updateStatus();
    } catch (error) {
      if (old) images[key] = old; else delete images[key];
      campaign.saveMeta();
      toast('Не удалось сохранить изображение: ' + error.message, { type: 'err' });
    }
  }
  file.addEventListener('change', async () => {
    const selected = file.files?.[0];
    if (!selected) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(selected.type) || selected.size > 8 * 1024 * 1024) {
      toast('Выберите PNG, JPEG, WebP или GIF размером до 8 МБ', { type: 'warn' }); file.value = ''; return;
    }
    status.textContent = 'Обработка изображения…';
    try {
      const data = await imageToDataURL(selected, 384, .8);
      if (!/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(data) || data.length > 500000) throw new Error('картинка слишком большая или не поддерживается');
      await new Promise((resolve, reject) => {
        const img = new Image();
        const timer = setTimeout(() => reject(new Error('не удалось прочитать картинку')), 3000);
        img.onload = () => { clearTimeout(timer); img.naturalWidth && img.naturalHeight ? resolve() : reject(new Error('пустая картинка')); };
        img.onerror = () => { clearTimeout(timer); reject(new Error('повреждённая картинка')); };
        img.src = data;
      });
      await save(data);
    } catch (error) { updateStatus(); toast('Не удалось загрузить изображение: ' + error.message, { type: 'err' }); }
    file.value = '';
  });
  updateStatus();
  return el('div', { class: 'monster-portrait-editor' },
    preview, el('div', { class: 'monster-portrait-controls' },
      el('div', { class: 'row tight' },
        el('button', { class: 'btn sm', type: 'button', onclick: () => file.click() }, icon('image'), 'Заменить картинку'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => save('') }, icon('undo'), 'Вернуть заглушку')),
      status, el('div', { class: 'tiny muted' }, 'Новые фишки на карте получат эту картинку; уже добавленные не меняются.'), file));
}

const library = {
  data: null,
  loading: null,
  async load() {
    if (this.data) return this.data;
    if (this.loading) return this.loading;
    this.loading = fetch('data/library.json', { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error('Не удалось загрузить библиотеку'); return r.json(); })
      .then(d => {
        this.data = d;
        const idx = new Map();
        for (const [ed, cats] of Object.entries(d.editions || {})) {
          for (const [cat, list] of Object.entries(cats)) {
            for (const e of list) idx.set(`${ed}|${cat}|${e.n}`, e);
          }
        }
        this.index = idx;
        this.monsterList = Object.values(d.monsters || {});
        return d;
      })
      .catch(err => { this.loading = null; throw err; });
    return this.loading;
  },
  editions: () => Object.keys(library.data?.editions || { 2014: {}, 2024: {} }),
  list(ed, cat) {
    if (cat === 'bestiary') return library.data?.editions?.[ed]?.bestiary || [];
    return library.data?.editions?.[ed]?.[cat] || [];
  },
  monster(name, ed) {
    return library.data?.monsters?.[`${ed}|${name}`] || library.data?.monsters?.[`2014|${name}`] || library.data?.monsters?.[`2024|${name}`] || null;
  },
  entry(ed, cat, name) {
    return library.index?.get(`${ed}|${cat}|${name}`) || null;
  },
  async counts() {
    const d = await library.load();
    const out = {};
    for (const ed of Object.keys(d.editions)) {
      out[ed] = {};
      for (const [cat, list] of Object.entries(d.editions[ed])) out[ed][cat] = list.length;
    }
    return out;
  },
};

export default library;

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
function matches(hay, q) {
  if (!q) return true;
  return norm(hay).includes(norm(q));
}

// ---------------- страница ----------------

export function renderLibrary(view, header, opts = {}) {
  const { cat: initialCat = 'spells', edition: initialEd = '2014', q: initialQ = '' } = { ...header?.params, ...opts };
  view.classList.add('no-scroll');
  const state = {
    cat: CATS.some(c => c.id === initialCat) ? initialCat : 'spells',
    ed: initialEd,
    q: initialQ,
    filters: {},
    selected: null,
    tab: 'main',
    subclass: '',
  };

  const catNav = el('nav', { class: 'lib-cats', 'aria-label': 'Разделы библиотеки' });
  const filtersHost = el('div', { class: 'lib-filters' });
  const search = el('input', {
    class: 'input lib-search-input', type: 'search', 'aria-label': 'Поиск по библиотеке',
    placeholder: 'Название или текст…', value: state.q,
    oninput: debounce(e => { state.q = e.target.value.trim(); renderList(); }, 160),
  });
  const listHeader = el('div', { class: 'lib-list-header' });
  const backButton = el('button', { class: 'lib-back', onclick: () => { page.classList.remove('is-reading'); listHost.focus(); } },
    icon('chevron-left'), 'К списку');
  const listHost = el('div', { class: 'lib-list', tabindex: '0' });
  const detailHost = el('section', { class: 'lib-detail' });

  const layout = el('div', { class: 'lib-layout' },
    catNav,
    el('div', { class: 'lib-mid' },
      listHeader,
      el('div', { class: 'lib-search' }, el('div', { class: 'searchbox' }, icon('search'), search)),
      filtersHost, listHost),
    el('div', { class: 'lib-reading' }, backButton, detailHost),
  );
  const page = el('div', { class: 'page lib-page' }, layout);
  view.replaceChildren(page);

  const edSeg = segmented([{ id: '2014', label: '2014' }, { id: '2024', label: '2024' }], {
    value: state.ed,
    onPick: (v) => { state.ed = v; state.selected = null; state.tab = 'main'; detailHost.scrollTop = 0; renderList(); renderCatNav(); renderDetail(); },
  });

  header.replaceChildren(
    el('div', { class: 'crumb' },
      el('span', { class: 'k' }, 'Библиотека'),
      icon('chevron-right', 'i', { width: '12px', height: '12px' }),
      el('span', { class: 'v' }, 'Ваш справочник'),
    ),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      edSeg,
    ),
  );

  async function boot() {
    try {
      await library.load();
    } catch (e) {
      listHost.replaceChildren(emptyState({
        icon: 'book', title: 'Библиотека не загрузилась',
        text: 'Файл data/library.json не найден. Запустите «node scripts/build-library.mjs», чтобы собрать её из открытых данных dnd.su.',
        actions: [btn('Повторить', { cls: 'primary', onClick: () => { library.loading = null; boot(); } })],
      }));
      return;
    }
    renderCatNav();
    renderList();
    renderDetail();
  }

  function renderCatNav() {
    const counts = {};
    for (const c of CATS) counts[c.id] = library.list(state.ed, c.id).length;
    catNav.replaceChildren(
      ...CATS.map(c => el('button', {
        class: 'lib-cat' + (state.cat === c.id ? ' on' : ''),
        'aria-current': state.cat === c.id ? 'page' : null,
        onclick: () => { page.classList.remove('is-reading'); state.cat = c.id; state.filters = {}; state.selected = null; state.tab = 'main'; detailHost.scrollTop = 0; renderCatNav(); renderList(); renderDetail(); },
      },
        artIcon(c.icon),
        el('span', { class: 'l' }, c.label),
        el('span', { class: 'n' }, String(counts[c.id])),
      )),
    );
  }

  function currentList() {
    let list = library.list(state.ed, state.cat);
    const f = state.filters;
    if (state.q) {
      const q = norm(state.q);
      list = list.filter(e =>
        norm(e.n).includes(q) || norm(e.e).includes(q) || norm(e.h).includes(q) ||
        norm(e.s).includes(q) || (e.cls || []).some(c => norm(c).includes(q)) ||
        norm(e.typ).includes(q) || norm(e.mt).includes(q)
      );
    }
    if (state.cat === 'spells') {
      if (f.level != null && f.level !== '') list = list.filter(e => String(e.lvl) === String(f.level));
      if (f.school) list = list.filter(e => e.sch === f.school);
      if (f.klass) list = list.filter(e => (e.cls || []).some(c => norm(c) === norm(f.klass)));
    }
    if (state.cat === 'items') {
      if (f.rarity) list = list.filter(e => norm(e.rar) === norm(f.rarity));
      if (f.type) list = list.filter(e => (e.typ || '') === f.type);
    }
    if (state.cat === 'bestiary') {
      if (f.mtype) list = list.filter(e => e.mt === f.mtype);
      if (f.cr) {
        const [a, b] = f.cr.split('-').map(Number);
        list = list.filter(e => { const v = crNum(e.cr); return v >= a && v <= b; });
      }
    }
    return list;
  }

  function renderFilters() {
    filtersHost.replaceChildren();
    const list = library.list(state.ed, state.cat);
    if (!list.length) return;
    const row = el('div', { class: 'chips' });
    const mk = (label, key, options) => {
      const sel = state.filters[key];
      row.append(el('div', { class: 'chipwrap' },
        el('select', {
          class: 'select sm', style: { maxWidth: '170px' },
          onchange: (e) => { state.filters[key] = e.target.value || null; renderList(); },
        },
          el('option', { value: '' }, label + ': все'),
          ...options.map(o => {
            const opt = el('option', { value: o }, o);
            if (String(sel) === String(o)) opt.selected = true;
            return opt;
          }),
        ),
      ));
    };
    if (state.cat === 'spells') {
      const levels = [...new Set(list.map(e => e.lvl).filter(v => v != null))].sort((a, b) => a - b);
      mk('Уровень', 'level', levels);
      const schools = [...new Set(list.map(e => e.sch).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
      mk('Школа', 'school', schools);
      const classes = [...new Set(list.flatMap(e => e.cls || []))].sort((a, b) => a.localeCompare(b, 'ru'));
      mk('Класс', 'klass', classes);
    } else if (state.cat === 'items') {
      const rar = [...new Set(list.map(e => e.rar).filter(Boolean))].sort();
      mk('Редкость', 'rarity', rar);
      const typ = [...new Set(list.map(e => e.typ).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
      mk('Тип', 'type', typ);
    } else if (state.cat === 'bestiary') {
      const types = [...new Set(list.map(e => e.mt).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
      mk('Тип', 'mtype', types);
      mk('ОП', 'cr', ['0-0.25', '0.25-1', '1-3', '3-5', '5-10', '10-17', '17-31'].map(s => s));
    }
    const count = currentList().length;
    const category = CATS.find(c => c.id === state.cat);
    listHeader.replaceChildren(el('div', {},
      el('span', { class: 'lib-list-eyebrow' }, 'РАЗДЕЛ СПРАВОЧНИКА'),
      el('div', { class: 'lib-list-title' }, category?.label || 'Статьи'),
      el('span', { class: 'lib-list-count' }, `${count} записей · ${state.ed}`)));
    filtersHost.replaceChildren(...row.childNodes);
    filtersHost.hidden = !filtersHost.childNodes.length;
  }

  function renderList() {
    renderFilters();
    const list = currentList();
    const CAP = 400;
    const shown = list.slice(0, CAP);
    if (!list.length) {
      state.selected = null; renderDetail();
      listHost.replaceChildren(emptyState({ icon: 'search', title: 'Ничего не найдено', text: 'Измените запрос или сбросьте фильтры.' }));
      return;
    }
    if (!shown.some(e => e.n === state.selected)) { state.selected = shown[0]?.n || null; state.tab = 'main'; detailHost.scrollTop = 0; renderDetail(); }
    listHost.replaceChildren(...[
      ...shown.map(e => el('button', {
        class: 'lib-item' + (state.selected === e.n ? ' on' : ''),
        'aria-current': state.selected === e.n ? 'true' : null,
        onclick: () => { state.selected = e.n; state.tab = 'main'; detailHost.scrollTop = 0; page.classList.add('is-reading'); renderList(); renderDetail(); },
      },
        el('div', { class: 't' }, e.n),
        el('div', { class: 's' },
          state.cat === 'spells' ? [e.lvl === 0 ? 'Заговор' : `${e.lvl} ур.`, e.sch].filter(Boolean).join(' · ') :
            state.cat === 'bestiary' ? ['ОП ' + (e.cr || '—'), e.mt, e.size].filter(Boolean).join(' · ') :
              state.cat === 'items' ? [e.typ, e.rar].filter(Boolean).join(' · ') :
                state.cat === 'classes' ? (e.s || '').split(',')[0] :
                  (e.cls || []).slice(0, 3).join(', ')
        ),
        e.e && state.cat !== 'classes' ? el('div', { class: 'e' }, e.e) : null,
      )),
      list.length > CAP ? el('div', { class: 'tiny faint center', style: { padding: '12px' } }, `Показаны первые ${CAP}. Уточните поиск.`) : null,
    ].filter(Boolean));
    // автовыбор первого
    if (!state.selected && shown[0]) { state.selected = shown[0].n; renderDetail(); }
  }

  function renderDetail() {
    const name = state.selected;
    detailHost.replaceChildren();
    if (!name) { detailHost.append(emptyState({ icon: 'book', title: 'Выберите статью' })); return; }
    const entry = library.entry(state.ed, state.cat, name);
    if (!entry) return;

    if (state.cat === 'bestiary') renderMonsterDetail(entry);
    else renderEntryDetail(entry);
  }

  // ----- обычная статья -----
  function renderEntryDetail(e) {
    const meta = [];
    if (state.cat === 'spells') {
      if (e.lvl != null) meta.push(e.lvl === 0 ? 'Заговор' : `${e.lvl} уровень`);
      if (e.sch) meta.push(e.sch);
    }
    if (state.cat === 'items') { if (e.typ) meta.push(e.typ); if (e.rar) meta.push(e.rar); }
    if (e.at) meta.push(`источник: ${e.at}`);
    const tabs = [{ id: 'main', label: 'Описание' }];
    if (state.cat !== 'classes' && e.subs?.length) tabs.push({ id: 'subs', label: `Разделы (${e.subs.length})` });
    if (state.cat === 'classes') {
      tabs.push({ id: 'features', label: 'Умения' });
      classOptions(e, state.ed).forEach((option, i) => tabs.push({ id: `option-${i}`, label: option.name }));
    }
    if (e.tb?.length && state.cat !== 'classes') tabs.push({ id: 'table', label: 'Таблица' });

    const head = el('div', { class: 'detail-head' },
      el('div', {},
        el('div', { class: 'kicker' }, CATS.find(c => c.id === state.cat)?.label || ''),
        el('h2', { class: 'detail-title' }, e.n),
        e.e ? el('div', { class: 'detail-en' }, e.e) : null,
        meta.length ? el('div', { class: 'chips', style: { marginTop: '8px' } }, ...meta.map(m => badge(m, 'gold'))) : null,
      ),
      iconBtn('copy', 'Скопировать', () => copy(e.n), 'ghost'),
    );

    const tabbar = el('div', { class: 'seg lib-tabs', style: { margin: '14px 0 4px' }, 'aria-label': 'Разделы статьи' },
      ...tabs.map(t => el('button', {
        class: state.tab === t.id ? 'on' : '', onclick: () => { state.tab = t.id; renderDetail(); },
      }, t.label)),
    );

    const bodyHost = el('div', { class: 'detail-body' });
    if (state.tab.startsWith('option-') && state.cat === 'classes') renderClassOption(bodyHost, classOptions(e, state.ed)[Number(state.tab.slice(7))]);
    else if (state.tab === 'subs') renderSubs(bodyHost, e);
    else if (state.tab === 'features') renderClassFeatures(bodyHost, e);
    else if (state.tab === 'table') bodyHost.append(renderTable(e.tb));
    else bodyHost.append(renderEntryMain(e));

    const picker = state.cat === 'classes' ? renderClassPicker(e) : null;
    detailHost.append(el('div', { class: 'detail' + (state.cat === 'classes' ? ' class-detail' : '') }, head, tabbar, picker, bodyHost));
  }

  function selectedClassSection(e) {
    const parts = splitClassSubclasses(e, state.ed);
    return state.subclassKey === `${state.ed}|${e.n}` && state.subclass !== '' ? parts.subclasses[Number(state.subclass)] : null;
  }

  function renderClassPicker(e) {
    const parts = splitClassSubclasses(e, state.ed);
    if (!parts.subclasses.length) return null;
    const options = [{ value: '', label: 'Без подкласса' }, ...parts.subclasses.map((s, i) => ({ value: String(i), label: s.name }))];
    const selected = state.subclassKey === `${state.ed}|${e.n}` ? state.subclass : '';
    const picker = select(options, selected, { 'aria-label': 'Подкласс или раздел', onchange: event => {
      state.subclass = event.target.value; state.subclassKey = `${state.ed}|${e.n}`; renderDetail();
    } });
    return el('div', { class: 'class-sub-picker' }, el('label', {}, 'Подкласс или раздел'), picker);
  }

  function renderClassOption(host, option) {
    if (!option) return;
    const wrap = el('div', { class: 'prose class-option-content' }, el('h3', {}, option.name));
    if (option.text) wrap.append(proseHtml(option.text));
    else if (option.kind === 'table') wrap.append(renderTable([option.columns || ['Бросок', 'Эффект'], ...option.items.map(item => [item.n, item.h])]));
    else for (const item of option.items || []) wrap.append(el('details', { class: 'sub-card' }, el('summary', {}, el('b', {}, item.n)), proseHtml(item.h)));
    host.append(wrap);
  }

  function renderEntryMain(e) {
    const wrap = el('div', { class: 'prose' });
    const classParts = state.cat === 'classes' ? splitClassSubclasses(e, state.ed) : null;
    if (state.cat === 'items') {
      const props = [
        e.typ && ['Тип', e.typ], e.rar && ['Редкость', e.rar], e.e && ['Оригинал', e.e],
      ].filter(Boolean);
      if (props.length) wrap.append(el('div', { class: 'propbox' }, ...props.map(([k, v]) => el('div', { class: 'prop' }, el('b', {}, k), el('span', {}, v)))));
    }
    if (e.p?.length) {
      const lines = (e.p || []);
      if (lines.length) {
        wrap.append(el('div', { class: 'spell-meta' }, ...lines.map(l => {
          const m = l.match(/^([^:]{2,40}):\s*([\s\S]*)$/);
          return m ? el('div', { class: 'sm' }, el('b', {}, m[1]), ': ', inlineFormat(m[2])) : el('div', { class: 'sm' }, inlineFormat(l));
        })));
      }
    }
    if (e.s && (state.cat === 'spells' || state.cat === 'feats')) wrap.append(el('div', { class: 'badge gold', style: { marginBottom: '10px' } }, e.s));
    if (state.cat === 'classes' && e.tb?.length) {
      const progression = renderTable(classProgression(e, selectedClassSection(e)), { classTable: true });
      const scrollTable = delta => progression.scrollBy({ left: delta, behavior: 'smooth' });
      wrap.append(el('div', { class: 'class-table-heading' }, el('h3', {}, 'Развитие класса'),
        el('div', { class: 'class-table-tools' },
          el('span', { class: 'class-table-hint' }, 'Все 20 уровней · таблицу можно прокручивать'),
          el('button', { class: 'class-table-arrow', 'aria-label': 'Прокрутить таблицу влево', onclick: () => scrollTable(-300) }, icon('chevron-left')),
          el('button', { class: 'class-table-arrow', 'aria-label': 'Прокрутить таблицу вправо', onclick: () => scrollTable(300) }, icon('chevron-right')))), progression);
      if (!classParts.subclasses.length) wrap.append(el('div', { class: 'tiny faint' }, 'Подклассы не выделены в имеющихся данных для этого класса и редакции.'));
      if (state.ed === '2014') wrap.append(el('div', { class: 'tiny faint' }, 'Офлайн-данные могут не содержать полного описания умений.'));
    }
    if (e.h) {
      const text = state.cat === 'classes' ? removeFlattenedClassTable(classParts.base) : e.h;
      const formatted = state.cat === 'classes' ? splitClassAttributes(text, state.ed) : { before: text, attributes: [] };
      if (state.cat === 'classes' && !formatted.attributes.length) wrap.append(el('div', { class: 'tiny faint' }, 'Ключевые атрибуты не выделены в имеющихся данных этой редакции.'));
      wrap.append(proseHtml(formatted.before));
      if (formatted.attributes.length) {
        wrap.append(el('h3', { class: 'class-section-heading' }, formatted.title));
        wrap.append(el('div', { class: 'class-attributes' }, ...formatted.attributes.map(field => el('div', { class: 'class-attribute' }, el('b', {}, field.name), el('div', {}, ...field.value.split('\n').map((line, i) => el('div', {}, inlineFormat(line))))))));
        wrap.append(proseHtml(formatted.after));
      }
      const chosen = state.subclassKey === `${state.ed}|${e.n}` && state.subclass !== '' ? classParts?.subclasses[Number(state.subclass)] : null;
      if (chosen) wrap.append(el('section', { class: 'class-subsection' }, el('h3', {}, chosen.name), proseHtml(chosen.text)));
    }
    if (!e.h && !e.p?.length) wrap.append(el('div', { class: 'muted' }, 'Нет описания в источнике.'));
    attachInlineRolls(wrap);
    return wrap;
  }

  function renderSubs(host, e) {
    for (const s of e.subs) {
      const card = el('details', { class: 'sub-card' },
        el('summary', {}, el('b', {}, s.n)),
        proseHtml(s.h || ''),
      );
      attachInlineRolls(card);
      host.append(card);
    }
  }

  function renderClassFeatures(host, e) {
    const parts = splitClassSubclasses(e, state.ed);
    const chosen = selectedClassSection(e);
    const feats = parseClassFeatures({ h: parts.base + (chosen ? '\n' + chosen.text : '') });
    if (!feats.length) { host.append(el('div', { class: 'muted' }, 'Умения не распознаны в тексте источника.')); return; }
    const byLevel = new Map();
    for (const f of feats) {
      if (!byLevel.has(f.level)) byLevel.set(f.level, []);
      byLevel.get(f.level).push(f);
    }
    host.append(el('div', { class: 'row', style: { marginBottom: '10px' } },
      badge(`${feats.length} умений`, 'gold'),
      badge(`до ${Math.max(...feats.map(f => f.level))} уровня`, ''),
    ));
    for (const lvl of [...byLevel.keys()].sort((a, b) => a - b)) {
      host.append(el('div', { class: 'lvl-group' },
        el('div', { class: 'lvl-badge' }, lvl === 0 ? 'Основа' : `${lvl} ур.`),
        el('div', { class: 'lvl-items' },
          ...byLevel.get(lvl).map(f => el('details', { class: 'sub-card' },
            el('summary', {}, el('b', {}, f.name)),
            proseHtml(f.text),
          )),
        ),
      ));
    }
    attachInlineRolls(host);
  }

  function renderMonsterDetail(entry) {
    const m = { ...entry, ...(library.monster(entry.n, state.ed) || {}) };
    const color = MONSTER_COLORS[m.mt] || '#6b4a3a';
    const abil = m.abilities || {};
    const mod = (v) => Math.floor(((v || 10) - 10) / 2);
    const fmt = (n) => (n >= 0 ? '+' : '') + n;
    const cr = crNum(m.cr);
    const prof = 2 + Math.floor(Math.max(0, cr) / 4);

    const head = el('div', { class: 'monster-head' },
      el('div', { class: 'monster-title-row' },
        el('img', { class: 'monster-emblem monster-emblem-image', src: monsterImage(m, state.ed), alt: '' }),
        el('div', {},
          el('h2', { class: 'detail-title' }, m.n || entry.n),
          el('div', { class: 'detail-en' }, [m.size, m.mt, m.e].filter(Boolean).join(' · ') || entry.e || ''),
        ),
        el('div', { class: 'monster-cr' },
          el('span', { class: 'k' }, 'ОП'),
          el('span', { class: 'v' }, m.cr || '—'),
          m.xp ? el('span', { class: 'x' }, `${m.xp} оп`): null,
        ),
      ),
      monsterPortraitEditor(m, state.ed),
      el('div', { class: 'monster-stats' },
        stat('КД', m.ac || '—'),
        stat('Хиты', m.hp || '—'),
        stat('Инициатива', fmt(m.init || 0)),
        stat('Скорость', (m.speed || '—').replace(/\s+/g, ' ').slice(0, 26)),
      ),
      el('div', { class: 'ability-grid' },
        ...['str', 'dex', 'con', 'int', 'wis', 'cha'].map(k => el('div', { class: 'ability' },
          el('div', { class: 'ab' }, { str: 'СИЛ', dex: 'ЛОВ', con: 'ТЕЛ', int: 'ИНТ', wis: 'МДР', cha: 'ХАР' }[k]),
          el('div', { class: 'score' }, String(abil[k] ?? '—')),
          el('div', { class: 'mod' }, abil[k] ? fmt(mod(abil[k])) : ''),
        )),
      ),
      (m.saves || m.skills || m.senses || m.languages || m.immunity || m.resist) ? el('div', { class: 'monster-extra' },
        m.saves ? extra('Спасброски', m.saves) : null,
        m.skills ? extra('Навыки', m.skills) : null,
        m.resist ? extra('Сопротивление', m.resist) : null,
        m.immunity ? extra('Иммунитет', m.immunity) : null,
        m.senses ? extra('Чувства', m.senses) : null,
        m.languages ? extra('Языки', m.languages) : null,
        m.proficiency ? extra('Бонус мастерства', m.proficiency) : null,
      ) : null,
    );

    const actions = el('div', { class: 'monster-actions' });
    for (const sec of m.sections || []) {
      if (!sec.items?.length) continue;
      actions.append(el('div', { class: 'section-title' }, sec.title));
      for (const it of sec.items) {
        if (!it.n && (!it.h || it.h.length < 3)) continue;
        actions.append(el('div', { class: 'action-row' },
          it.n ? el('b', {}, it.n + '. ') : null,
          inlineFormat(it.h || ''),
          it.h && /атак|урон|спасброс/i.test(it.h) ? el('button', {
            class: 'btn sm ghost', title: 'Бросить из текста',
            onclick: () => autoRoll(it.h),
          }, icon('dice')) : null,
        ));
      }
    }

    const foot = el('div', { class: 'detail-actions' },
      btn('Добавить в мой бестиарий', { icon: 'plus', cls: 'primary', onClick: () => { const copy = addMonsterToBestiary(m, state.ed); if (copy) toast(`«${copy.n}» добавлен в бестиарий`, {type:'ok'}); } }),
      btn('В инициативу', { icon: 'clash', onClick: () => addMonsterToInit(m) }),
      btn('Своя версия', { icon: 'edit', onClick: () => openHomebrewFrom(m) }),
    );

    detailHost.append(el('div', { class: 'detail monster-detail' }, head, actions, foot));
  }

  function stat(k, v) {
    return el('div', { class: 'mstat' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, inlineFormat(String(v))));
  }
  function extra(k, v) {
    return el('div', { class: 'xrow' }, el('b', {}, k + ': '), inlineFormat(v));
  }

  boot();

  // ---------------- API страницы ----------------
  return { destroy() { view.classList.remove('no-scroll'); } };
}

// ---------------- утилиты ----------------

export function crNum(cr) {
  if (cr == null) return 0;
  const s = String(cr).trim().replace(',', '.');
  if (s === '1/8') return 0.125;
  if (s === '1/4') return 0.25;
  if (s === '1/2') return 0.5;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

export const XP_BY_CR = { 0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000, 25: 75000 };
export function xpForCr(cr) { return XP_BY_CR[crNum(cr)] || (crNum(cr) > 25 ? 155000 : 0); }

export function iconForType(t) {
  const m = {
    'Нежить': 'skull', 'Зверь': 'heart', 'Животное': 'heart', 'Растение': 'leaf', 'Гуманоид': 'user',
    'Гоблиноид': 'user', 'Великан': 'bolt', 'Аберрация': 'eye', 'Исчадие': 'flame', 'Элементаль': 'flame',
    'Конструкт': 'shield', 'Слизь': 'fog', 'Фея': 'sparkles', 'Дракон': 'flame', 'Небожитель': 'sun',
    'Планарий': 'sparkles', 'Монстр': 'skull',
  };
  return m[t] || 'swords';
}

// текст с абзацами, списками «•» и подстановкой бросков
export function proseHtml(text) {
  const lines = cleanArticleText(text).split('\n');
  const frag = document.createDocumentFragment();
  let list = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) { list = null; continue; }
    if (/^[•\-–]\s?/.test(line)) {
      if (!list) { list = el('ul', { class: 'prose-list' }); frag.append(list); }
      list.append(el('li', {}, inlineFormat(line.replace(/^[•\-–]\s?/, ''))));
      continue;
    }
    list = null;
    if ((/^[А-ЯЁ0-9 ,«»—-]{3,90}$/.test(line) && (i === 0 || !lines[i - 1].trim())) || (/^[А-ЯЁA-Z][^\n]{1,100}$/.test(line) && /^\d{1,2}(?:-й|-го)?\s+уровень,?\s+(?:опциональное\s+)?умение/i.test((lines[i + 1] || '').trim()))) {
      frag.append(el('h4', { class: 'class-feature-heading' }, line));
      continue;
    }
    if (/^Уровень\s+(?:[1-9]|1\d|20):\s*\S/.test(line)) {
      frag.append(el('h4', { class: 'class-feature-heading' }, line));
      continue;
    }
    if (/^Ключевые атрибуты(?:\s|$)/i.test(line)) {
      frag.append(el('h3', { class: 'class-section-heading' }, line));
      continue;
    }
    if (/^(Основная характеристика|Кость хитов|Хиты за уровень|Владение спасбросками|Владение навыками|Владение оружием|Владение инструментами|Тренированность с доспехами|Начальное снаряжение)$/i.test(line)) {
      frag.append(el('h4', { class: 'class-attribute-heading' }, line));
      continue;
    }
    // заголовки вида "Умение. текст"
    const m = line.match(/^([А-ЯЁA-Z][^.!?\n]{2,60})\.\s+([\s\S]+)$/);
    if (m) {
      frag.append(el('p', { class: 'prose-p' }, el('b', {}, m[1] + '. '), inlineFormat(m[2])));
    } else {
      const italic = /^[«"—]/.test(line) && line.length < 140;
      frag.append(el('p', { class: 'prose-p' + (italic ? ' prose-quote' : '') }, inlineFormat(line)));
    }
  }
  return frag;
}

// Выделяем целиком суммы и разности, содержащие хотя бы один бросок.
export function diceExpressions(text) {
  const term = '(?:\\d*[dк]\\d+(?:kh\\d+|kl\\d+)?|\\d+)';
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${term}(?:[ \\t]*[+−-][ \\t]*${term})*(?![\\p{L}\\p{N}_])`, 'giu');
  const out = [];
  for (const match of String(text || '').matchAll(re)) {
    const value = match[0];
    if (!/[dк]\d/i.test(value)) continue;
    // Не создаём кнопку для части выражения с переменными, умножением,
    // делением или другой операцией, которую движок бросков не вычисляет.
    const before = String(text).slice(0, match.index);
    const after = String(text).slice(match.index + value.length);
    if (/[\p{L}\p{N})][ \t]*[+−*/×÷-][ \t]*$/u.test(before) || /^[ \t]*[+−*/×÷-][ \t]*[\p{L}\p{N}(]/u.test(after)) continue;
    const formula = value.replace(/к/gi, 'd').replace(/−/g, '-').replace(/\s/g, '');
    if (parseFormula(formula)) out.push({ index: match.index, text: value, formula });
  }
  return out;
}

export function inlineFormat(text) {
  text = String(text ?? '');
  const span = el('span');
  let last = 0;
  for (const item of diceExpressions(text)) {
    if (item.index > last) span.append(text.slice(last, item.index));
    span.append(el('button', { type: 'button', class: 'rollcode', title: 'Бросить ' + item.text,
      'aria-label': 'Бросить ' + item.text,
      onclick: (event) => { event.stopPropagation(); quickRoll(item.formula); },
    }, item.text));
    last = item.index + item.text.length;
  }
  span.append(text.slice(last));
  return span;
}

function attachInlineRolls(root) {
  // уже собирается через inlineFormat; оставлено для будущего
  return root;
}

// Нормализованный шаблон: base — текст класса, sections — отделённые
// разделы исходника (в том числе подклассы и дополнительные правила).
function isSupplementaryClassSection(name) {
  return /^(?:Углублённая предыстория|Боевые стили|Таинственные воззвания|Инфузии изобретателя)/i.test(name || '');
}

export function splitClassSubclasses(entry, edition) {
  const text = String(entry.h || '');
  const sections = Array.isArray(entry.subs) ? entry.subs : [];
  const subclasses = sections.filter(s => s && typeof s.n === 'string' && typeof s.h === 'string' && s.h.trim() && !isSupplementaryClassSection(s.n))
    .map(s => ({ name: s.n.split(/\s+Источник:/i)[0].slice(0, 120).trim(), text: s.h }));
  let base = text;
  // В старом экспорте 2024 все подразделы дополнительно продублированы в h.
  // Отрезаем только при надёжном совпадении полного первого раздела.
  if (edition === '2024' && subclasses.length) {
    const marker = subclasses[0].text.slice(0, 100);
    const start = marker.length >= 50 ? text.indexOf(marker) : -1;
    if (start >= 0 && text.indexOf(marker, start + 1) < 0) base = text.slice(0, start).trimEnd();
  }
  return { base, subclasses };
}

// Структура атрибутов в обеих редакциях. При неизвестном формате возвращаем
// исходный текст без изменений, чтобы не потерять новые поля при обновлении.
export function splitClassAttributes(text, edition) {
  text = String(text || '');
  const fallback = { before: text, title: '', attributes: [], after: '' };
  if (edition === '2014') {
    const block = /^ХИТЫ\n([\s\S]*?)^ВЛАДЕНИЕ\n([\s\S]*?)^СНАРЯЖЕНИЕ\n([\s\S]*?)(?=^[А-ЯЁA-Z][^\n]{1,100}\n\d{1,2}(?:-й|-го)?[ \t]+уровень,?[ \t]+(?:опциональное[ \t]+)?умение)/m.exec(text);
    if (!block) return fallback;
    const fields = [];
    for (const line of (block[1] + block[2]).trim().split('\n')) {
      if (!line.trim()) continue;
      const field = line.match(/^([^:]{2,50}):\s*(.+)$/);
      if (!field) {
        fields.push({ name: 'Дополнительные сведения', value: line.trim() });
      } else fields.push({ name: field[1].trim(), value: field[2].trim() });
    }
    const equipment = block[3].trim();
    if (!equipment || !fields.some(x => /^Кость хитов$/i.test(x.name)) || !fields.some(x => /^Спасброски$/i.test(x.name)) || !fields.some(x => /^Навыки$/i.test(x.name))) return fallback;
    fields.push({ name: 'Начальное снаряжение', value: equipment });
    return { before: text.slice(0, block.index), title: 'Ключевые атрибуты', attributes: fields, after: text.slice(block.index + block[0].length) };
  }
  if (edition !== '2024') return fallback;
  const match = /^Ключевые атрибуты[^\n]*\n([\s\S]*?)(?=^Уровень\s+1:)/m.exec(text);
  if (!match) return { before: text, title: '', attributes: [], after: '' };
  const heading = /^Ключевые атрибуты[^\n]*/.exec(match[0])[0];
  const labels = /^(Основная характеристика|Кость хитов|Хиты за уровень|Владение спасбросками|Владение навыками|Владение оружием|Владение инструментами|Тренированность с доспехами|Начальное снаряжение)$/gm;
  const fields = [...match[1].matchAll(labels)];
  const attributes = fields.map((field, i) => ({ name: field[1], value: match[1].slice(field.index + field[0].length, fields[i + 1]?.index ?? match[1].length).trim() }));
  if (match[1].slice(0, fields[0]?.index ?? 0).trim() || !attributes.some(x => x.name === 'Основная характеристика') || !attributes.some(x => x.name === 'Начальное снаряжение') || attributes.some(x => !x.value)) {
    return { before: text, title: '', attributes: [], after: '' };
  }
  return { before: text.slice(0, match.index), title: heading, attributes, after: text.slice(match.index + match[0].length) };
}

// Разделы старого экспорта, где варианты уже присутствуют внутри h.
// Границы проверяются целиком; при их отсутствии исходный текст не меняется.
export function classOptions(entry, edition) {
  const options = Array.isArray(entry.options) ? [...entry.options] : [];
  if (edition !== '2014') return options;
  for (const section of entry.subs || []) if (isSupplementaryClassSection(section.n) && section.h?.trim()) {
    options.push({ name: section.n, text: section.h });
  }
  const ranges = {
    'Колдун': ['Воззвания', '\nТаинственные воззвания\nИсточник:', '\nПотусторонние покровители\n'],
    'Чародей': ['Метамагия', '\nАккуратное заклинание\n', '\nУВЕЛИЧЕНИЕ ХАРАКТЕРИСТИК\n4-й уровень'],
    'Изобретатель': ['Инфузии', '\nИнфузии изобретателя\n', '\nСпециализации изобретателя\n'],
  };
  const range = ranges[entry.n];
  if (range && !options.some(o => o.name === range[0])) {
    const text = String(entry.h || '');
    const start = text.indexOf(range[1]);
    const end = start < 0 ? -1 : text.indexOf(range[2], start + range[1].length);
    if (start >= 0 && end > start) {
      let section = text.slice(start, end).trim();
      // Исключительно служебные элементы фильтра сайта, не правила.
      section = section.replace(/\nСортировка:• По уровню\n• По названию\n\nИсточники:• PH\n• XGE\n• TCE\n\nДоговор:• Клинок\n• Гримуар\n• Цепь\n• Талисман\n/g, '\n');
      section = section.replace(/\nСортировка: • По уровню\n• По названию\n/g, '\n');
      options.push({ name: range[0], text: section });
    }
  }
  return options;
}

/** Убирает только полный набор из 20 склеенных строк таблицы, сохраняя остальной текст. */
export function removeFlattenedClassTable(text) {
  const lines = String(text || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!/^1\+2/.test(lines[i])) continue;
    let end = i, level = 1;
    while (end < lines.length && level <= 20 && new RegExp('^' + level + '\\+[2-6]').test(lines[end])) { end++; level++; }
    if (level !== 21) continue;
    let header = i - 1;
    while (header >= 0 && i - header <= 5 && !/^УровеньБонус/.test(lines[header])) header--;
    if (header < 0 || i - header > 5) header = i;
    lines.splice(header, end - header);
    break;
  }
  return lines.join('\n');
}

/** Нормализует многострочную шапку и добавляет только явно указанные умения 2024. */
export function classProgression(entry, selected = null) {
  const tb = entry.tb || [];
  const rowIndex = tb.findIndex(row => Array.isArray(row) && String(row[0]) === '1');
  if (rowIndex < 1) return tb;
  const rows = tb.slice(rowIndex).map(row => [...row]);
  const width = rows[0].length;
  const labels = tb.slice(0, rowIndex).flat().filter(x => String(x).trim());
  let header = labels;
  if (labels.length === width + 1) {
    const label = labels.findIndex(x => /ячейки заклинаний на уровень/i.test(x));
    if (label >= 0) header = [...labels.slice(0, label), ...labels.slice(label + 1).map(x => `Ячейки: ${x}`)];
  }
  header = Array.from({ length: width }, (_, i) => header[i] || `Столбец ${i + 1}`);
  const featureCol = header.findIndex(x => /классовые умения/i.test(x));
  if (featureCol >= 0) {
    const features = new Map();
    let last = 0;
    for (const m of String(entry.h || '').matchAll(/^Уровень (\d+):\s*(.+)$/gm)) {
      const level = Number(m[1]);
      if (level < last || level < 1 || level > 20) break;
      last = level;
      if (!features.has(level)) features.set(level, []);
      features.get(level).push(m[2].trim());
    }
    for (const row of rows) {
      const names = features.get(Number(row[0]));
      if (!row[featureCol] && names?.length) row[featureCol] = names.join(', ');
    }
  }
  const col = header.findIndex(x => /умения/i.test(x));
  if (selected && col >= 0) {
    const byLevel = new Map();
    for (const feature of parseClassFeatures({ h: selected.text })) {
      if (!byLevel.has(feature.level)) byLevel.set(feature.level, []);
      byLevel.get(feature.level).push(feature.name);
    }
    for (const row of rows) {
      const names = byLevel.get(Number(row[0]));
      if (!names?.length) continue;
      const existing = String(row[col] || '');
      row[col] = /Умение подкласса/i.test(existing)
        ? existing.replace(/Умение подкласса/gi, names.join(', '))
        : [existing.replace(/^[-—]$/, ''), ...names].filter(Boolean).join(', ');
    }
  }
  return [header, ...rows];
}

export function renderTable(tb, { classTable = false } = {}) {
  if (!tb?.length) return el('div');
  const wrap = el('div', { class: 'table-wrap' + (classTable ? ' class-table-wrap' : ''), tabindex: '0', 'aria-label': classTable ? 'Таблица развития класса, прокручивается горизонтально' : 'Таблица' });
  const table = el('table', { class: 'table' + (classTable ? ' class-table' : '') });
  const [head, ...rows] = tb;
  const featureIndex = classTable ? head.findIndex(h => /умения/i.test(h)) : -1;
  if (head) table.append(el('thead', {}, el('tr', {}, ...head.map((h, i) => el('th', { class: i === featureIndex ? 'class-table-features' : '' }, h)))));
  table.append(el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map((c, i) => el('td', { class: i === featureIndex ? 'class-table-features' : '' }, inlineFormat(c || (classTable ? '—' : ''))))))));
  wrap.append(table);
  return wrap;
}

// ---------------- умения классов ----------------

export function parseClassFeatures(entry) {
  const text = String(entry.h || '');
  const headings = [];
  for (const m of text.matchAll(/^[ \t]*Уровень[ \t]+(\d{1,2}):[ \t]*(.+)$/gm)) headings.push({ index: m.index, end: m.index + m[0].length, level: Number(m[1]), name: m[2].trim() });
  for (const m of text.matchAll(/^([А-ЯЁA-Z][^\n]{1,100})\n(\d{1,2})(?:-й|-го)?[ \t]+уровень,?[ \t]+(?:опциональное[ \t]+)?умение[^\n]*/gm)) headings.push({ index: m.index, end: m.index + m[0].length, level: Number(m[2]), name: m[1].trim() });
  headings.sort((a, b) => a.index - b.index);
  return headings.map((m, i) => ({ level: m.level, name: m.name,
    text: text.slice(m.end, headings[i + 1]?.index ?? text.length).trim(),
  })).filter(f => f.level >= 1 && f.level <= 20 && f.text);
}

export function classFeaturesByLevel(feats) {
  const map = new Map();
  for (const f of feats) {
    if (!map.has(f.level)) map.set(f.level, []);
    map.get(f.level).push(f);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

// ---------------- действия из статьи ----------------

export function addMonsterToBestiary(m, edition = '') {
  const c = App.c;
  if (!c) return null;
  const source = `${edition}|${m.n}`;
  let copy = (c.homebrew || []).find(x => x.librarySource === source);
  if (copy) return copy;
  copy = { ...structuredClone(m), id: uid('hb_'), librarySource: source, from: m.n };
  c.homebrew ||= []; c.homebrew.push(copy);
  const image = monsterImage(m, edition, c);
  c.meta.monsterImages ||= {}; c.meta.monsterImages[monsterImageKey(copy)] = image;
  c.saveMeta(); c.saveHomebrew(); bus.emit('homebrew:changed');
  return copy;
}

export function addMonsterToMap(m, edition = '') {
  const c = App.c;
  if (!c) return;
  const record = (c.homebrew || []).find(x => x.id === m.id) || addMonsterToBestiary(m, edition);
  if (!record) return;
  m = record;
  const map = c.activeMap;
  if (!map) return;
  const { newToken } = window.__emberModel;
  const t = newToken({
    name: m.n, type: 'mob', refId: m.id, image: monsterImage(m, edition, c),
    hp: m.hp || 10, maxHp: m.hp || 10, ac: m.ac || 10, init: m.init || 0,
    cells: m.size === 'Большой' ? 2 : m.size === 'Огромный' ? 3 : m.size === 'Громадный' ? 4 : 1,
    color: MONSTER_COLORS[m.mt] || '#7c2a2c',
    notes: [`ОП ${m.cr || '—'}`, m.mt, m.size].filter(Boolean).join(' · '),
  });
  // ставим в свободное место
  const occupied = new Set(map.tokens.map(x => `${Math.round(x.x)},${Math.round(x.y)}`));
  let x = 2, y = 2;
  outer: for (let r = 0; r < map.rows; r++) for (let cc = 0; cc < map.cols; cc++) {
    if (!occupied.has(`${cc},${r}`)) { x = cc; y = r; break outer; }
  }
  t.x = x; t.y = y;
  map.tokens.push(t);
  c.saveMaps();
  bus.emit('map:changed');
  toast(`«${m.n}» добавлен на «${map.name}»`, { type: 'ok' });
}

export function addMonsterToInit(m) {
  const c = App.c;
  const { uid } = window.__emberModel;
  c.initiative.push({
    id: uid('cb_'), name: m.n, init: 0, bonus: m.init || 0,
    hp: m.hp || 10, maxHp: m.hp || 10, ac: m.ac || 10, isPc: false,
    color: MONSTER_COLORS[m.mt] || '#7c2a2c', conditions: [], notes: `ОП ${m.cr || '—'}`,
    refId: m.n, xp: m.xp || 0,
  });
  c.saveInitiative();
  bus.emit('init:changed');
  toast(`«${m.n}» в инициативе`, { type: 'ok' });
}

export function openHomebrewFrom(m) {
  import('./homebrew.js').then(mod => mod.openHomebrewEditor(null, {
    n: m.n, cr: m.cr, mt: m.mt, hp: m.hp, ac: m.ac, init: m.init, size: m.size, xp: m.xp,
    speed: m.speed, abilities: m.abilities, sections: m.sections,
  }));
}

// ---------------- модалка «просмотр статьи» для других разделов ----------------

export async function openLibraryEntry(ed, cat, name) {
  await library.load();
  const entry = cat === 'bestiary' ? library.monster(name, ed) : library.entry(ed, cat, name);
  if (!entry) { toast('Статья не найдена', { type: 'warn' }); return; }
  const wrap = el('div', { class: 'modal-lib' });
  const fakeHost = el('div', { class: 'detail' });
  if (cat === 'bestiary') {
    const m = entry;
    fakeHost.append(el('h2', { class: 'detail-title' }, m.n),
      monsterPortraitEditor(m, ed),
      el('div', { class: 'chips' }, badge('ОП ' + (m.cr || '—'), 'gold'), badge(m.mt || ''), badge(m.size || '')),
      el('div', { class: 'monster-stats', style: { marginTop: '12px' } },
        statBox('КД', m.ac), statBox('Хиты', m.hp), statBox('Инициатива', m.init)),
    );
    for (const sec of m.sections || []) {
      fakeHost.append(el('div', { class: 'section-title' }, sec.title));
      for (const it of sec.items) {
        if (!it.h) continue;
        fakeHost.append(el('div', { class: 'action-row' }, it.n ? el('b', {}, it.n + '. ') : null, el('span', {}, it.h)));
      }
    }
    fakeHost.querySelectorAll('.rollcode').forEach(c => c.remove());
  } else {
    fakeHost.append(el('h2', { class: 'detail-title' }, entry.n), el('div', { class: 'detail-en' }, entry.e || ''));
    fakeHost.append(proseHtml([entry.s, entry.h, ...(entry.p || [])].filter(Boolean).join('\n')));
  }
  wrap.append(fakeHost);
  openModal({ title: 'Библиотека', sub: `${ed} · ${CATS.find(c => c.id === cat)?.label || cat}`, size: 'lg', body: wrap });
}

function statBox(k, v) {
  return el('div', { class: 'mstat' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, String(v ?? '—')));
}

function autoRoll(text) {
  // «+4 к попаданию» / «5 (1к6 + 2)»
  const hit = text.match(/([+-]\d+)\s*(?:к попаданию|к броску атаки|атаки)/i);
  const dmg = text.match(/(\d+[кd]\d+(?:\s*[+-]\s*\d+)?)/i);
  if (hit && dmg) {
    const h = rollFormulaSafe(`d20${hit[1]}`);
    const d = rollFormulaSafe(dmg[1].replace(/к/g, 'd').replace(/\s/g, ''));
    if (h && d) {
      toast(`Атака: d20${hit[1]} → ${h.total} · Урон: ${d.formula} → ${d.total}`, { type: 'ok', ms: 3800 });
      return;
    }
  }
  if (dmg) quickRoll(dmg[1].replace(/к/g, 'd').replace(/\s/g, ''));
  else if (hit) quickRoll(`d20${hit[1]}`);
}

function rollFormulaSafe(f) {
  try {
    // ленивый импорт, чтобы не тянуть зависимость в чистые утилиты
    const m = f.match(/^(\d*)d(\d+)([+-]\d+)?$/i);
    if (!m) return null;
    const n = parseInt(m[1] || '1', 10), sides = parseInt(m[2], 10);
    const bonus = m[3] ? parseInt(m[3], 10) : 0;
    let total = bonus, rolls = [];
    for (let i = 0; i < n; i++) { const v = 1 + Math.floor(Math.random() * sides); rolls.push(v); total += v; }
    return { formula: f, total, rolls };
  } catch { return null; }
}
