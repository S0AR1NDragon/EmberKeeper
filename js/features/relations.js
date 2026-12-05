// ============================================================
// EmberKeeper · граф связей между героями, НПС, местами и фракциями
// ============================================================

import { el, icon, clamp, uid, debounce } from '../core/util.js';

import { btn, iconBtn, toast, toastOk, toastWarn, openModal, promptDialog, field, input, select, badge, contextMenu } from '../core/ui.js';
import { App, bus } from '../core/store.js';

const KINDS = {
  hero: { label: 'Герой', cls: 'hero', icon: 'user' },
  npc: { label: 'НПС', cls: 'npc', icon: 'users' },
  place: { label: 'Место', cls: 'place', icon: 'map' },
  faction: { label: 'Фракция', cls: 'faction', icon: 'shield' },
};

export function renderRelations(view, header) {
  const c = App.c;
  c.relations = c.relations || { nodes: [], links: [] };
  ensureDefaultNodes();

  const canvas = el('div', { class: 'rel-canvas', id: 'relCanvas' });
  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  canvas.append(svgEl);
  const side = el('div', { class: 'stack-2' });
  const page = el('div', { class: 'page' },
    el('div', { class: 'panel', style: { padding: '0', overflow: 'hidden' } },
      el('div', { class: 'row between', style: { padding: '10px 14px', borderBottom: '1px solid var(--line-soft)' } },
        el('div', { class: 'kicker' }, 'Граф связей', ' · перетаскивайте узлы, тяните от узла к узлу для новой связи'),
        el('div', { class: 'row tight' },
          btn('＋ Связь', { icon: 'link', size: 'sm', onClick: () => startLinkMode() }),
          btn('＋ Узел', { icon: 'plus', size: 'sm', onClick: addNode }),
          btn('Автораскладка', { icon: 'sparkles', size: 'sm', onClick: autoLayout }),
          btn('Экспорт', { icon: 'download', size: 'sm', onClick: exportGraph }),
        ),
      ),
      el('div', { class: 'rel-wrap', style: { padding: '12px' } }, canvas, side),
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Связи'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'карта интриг')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Узел', { icon: 'plus', size: 'sm', onClick: addNode }),
      btn('Связь', { icon: 'link', size: 'sm', cls: 'primary', onClick: () => startLinkMode() }),
    ),
  );

  let selected = null;
  let linkFrom = null;
  let drag = null;
  let pan = null;

  function ensureDefaultNodes() {
    c.relations.nodes = c.relations.nodes || [];
    // герои и НПС → узлы
    for (const h of c.heroes) {
      if (!c.relations.nodes.some(n => n.id === h.id)) {
        c.relations.nodes.push({ id: h.id, kind: 'hero', name: h.name, refId: h.id, x: 0, y: 0 });
      }
    }
    for (const n of c.npcs) {
      if (!c.relations.nodes.some(x => x.id === n.id)) {
        c.relations.nodes.push({ id: n.id, kind: 'npc', name: n.name, refId: n.id, x: 0, y: 0 });
      }
    }
    // удаляем узлы, которых больше нет
    const alive = new Set([...c.heroes.map(h => h.id), ...c.npcs.map(n => n.id)]);
    c.relations.nodes = c.relations.nodes.filter(n => n.kind === 'place' || n.kind === 'faction' || alive.has(n.id));
    c.relations.links = c.relations.links.filter(l => c.relations.nodes.some(n => n.id === l.a) && c.relations.nodes.some(n => n.id === l.b));
    // раскладка по кругу для новых
    const missing = c.relations.nodes.filter(n => !n.x && !n.y);
    missing.forEach((n, i) => {
      const ang = (i / Math.max(1, missing.length)) * Math.PI * 2 + 0.6;
      n.x = 0.5 + Math.cos(ang) * 0.28;
      n.y = 0.5 + Math.sin(ang) * 0.28;
    });
    c.saveRelations();
  }

  function addNode() {
    const nameI = input('', { placeholder: 'Название' });
    const kindI = select(Object.entries(KINDS).map(([id, v]) => ({ value: id, label: v.label })), 'place');
    const m = openModal({
      title: 'Новый узел', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Название', nameI), field('Тип', kindI)),
      foot: [el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => {
          const n = { id: uid('node_'), kind: kindI.value, name: nameI.value.trim() || 'Без имени', refId: null, x: 0.5, y: 0.5 };
          c.relations.nodes.push(n);
          c.saveRelations(); m.close(); draw();
        } }, 'Создать')],
    });
  }

  function startLinkMode() {
    if (!selected) return toastWarn('Выберите первый узел');
    linkFrom = selected;
    canvas.classList.add('linking');
    toast('Тяните к другому узлу, чтобы создать связь');
    draw();
  }

  function autoLayout() {
    const nodes = c.relations.nodes;
    const n = nodes.length;
    if (!n) return;
    // группируем: герои слева, НПС справа, места сверху, фракции снизу
    const groups = { hero: [], npc: [], place: [], faction: [] };
    for (const nd of nodes) groups[nd.kind || 'npc'].push(nd);
    const placeIn = (arr, y) => {
      arr.forEach((nd, i) => {
        const t = arr.length === 1 ? 0.5 : (i + 1) / (arr.length + 1);
        nd.x = 0.08 + t * 0.84;
        nd.y = y;
      });
    };
    placeIn(groups.hero, 0.22);
    placeIn(groups.place, 0.06);
    placeIn(groups.npc, 0.5);
    placeIn(groups.faction, 0.78);
    c.saveRelations();
    draw();
  }

  function draw() {
    canvas.querySelectorAll('.rel-node').forEach(n => n.remove());
    const w = canvas.clientWidth || 640, h = canvas.clientHeight || 520;
    for (const n of c.relations.nodes) {
      const src = n.kind === 'hero' ? (c.hero(n.refId)?.portrait) : n.kind === 'npc' ? (c.npc(n.refId)?.portrait) : null;
      const node = el('div', {
        class: `rel-node ${KINDS[n.kind]?.cls || 'npc'}` + (selected === n.id ? ' sel' : '') + (linkFrom === n.id ? ' link-from' : ''),
        style: { left: (n.x * (w - 150)) + 'px', top: (n.y * (h - 60)) + 'px' },
        onclick: (e) => {
          e.stopPropagation();
          if (linkFrom && linkFrom !== n.id) { finishLink(linkFrom, n.id); return; }
          selected = n.id;
          draw();
        },
        onpointerdown: (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const r = canvas.getBoundingClientRect();
          drag = { node: n, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, w: r.width, h: r.height, moved: false };
          node.setPointerCapture(e.pointerId);
        },
        onpointermove: (e) => {
          if (!drag || drag.node !== n) return;
          const dx = (e.clientX - drag.sx) / Math.max(1, drag.w - 150);
          const dy = (e.clientY - drag.sy) / Math.max(1, drag.h - 60);
          if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 3) drag.moved = true;
          n.x = clamp(drag.ox + dx, 0, 1);
          n.y = clamp(drag.oy + dy, 0, 1);
          node.style.left = (n.x * (drag.w - 150)) + 'px';
          node.style.top = (n.y * (drag.h - 60)) + 'px';
          drawLinks();
        },
        onpointerup: (e) => {
          if (drag && drag.moved) { c.saveRelations(); }
          drag = null;
        },
        oncontextmenu: (e) => {
          e.preventDefault(); e.stopPropagation();
          nodeMenu(e, n);
        },
      },
        src ? el('div', { style: { width: '34px', height: '34px', borderRadius: '50%', margin: '0 auto 4px', backgroundImage: `url("${src}")`, backgroundSize: 'cover', backgroundPosition: 'center', border: '2px solid var(--line)' } }) : null,
        el('div', { class: 'kind' }, icon(KINDS[n.kind]?.icon || 'users', 'i'), KINDS[n.kind]?.label || 'Узел'),
        el('div', {}, n.name),
        el('div', { class: 'tiny faint' }, `${linkCount(n.id)} связей`),
      );
      canvas.append(node);
    }
    drawLinks();
    drawSide();
  }

  function linkCount(id) {
    return c.relations.links.filter(l => l.a === id || l.b === id).length;
  }

  function nodeCenter(id) {
    const n = c.relations.nodes.find(x => x.id === id);
    const w = canvas.clientWidth || 640, h = canvas.clientHeight || 520;
    return { x: n.x * (w - 150) + 70, y: n.y * (h - 60) + 26 };
  }

  function drawLinks() {
    svgEl.replaceChildren();
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    defs.innerHTML = `<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(240,194,123,.65)"/></marker>`;
    svgEl.append(defs);
    for (const l of c.relations.links) {
      const a = nodeCenter(l.a), b = nodeCenter(l.b);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.12;
      const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.12;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', l.style === 'enemy' ? 'rgba(201,80,60,.65)' : l.style === 'ally' ? 'rgba(143,174,125,.65)' : 'rgba(240,194,123,.5)');
      path.setAttribute('stroke-width', '1.8');
      if (l.style === 'secret') path.setAttribute('stroke-dasharray', '5 5');
      path.setAttribute('marker-end', 'url(#arrow)');
      path.style.cursor = 'pointer';
      path.addEventListener('click', (e) => { e.stopPropagation(); editLink(l); });
      svgEl.append(path);
      if (l.label) {
        const tx = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        tx.setAttribute('x', mx); tx.setAttribute('y', my - 3);
        tx.setAttribute('fill', 'rgba(233,220,195,.75)');
        tx.setAttribute('font-size', '10');
        tx.setAttribute('font-family', 'Nunito, sans-serif');
        tx.setAttribute('text-anchor', 'middle');
        tx.textContent = l.label;
        svgEl.append(tx);
      }
    }
  }

  function finishLink(a, b) {
    c.relations.links.push({ id: uid('l_'), a, b, label: 'связь', style: 'neutral' });
    c.saveRelations();
    linkFrom = null;
    canvas.classList.remove('linking');
    draw();
    toastOk('Связь добавлена');
  }

  function editLink(l) {
    const labelI = input(l.label || '');
    const styleI = select([
      { value: 'neutral', label: 'Нейтральная' }, { value: 'ally', label: 'Союз' },
      { value: 'enemy', label: 'Вражда' }, { value: 'secret', label: 'Тайная' },
    ], l.style || 'neutral');
    const m = openModal({
      title: 'Связь', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Подпись', labelI), field('Тип', styleI)),
      foot: [el('button', { class: 'btn danger', onclick: () => { c.relations.links = c.relations.links.filter(x => x.id !== l.id); c.saveRelations(); m.close(); draw(); } }, 'Удалить'),
        el('button', { class: 'btn primary', onclick: () => { l.label = labelI.value; l.style = styleI.value; c.saveRelations(); m.close(); draw(); } }, 'Сохранить')],
    });
  }

  function nodeMenu(e, n) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 2, [
      { icon: 'link', label: 'Связать…', onClick: () => { selected = n.id; startLinkMode(); } },
      { icon: 'edit', label: 'Переименовать', onClick: async () => {
        const v = await promptDialog({ title: 'Имя узла', value: n.name });
        if (v) { n.name = v; c.saveRelations(); draw(); }
      } },
      n.kind === 'npc' ? { icon: 'users', label: 'Открыть карточку', onClick: () => header.navigate('npcs', { id: n.refId }) } : null,
      n.kind === 'hero' ? { icon: 'user', label: 'Открыть лист', onClick: () => header.navigate('heroes', { id: n.refId }) } : null,
      { sep: true },
      { icon: 'trash', label: 'Удалить узел', danger: true, onClick: () => {
        c.relations.nodes = c.relations.nodes.filter(x => x.id !== n.id);
        c.relations.links = c.relations.links.filter(x => x.a !== n.id && x.b !== n.id);
        c.saveRelations(); draw();
      } },
    ].filter(Boolean));
  }

  function drawSide() {
    const sel = c.relations.nodes.find(n => n.id === selected);
    side.replaceChildren(
      el('div', { class: 'panel', style: { padding: '13px' } },
        el('div', { class: 'kicker' }, sel ? 'Выбранный узел' : 'Подсказки'),
        sel ? el('div', { class: 'stack-2' },
          el('div', { class: 'row' }, badge(KINDS[sel.kind]?.label || 'Узел', 'gold'), el('span', { class: 'grow' }), iconBtn('x', 'Снять', () => { selected = null; draw(); })),
          el('div', { style: { fontWeight: '700' } }, sel.name),
          el('div', { class: 'tiny muted' }, `${linkCount(sel.id)} связей`),
          el('div', { class: 'divider' }),
          ...c.relations.links.filter(l => l.a === sel.id || l.b === sel.id).map(l => {
            const otherId = l.a === sel.id ? l.b : l.a;
            const other = c.relations.nodes.find(n => n.id === otherId);
            return el('div', { class: 'row between', style: { fontSize: '11.5px' } },
              el('span', {}, other?.name || '?'), badge(l.label || 'связь', ''),
            );
          }),
          btn('Связать с…', { icon: 'link', size: 'sm', onClick: () => startLinkMode() }),
          btn('Найти в карточке', { icon: 'search', size: 'sm', onClick: () => {
            if (sel.kind === 'npc') header.navigate('npcs', { id: sel.refId });
            else if (sel.kind === 'hero') header.navigate('heroes', { id: sel.refId });
          } }),
        ) : el('div', { class: 'tiny muted' }, 'Выберите узел, чтобы изменить имя, увидеть связи или начать новую. Узлы перетаскиваются мышью; связь создаётся протяжкой между узлами.'),
      ),
      el('div', { class: 'panel', style: { padding: '13px' } },
        el('div', { class: 'kicker' }, 'Легенда'),
        el('div', { class: 'rel-legend' },
          ...Object.entries(KINDS).map(([id, k]) => el('div', { class: 'l' }, el('span', { class: 'dot', style: { width: '8px', height: '8px', borderRadius: '50%', background: { hero: 'var(--gold)', npc: 'var(--sage)', place: 'var(--teal)', faction: 'var(--violet)' }[id] } }), k.label)),
          el('div', { class: 'l' }, el('span', { style: { width: '16px', borderTop: '2px solid var(--sage)' } }), 'союз'),
          el('div', { class: 'l' }, el('span', { style: { width: '16px', borderTop: '2px Solid var(--rose)' } }), 'вражда'),
          el('div', { class: 'l' }, el('span', { style: { width: '16px', borderTop: '2px dashed var(--muted)' } }), 'тайная'),
        ),
      ),
      el('div', { class: 'panel', style: { padding: '13px' } },
        el('div', { class: 'kicker' }, 'Статистика'),
        el('div', { class: 'tiny muted' },
          `Узлов: ${c.relations.nodes.length}`, el('br'), `Связей: ${c.relations.links.length}`, el('br'),
          `Героев: ${c.heroes.length} · НПС: ${c.npcs.length}`,
        ),
        el('div', { class: 'row tight', style: { marginTop: '8px' } },
          btn('Показать игрокам', { icon: 'screen', size: 'xs', onClick: () => header.navigate('table', { mode: 'relations' }) }),
        ),
      ),
    );
  }

  function exportGraph() {
    const data = JSON.stringify({ app: 'emberkeeper', kind: 'relations', ...c.relations }, null, 2);
    const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: 'relations.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toastOk('Граф выгружен');
  }

  // клик по пустому месту — снять выделение / панорама не нужна
  canvas.addEventListener('click', () => {
    if (linkFrom) { linkFrom = null; canvas.classList.remove('linking'); draw(); }
    else if (selected) { selected = null; draw(); }
  });

  requestAnimationFrame(draw);
  const onResize = debounce(draw, 120);
  window.addEventListener('resize', onResize);
  const off = bus.on('npc:changed', () => { ensureDefaultNodes(); draw(); });

  drawSide();
  return {
    destroy() { window.removeEventListener('resize', onResize); off(); },
  };
}
