// ============================================================
// EmberKeeper · НПС: карточки, портреты, голос, музыка, секреты
// ============================================================

import { el, icon, uid, download, chooseFile, fileToDataURL, deepClone, imageToDataURL } from '../core/util.js';
import { youtubeEmbedUrl, isYoutubeLink } from '../core/music-links.js';
import { instantiateComposite } from '../core/composite-npc.js';
import { openCompositeEditor } from './composite-editor.js';
import { portraitDataURL } from '../core/fx.js';
import { btn, iconBtn, toastOk, toastWarn, isZarkanName, zarkanNotice, confirmDialog, field, input, textarea, badge, emptyState, contextMenu, openDrawer } from '../core/ui.js';
import { App, bus, newNpc, hasMapToken } from '../core/store.js';


const ROLES = ['Торговец', 'Стражник', 'Аристократ', 'Жрец', 'Преступник', 'Ремесленник', 'Крестьянин', 'Наёмник', 'Мудрец', 'Беспризорник'];

export function renderNpcs(view, header) {
  const c = App.c;
  const state = { q: '', tag: '', id: header.params?.id || null };

  const grid = el('div', { class: 'npc-grid' });
  const page = el('div', { class: 'page' }, grid);
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'НПС'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'лица истории')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      searchBox(),
      btn('Экспорт', { icon: 'download', size: 'sm', onClick: exportNpcs }),
      btn('＋ НПС', { icon: 'plus', size: 'sm', cls: 'primary', onClick: () => createNpc() }),
    ),
  );

  function searchBox() {
    return el('div', { class: 'searchbox' },
      icon('search'),
      el('input', { class: 'input', placeholder: 'Имя, роль, город, тег…', oninput: (e) => { state.q = e.target.value.trim().toLowerCase(); draw(); } }),
    );
  }

  function filtered() {
    let list = c.npcs;
    if (state.q) {
      const q = state.q;
      list = list.filter(n => [n.name, n.role, n.city, n.faction, n.org, n.quote, n.motive, n.secret, ...(n.tags || [])].join(' ').toLowerCase().includes(q));
    }
    if (state.tag) list = list.filter(n => (n.tags || []).includes(state.tag));
    return list;
  }

  function draw() {
    const list = filtered();
    const allTags = [...new Set(c.npcs.flatMap(n => n.tags || []))];
    if (!list.length) {
      grid.replaceChildren(emptyState({
        icon: 'user', title: 'Здесь пока тихо',
        text: 'НПС — это лица, голоса и секреты вашего мира. Добавьте первого.',
        actions: [btn('＋ Создать НПС', { cls: 'primary', onClick: () => createNpc() })],
      }));
      return;
    }
    grid.replaceChildren(...list.map(n => card(n, allTags)));
  }

  function card(n, allTags) {
    const src = n.portrait || portraitDataURL(n.name || '?', { kind: /эльф|elf/i.test(n.race) ? 'elf' : 'human' });
    return el('article', {
      class: 'npc-card',
      onclick: () => openNpc(n),
      oncontextmenu: (e) => { e.preventDefault(); npcMenu(e, n); },
    },
      el('div', { class: 'top' },
        el('div', { class: 'avatar', style: { width: '42px', height: '42px', backgroundImage: `url("${src}")`, backgroundSize: 'cover', backgroundPosition: 'center', border: '2px solid var(--line)' } }),
        el('div', { class: 'grow', style: { minWidth: 0 } },
          el('div', { class: 'nm' }, n.name),
          el('div', { class: 'role' }, [n.role || n.klass, n.faction, n.city].filter(Boolean).join(' · ') || '—'),
        ),
        n.music ? el('span', { title: 'Есть музыка', style: { color: 'var(--teal)' } }, icon('music')) : null,
      ),
      n.quote ? el('div', { class: 'quote' }, '«' + n.quote + '»') : null,
      n.motive ? el('div', { class: 'secret' }, el('b', { style: { color: 'var(--ink-2)' } }, 'Мотив: '), n.motive) : null,
      n.relations?.length ? el('div', { class: 'tiny muted' }, `Связей: ${n.relations.length}`) : null,
      (n.tags || []).length ? el('div', { class: 'tags' },
        ...n.tags.slice(0, 3).map(t => el('span', { class: 'badge', onclick: (e) => { e.stopPropagation(); state.tag = state.tag === t ? '' : t; draw(); } }, t)),
        n.tags.length > 3 ? el('span', { class: 'badge' }, '+' + (n.tags.length - 3)) : null,
      ) : null,
      el('div', { class: 'row tight' },
        btn('Открыть', { size: 'xs', cls: 'soft', onClick: (e) => { e.stopPropagation(); openNpc(n); } }),
        btn('На карту', { size: 'xs', onClick: (e) => { e.stopPropagation(); addNpcToMap(n); } }),
        el('span', { class: 'spacer' }),
        iconBtn('more', 'Меню', (e) => { e.stopPropagation(); npcMenu(e, n); }),
      ),
    );
  }

  function createNpc(name) {
    zarkanNotice(name);
    const n = newNpc(name || 'Новый НПС');
    n.portrait = portraitDataURL(n.name);
    c.npcs.push(n);
    c.saveNpcs();
    draw();
    openNpc(n);
  }

  function npcMenu(e, n) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 2, [
      { icon: 'edit', label: 'Открыть', onClick: () => openNpc(n) },
      { icon: 'map', label: 'На карту', onClick: () => addNpcToMap(n) },
      { icon: 'link', label: 'Связи', onClick: () => header.navigate('relations', { focus: n.id }) },
      { icon: 'music', label: n.music ? 'Сменить музыку' : 'Добавить музыку', onClick: () => openNpc(n, 'music') },
      { sep: true },
      { icon: 'copy', label: 'Дублировать', onClick: () => {
        const cp = deepClone(n); cp.id = uid('n_'); cp.name = n.name + ' (копия)';
        zarkanNotice(cp.name); c.npcs.push(cp); c.saveNpcs(); draw();
      } },
      { icon: 'download', label: 'Экспорт', onClick: () => downloadNpc(n) },
      { sep: true },
      { icon: 'trash', label: 'Удалить', danger: true, onClick: async () => {
        if (await confirmDialog({ title: 'Удалить НПС?', text: n.name, danger: true, ok: 'Удалить' })) {
          if (hasMapToken(c, 'npc', n.id)) { toastWarn('Сначала уберите все фишки с карт'); return; }
            c.npcs = c.npcs.filter(x => x.id !== n.id);
          c.relations.nodes = c.relations.nodes.filter(x => x.id !== n.id);
          c.relations.links = c.relations.links.filter(l => l.a !== n.id && l.b !== n.id);
          c.saveNpcs(); c.saveRelations(); draw();
        }
      } },
    ]);
  }

  function addNpcToMap(n) {
    const map = c.activeMap;
    if (!map) return;
    const { newToken: mk } = window.__emberModel;
    if(n.composite){let result;for(let y=0;y<map.rows&&!result;y++)for(let x=0;x<map.cols&&!result;x++){try{result=instantiateComposite(n.composite,n,map,{x,y},mk,uid);}catch{}}if(!result){toastWarn('Части существа не помещаются на карте.');return;}map.tokens.push(...result.tokens);(map.tokenGroups ||= []).push(result.group);c.saveMaps();bus.emit('map:changed');toastOk(`${n.name} и его части на карте`);return;}
    const t = mk({ name: n.name, type: 'npc', refId: n.id, hp: n.hp, maxHp: n.hp, ac: n.ac, color: n.color, image: n.portrait || '' });
    const occ = new Set(map.tokens.map(x => `${Math.round(x.x)},${Math.round(x.y)}`));
    let x = 2, y = 2;
    outer: for (let r = 0; r < map.rows; r++) for (let cc = 0; cc < map.cols; cc++) if (!occ.has(`${cc},${r}`)) { x = cc; y = r; break outer; }
    t.x = x; t.y = y;
    map.tokens.push(t);
    c.saveMaps(); bus.emit('map:changed');
    toastOk(`${n.name} на карте`);
  }

  function downloadNpc(n) {
    download(`${n.name}.npc.json`, JSON.stringify({ app: 'emberkeeper', kind: 'npc', npc: n, relations: c.relations.links.filter(l => l.a === n.id || l.b === n.id) }, null, 2));
  }

  function exportNpcs() {
    download('npcs.json', JSON.stringify({ app: 'emberkeeper', kind: 'npcs', npcs: c.npcs, relations: c.relations }, null, 2));
  }

  // ---------- карточка НПС (дровер) ----------

  function openNpc(n, focusSection) {
    let current = n;
    const body = el('div', { class: 'stack-2', style: { width: '100%' } });
    const drawer = openDrawer({
      title: n.name, sub: 'карточка НПС', width: '520px',
      body,
      onClose: () => { c.saveNpcs(); draw(); },
    });
    const paint = () => {
      const n2 = current;
      const src = n2.portrait || portraitDataURL(n2.name || '?');
      const rows = [];
      const f = (label, key, ph, type = 'text') => {
        const i = input(n2[key] || '', { placeholder: ph, type, onchange: (e) => { if (key === 'name' && !isZarkanName(n2.name)) zarkanNotice(e.target.value); n2[key] = e.target.value; c.saveNpcs(); paintName(); } });
        return el('div', { class: 'field' }, el('label', {}, label), i);
      };
      const ta = (label, key, ph, rows2 = 3) => {
        const t = textarea(n2[key] || '', { rows: rows2, placeholder: ph, oninput: (e) => { n2[key] = e.target.value; c.saveNpcs(); } });
        return el('div', { class: 'field' }, el('label', {}, label), t);
      };

      rows.push(
        el('div', { class: 'row', style: { gap: '12px', alignItems: 'center' } },
          el('div', {
            class: 'avatar lg', title: 'Сменить портрет', style: {
              width: '74px', height: '74px', flex: 'none',
              backgroundImage: `url("${src}")`, backgroundSize: 'cover', backgroundPosition: 'center', cursor: 'pointer',
              border: '2px solid var(--line)',
            },
            onclick: async () => {
              const file = await chooseFile('image/*');
              if (!file) return;
              n2.portrait = await imageToDataURL(file, 512, 0.85);
              c.saveNpcs(); paint(); bus.emit('map:changed');
            },
          }),
          el('div', { class: 'grow stack-2' },
            f('Имя', 'name', 'Имя НПС'),
            el('div', { class: 'row' }, f('Роль', 'role', 'Торговец'), f('Город', 'city', 'Врата Бальдура')),
          ),
        ),
        el('div', { class: 'grid cols-3' }, f('Класс/профессия', 'klass', '—'), f('Локация', 'location', '—'), f('Фракция', 'faction', '—')),
        el('div', { class: 'grid cols-3' }, f('ОП/уровень', 'level', '1', 'number'), f('Хиты', 'hp', '10', 'number'), f('КД', 'ac', '10', 'number')),
        el('div', { class: 'divider' }),
        ta('Мотив и цели', 'motive', 'Чего он хочет?', 2),
        ta('Тайна', 'secret', 'Что он скрывает?', 2),
        f('Цитата', 'quote', '«Слышал, у вас проблемы с отрядами…»'),
        el('div', { class: 'grid cols-2' }, f('Голос', 'voice', 'Хриплый, медленный…'), f('Внешность', 'appearance', 'Шрам через бровь…')),
        el('div', { class: 'panel', style: { padding: '12px' } },
          el('div', { class: 'row between' },
            el('div', { class: 'kicker' }, 'Музыкальная тема'),
            n2.music ? el('span', { class: 'badge teal' }, 'задана') : null,
          ),
          n2.music && youtubeEmbedUrl(n2.music) ? el('div', {class:'npc-youtube'},
            el('iframe', {class:'npc-youtube-frame',src:youtubeEmbedUrl(n2.music),title:`YouTube · ${n2.name}`,allow:'encrypted-media; picture-in-picture; fullscreen',allowfullscreen:true,referrerpolicy:'strict-origin-when-cross-origin'}),
            el('p',{class:'tiny muted'},'YouTube воспроизводится у мастера. Для ролика нужен интернет; некоторые видео запрещают встраивание.'))
            : n2.music && isYoutubeLink(n2.music) ? el('p',{class:'tiny muted'},'Не удалось распознать ролик YouTube. Укажите ссылку на конкретное видео.')
            : n2.music ? el('audio', { src: n2.music, controls: true, style: { width: '100%', marginTop: '6px' } }) : el('div', { class: 'tiny muted' }, 'Загрузите аудиофайл или добавьте ссылку на аудио либо видео YouTube.'),
          el('div', { class: 'row tight', style: { marginTop: '8px' } },
            btn(n2.music ? 'Заменить' : 'Загрузить', { icon: 'music', size: 'sm', onClick: async () => {
              const file = await chooseFile('audio/*');
              if (!file) return;
              if (file.size > 8 * 1024 * 1024) return toastWarn('Файл больше 8 МБ — используйте ссылку');
              n2.music = await fileToDataURL(file);
              c.saveNpcs(); paint();
            } }),
            btn('Ссылка', { icon: 'link', size: 'sm', onClick: async () => {
              const url = prompt('Ссылка на видео YouTube или прямой URL аудиофайла (mp3/ogg):', n2.music || '');
              if (url != null) { const value=url.trim();if(isYoutubeLink(value)&&!youtubeEmbedUrl(value)){toastWarn('Укажите HTTPS-ссылку на конкретное видео YouTube.');return;}n2.music = value; c.saveNpcs(); paint(); }
            } }),
            n2.music ? btn('Убрать', { size: 'sm', cls: 'danger', onClick: () => { n2.music = ''; c.saveNpcs(); paint(); } }) : null,
          ),
        ),
        el('details',{class:'npc-composite-option'},el('summary',{},n2.composite?'Составное существо · настроено':'Составное существо (необязательно)'),el('p',{class:'tiny muted'},'Если существо состоит из нескольких фишек, настройте его части и правила.'),btn(n2.composite?'Редактировать состав':'Настроить состав',{size:'sm',onClick:()=>openCompositeEditor(n2,()=>{c.saveNpcs();paint();})})),
        ta('Заметки', 'notes', 'Свободные заметки для мастера', 4),
      );

      body.replaceChildren(...rows);
      drawer.setTitle?.(current.name);
    };

    const paintName = () => { drawer.setTitle?.(current.name); draw(); };
    paint();

    // панель снизу: связи
    const relHost = el('div', { class: 'stack-2' });
    body.append(relHost);
    const paintRel = () => {
      const links = c.relations.links.filter(l => l.a === current.id || l.b === current.id);
      const others = c.npcs.filter(x => x.id !== current.id);
      relHost.replaceChildren(
        el('div', { class: 'divider' }),
        el('div', { class: 'kicker' }, 'Связи'),
        links.length ? el('div', { class: 'stack-2', style: { gap: '4px' } }, ...links.map(l => {
          const otherId = l.a === current.id ? l.b : l.a;
          const other = c.npc(otherId) || c.hero(otherId) || c.relations.nodes.find(x => x.id === otherId);
          return el('div', { class: 'row between', style: { padding: '5px 8px', borderRadius: '8px', background: 'var(--panel)' } },
            el('span', {}, el('b', {}, other?.name || otherId), ' · ', l.label || 'связь'),
            el('button', { class: 'btn xs ghost', onclick: () => {
              c.relations.links = c.relations.links.filter(x => x.id !== l.id);
              c.saveRelations(); paintRel(); draw();
            } }, '✕'),
          );
        })) : el('div', { class: 'tiny muted' }, 'Связей пока нет.'),
        el('div', { class: 'row' },
          el('select', { class: 'select sm', id: 'relTarget' },
            el('option', { value: '' }, '— выберите НПС —'),
            ...others.map(o => el('option', { value: o.id }, o.name)),
          ),
          input('', { placeholder: 'Тип связи (друг, враг…)', class: 'input sm', id: 'relLabel' }),
          btn('Связать', { size: 'sm', onClick: () => {
            const sel = document.getElementById('relTarget');
            const lbl = document.getElementById('relLabel');
            if (!sel.value) return toastWarn('Выберите НПС');
            c.relations.links.push({ id: uid('l_'), a: current.id, b: sel.value, label: lbl.value || 'связь' });
            c.saveRelations(); paintRel();
          } }),
        ),
        btn('Открыть граф связей', { icon: 'link', size: 'sm', cls: 'ghost', onClick: () => { drawer.close(); header.navigate('relations', { focus: current.id }); } }),
      );
    };
    paintRel();

    if (focusSection === 'music') {
      const el2 = body.querySelector('audio') || body.querySelector('.panel');
      el2?.scrollIntoView?.({ block: 'center' });
    }
    if (focusSection === 'relations') relHost.scrollIntoView?.({ block: 'center' });
  }

  draw();
  if(state.id){const requested=c.npc(state.id);if(requested)openNpc(requested);}
  const off = bus.on('npc:changed', draw);
  return { destroy() { off(); } };
}
