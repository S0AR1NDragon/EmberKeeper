// ============================================================
// EmberKeeper · хоумбрю-бестиарий и свои версии монстров
// ============================================================

import { el, icon, clamp, uid, deepClone, download, chooseFile } from '../core/util.js';
import {
  btn, iconBtn, toast, toastWarn, openModal, confirmDialog, field, input, textarea,
  select, emptyState,
} from '../core/ui.js';
import { App, bus, hasMapToken } from '../core/store.js';
import { addMonsterToMap, addMonsterToInit, crNum, xpForCr, MONSTER_COLORS, monsterImage, monsterImageKey, monsterPortraitEditor } from './library.js';

const MT = ['Аберрация', 'Великан', 'Гуманоид', 'Гоблиноид', 'Дракон', 'Животное', 'Зверь',
  'Исчадие', 'Конструкт', 'Нежить', 'Небожитель', 'Растение', 'Слизь', 'Фея', 'Элементаль', 'Монстр'];
const SZ = ['Крошечный', 'Маленький', 'Средний', 'Большой', 'Огромный', 'Громадный'];

export function renderBestiary(view, header) {
  view.classList.add('no-scroll');
  const c = App.c;
  const state = { q: '', type: '', onlyMine: false, selected: header.params?.id || null };

  const listHost = el('div', { class: 'lib-list', tabindex: '0', 'aria-label': 'Список своих существ' });
  const detailHost = el('section', { class: 'lib-detail' });
  const mid = el('div', { class: 'lib-mid' },
    el('div', { class: 'lib-filters homebrew-filters' },
      el('div', { class: 'searchbox' }, icon('search'),
        input('', { 'aria-label': 'Поиск своих существ', placeholder: 'Имя, тип, ОП…', oninput: (e) => { state.q = e.target.value; drawList(); } })),
      el('div', { class: 'row tight', style: { marginTop: '7px' } },
        el('label', { class: 'check' },
          el('input', { type: 'checkbox', onchange: (e) => { state.onlyMine = e.target.checked; drawList(); } }),
          'только мои',
        ),
        el('span', { class: 'spacer' }),
        btn('＋ Свой монстр', { size: 'xs', cls: 'primary', onClick: () => openHomebrewEditor() }),
      ),
    ),
    listHost,
  );

  // левая навигация по типам
  const typeNav = el('nav', { class: 'lib-cats', 'aria-label': 'Типы своих существ' });
  const backButton = el('button', { class: 'lib-back', onclick: () => { page.classList.remove('is-reading'); listHost.focus(); } },
    icon('chevron-left'), 'К списку');
  const layout = el('div', { class: 'lib-layout' }, typeNav, mid,
    el('div', { class: 'lib-reading' }, backButton, detailHost));
  const page = el('div', { class: 'page lib-page homebrew-page' }, layout);
  view.replaceChildren(page);
  if (state.selected) page.classList.add('is-reading');

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Бестиарий'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'свои существа')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Существа из библиотеки', { icon: 'book', size: 'sm', onClick: () => header.navigate('library', { cat: 'bestiary' }) }),
      btn('Импорт JSON', { icon: 'upload', size: 'sm', onClick: importMine }),
      btn('Экспорт моих', { icon: 'download', size: 'sm', onClick: exportMine }),
      btn('＋ Монстр', { icon: 'plus', size: 'sm', cls: 'primary', onClick: () => openHomebrewEditor() }),
    ),
  );

  function all() {
    const mine = (c.homebrew || []).map(m => ({ ...m, _mine: true }));
    if (state.onlyMine) return mine;
    return mine;
  }

  function drawTypeNav() {
    const mine = c.homebrew || [];
    typeNav.replaceChildren(
      el('span', { class: 'homebrew-cats-label' }, 'Мои монстры'),
      el('button', { class: 'lib-cat' + (state.type === '' ? ' on' : ''), onclick: () => { state.type = ''; page.classList.remove('is-reading'); drawTypeNav(); drawList(); } },
        icon('skull'), el('span', { class: 'l' }, 'Все'), el('span', { class: 'n' }, String(mine.length))),
      ...MT.map(t => {
        const n = mine.filter(m => m.mt === t).length;
        return el('button', {
          class: 'lib-cat' + (state.type === t ? ' on' : ''),
          onclick: () => { state.type = t; page.classList.remove('is-reading'); drawTypeNav(); drawList(); },
        }, icon('skull'), el('span', { class: 'l' }, t), el('span', { class: 'n' }, String(n)));
      }),
    );
  }

  function filtered() {
    let list = c.homebrew || [];
    if (state.type) list = list.filter(m => m.mt === state.type);
    if (state.q) {
      const q = state.q.toLowerCase();
      list = list.filter(m => (m.n || '').toLowerCase().includes(q) || (m.mt || '').toLowerCase().includes(q) || String(m.cr) === q);
    }
    return [...list].sort((a, b) => crNum(a.cr) - crNum(b.cr) || (a.n || '').localeCompare(b.n, 'ru'));
  }

  function drawList() {
    const list = filtered();
    if (!list.length) {
      state.selected = null; page.classList.remove('is-reading'); drawDetail();
      listHost.replaceChildren(emptyState({
        icon: 'skull', title: 'Пусто',
        text: 'Создайте своего монстра или измените официального через «Своя версия» в библиотеке.',
        actions: [btn('＋ Создать', { cls: 'primary', onClick: () => openHomebrewEditor() })],
      }));
      return;
    }
    if (!list.some(m => m.id === state.selected)) { state.selected = list[0].id; detailHost.scrollTop = 0; drawDetail(); }
    listHost.replaceChildren(...list.map(m => el('button', {
      class: 'lib-item' + (state.selected === m.id ? ' on' : ''),
      'aria-current': state.selected === m.id ? 'true' : null,
      onclick: () => { state.selected = m.id; detailHost.scrollTop = 0; page.classList.add('is-reading'); drawList(); drawDetail(); },
    },
      el('div', { class: 't' }, m.n || 'Без имени'),
      el('div', { class: 's' }, ['ОП ' + (m.cr || '—'), m.mt, m.size].filter(Boolean).join(' · ')),
      m.from ? el('div', { class: 'e' }, 'версия «' + m.from + '»') : null,
    )));
  }

  function drawDetail() {
    const m = (c.homebrew || []).find(x => x.id === state.selected);
    if (!m) { detailHost.replaceChildren(emptyState({ icon: 'scroll', title: 'Выберите монстра' })); return; }
    const color = MONSTER_COLORS[m.mt] || '#6b4a3a';
    const mod = (v) => Math.floor(((v || 10) - 10) / 2);
    const fmt = (n) => (n >= 0 ? '+' : '') + n;
    detailHost.replaceChildren(el('div', { class: 'detail' },
      el('div', { class: 'monster-head' },
        el('div', { class: 'monster-title-row' },
          el('img', { class: 'monster-emblem monster-emblem-image', src: monsterImage(m), alt: '' }),
          el('div', {},
            el('h2', { class: 'detail-title' }, m.n || 'Без имени'),
            el('div', { class: 'detail-en' }, [m.size, m.mt, m.from ? 'версия «' + m.from + '»' : 'домашний'].filter(Boolean).join(' · ')),
          ),
          el('div', { class: 'monster-cr' },
            el('span', { class: 'k' }, 'ОП'),
            el('span', { class: 'v' }, String(m.cr ?? '—')),
            el('span', { class: 'x' }, `${m.xp || xpForCr(m.cr)} оп`),
          ),
        ),
        monsterPortraitEditor(m),
        el('div', { class: 'monster-stats' },
          el('div', { class: 'mstat' }, el('div', { class: 'k' }, 'КД'), el('div', { class: 'v' }, String(m.ac ?? '—'))),
          el('div', { class: 'mstat' }, el('div', { class: 'k' }, 'Хиты'), el('div', { class: 'v' }, String(m.hp ?? '—'))),
          el('div', { class: 'mstat' }, el('div', { class: 'k' }, 'Инициатива'), el('div', { class: 'v' }, fmt(m.init || 0))),
          el('div', { class: 'mstat' }, el('div', { class: 'k' }, 'Скорость'), el('div', { class: 'v' }, m.speed || '30 фт.')),
        ),
        el('div', { class: 'ability-grid' },
          ...['str', 'dex', 'con', 'int', 'wis', 'cha'].map(k => el('div', { class: 'ability' },
            el('div', { class: 'ab' }, { str: 'СИЛ', dex: 'ЛОВ', con: 'ТЕЛ', int: 'ИНТ', wis: 'МДР', cha: 'ХАР' }[k]),
            el('div', { class: 'score' }, String(m.abilities?.[k] ?? '—')),
            el('div', { class: 'mod' }, m.abilities?.[k] ? fmt(mod(m.abilities[k])) : ''),
          )),
        ),
      ),
      el('div', { class: 'monster-actions', style: { marginTop: '14px' } },
        ...(m.sections || []).map(sec => el('div', {},
          el('div', { class: 'section-title' }, sec.title),
          ...(sec.items || []).map(it => el('div', { class: 'action-row' },
            it.n ? el('b', {}, it.n + '. ') : null, el('span', {}, it.h || ''),
          )),
        )),
        !(m.sections || []).length ? el('div', { class: 'muted' }, 'Нет описания.') : null,
      ),
      el('div', { class: 'detail-actions' },
        btn('На карту', { icon: 'map', cls: 'primary', onClick: () => { addMonsterToMap(m); } }),
        btn('В инициативу', { icon: 'clash', onClick: () => addMonsterToInit(m) }),
        btn('Изменить', { icon: 'edit', onClick: () => openHomebrewEditor(m) }),
        btn('Дублировать', { icon: 'copy', onClick: () => {
          const cp = deepClone(m); cp.id = uid('hb_'); cp.n = m.n + ' (копия)';
          const portrait = c.meta.monsterImages?.[monsterImageKey(m)];
          if (portrait) { c.meta.monsterImages[monsterImageKey(cp)] = portrait; c.saveMeta(); }
          c.homebrew.push(cp); c.saveHomebrew(); state.selected = cp.id; drawList(); drawDetail(); drawTypeNav();
        } }),
        btn('Удалить', { icon: 'trash', cls: 'danger', onClick: async () => {
          if (await confirmDialog({ title: 'Удалить монстра?', text: m.n, danger: true, ok: 'Удалить' })) {
            if (hasMapToken(c, 'mob', m.id)) { toast('Сначала уберите все фишки с карт', { type: 'warn' }); return; }
            if (c.meta.monsterImages) { delete c.meta.monsterImages[monsterImageKey(m)]; c.saveMeta(); }
            c.homebrew = c.homebrew.filter(x => x.id !== m.id);
            c.saveHomebrew(); state.selected = null; drawList(); drawDetail(); drawTypeNav();
          }
        } }),
      ),
    ));
  }

  async function exportMine() {
    if (!(c.homebrew || []).length) return toastWarn('Своих монстров пока нет');
    download(`emberkeeper-bestiary-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify({ app: 'emberkeeper', kind: 'bestiary', version: 1, monsters: c.homebrew }, null, 2), 'application/json');
  }

  async function importMine() {
    const file = await chooseFile('.json,application/json');
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const arr = Array.isArray(data) ? data : data.monsters || [];
      if (!arr.length) throw new Error('в файле нет массива monsters');
      let n = 0;
      for (const m of arr) {
        c.homebrew.push({ ...m, id: m.id || uid('hb_') });
        n++;
      }
      c.saveHomebrew();
      drawTypeNav(); drawList(); drawDetail();
      toast(`Импортировано: ${n}`, { type: 'ok' });
    } catch (e) { toast('Ошибка импорта: ' + e.message, { type: 'err' }); }
  }

  drawTypeNav();
  drawList();
  drawDetail();

  return { destroy() { view.classList.remove('no-scroll'); } };
}

// ============================================================
// редактор монстра
// ============================================================

export function openHomebrewEditor(entry, draft) {
  const c = App.c;
  if (!c) { toastWarn('Сначала откройте кампанию'); return; }
  const existing = entry && entry.id ? entry : null;
  const base = draft ? deepClone(draft) : existing ? deepClone(existing) : {
    n: '', mt: 'Монстр', size: 'Средний', cr: 1, hp: 10, ac: 12, init: 0, speed: '30 футов',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    sections: [{ title: 'Действия', items: [{ n: '', h: '' }] }],
  };
  base.sections = base.sections?.length ? base.sections : [{ title: 'Действия', items: [{ n: '', h: '' }] }];

  const nameI = input(base.n || '', { placeholder: 'Например, Пепельный рыцарь' });
  const typeSel = select(MT.map(t => ({ value: t, label: t })), base.mt || 'Монстр');
  const sizeSel = select(SZ.map(t => ({ value: t, label: t })), base.size || 'Средний');
  const crI = input(String(base.cr ?? 1), { placeholder: '1/4', style: { width: '70px' } });
  const hpI = input(String(base.hp ?? 10), { type: 'number' });
  const acI = input(String(base.ac ?? 12), { type: 'number' });
  const spdI = input(base.speed || '30 футов');
  const resistI = input(base.resist || '', {placeholder:'Например: огонь, холод', 'aria-label':'Сопротивления существа'});
  const initI = input(String(base.init ?? 0), { type: 'number' });
  const abil = {};
  const abilRow = el('div', { class: 'grid cols-6' }, ...['str', 'dex', 'con', 'int', 'wis', 'cha'].map(k => {
    abil[k] = input(String(base.abilities?.[k] ?? 10), { type: 'number', min: 1, max: 30 });
    return el('div', { class: 'field' },
      el('label', {}, { str: 'СИЛ', dex: 'ЛОВ', con: 'ТЕЛ', int: 'ИНТ', wis: 'МДР', cha: 'ХАР' }[k]),
      abil[k]);
  }));

  const sectionsHost = el('div', { class: 'stack-2' });
  const sectionState = deepClone(base.sections || []);

  function drawSections() {
    sectionsHost.replaceChildren(...sectionState.map((sec, si) => el('div', { class: 'sub-card', style: { padding: '10px' } },
      el('div', { class: 'row between', style: { marginBottom: '7px' } },
        el('input', {
          class: 'input', value: sec.title, style: { maxWidth: '240px', fontWeight: '700' },
          onchange: (e) => { sec.title = e.target.value; },
        }),
        el('div', { class: 'row tight' },
          iconBtn('plus', 'Добавить пункт', () => { sec.items = sec.items || []; sec.items.push({ n: '', h: '' }); drawSections(); }, 'ghost'),
          iconBtn('trash', 'Удалить секцию', () => { sectionState.splice(si, 1); drawSections(); }, 'ghost'),
        ),
      ),
      ...(sec.items || []).map((it, ii) => el('div', { class: 'stack-2', style: { marginBottom: '8px', paddingBottom: '8px', borderBottom: '1px dashed var(--line-soft)' } },
        el('div', { class: 'row' },
          input(it.n || '', { placeholder: 'Название (Замах, Дыхание…)', onchange: (e) => { it.n = e.target.value; } }),
          iconBtn('x', 'Удалить', () => { sec.items.splice(ii, 1); drawSections(); }, 'ghost'),
        ),
        textarea(it.h || '', { rows: 2, placeholder: 'Описание и цифры урона', oninput: (e) => { it.h = e.target.value; } }),
      )),
    )));
  }
  drawSections();

  const body = el('div', { class: 'stack-2' },
    el('div', { class: 'grid cols-2' }, field('Имя', nameI), field('Скорость', spdI)),
    el('div', { class: 'grid cols-4' },
      field('Тип', typeSel), field('Размер', sizeSel),
      el('div', { class: 'field' }, el('label', {}, 'ОП'), el('div', { class: 'row tight' }, crI, el('span', { class: 'tiny muted', id: 'xpPreview' }, ''))),
      field('Инициатива', initI),
    ),
    el('div', { class: 'grid cols-2' }, field('КД', acI), field('Хиты', hpI)),
    abilRow,
    field('Сопротивления урону', resistI, {hint:'Перечислите типы урона. Условные сопротивления мастер подтверждает вручную.'}),
    el('div', { class: 'divider' }),
    el('div', { class: 'row between' },
      el('div', { class: 'kicker' }, 'Секции статблока'),
      el('div', { class: 'row tight' },
        btn('＋ Действия', { size: 'xs', onClick: () => { sectionState.push({ title: 'Действия', items: [{ n: '', h: '' }] }); drawSections(); } }),
        btn('＋ Черты', { size: 'xs', onClick: () => { sectionState.push({ title: 'Черты', items: [{ n: '', h: '' }] }); drawSections(); } }),
        btn('＋ Реакции', { size: 'xs', onClick: () => { sectionState.push({ title: 'Реакции', items: [{ n: '', h: '' }] }); drawSections(); } }),
        btn('＋ Легендарные', { size: 'xs', onClick: () => { sectionState.push({ title: 'Легендарные действия', items: [{ n: '', h: '' }] }); drawSections(); } }),
      ),
    ),
    sectionsHost,
  );

  const xpPrev = () => {
    const v = crI.value.trim();
    document.getElementById('xpPreview').textContent = `${xpForCr(v)} оп · бонус мастерства +${2 + Math.floor(Math.max(0, crNum(v)) / 4)}`;
  };
  crI.addEventListener('input', xpPrev);

  const m = openModal({
    title: existing ? 'Изменить монстра' : 'Новый монстр', sub: 'хоумбрю-бестиарий', size: 'lg', body,
    foot: [
      el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
      existing ? el('button', { class: 'btn danger', onclick: async () => {
        if (await confirmDialog({ title: 'Удалить?', text: base.n, danger: true })) {
          if (hasMapToken(c, 'mob', existing.id)) { toast('Сначала уберите все фишки с карт', { type: 'warn' }); return; }
          c.homebrew = c.homebrew.filter(x => x.id !== existing.id);
          c.saveHomebrew(); m.close(); bus.emit('homebrew:changed');
        }
      } }, 'Удалить') : null,
      el('button', { class: 'btn primary', onclick: () => {
        const out = {
          ...existing,
          id: existing?.id || uid('hb_'),
          n: nameI.value.trim() || 'Безымянный',
          mt: typeSel.value, size: sizeSel.value,
          cr: crI.value.trim() || '0',
          xp: xpForCr(crI.value.trim()),
          hp: clamp(parseInt(hpI.value, 10) || 1, 1, 9999),
          ac: clamp(parseInt(acI.value, 10) || 10, 1, 40),
          init: parseInt(initI.value, 10) || 0,
          speed: spdI.value, resist: resistI.value.trim(),
          abilities: Object.fromEntries(Object.entries(abil).map(([k, v]) => [k, clamp(parseInt(v.value, 10) || 10, 1, 30)])),
          sections: sectionState.map(s => ({ title: s.title, items: (s.items || []).filter(it => it.n || it.h) })),
          from: base.from || null,
          edited: new Date().toISOString(),
        };
        if (existing) {
          const i = c.homebrew.findIndex(x => x.id === existing.id);
          if (i >= 0) c.homebrew[i] = out; else c.homebrew.push(out);
        } else {
          c.homebrew = c.homebrew || [];
          c.homebrew.push(out);
        }
        c.saveHomebrew();
        bus.emit('homebrew:changed');
        m.close();
        toast(`«${out.n}» сохранён`, { type: 'ok' });
      } }, existing ? 'Сохранить' : 'Создать'),
    ],
  });
  setTimeout(xpPrev, 0);
  return m;
}
