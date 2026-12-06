// ============================================================
// EmberKeeper · граф связей между героями, НПС, местами и фракциями
// ============================================================

import { el, icon, clamp, uid, debounce } from '../core/util.js';

import { btn, toast, toastOk, toastWarn, openModal, promptDialog, confirmDialog, field, input, select, contextMenu } from '../core/ui.js';
import { App, bus } from '../core/store.js';
import { RELATION_PARENT_KINDS, relationParents, relationHierarchy } from '../core/relations-hierarchy.js';

const KINDS = {
  state: { label: 'Государство', cls: 'state', icon: 'shield' },
  organization: { label: 'Организация', cls: 'organization', icon: 'users' },
  group: { label: 'Группа', cls: 'group', icon: 'users' },
  character: { label: 'Персонаж', cls: 'character', icon: 'user' },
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
  const side = el('div', { class: 'stack-2 rel-sidebar' });
  const hierarchy = el('div', {class:'rel-hierarchy'});
  const board = el('div', {class:'rel-board'}, hierarchy, canvas);
  const search = input('', {type:'search', placeholder:'Найти персонажа или объединение…', 'aria-label':'Поиск по связям', oninput:()=>draw()});
  const viewButton = btn('Граф', {icon:'link', size:'sm', onClick:()=>{ mode = mode === 'tree' ? 'graph' : 'tree'; viewButton.textContent = mode === 'tree' ? 'Граф' : 'Структура'; draw(); }});
  const page = el('div', { class: 'page' },
    el('div', { class: 'panel', style: { padding: '0', overflow: 'hidden' } },
      el('div', { class: 'row between rel-topbar', style: { padding: '10px 14px', borderBottom: '1px solid var(--line-soft)' } },
        el('div', {}, el('div',{class:'rel-heading'},'Карта связей'), el('div',{class:'tiny muted'},'Государства, организации, группы и персонажи')),
        el('div', { class: 'row tight rel-top-actions' },
          btn('Связь', { icon: 'link', size: 'sm', onClick: () => startLinkMode() }),
          btn('Создать', { icon: 'plus', size: 'sm', onClick: () => addNode() }),
          viewButton,
          btn('Разложить граф', { icon: 'sparkles', size: 'sm', onClick: autoLayout }),
          btn('Экспорт', { icon: 'download', size: 'sm', onClick: exportGraph }),
        ),
      ),
      el('div',{class:'rel-searchbar'},icon('search'), search, el('span',{class:'tiny muted'},'Поиск по всем уровням')),
      el('div', { class: 'rel-wrap', style: { padding: '12px' } }, board, side),
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Связи'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'карта интриг')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Создать', { icon: 'plus', size: 'sm', onClick: () => addNode() }),
      btn('Связь', { icon: 'link', size: 'sm', cls: 'primary', onClick: () => startLinkMode() }),
    ),
  );

  let mode = 'tree';
  let selected = null;
  let linkFrom = null;
  let drag = null;
  let pan = null;

  function ensureDefaultNodes() {
    c.relations.nodes = c.relations.nodes || [];
    c.relations.links = c.relations.links || [];
    c.relations.collapsed = c.relations.collapsed || {};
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
    c.relations.nodes = c.relations.nodes.filter(n => !(['hero','npc'].includes(n.kind) && n.refId) || alive.has(n.refId));
    for (const n of c.relations.nodes) { const record = n.kind === 'hero' ? c.hero(n.refId) : n.kind === 'npc' ? c.npc(n.refId) : null; if (record) n.name = record.name; }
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

  function addNode(parent = null) {
    const nameI = input('', { placeholder: 'Название' });
    const kindI = select(Object.entries(KINDS).filter(([id]) => !['hero','npc'].includes(id)).map(([id, v]) => ({ value: id, label: v.label })), parent?.kind === 'state' ? 'organization' : parent && ['organization','faction'].includes(parent.kind) ? 'group' : parent?.kind === 'group' ? 'character' : 'state');
    const m = openModal({
      title: 'Новый узел', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Название', nameI), field('Тип', kindI)),
      foot: [el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => {
          const n = { id: uid('node_'), kind: kindI.value, name: nameI.value.trim() || 'Без имени', refId: null, x: 0.5, y: 0.5 };
          if (parent && (RELATION_PARENT_KINDS[n.kind] || []).includes(parent.kind)) n.parentIds = [parent.id];
          c.relations.nodes.push(n);
          if (n.parentIds?.length) c.relations.collapsed[parent.id] = false;
          selected = n.id;
          c.saveRelations(); m.close(); draw();
        } }, 'Создать')],
    });
  }

  function startLinkMode() {
    if (!selected) return toastWarn('Выберите первый узел');
    linkFrom = selected;
    canvas.classList.add('linking');
    toast('Выберите второй объект, чтобы создать связь');
    draw();
  }

  function autoLayout() {
    const nodes = c.relations.nodes;
    const n = nodes.length;
    if (!n) return;
    // группируем: герои слева, НПС справа, места сверху, фракции снизу
    const groups = { hero: [], npc: [], place: [], faction: [] };
    for (const nd of nodes) (groups[nd.kind] || groups.faction).push(nd);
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
    canvas.style.display = mode === 'graph' ? '' : 'none';
    hierarchy.style.display = mode === 'tree' ? '' : 'none';
    if (mode === 'tree') { drawHierarchy(); drawSide(); return; }
    canvas.querySelectorAll('.rel-node').forEach(n => n.remove());
    const w = canvas.clientWidth || 640, h = canvas.clientHeight || 520;
    for (const n of c.relations.nodes) {
      const q=search.value.trim().toLocaleLowerCase('ru');
      if(q && !`${n.name || ''} ${KINDS[n.kind]?.label || ''}`.toLocaleLowerCase('ru').includes(q)) continue;
      const src = n.kind === 'hero' ? (c.hero(n.refId)?.portrait) : n.kind === 'npc' ? (c.npc(n.refId)?.portrait) : null;
      const node = el('div', {
        'data-node-id': n.id,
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

  function drawHierarchy() {
    const nodes = c.relations.nodes;
    const {roots, children} = relationHierarchy(nodes);
    const q = search.value.trim().toLocaleLowerCase('ru');
    const order = ['state','organization','faction','group','place','hero','npc','character'];
    const sort = arr => [...arr].sort((a,b) => (order.indexOf(a.kind) - order.indexOf(b.kind)) || (a.name || '').localeCompare(b.name || '', 'ru'));
    const matches = n => !q || [n.name, KINDS[n.kind]?.label, ...relationParents(n, nodes).map(p=>p.name)].join(' ').toLocaleLowerCase('ru').includes(q) || (children.get(n.id) || []).some(matches);
    const renderNode = n => {
      const contents = sort(children.get(n.id) || []).filter(matches);
      const allChildren = children.get(n.id) || [];
      const parents = relationParents(n, nodes);
      const expandable = allChildren.length > 0;
      const expanded = expandable && (q || c.relations.collapsed[n.id] === false);
      const record = n.kind === 'hero' ? c.hero(n.refId) : n.kind === 'npc' ? c.npc(n.refId) : null;
      const avatar = record?.portrait ? el('img',{class:'rel-tree-avatar',src:record.portrait,alt:''}) : el('span',{class:'rel-tree-icon'},icon(KINDS[n.kind]?.icon || 'user'));
      const choose = () => {
        if (linkFrom && linkFrom !== n.id) { finishLink(linkFrom,n.id); return; }
        selected = n.id; draw();
      };
      return el('div',{class:`rel-tree-node rel-kind-${n.kind}`+(selected===n.id?' is-selected':'')+(linkFrom===n.id?' is-link-from':''), 'data-node-id':n.id},
        el('div',{class:'rel-tree-head'},
          expandable ? el('button',{class:'rel-expand',type:'button','aria-label':`${expanded?'Свернуть':'Развернуть'} ${n.name}`,'aria-expanded':String(!!expanded),onclick:()=>{c.relations.collapsed[n.id]=!!expanded;c.saveRelations();draw();}},icon('chevron-down')) : el('span',{class:'rel-expand-spacer'}),
          el('button',{class:'rel-tree-select',type:'button','aria-pressed':String(selected===n.id),onclick:choose},
            avatar, el('span',{class:'rel-tree-copy'},el('span',{class:'rel-tree-type'},KINDS[n.kind]?.label || 'Объект'),el('strong',{},n.name || 'Без имени'),
              parents.length>1 ? el('span',{class:'rel-tree-memberships'},`Общее: ${parents.map(p=>p.name).join(' · ')}`) : null)),
          el('span',{class:'rel-tree-meta'}, expandable?`${allChildren.length} внутри`:null,linkCount(n.id)?`${linkCount(n.id)} связ.`:null)),
        expanded ? el('div',{class:'rel-tree-children'},...contents.map(renderNode)) : null);
    };
    const visible = sort(roots).filter(matches);
    const containers = visible.filter(n => ['state','organization','faction','group'].includes(n.kind));
    const people = visible.filter(n => !['state','organization','faction','group'].includes(n.kind));
    const section=(title,description,arr)=>arr.length ? el('section',{class:'rel-tree-section'},el('div',{class:'rel-tree-section-head'},el('div',{},el('h3',{},title),el('span',{},description)),el('span',{class:'rel-tree-count'},String(arr.length))),el('div',{class:'rel-tree-items'},...arr.map(renderNode))) : null;
    hierarchy.replaceChildren(
      el('div',{class:'rel-tree-toolbar'},el('span',{class:'tiny muted'},q?'Найденные объекты и их разделы':'Раскрывайте объединения, чтобы увидеть состав'),
        btn('Раскрыть всё',{size:'xs',onClick:()=>{for(const n of nodes)c.relations.collapsed[n.id]=false;c.saveRelations();draw();}}),
        btn('Свернуть всё',{size:'xs',onClick:()=>{for(const n of nodes)c.relations.collapsed[n.id]=true;c.saveRelations();draw();}})),
      section('Объединения','Государства и независимые или общие объединения',containers),
      section('Вне объединений','Персонажи и места без единственного владельца',people),
      !visible.length ? el('div',{class:'rel-tree-empty'},q?'Ничего не найдено. Попробуйте другое название.':'Пока здесь пусто. Создайте государство или другую организацию.') : null);
  }

  function editMembership(node) {
    const nodes = c.relations.nodes;
    const allowed = RELATION_PARENT_KINDS[node.kind] || [];
    if (!allowed.length) { toastWarn('Этот тип объекта не входит в другие объединения'); return; }
    const candidates = nodes.filter(n => n.id !== node.id && allowed.includes(n.kind)).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
    const picked = new Set(relationParents(node,nodes).map(n=>n.id));
    const list = el('div',{class:'rel-members-list'});
    const query = input('',{type:'search',placeholder:'Найти объединение…','aria-label':'Поиск объединения',oninput:drawCandidates});
    function drawCandidates() {
      const q=query.value.trim().toLocaleLowerCase('ru');
      const found=candidates.filter(n=>`${n.name} ${KINDS[n.kind]?.label || ''}`.toLocaleLowerCase('ru').includes(q));
      list.replaceChildren(...found.map(n=>el('label',{class:'rel-member-option'},el('input',{type:'checkbox',checked:picked.has(n.id) || null,onchange:e=>{if(e.target.checked)picked.add(n.id);else picked.delete(n.id);}}),el('span',{},el('strong',{},n.name),el('small',{},KINDS[n.kind]?.label)))));
      if(!found.length) list.append(el('div',{class:'rel-tree-empty'},candidates.length?'Не найдено':'Сначала создайте подходящее объединение.'));
    }
    drawCandidates();
    const m=openModal({title:'Принадлежность',sub:node.name,size:'md',body:el('div',{class:'stack-2'},el('div',{class:'tiny muted'},'Один родитель — объект будет вложен внутрь. Несколько — останется отдельно с отметкой всех объединений.'),query,list),foot:[btn('Отмена',{onClick:()=>m.close()}),btn('Сохранить',{cls:'primary',onClick:()=>{node.parentIds=[...picked];if(node.parentIds.length===1)c.relations.collapsed[node.parentIds[0]]=false;c.saveRelations();m.close();draw();}})]});
  }

  function editContents(parent) {
    const nodes = c.relations.nodes;
    const candidates = nodes.filter(n => n.id !== parent.id && (RELATION_PARENT_KINDS[n.kind] || []).includes(parent.kind)).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
    const picked = new Set(candidates.filter(n=>relationParents(n,nodes).some(p=>p.id===parent.id)).map(n=>n.id));
    const list = el('div',{class:'rel-members-list'});
    const query = input('',{type:'search',placeholder:'Имя или тип объекта…','aria-label':'Поиск объектов',oninput:drawCandidates});
    function drawCandidates() {
      const q=query.value.trim().toLocaleLowerCase('ru');
      const found=candidates.filter(n=>`${n.name} ${KINDS[n.kind]?.label || ''}`.toLocaleLowerCase('ru').includes(q));
      list.replaceChildren(...found.map(n=>el('label',{class:'rel-member-option'},el('input',{type:'checkbox',checked:picked.has(n.id) || null,onchange:e=>{if(e.target.checked)picked.add(n.id);else picked.delete(n.id);}}),el('span',{},el('strong',{},n.name),el('small',{},KINDS[n.kind]?.label)))));
      if(!found.length)list.append(el('div',{class:'rel-tree-empty'},candidates.length?'Не найдено':'Подходящих объектов пока нет.'));
    }
    drawCandidates();
    const m=openModal({title:'Состав объединения',sub:parent.name,size:'md',body:el('div',{class:'stack-2'},el('div',{class:'tiny muted'},'Отметьте существующие объекты. Если у объекта несколько объединений, он останется отдельно с их отметками.'),query,list),foot:[btn('Отмена',{onClick:()=>m.close()}),btn('Сохранить',{cls:'primary',onClick:()=>{
      for(const n of candidates) {
        const existing=Array.isArray(n.parentIds) ? n.parentIds : [];
        if (existing.includes(parent.id) === picked.has(n.id)) continue;
        n.parentIds=existing.filter(id=>id!==parent.id);
        if(picked.has(n.id))n.parentIds.push(parent.id);
      }
      c.relations.collapsed[parent.id]=false;c.saveRelations();m.close();draw();
    }})]});
  }

  function linkCount(id) {
    return c.relations.links.filter(l => l.a === id || l.b === id).length;
  }

  function nodeCenter(id) {
    const node = [...canvas.querySelectorAll('.rel-node')].find(el => el.dataset.nodeId === id);
    if (!node) return null;
    return {x:node.offsetLeft + node.offsetWidth / 2, y:node.offsetTop + node.offsetHeight / 2};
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
        if (v) { const record = n.kind === 'hero' ? c.hero(n.refId) : n.kind === 'npc' ? c.npc(n.refId) : null; if (record) { record.name = v; if (n.kind === 'hero') c.saveHeroes(); else c.saveNpcs(); } n.name = v; c.saveRelations(); draw(); }
      } },
      n.kind === 'npc' ? { icon: 'users', label: 'Открыть карточку', onClick: () => header.navigate('npcs', { id: n.refId }) } : null,
      n.kind === 'hero' ? { icon: 'user', label: 'Открыть лист', onClick: () => header.navigate('heroes', { id: n.refId }) } : null,
      { sep: true },
      !(['hero','npc'].includes(n.kind) && n.refId) ? { icon: 'trash', label: 'Удалить узел', danger: true, onClick: async () => {
        if (!await confirmDialog({title:'Удалить объект?', text:'Связи этого объекта будут удалены. Вложенные объекты сохранятся и станут независимыми.', danger:true, ok:'Удалить'})) return;
        c.relations.nodes = c.relations.nodes.filter(x => x.id !== n.id);
        for (const other of c.relations.nodes) if (Array.isArray(other.parentIds)) other.parentIds = other.parentIds.filter(id => id !== n.id);
        delete c.relations.collapsed[n.id]; if (selected === n.id) selected = null;
        c.relations.links = c.relations.links.filter(x => x.a !== n.id && x.b !== n.id);
        c.saveRelations(); draw();
      } } : null,
    ].filter(Boolean));
  }

  function drawSide() {
    const sel = c.relations.nodes.find(n => n.id === selected);
    side.classList.toggle('has-selection', !!sel);
    const parents = sel ? relationParents(sel,c.relations.nodes) : [];
    const parentKinds = sel ? RELATION_PARENT_KINDS[sel.kind] || [] : [];
    const canContain = sel && Object.values(RELATION_PARENT_KINDS).some(kinds=>kinds.includes(sel.kind));
    side.replaceChildren(
      el('div',{class:'rel-side-panel'},
        el('div',{class:'rel-side-kicker'},sel?'ВЫБРАННЫЙ ОБЪЕКТ':'КАК ЭТО РАБОТАЕТ'),
        sel ? el('div',{class:'stack-2'},
          el('div',{class:'rel-side-title'},el('span',{class:`rel-side-emblem rel-kind-${sel.kind}`},icon(KINDS[sel.kind]?.icon || 'user')),el('div',{},el('small',{},KINDS[sel.kind]?.label || 'Объект'),el('strong',{},sel.name))),
          el('div',{class:'rel-side-label'},'ПРИНАДЛЕЖНОСТЬ'),
          parents.length ? el('div',{class:'rel-parent-chips'},...parents.map(p=>el('button',{type:'button',class:'rel-parent-chip',onclick:()=>{selected=p.id;draw();}},p.name))) : el('div',{class:'tiny muted'},'Не состоит в объединении'),
          parentKinds.length ? btn('Изменить принадлежность',{icon:'edit',size:'sm',onClick:()=>editMembership(sel)}) : null,
          canContain ? btn('Добавить внутрь',{icon:'plus',size:'sm',onClick:()=>addNode(sel)}) : null,
          canContain ? btn('Состав: выбрать существующих',{icon:'users',size:'sm',onClick:()=>editContents(sel)}) : null,
          el('div',{class:'rel-side-label'},`СВЯЗИ · ${linkCount(sel.id)}`),
          ...c.relations.links.filter(l=>l.a===sel.id||l.b===sel.id).map(l=>{const other=c.relations.nodes.find(n=>n.id===(l.a===sel.id?l.b:l.a));return el('button',{class:'rel-link-row',type:'button',onclick:()=>editLink(l)},el('span',{class:`rel-link-dot rel-link-${l.style||'neutral'}`}),el('span',{},el('strong',{},other?.name || '?'),el('small',{},l.label || 'связь')),icon('edit'));}),
          linkFrom ? btn('Отменить связь',{size:'sm',onClick:()=>{linkFrom=null;canvas.classList.remove('linking');draw();}}) : btn('Связать с…',{icon:'link',size:'sm',onClick:()=>startLinkMode()}),
          el('div',{class:'rel-side-actions'},
            ['hero','npc'].includes(sel.kind) && sel.refId ? btn('Открыть лист',{icon:'user',size:'xs',onClick:()=>header.navigate(sel.kind==='hero'?'heroes':'npcs',{id:sel.refId})}) : null,
            btn('Ещё',{size:'xs',onClick:e=>nodeMenu(e,sel)})),
        ) : el('div',{class:'rel-help'},el('p',{},'Создавайте государства, организации и группы, затем добавляйте их содержимое.'),el('p',{},'Выберите объект, чтобы изменить принадлежность и увидеть его связи.'),el('p',{},'Если объект относится к нескольким объединениям, он остаётся снаружи — с отметкой каждого.')),
      ),
      el('div',{class:'rel-side-panel'},el('div',{class:'rel-side-kicker'},'ОБОЗНАЧЕНИЯ'),
        el('div',{class:'rel-type-legend'},...['state','organization','group','hero','npc','place'].map(id=>el('div',{class:`rel-legend-item rel-kind-${id}`},el('span',{},icon(KINDS[id].icon)),KINDS[id].label))),
        el('div',{class:'rel-side-label'},'ТИПЫ СВЯЗЕЙ'),
        el('div',{class:'rel-link-legend'},el('span',{},el('i',{class:'rel-link-dot rel-link-ally'}),'Союз'),el('span',{},el('i',{class:'rel-link-dot rel-link-enemy'}),'Вражда'),el('span',{},el('i',{class:'rel-link-dot rel-link-secret'}),'Тайная'))),
      el('div',{class:'rel-side-footer'},el('span',{},`${c.relations.nodes.length} объектов · ${c.relations.links.length} связей`),btn('Игрокам',{icon:'screen',size:'xs',onClick:()=>header.navigate('table',{mode:'relations'})})));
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
  const offHero = bus.on('hero:changed', () => { ensureDefaultNodes(); draw(); });

  drawSide();
  return {
    destroy() { window.removeEventListener('resize', onResize); off(); offHero(); },
  };
}
