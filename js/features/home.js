// ============================================================
// EmberKeeper · главная: пульт мастера, счётчики, часы, раздатка
// ============================================================

import { el, icon, clamp, uid, fmtDate } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import { btn, iconBtn, badge, openModal, field, input, textarea, confirmDialog, promptDialog } from '../core/ui.js';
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
  const drawClock = () => {
    const cl = m.clock || { name: 'Давление', value: 0, max: 8, visible: false };
    clockHost.replaceChildren(
      el('div', { class: 'row between' },
        el('div', { class: 'kicker' }, cl.name || 'Часы'),
        el('label', { class: 'switch' },
          el('input', { type: 'checkbox', checked: cl.visible || null, onchange: (e) => { m.clock.visible = e.target.checked; c.saveMeta(); } }),
          el('span', { class: 'tiny muted' }, 'на экране')),
      ),
      el('div', { class: 'row tight chart-clock' }, ...Array.from({ length: cl.max || 8 }, (_, i) =>
        el('button', {
          class: 'fpip' + (i < (cl.value || 0) ? ' on' : ''),
          title: `Отметить ${i + 1}`,
          onclick: () => { m.clock.value = (m.clock.value === i + 1) ? i : i + 1; c.saveMeta(); drawClock(); publish(); },
        }),
      )),
      el('div', { class: 'row tight' },
        btn('−1', { size: 'xs', onClick: () => { m.clock.value = clamp((m.clock.value || 0) - 1, 0, m.clock.max); c.saveMeta(); drawClock(); publish(); } }),
        btn('+1', { size: 'xs', cls: 'primary', onClick: () => { m.clock.value = clamp((m.clock.value || 0) + 1, 0, m.clock.max); c.saveMeta(); drawClock(); publish(); } }),
        el('span', { class: 'spacer' }),
        el('span', { class: 'tiny muted' }, `${m.clock.value || 0} из ${m.clock.max}`),
      ),
    );
  };
  drawClock();

  const page = el('div', { class: 'page' },
    el('section', { class: 'hero' },
      el('div', { class: 'hero-brand' },
        el('img', { src: 'assets/img/logo.svg', alt: '', onerror: (e) => { e.target.style.display = 'none'; } }),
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
          el('div', { class: 'ic' }, icon(mod.icon)),
          el('div', {},
            el('div', { class: 't' }, mod.t),
            el('div', { class: 'd' }, mod.d),
          ),
        )),
      ),
    ),

    el('div', { class: 'grid cols-2', style: { marginTop: '18px', alignItems: 'start' } },
      el('section', { class: 'panel', style: { padding: '18px' } },
        el('div', { class: 'row between', style: { marginBottom: '8px' } },
          el('div', { class: 'kicker' }, 'Партия'),
          btn('Открыть', { size: 'xs', cls: 'ghost', onClick: () => header.navigate('heroes') }),
        ),
        c.heroes.length ? el('div', { class: 'stack-2', style: { gap: '4px' } },
          ...c.heroes.map(h => el('div', { class: 'row', style: { padding: '5px 0', borderBottom: '1px solid var(--line-soft)', cursor: 'pointer' }, onclick: () => header.navigate('heroes', { id: h.id }) },
            el('div', { class: 'avatar', style: { width: '28px', height: '28px', backgroundImage: `url("${h.portrait || portraitDataURL(h.name)}")`, backgroundSize: 'cover', border: '1px solid var(--line)' } }),
            el('div', { class: 'grow' }, el('div', { style: { fontWeight: '700', fontSize: '12.5px' } }, h.name), el('div', { class: 'tiny muted' }, [h.klass, h.level ? h.level + ' ур.' : ''].filter(Boolean).join(' · '))),
            el('div', { class: 'hp-bar', style: { width: '64px' } }, el('i', { style: { width: clamp(h.hp / Math.max(1, h.maxHp) * 100, 0, 100) + '%' } })),
            el('span', { class: 'tiny muted', style: { width: '48px', textAlign: 'right' } }, `${h.hp}/${h.maxHp}`),
          )),
        ) : el('div', { class: 'stack-2' }, el('div', { class: 'muted tiny' }, 'Героев нет.'), btn('＋ Добавить', { size: 'sm', onClick: () => header.navigate('heroes') })),
      ),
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

  function publish() {
    m.clock.visible = m.clock.visible ?? true;
    c.saveMeta();
    bus.emit('meta:changed');
  }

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
