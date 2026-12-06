// ============================================================
// EmberKeeper · главная: пульт мастера, счётчики, часы, раздатка
// ============================================================

import { el, icon, artIcon, clamp, uid, fmtDate } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import { allClocks, clockNumbers } from '../core/clocks.js';
import { publishClockUpdate } from './table.js';
import { btn, iconBtn, toastWarn, badge, openModal, field, input, select, textarea, confirmDialog, promptDialog } from '../core/ui.js';
import { App, bus } from '../core/store.js';

const MODULES = [
  { route: 'map', icon: 'map', t: 'Карта', d: 'Туман, свет, стены, токены' },
  { route: 'initiative', icon: 'clash', t: 'Инициатива', d: 'Раунды, состояния, ОП' },
  { route: 'heroes', icon: 'user', t: 'Герои', d: 'Листы, импорт, отдых' },
  { route: 'library', icon: 'book', t: 'Библиотека', d: '2014 и 2024, 3 900+ статей' },
  { route: 'npcs', icon: 'users', t: 'НПС', d: 'Карточки, голос, музыка' },
  { route: 'relations', icon: 'link', t: 'Связи', d: 'Граф интриг' },
  { route: 'scenes', icon: 'screen', t: 'Сцены', d: 'Слайды и раздатка' },
  { route: 'generator', icon: 'sparkles', t: 'Генераторы', d: '15 инструментов' },
  { route: 'dice', icon: 'dice', t: 'Кости', d: 'С преимуществом, история' },
  { route: 'glossary', icon: 'scroll', t: 'Справочник', d: 'Состояния и правила' },
  { route: 'sessions', icon: 'clock', t: 'Сессии', d: 'Журнал и награды' },
  { route: 'settings', icon: 'settings', t: 'Настройки', d: 'Темы, шрифты, экспорт' },
];

export function renderHome(view, header) {
  const c = App.c;
  const m = c.meta;

  const hour = new Date().getHours();
  const hi = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const dm = (m.dm || '').trim();

  // статистика кампании
  const stat = (v, k) => el('div', { class: 'hero-stat' }, el('div', { class: 'v' }, String(v)), el('div', { class: 'k' }, k));

  const countdown = nextSessionCountdown(m.nextSession);
  const clockHost = el('div', { class: 'stack-2' });
  if (!m.clock || typeof m.clock !== 'object') m.clock = { name: 'Давление', value: 0, max: 8, visible: false };
  if (!Array.isArray(m.extraClocks)) m.extraClocks = [];
  const changed = () => { c.saveMeta(); drawClock(); publishClockUpdate(); bus.emit('meta:changed'); };
  // Старые группы, заданные в строках, продолжают отображаться и доступны для выбора.
  const groupNames = () => [...new Set([
    ...(Array.isArray(m.clockGroups) ? m.clockGroups.filter(g => typeof g === 'string' && g.trim()) : []),
    ...allClocks(m).map(cl => typeof cl.group === 'string' ? cl.group : '').filter(g => g.trim()),
  ])];
  async function editGroup(oldName = '') {
    const raw = await promptDialog({ title: oldName ? 'Переименовать группу' : 'Новая группа шкал', label: 'Название группы', value: oldName, placeholder: 'Например, Отношение фракций' });
    if (raw == null) return;
    const name = raw.trim().slice(0, 100);
    if (!name) { toastWarn('Введите название группы'); return; }
    const groups = groupNames();
    if (groups.some(g => g !== oldName && g.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) { toastWarn('Такая группа уже существует'); return; }
    m.clockGroups = oldName ? groups.map(g => g === oldName ? name : g) : [...groups, name];
    if (oldName) allClocks(m).forEach(cl => { if (cl.group === oldName) cl.group = name; });
    changed();
  }
  async function removeGroup(name) {
    const ok = await confirmDialog({ title: 'Удалить группу?', text: `Шкалы из «${name}» не удалятся, а перейдут в раздел «Без группы».`, danger: true, ok: 'Удалить группу' });
    if (!ok) return;
    m.clockGroups = groupNames().filter(g => g !== name);
    allClocks(m).forEach(cl => { if (cl.group === name) cl.group = ''; });
    changed();
  }
  function editClock(clock, isNew = false) {
    const name = input(clock.name || '', { placeholder: 'Например, отношение стражи', maxlength: 100, 'aria-label': 'Название шкалы' });
    const group = select([{ value: '', label: 'Без группы' }, ...groupNames().map(g => ({ value: g, label: g }))], clock.group || '', { 'aria-label': 'Группа шкалы' });
    const count = input(String(clock.max || 8), { type: 'number', min: 1, max: 40, step: 1, 'aria-label': 'Количество точек' });
    const error = el('div', { class: 'tiny', role: 'alert', style: { color: 'var(--rose)' } });
    const modal = openModal({ title: isNew ? 'Новая шкала' : 'Настроить шкалу', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Название', name), field('Группа', group, { hint: 'Группы создаются на пульте кнопкой «Группа».' }), field('Количество точек (от 1 до 40)', count), error),
      foot: [btn('Отмена', { onClick: () => modal.close() }), btn('Сохранить', { cls: 'primary', onClick: () => {
        const n = Number(count.value);
        if (!name.value.trim() || !Number.isInteger(n) || n < 1 || n > 40) { error.textContent = 'Введите название и целое количество точек от 1 до 40.'; return; }
        clock.name = name.value.trim().slice(0, 100); clock.group = group.value.trim().slice(0, 100); clock.max = n;
        clock.value = Math.min(n, Math.max(0, Number(clock.value) || 0));
        if (isNew) m.extraClocks.push(clock);
        modal.close(); changed();
      } })],
    });
  }
  const drawClock = () => {
    const clocks = allClocks(m);
    const groups = groupNames();
    clockHost.replaceChildren(
      el('div', { class: 'row between clock-header' }, el('div', { class: 'kicker' }, 'Шкалы кампании'),
        el('div', { class: 'row tight' },
          btn('Группа', { icon: 'plus', size: 'sm', onClick: () => editGroup() }),
          btn('Шкала', { icon: 'plus', size: 'sm', onClick: () => editClock({ id: uid('clock_'), name: '', group: '', value: 0, max: 8, visible: false }, true) }))),
      ...['', ...groups].map(group => el('div', { class: 'clock-group', 'data-clock-group': group },
        el('div', { class: 'clock-group-header' },
          el('div', { class: 'clock-group-title' }, group || 'Без группы'),
          group ? el('div', { class: 'row tight clock-group-actions' },
            el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Добавить шкалу в группу ' + group, onclick: () => editClock({ id: uid('clock_'), name: '', group, value: 0, max: 8, visible: false }, true) }, icon('plus'), 'Шкала'),
            iconBtn('edit', 'Переименовать группу ' + group, () => editGroup(group), 'ghost'),
            iconBtn('trash', 'Удалить группу ' + group, () => removeGroup(group), 'ghost'),
          ) : null,
        ),
        group && !clocks.some(cl => (cl.group || '') === group) ? el('div', { class: 'tiny muted clock-group-empty' }, 'Пока нет шкал. Добавьте первую в эту группу.') : null,
        ...clocks.filter(cl => (cl.group || '') === group).map(cl => {
          const { max, value } = clockNumbers(cl);
          return el('div', { class: 'clock-row', 'data-clock-id': cl.id || 'primary' },
            el('div', { class: 'clock-row-head' },
              el('strong', { class: 'clock-name' }, cl.name || 'Шкала'),
              el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: cl.visible || null, 'aria-label': `Показывать ${cl.name || 'шкалу'} игрокам`, onchange: e => { cl.visible = e.target.checked; changed(); } }), el('span', { class: 'tiny muted' }, 'на экране')),
              iconBtn('edit', 'Настроить ' + (cl.name || 'шкалу'), () => editClock(cl), 'ghost'),
              cl !== m.clock ? iconBtn('trash', 'Удалить ' + (cl.name || 'шкалу'), async () => { if (await confirmDialog({ title: 'Удалить шкалу?', text: cl.name, danger: true })) { m.extraClocks = m.extraClocks.filter(item => item !== cl); changed(); } }, 'ghost') : null,
            ),
            el('div', { class: 'row tight chart-clock' }, ...Array.from({ length: max }, (_, i) => el('button', {
              class: 'fpip' + (i < value ? ' on' : ''), title: `Отметить ${i + 1}`, 'aria-label': `${cl.name}: ${i + 1} из ${max}`, 'aria-pressed': String(i < value),
              onclick: () => { cl.value = value === i + 1 ? i : i + 1; changed(); },
            }))),
            el('div', { class: 'row tight clock-controls' },
              btn('−1', { size: 'xs', onClick: () => { cl.value = Math.max(0, value - 1); changed(); } }),
              btn('+1', { size: 'xs', cls: 'primary', onClick: () => { cl.value = Math.min(max, value + 1); changed(); } }),
              el('span', { class: 'tiny muted' }, `${value} из ${max}`)),
          );
        }),
      )),
      el('div', { class: 'clock-publish' }, btn('Показать шкалы игрокам', { icon: 'screen', size: 'sm', onClick: () => { m.stageMode = 'clock'; c.saveMeta(); publishClockUpdate(); header.navigate('table', { mode: 'clock' }); } }),
        el('span', { class: 'tiny muted' }, 'Игроки увидят только включённые строки в режиме «Часы».')),
    );
  };
  drawClock();

  const page = el('div', { class: 'page' },
    el('section', { class: 'hero' },
      el('div', { class: 'hero-brand' },
        el('span', { class: 'theme-logo', 'aria-hidden': 'true' }),
        el('div', {},
          el('div', { class: 'kicker' }, `${hi}${dm ? ', ' + dm : ''} · ${fmtDate(Date.now(), false)}`),
          el('h1', { class: 'hero-title' }, 'Кампания ', el('em', {}, m.name || 'без названия')),
          el('p', { class: 'hero-sub' }, m.summary || 'Ваш стол: карта с туманом войны, инициатива в реальном времени, библиотека на 3 900 статей и экран для игроков — всё в одном окне.'),
        ),
      ),
      el('div', { class: 'hero-actions' },
        btn('Продолжить с карты', { icon: 'map', cls: 'primary', onClick: () => header.navigate('map') }),
        btn('Начать бой', { icon: 'clash', onClick: () => header.navigate('initiative') }),
        btn('Экран игроков', { icon: 'screen', onClick: () => header.navigate('table') }),
      ),
      el('div', { class: 'hero-stats' },
        stat(c.heroes.length, 'героев'),
        stat(c.npcs.length, 'НПС'),
        stat(c.maps.length, 'локаций'),
        stat(c.scenes.length, 'сцен'),
        stat((c.homebrew || []).length, 'своих монстров'),
        stat(m.sessionLog?.length || 0, 'сессий'),
      ),
    ),

    el('section', { class: 'party-section', 'aria-labelledby': 'party-title' },
      el('div', { class: 'party-heading' },
        el('div', {},
          el('div', { class: 'kicker' }, 'Ваша кампания'),
          el('h2', { id: 'party-title' }, 'Партия'),
          el('p', { class: 'party-caption' }, c.heroes.some(h => h.inParty !== false) ? 'Герои, с которыми начинается приключение' : 'Здесь появятся герои вашей кампании'),
        ),
        btn('Все герои', { icon: 'users', size: 'sm', onClick: () => header.navigate('heroes') }),
      ),
      c.heroes.some(h => h.inParty !== false) ? el('div', { class: 'party-grid' }, ...c.heroes.filter(h => h.inParty !== false).map(h => {
        const name = h.name || 'Без имени';
        const fallback = portraitDataURL(name, { cls: h.klass || '' });
        const image = el('img', { class: 'party-portrait', src: h.portrait || fallback, alt: '', onerror: e => { if (e.currentTarget.getAttribute('src') !== fallback) e.currentTarget.src = fallback; } });
        const hp = Number(h.hp), maxHp = Number(h.maxHp);
        const hasHp = h.hp != null && h.maxHp != null && Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0;
        return el('button', { type: 'button', class: 'party-member', 'data-party-hero': h.id, 'aria-label': `Открыть героя ${name}`, onclick: () => header.navigate('heroes', { id: h.id }) },
          el('div', { class: 'party-image' }, image,
            h.level ? el('span', { class: 'party-level' }, `${h.level} ур.`) : null),
          el('div', { class: 'party-info' },
            el('strong', { class: 'party-name' }, name),
            el('span', { class: 'party-class' }, [h.race, h.klass].filter(Boolean).join(' · ') || 'Класс не указан'),
            h.player ? el('span', { class: 'party-player' }, h.player) : null,
            hasHp ? el('div', { class: 'party-health' },
              el('div', { class: 'party-health-label' }, el('span', {}, 'Хиты'), el('span', {}, `${hp} / ${maxHp}`)),
              el('div', { class: 'hp-bar' }, el('i', { style: { width: clamp(hp / maxHp * 100, 0, 100) + '%' } })),
            ) : null,
          ),
        );
      })) : el('div', { class: 'party-empty' },
        el('div', { class: 'party-empty-icon' }, icon('users')),
        el('div', {}, el('strong', {}, 'Соберите свою партию'), el('p', { class: 'muted' }, 'Создайте или импортируйте героев и добавьте их портреты в разделе «Герои».')),
        btn('Добавить героев', { icon: 'plus', cls: 'primary', onClick: () => header.navigate('heroes') }),
      ),
    ),

    el('div', { class: 'grid cols-2', style: { marginTop: '14px', alignItems: 'stretch' } },
      el('section', { class: 'panel', style: { padding: '18px' } },
        el('div', { class: 'row between' },
          el('div', { class: 'kicker' }, 'Следующая сессия'),
          iconBtn('edit', 'Изменить', async () => {
            const v = await promptDialog({ title: 'Дата следующей сессии', label: 'Можно вписать как удобно', value: m.nextSession || '' });
            if (v != null) { m.nextSession = v; c.saveMeta(); header.navigate('home'); }
          }, 'ghost'),
        ),
        countdown
          ? el('div', {},
            el('div', { class: 'session-time' }, m.nextSession),
            el('div', { class: 'countdown' },
              ...countdown.map(cd => el('div', { class: 'cell' }, el('b', {}, String(cd.v).padStart(2, '0')), el('span', {}, cd.k))),
            ),
          )
          : el('div', { class: 'stack-2' },
            el('div', { class: 'muted' }, 'Дата не задана — назначьте, и обратный отсчёт появится здесь.'),
            btn('Назначить дату', { icon: 'clock', size: 'sm', onClick: async () => {
              const v = await promptDialog({ title: 'Дата следующей сессии', value: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10) });
              if (v != null) { m.nextSession = v; c.saveMeta(); header.navigate('home'); }
            } }),
          ),
      ),
      el('section', { class: 'panel', style: { padding: '18px' } }, clockHost),
    ),

    el('section', { style: { marginTop: '20px' } },
      el('div', { class: 'row between', style: { marginBottom: '10px' } },
        el('div', { class: 'kicker' }, 'Модули'),
        el('span', { class: 'tiny faint' }, 'Ctrl+K — командная палитра'),
      ),
      el('div', { class: 'module-grid' },
        ...MODULES.map(mod => el('div', {
          class: 'module',
          onclick: () => header.navigate(mod.route),
          title: mod.d,
        },
          el('div', { class: 'ic' }, artIcon(mod.icon)),
          el('div', {},
            el('div', { class: 't' }, mod.t),
            el('div', { class: 'd' }, mod.d),
          ),
        )),
      ),
    ),

    el('div', { style: { marginTop: '18px' } },
      el('section', { class: 'panel', style: { padding: '18px' } },
        el('div', { class: 'row between', style: { marginBottom: '8px' } },
          el('div', { class: 'kicker' }, 'Раздатка (открыто игрокам)'),
          btn('＋', { size: 'xs', cls: 'ghost', onClick: addHandout }),
        ),
        (m.handouts || []).length ? el('div', {},
          ...(m.handouts || []).slice(0, 5).map(ho => el('div', { class: 'handout-row' },
            icon('scroll', 'i'),
            el('div', { class: 'grow' , style: { minWidth: 0 } }, el('div', { style: { fontWeight: '700', fontSize: '12.5px' } }, ho.title), el('div', { class: 'tiny muted', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, (ho.text || '').slice(0, 90))),
            el('label', { class: 'switch' },
              el('input', { type: 'checkbox', checked: ho.shared || null, onchange: (e) => { ho.shared = e.target.checked; c.saveMeta(); if (e.target.checked) header.navigate('table', { mode: 'handout', id: ho.id }); } }),
              el('span', { class: 'tiny' }, 'на экран'),
            ),
            iconBtn('trash', 'Удалить', async () => {
              if (await confirmDialog({ title: 'Удалить раздатку?', text: ho.title, danger: true })) {
                m.handouts = m.handouts.filter(x => x.id !== ho.id); c.saveMeta(); header.navigate('home');
              }
            }, 'ghost'),
          )),
        ) : el('div', { class: 'muted tiny' }, 'Раздатка — письма, карты, заметки. Игроки видят её на экране.'),
      ),
    ),

    el('section', { style: { marginTop: '18px' } },
      el('div', { class: 'row between', style: { marginBottom: '8px' } },
        el('div', { class: 'kicker' }, 'Последние сессии'),
        btn('Журнал', { size: 'xs', cls: 'ghost', onClick: () => header.navigate('sessions') }),
      ),
      (m.sessionLog || []).length
        ? el('div', { class: 'stack-2' },
          ...(m.sessionLog || []).slice(-3).reverse().map(s => el('div', { class: 'row', style: { padding: '7px 0', borderBottom: '1px solid var(--line-soft)' } },
            el('span', { class: 'badge gold' }, '#' + s.no),
            el('div', { class: 'grow' }, el('div', { style: { fontWeight: '700', fontSize: '12.5px' } }, s.title || 'Сессия'), el('div', { class: 'tiny muted' }, fmtDate(s.date, true))),
            s.xp ? badge(`+${s.xp} оп`, 'teal') : null,
          )),
        )
        : el('div', { class: 'muted tiny' }, 'Журнал пуст. Записывайте итоги каждой игры.'),
    ),
  );

  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Пульт'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, m.name || 'Кампания')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Библиотека', { icon: 'book', size: 'sm', onClick: () => header.navigate('library') }),
      btn('Экран игроков', { icon: 'screen', size: 'sm', onClick: () => header.navigate('table') }),
      btn('Начать бой', { icon: 'clash', size: 'sm', cls: 'primary', onClick: () => header.navigate('initiative') }),
    ),
  );

  async function addHandout() {
    const titleI = input('', { placeholder: 'Заголовок письма' });
    const textI = textarea('', { rows: 5, placeholder: 'Текст раздатки' });
    const mm = openModal({
      title: 'Новая раздатка', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Заголовок', titleI), field('Текст', textI)),
      foot: [el('button', { class: 'btn', onclick: () => mm.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => {
          m.handouts = m.handouts || [];
          m.handouts.push({ id: uid('h_'), title: titleI.value || 'Письмо', text: textI.value, image: '', shared: false });
          c.saveMeta(); mm.close(); header.navigate('home');
        } }, 'Создать')],
    });
  }

  return { destroy() {} };
}

function nextSessionCountdown(rawDate) {
  if (!rawDate) return null;
  let dateStr = String(rawDate).trim();
  // поддержка форматов «2026-12-09», «09.12.2026», «9 декабря», «завтра»
  if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(dateStr)) dateStr = dateStr.split('.').reverse().join('-');
  if (/^завтра$/i.test(dateStr)) dateStr = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  if (/^сегодня$/i.test(dateStr)) dateStr = new Date().toISOString().slice(0, 10);
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  const diff = d.getTime() - Date.now();
  if (diff <= 0) return [{ k: 'началась', v: 0 }, { k: '', v: 0 }, { k: '', v: 0 }];
  const days = Math.floor(diff / 864e5);
  const hours = Math.floor((diff % 864e5) / 36e5);
  const mins = Math.floor((diff % 36e5) / 6e4);
  return [{ k: 'дней', v: days }, { k: 'часов', v: hours }, { k: 'минут', v: mins }];
}
