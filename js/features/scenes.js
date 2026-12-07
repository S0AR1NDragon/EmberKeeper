// ============================================================
// EmberKeeper · сцены: слайды, заголовки, элементы, показ игрокам
// ============================================================

import { el, icon, uid, deepClone, imageToDataURL } from '../core/util.js';
import { assistantEnabled } from '../core/assistant-state.js';
import { openAssistantChat } from './assistant.js';
import { btn, iconBtn, openModal, confirmDialog, field, input, textarea, select, emptyState, contextMenu } from '../core/ui.js';
import { App, bus, newScene } from '../core/store.js';

export function renderScenes(view, header) {
  const c = App.c;
  const state = { id: header.params?.id || c.scenes[0]?.id || null };

  const listHost = el('div', { class: 'scene-list' });
  const stageHost = el('div', { style: { marginBottom: '12px' } });
  const editorHost = el('div', { class: 'stack-2' });

  const page = el('div', { class: 'page' },
    el('div', { class: 'grid', style: { gridTemplateColumns: '260px minmax(0,1fr)', gap: '16px', alignItems: 'start' } },
      el('div', {},
        el('div', { class: 'row between', style: { marginBottom: '8px' } },
          el('div', { class: 'kicker' }, 'Сцены'),
          btn('＋', { size: 'xs', cls: 'ghost', onClick: () => addScene() }),
        ),
        listHost,
        el('div', { class: 'divider' }),
        el('div', { class: 'tiny muted' }, 'Сцена — это слайд для игроков: заголовок, изображение, текст и элементы. Показывайте её на «Столе».'),
      ),
      el('div', {}, stageHost, editorHost),
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Сцены'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'слайды для игроков')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      ...(assistantEnabled() ? [btn('Чат ИИ', {icon:'sparkles',size:'sm',onClick:()=>openAssistantChat({initialQuestion:'Помоги создать сцену для игроков. Предложи атмосферное описание и подготовь черновик сцены.',onCreated:()=>{drawList();drawStage();drawEditor();}})})] : []),
      btn('Стол', { icon: 'screen', size: 'sm', onClick: () => header.navigate('table', { mode: 'scene', id: state.id }) }),
      btn('Показ', { icon: 'play', size: 'sm', cls: 'primary', onClick: () => present() }),
      btn('＋ Сцена', { icon: 'plus', size: 'sm', onClick: () => addScene() }),
    ),
  );

  function cur() { return c.scene(state.id) || c.scenes[0]; }

  function drawList() {
    listHost.replaceChildren(...(c.scenes || []).map(s => el('div', {
      class: 'scene-item' + (cur()?.id === s.id ? ' on' : ''),
      onclick: () => { state.id = s.id; drawList(); drawStage(); drawEditor(); },
      oncontextmenu: (e) => { e.preventDefault(); sceneMenu(e, s); },
    },
      el('div', { style: { width: '34px', height: '22px', borderRadius: '4px', overflow: 'hidden', background: 'var(--panel-3)', flex: 'none', backgroundImage: s.image ? `url("${s.image}")` : 'none', backgroundSize: 'cover', backgroundPosition: 'center' } }),
      el('div', { class: 'grow' }, el('div', { style: { fontSize: '12px', fontWeight: '700', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, s.name), s.subtitle ? el('div', { class: 'tiny muted', style: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, s.subtitle) : null),
      iconBtn('more', 'Меню', (e) => { e.stopPropagation(); sceneMenu(e, s); }),
    )));
    if (!c.scenes.length) {
      listHost.replaceChildren(emptyState({ icon: 'screen', title: 'Нет сцен', text: 'Создайте слайд для игроков.', actions: [btn('＋ Сцена', { cls: 'primary', onClick: () => addScene() })] }));
    }
  }

  function drawStage() {
    const s = cur();
    if (!s) { stageHost.replaceChildren(); return; }
    stageHost.replaceChildren(renderSlide(s, { large: true }));
  }

  function renderSlide(s, { large = false } = {}) {
    const stage = el('div', { class: 'scene-stage', style: { background: s.theme === 'dark' ? '#141010' : '#050403' } });
    if (s.image) stage.append(el('div', { class: 'bg', style: { backgroundImage: `url("${s.image}")` } }));
    if (s.title) stage.append(el('div', { class: 'title' }, s.title));
    if (s.subtitle) stage.append(el('div', { class: 'subtitle' }, s.subtitle));
    if (s.text) stage.append(el('div', { class: 'text' }, s.text));
    for (const e2 of s.elements || []) {
      const wrap = el('div', {
        class: 'el', style: {
          left: e2.x + '%', top: e2.y + '%', width: e2.w + '%', height: e2.h + '%',
          opacity: e2.opacity != null ? e2.opacity : 1,
          transform: `rotate(${e2.rotate || 0}deg)`,
        },
      });
      if (e2.kind === 'image' && e2.src) wrap.append(el('img', { src: e2.src, style: { filter: e2.blur ? `blur(${e2.blur}px)` : '' } }));
      else if (e2.kind === 'text') wrap.append(el('div', { style: { fontFamily: e2.font === 'display' ? 'var(--font-display)' : 'var(--font-body)', fontSize: (e2.size || 4) + 'cqw', color: e2.color || '#f3e8d6', fontWeight: '600', whiteSpace: 'pre-wrap' } }, e2.text || ''));
      stage.append(wrap);
    }
    return stage;
  }

  function drawEditor() {
    const s = cur();
    if (!s) { editorHost.replaceChildren(); return; }
    const nameI = input(s.name, { onchange: (e) => { s.name = e.target.value; c.saveScenes(); drawList(); } });
    const subI = input(s.subtitle || '', { onchange: (e) => { s.subtitle = e.target.value; c.saveScenes(); drawStage(); drawList(); } });
    const titleI = input(s.title || '', { onchange: (e) => { s.title = e.target.value; c.saveScenes(); drawStage(); } });
    const textI = textarea(s.text || '', { rows: 4, oninput: (e) => { s.text = e.target.value; c.saveScenes(); drawStage(); } });
    const imgInput = el('input', { type: 'file', accept: 'image/*', class: 'input', style: { padding: '4px' } });
    imgInput.addEventListener('change', async () => {
      const f = imgInput.files?.[0];
      if (!f) return;
      s.image = await imageToDataURL(f, 1600, 0.85);
      c.saveScenes(); drawStage(); drawList();
    });

    editorHost.replaceChildren(
      el('div', { class: 'panel', style: { padding: '14px' } },
        el('div', { class: 'stack-2' },
          el('div', { class: 'grid cols-2' }, field('Название сцены (для мастера)', nameI), field('Подзаголовок на экране', subI)),
          field('Заголовок', titleI),
          field('Текст', textI),
          el('div', { class: 'grid cols-2' }, field('Фон', imgInput), field('Тема', select([{ value: 'ember', label: 'Пепел' }, { value: 'dark', label: 'Тьма' }, { value: 'parchment', label: 'Пергамент' }], s.theme || 'ember', { onchange: (e) => { s.theme = e.target.value; c.saveScenes(); drawStage(); } }))),
          el('div', { class: 'row tight' },
            btn('Элементы', { icon: 'layers', size: 'sm', onClick: () => openElements(s) }),
            btn('Показать игрокам', { icon: 'screen', size: 'sm', cls: 'primary', onClick: () => present() }),
            btn('Копировать', { icon: 'copy', size: 'sm', onClick: () => { const cp = deepClone(s); cp.id = uid('s_'); cp.name += ' (копия)'; c.scenes.push(cp); c.saveScenes(); state.id = cp.id; drawList(); drawStage(); drawEditor(); } }),
          ),
        ),
      ),
    );
  }

  function openElements(s) {
    s.elements = s.elements || [];
    const host = el('div', { class: 'stack-2' });
    const draw = () => {
      host.replaceChildren(
        ...(s.elements || []).map((e2, i) => el('div', { class: 'sub-card', style: { padding: '10px' } },
          el('div', { class: 'row between' },
            el('b', {}, (e2.kind === 'image' ? 'Картинка' : 'Текст') + ' #' + (i + 1)),
            iconBtn('trash', 'Удалить', () => { s.elements.splice(i, 1); c.saveScenes(); drawStage(); draw(); }, 'ghost'),
          ),
          el('div', { class: 'grid cols-4', style: { gap: '5px', marginTop: '6px' } },
            ...['x', 'y', 'w', 'h'].map(k => el('div', { class: 'field' },
              el('label', { style: { fontSize: '8px' } }, k.toUpperCase()),
              input(String(e2[k] || 0), { type: 'number', class: 'input xs', onchange: (ev) => { e2[k] = parseFloat(ev.target.value) || 0; c.saveScenes(); drawStage(); } }),
            )),
          ),
          e2.kind === 'text'
            ? el('div', { class: 'stack-2' }, field('Текст', textarea(e2.text || '', { rows: 2, oninput: (ev) => { e2.text = ev.target.value; c.saveScenes(); drawStage(); } })))
            : el('div', { class: 'field' }, el('label', {}, 'Картинка'), el('input', { type: 'file', accept: 'image/*', class: 'input', onchange: async (ev) => { const f = ev.target.files?.[0]; if (f) { e2.src = await imageToDataURL(f, 1400, 0.85); c.saveScenes(); drawStage(); draw(); } } })),
        )),
      );
    };
    const m = openModal({
      title: 'Элементы сцены', size: 'md',
      body: el('div', { class: 'stack-2' },
        el('div', { class: 'row tight' },
          btn('＋ Текст', { size: 'sm', onClick: () => { s.elements.push({ kind: 'text', x: 10, y: 60, w: 40, h: 12, text: 'Новый текст', size: 4, color: '#f3e8d6' }); c.saveScenes(); drawStage(); draw(); } }),
          btn('＋ Картинка', { size: 'sm', onClick: () => { s.elements.push({ kind: 'image', x: 30, y: 30, w: 40, h: 40, src: '' }); c.saveScenes(); draw(); } }),
        ),
        host,
        el('div', { class: 'tiny muted' }, 'Координаты в процентах от размера сцены.'),
      ),
      foot: [el('button', { class: 'btn primary', onclick: () => m.close() }, 'Готово')],
    });
    draw();
  }

  function addScene() {
    const s = newScene('Сцена ' + (c.scenes.length + 1));
    c.scenes.push(s); c.saveScenes();
    state.id = s.id;
    drawList(); drawStage(); drawEditor();
  }

  function sceneMenu(e, s) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 2, [
      { icon: 'play', label: 'Показ', onClick: () => { state.id = s.id; drawList(); drawStage(); drawEditor(); present(); } },
      { icon: 'copy', label: 'Дублировать', onClick: () => { const cp = deepClone(s); cp.id = uid('s_'); cp.name += ' (копия)'; c.scenes.push(cp); c.saveScenes(); drawList(); } },
      { icon: 'trash', label: 'Удалить', danger: true, onClick: async () => {
        if (await confirmDialog({ title: 'Удалить сцену?', text: s.name, danger: true })) {
          c.scenes = c.scenes.filter(x => x.id !== s.id); c.saveScenes();
          state.id = c.scenes[0]?.id; drawList(); drawStage(); drawEditor();
        }
      } },
    ]);
  }

  function present() {
    const s = cur();
    if (!s) return;
    bus.emit('stage:scene', s);
    c.meta.stageMode = 'scene';
    c.saveMeta();
    header.navigate('table', { mode: 'scene', id: s.id });
  }

  drawList(); drawStage(); drawEditor();
  return { destroy() {} };
}
