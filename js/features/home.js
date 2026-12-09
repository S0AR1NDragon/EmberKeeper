// ============================================================
// EmberKeeper · главная: пульт мастера, счётчики, часы, раздатка
// ============================================================

import { el, icon, artIcon, clamp, uid, fmtDate, chooseFile, imageToDataURL, isGifSource } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import { openSceneCutout } from './scene-cutout.js';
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

const homeCleanup = new WeakMap();

export function renderHome(view, header) {
  homeCleanup.get(view)?.();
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

  const partyHeroes = c.heroes.filter(h => h.inParty !== false);
  const demoArt = {'assets/img/demo/serena.jpg':'assets/img/demo/serena-cutout.png','assets/img/demo/tarn.jpg':'assets/img/demo/tarn-cutout.png','assets/img/demo/lyra.jpg':'assets/img/demo/lyra-cutout.png','assets/img/demo/ollie.jpg':'assets/img/demo/ollie-cutout.png'};
  const artFor = h => h.homeArt || demoArt[h.portrait] || '';
  let previousStageScene = null;
  try { previousStageScene = JSON.parse(localStorage.getItem('emberkeeper.stage') || '{}')?.payload?.sceneId || null; } catch {}
  const scene = (c.scenes || []).find(s => s.id === (m.lastSceneId || previousStageScene)) || null;
  const artPosition = h => ({ x: clamp(Number(h.homeArtX) || 0, -100, 100), y: clamp(Number(h.homeArtY) || 0, -100, 100) });
  const artLayer = (h, i) => Number.isFinite(h.homeArtLayer) ? h.homeArtLayer : i + 1;
  const outOfHp = h => h.hp != null && String(h.hp).trim() !== '' && Number.isFinite(Number(h.hp)) && Number(h.hp) <= 0;
  const artStage = el('div', {class:'home-party-art', 'aria-label':'Арт партии', style:scene?.backgroundColor ? {backgroundColor:scene.backgroundColor} : null},
    scene?.image ? el('img',{class:'home-party-backdrop',src:scene.image,alt:''}) : null,
    el('div',{class:'home-party-shade','aria-hidden':'true'}),
    el('div',{class:'home-party-art-list'},...partyHeroes.map((h,i)=>el('div',{class:'home-party-figure'+(h.homeDead || outOfHp(h)?' is-fallen':''),'data-art-index':String(i),style:{left:artPosition(h).x+'%',top:artPosition(h).y+'%',zIndex:String(artLayer(h,i))},title:(h.name || 'Герой')+(h.homeDead?' — погиб':outOfHp(h)?' — 0 хитов':'')},
      artFor(h) ? el('img',{class:'home-party-person',src:artFor(h),alt:h.name || 'Герой'}) : el('div',{class:'home-party-placeholder','aria-label':(h.name || 'Герой')+': арт не настроен'},icon('user'),el('span',{},h.name || 'Герой')),
      h.homeDead || outOfHp(h) ? el('img',{class:'home-party-fallen',src:'assets/img/ui-art/fallen-mark.svg',alt:h.homeDead?'Погиб':'0 хитов'}) : null))),
    el('div',{class:'home-art-scene-label'},scene?.name ? 'Сцена · '+scene.name : 'Фон последней активной сцены'));
  function configureArt() {
    const list=el('div',{class:'home-art-settings-list'});
    const preview=artStage.cloneNode(true);
    preview.classList.add('home-art-preview');
    preview.setAttribute('aria-label','Предпросмотр композиции партии');
    let selected=0;
    const refreshPositions=()=>{
      for(const stage of [view.querySelector('.home-party-art') || artStage,preview]) stage.querySelectorAll('.home-party-figure').forEach((figure,i)=>{
        const h=partyHeroes[i], pos=artPosition(h);
        figure.style.left=pos.x+'%';figure.style.top=pos.y+'%';figure.style.zIndex=String(artLayer(h,i));
        if(stage===preview)figure.classList.toggle('is-selected',i===selected);
      });
    };
    const savePosition=()=>{refreshPositions();c.saveHeroes();};
    const redraw=()=>list.replaceChildren(...partyHeroes.map((h,i)=>{
      const save=()=>{c.saveHeroes();renderHome(view,header);const live=view.querySelectorAll('.home-party-figure');preview.querySelectorAll('.home-party-figure').forEach((figure,index)=>{if(live[index]){figure.replaceChildren(...Array.from(live[index].children,child=>child.cloneNode(true)));figure.classList.toggle('is-fallen',live[index].classList.contains('is-fallen'));}});refreshPositions();};
      const positionInput=(key,label)=>input(String(artPosition(h)[key]),{type:'number',min:'-100',max:'100',step:'1','aria-label':label+': '+(h.name||'Герой'),onchange:e=>{
        const value=Number(e.target.value);h[key==='x'?'homeArtX':'homeArtY']=Number.isFinite(value)?clamp(value,-100,100):0;
        e.target.value=String(artPosition(h)[key]);selected=i;savePosition();
      }});
      const changeLayer=front=>{
        const layers=partyHeroes.map(artLayer);h.homeArtLayer=(front?Math.max(...layers):Math.min(...layers))+(front?1:-1);
        selected=i;savePosition();
      };
      return el('div',{class:'home-art-settings-row'},
        el('div',{class:'home-art-settings-portrait'},artFor(h)?el('img',{src:artFor(h),alt:''}):icon('user')),
        el('div',{class:'grow'},el('strong',{},h.name || 'Герой'),el('div',{class:'tiny muted'},artFor(h)?'Арт для главной':'Добавьте арт или вырежьте портрет'),
          el('label',{class:'check'},el('input',{type:'checkbox',checked:!!h.homeDead,'aria-label':'Погиб: '+(h.name||'Герой'),onchange:e=>{h.homeDead=e.target.checked;save();}}),'Персонаж погиб'),
          el('div',{class:'home-art-position-controls'},field('Влево / вправо, %',positionInput('x','Положение по горизонтали')),field('Вверх / вниз, %',positionInput('y','Положение по вертикали')),
            btn('На задний план',{size:'sm',onClick:()=>changeLayer(false)}),btn('На передний план',{size:'sm',onClick:()=>changeLayer(true)}),
            btn('Сбросить положение',{size:'sm',cls:'ghost',onClick:()=>{delete h.homeArtX;delete h.homeArtY;delete h.homeArtLayer;selected=i;savePosition();redraw();}}))),
        el('div',{class:'row tight home-art-settings-actions'},
          btn('Загрузить арт',{size:'sm',onClick:async()=>{const f=await chooseFile('image/*');if(!f)return;const src=await imageToDataURL(f,1400,.9);if(isGifSource(src)){h.homeArt=src;h.homeArtOriginal=src;save();redraw();return;}openSceneCutout(src,out=>{h.homeArt=out;h.homeArtOriginal=src;save();redraw();},src);}}),
          h.portrait ? btn(h.homeArt?'Изменить вырезку':'Вырезать портрет',{size:'sm',onClick:async()=>{const original=h.homeArtOriginal || h.portrait;if(isGifSource(h.homeArt || original) && !await confirmDialog({title:'Вырезать фон GIF?',text:'Вырезка сохранит только один кадр. Оригинальный GIF останется доступен.',ok:'Продолжить'}))return;openSceneCutout(h.homeArt || original,out=>{h.homeArt=out;h.homeArtOriginal=original;save();redraw();},original);}}) : null,
          h.homeArt ? btn('Убрать арт',{size:'sm',cls:'ghost',onClick:()=>{h.homeArt='';h.homeArtOriginal='';save();redraw();}}) : null));
    }));
    preview.querySelectorAll('.home-party-figure').forEach((figure,i)=>{
      figure.addEventListener('pointerdown',e=>{
        if(e.button!==0)return; e.preventDefault();selected=i;refreshPositions();
        const h=partyHeroes[i],initial=artPosition(h),rect=preview.querySelector('.home-party-art-list').getBoundingClientRect();
        if(!rect.width || !rect.height)return;
        const startX=e.clientX,startY=e.clientY,id=e.pointerId;
        figure.setPointerCapture?.(id);
        const move=ev=>{if(ev.pointerId!==id)return;h.homeArtX=clamp(Math.round(initial.x+(ev.clientX-startX)*100/rect.width),-100,100);h.homeArtY=clamp(Math.round(initial.y+(ev.clientY-startY)*100/rect.height),-100,100);refreshPositions();};
        const end=ev=>{if(ev.pointerId!==id)return;figure.removeEventListener('pointermove',move);figure.removeEventListener('pointerup',end);figure.removeEventListener('pointercancel',end);savePosition();redraw();};
        figure.addEventListener('pointermove',move);figure.addEventListener('pointerup',end);figure.addEventListener('pointercancel',end);
      });
    });
    refreshPositions();redraw();
    openModal({title:'Арт партии',sub:'Изображения, композиция и отметки для главной страницы',size:'lg',body:el('div',{class:'stack-2'},
      el('p',{class:'small muted'},'Перетаскивайте персонажей в предпросмотре или задайте смещение ниже. Кнопки переднего и заднего плана меняют порядок перекрытия. При 0 хитах появляется знак; гибель можно отметить отдельно.'),
      partyHeroes.length?preview:null,partyHeroes.length?list:el('p',{class:'muted'},'Добавьте героев в партию.'))});
  }


  const page = el('div', { class: 'page' },
    el('section', { class: 'hero home-hero' },
      el('div',{class:'home-hero-content'},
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
      )),
      el('div',{class:'home-art-wrap'},artStage,btn('Настроить арт',{icon:'edit',size:'sm',cls:'home-art-config',onClick:configureArt})),
    ),

    el('section', { class: 'party-section', 'aria-labelledby': 'party-title' },
      el('div', { class: 'party-heading' },
        el('div', {},
          el('div', { class: 'kicker' }, 'Ваша кампания'),
          el('h2', { id: 'party-title' }, 'Партия'),
          el('p', { class: 'party-caption' }, partyHeroes.length ? 'Герои, с которыми начинается приключение' : 'Здесь появятся герои вашей кампании'),
        ),
        btn('Все герои', { icon: 'users', size: 'sm', onClick: () => header.navigate('heroes') }),
      ),
      partyHeroes.length ? el('div', { class: 'party-grid' + (partyHeroes.length <= 2 ? ' party-grid-small' : ''), style: `--party-count: ${partyHeroes.length}` }, ...partyHeroes.map(h => {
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

  // Изменения хитов из листа, карты и игроков отражаются без повторного открытия пульта.
  const updateVitals = () => {
    const figures=page.querySelectorAll('.home-party-figure'), cards=page.querySelectorAll('.party-member');
    partyHeroes.forEach((h,i)=>{
      const figure=figures[i],card=cards[i];if(!figure||!card)return;
      const zero=outOfHp(h),marked=!!h.homeDead||zero;
      figure.classList.toggle('is-fallen',marked);
      figure.title=(h.name || 'Герой')+(h.homeDead?' — погиб':zero?' — 0 хитов':'');
      let mark=figure.querySelector('.home-party-fallen');
      if(marked&&!mark){mark=el('img',{class:'home-party-fallen',src:'assets/img/ui-art/fallen-mark.svg'});figure.append(mark);}
      if(marked)mark.alt=h.homeDead?'Погиб':'0 хитов';else mark?.remove();
      const hp=Number(h.hp),max=Number(h.maxHp),valid=h.hp!=null&&h.maxHp!=null&&Number.isFinite(hp)&&Number.isFinite(max)&&max>0;
      let health=card.querySelector('.party-health');
      if(!valid){health?.remove();return;}
      if(!health){health=el('div',{class:'party-health'},el('div',{class:'party-health-label'},el('span',{},'Хиты'),el('span',{})),el('div',{class:'hp-bar'},el('i')));card.querySelector('.party-info').append(health);}
      health.querySelector('.party-health-label span:last-child').textContent=`${hp} / ${max}`;
      health.querySelector('.hp-bar i').style.width=clamp(hp/max*100,0,100)+'%';
    });
  };
  const offVitals=bus.on('hero:changed',updateVitals);
  homeCleanup.set(view,offVitals);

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

  return { destroy() { homeCleanup.get(view)?.(); homeCleanup.delete(view); } };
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
