// ============================================================
// EmberKeeper · UI-кит: тосты, модалки, дроверы, меню, палитра
// ============================================================

import { el, icon, initials, colorFromString, clamp, debounce } from './util.js';

const LAYER = {
  modal: () => document.getElementById('layer-modals'),
  drawer: () => document.getElementById('layer-drawers'),
  menu: () => document.getElementById('layer-menus'),
  toast: () => document.getElementById('layer-toasts'),
};

// ---------------- тосты ----------------
export function toast(msg, { type = 'info', ms = 3200 } = {}) {
  const host = LAYER.toast();
  if (!host) return;
  const map = { info: 'flame', ok: 'check', warn: 'bolt', err: 'x' };
  const t = el('div', { class: `toast ${type}` },
    icon(map[type] || 'flame'),
    el('div', { class: 't' }, msg),
    el('button', { class: 'x', onclick: () => close() }, icon('x', 'i', { width: '13px', height: '13px' }))
  );
  let done = false;
  const close = () => {
    if (done) return; done = true;
    t.classList.add('out');
    setTimeout(() => t.remove(), 220);
  };
  host.append(t);
  if (ms > 0) setTimeout(close, ms);
  return close;
}

export const toastOk = (m) => toast(m, { type: 'ok' });
export const toastErr = (m) => toast(m, { type: 'err', ms: 4200 });
export const toastWarn = (m) => toast(m, { type: 'warn' });

// Easter egg for spelling variants of the name, without matching unrelated long words.
export function isZarkanName(name) {
  const translit = { з:'z', а:'a', р:'r', к:'k', н:'n', с:'s', в:'v', е:'e', и:'i', о:'o', у:'u', х:'h', м:'m', т:'t', л:'l', д:'d', г:'g', я:'ya', й:'i', ц:'ts', ш:'sh', ч:'ch', ё:'yo', ю:'yu', ь:'', ъ:'' };
  const words = String(name ?? '').toLowerCase().normalize('NFKC').match(/[a-zа-яё]+/gu) || [];
  return words.some(word => {
    const value = [...word].map(ch => translit[ch] ?? ch).join('');
    const target = 'zarkan';
    if (!value.startsWith('z') || Math.abs(value.length - target.length) > 1) return false;
    let i=0, j=0, edits=0;
    while (i<value.length && j<target.length) {
      if (value[i]===target[j]) { i++; j++; continue; }
      if (++edits>1) return false;
      if (value.length>=target.length) i++;
      if (value.length<=target.length) j++;
    }
    return edits + (value.length-i) + (target.length-j) <= 1;
  });
}
export function zarkanNotice(name) {
  if (!isZarkanName(name) || !document.body) return;
  document.querySelector('.npc-name-notice')?.remove();
  const notice = el('div', { class: 'npc-name-notice', role: 'status', 'aria-live': 'assertive' },
    el('div', { class: 'npc-name-notice-card' }, 'Пошел нахуй Заркан'));
  document.body.append(notice);
  setTimeout(() => notice.remove(), 5000);
}

// ---------------- модалки ----------------
let modalStack = [];

export function openModal({
  title = '', sub = '', body = null, foot = null, size = '',
  dismissible = true, onClose = null, className = '', headExtra = null,
}) {
  const layer = LAYER.modal();
  const scrim = el('div', { class: 'scrim', onclick: () => dismissible && close() });
  const head = el('div', { class: 'modal-head' });
  if (title) {
    head.append(el('div', {},
      el('div', { class: 'ttl' }, title),
      sub ? el('div', { class: 'sub' }, sub) : null
    ));
  }
  if (headExtra) head.append(headExtra);
  head.append(el('button', {
    class: 'btn ghost icon sm x', 'aria-label': 'Закрыть', onclick: () => close(),
  }, icon('x')));

  const bodyEl = el('div', { class: 'modal-body' });
  if (body) bodyEl.append(body);
  const footEl = foot ? el('div', { class: 'modal-foot' }, foot) : null;
  const box = el('div', { class: `modal ${size} ${className}`.trim(), role: 'dialog', 'aria-modal': 'true' }, head, bodyEl, footEl);
  const host = el('div', { class: 'modal-host', style: { position: 'absolute', inset: '0' } }, scrim, box);
  layer.append(host);

  let closed = false;
  const onKey = (e) => {
    if (e.key === 'Escape' && dismissible) { e.stopPropagation(); close(); }
  };
  const close = (result) => {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onKey, true);
    host.remove();
    modalStack = modalStack.filter(m => m !== api);
    if (onClose) onClose(result);
  };
  const api = { close, body: bodyEl, head, box, el: host, setFoot(f) { if (footEl) { footEl.replaceWith(f); } else box.append(f); } };
  modalStack.push(api);
  document.addEventListener('keydown', onKey, true);

  // фокус на первом поле
  requestAnimationFrame(() => {
    const f = bodyEl.querySelector('input, textarea, select, button.primary');
    if (f) f.focus({ preventScroll: true });
  });
  return api;
}

export function closeTopModal() {
  const m = modalStack[modalStack.length - 1];
  if (m) { m.close(); return true; }
  return false;
}
export const hasModal = () => modalStack.length > 0;

// ---------------- подтверждение ----------------
export function confirmDialog({ title = 'Подтвердить?', text = '', ok = 'Да', cancel = 'Отмена', danger = false } = {}) {
  return new Promise(resolve => {
    let result = false;
    const m = openModal({
      title, size: 'sm',
      body: el('div', { class: 'small', style: { color: 'var(--ink-2)' } }, text),
      foot: [
        el('button', { class: 'btn', onclick: () => m.close() }, cancel),
        el('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => { result = true; m.close(); } }, ok),
      ],
      onClose: () => resolve(result),
    });
  });
}

// ---------------- ввод строки ----------------
export function promptDialog({ title = 'Введите значение', label = '', value = '', placeholder = '', ok = 'Сохранить', multiline = false } = {}) {
  return new Promise(resolve => {
    const input = multiline
      ? el('textarea', { class: 'textarea', placeholder, rows: 5 })
      : el('input', { class: 'input', placeholder, value });
    if (multiline) input.value = value;
    let result = null;
    const field = el('div', { class: 'field' }, label ? el('label', {}, label) : null, input);
    const m = openModal({
      title, size: 'sm',
      body: field,
      foot: [
        el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: submit }, ok),
      ],
      onClose: () => resolve(result),
    });
    function submit() { result = input.value.trim(); m.close(); }
    input.addEventListener('keydown', e => {
      if (!multiline && e.key === 'Enter') { e.preventDefault(); submit(); }
      if (multiline && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
    });
  });
}

// ---------------- дровер ----------------
export function openDrawer({ title = '', sub = '', body = null, foot = null, side = 'right', width = '', onClose = null } = {}) {
  const layer = LAYER.drawer();
  const scrim = el('div', { class: 'scrim', onclick: () => close() });
  const head = el('div', { class: 'drawer-head' },
    el('div', {},
      el('div', { class: 'ttl' }, title),
      sub ? el('div', { class: 'tiny muted' }, sub) : null
    ),
    el('button', { class: 'btn ghost icon sm', style: { marginLeft: 'auto' }, 'aria-label': 'Закрыть', onclick: () => close() }, icon('x'))
  );
  const bodyEl = el('div', { class: 'drawer-body' });
  if (body) bodyEl.append(body);
  const footEl = foot ? el('div', { class: 'drawer-foot' }, foot) : null;
  const box = el('div', { class: `drawer ${side === 'left' ? 'left' : ''}`, role: 'dialog' }, head, bodyEl, footEl);
  if (width) box.style.width = width;
  const host = el('div', { style: { position: 'absolute', inset: '0' } }, scrim, box);
  layer.append(host);

  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    host.remove();
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  // иначе каждый открытый/закрытый ящик оставлял висеть перехватчик Esc
  return {
    close() { document.removeEventListener('keydown', onKey, true); close(); },
    body: bodyEl, box, head,
    setTitle(t) { const n = head.querySelector('.ttl'); if (n) n.textContent = t; },
  };
}

// ---------------- контекстное меню ----------------
export function contextMenu(x, y, items) {
  closeMenus();
  const layer = LAYER.menu();
  const menu = el('div', { class: 'ctxmenu' });
  for (const it of items) {
    if (it === '-' || it.sep) { menu.append(el('div', { class: 'sep' })); continue; }
    menu.append(el('button', {
      class: it.danger ? 'danger' : '',
      onclick: (e) => { e.stopPropagation(); closeMenus(); it.onClick?.(); },
    }, it.icon ? icon(it.icon) : null, it.label));
  }
  menu.style.left = '0px';
  menu.style.top = '0px';
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  const px = clamp(x, 8, window.innerWidth - r.width - 8);
  const py = clamp(y, 8, window.innerHeight - r.height - 8);
  menu.style.left = px + 'px';
  menu.style.top = py + 'px';
  const dismiss = (e) => {
    if (!menu.contains(e.target)) closeMenus();
  };
  setTimeout(() => document.addEventListener('pointerdown', dismiss), 0);
  // Esc закрывает меню через closeTopMenu (см. main.js) — здесь capture-перехватчик
  // висел до выбора пункта и глушил Esc у карты
  menu.__cleanup = () => document.removeEventListener('pointerdown', dismiss);
  return menu;
}

export function closeMenus() {
  const layer = LAYER.menu();
  if (!layer) return;
  Array.from(layer.children).forEach(c => { c.__cleanup?.(); c.remove(); });
  document.querySelectorAll('.ctxmenu').forEach(c => { c.__cleanup?.(); c.remove(); });
}

// ---------------- тултипы (нативный title + аккуратные атрибуты) ----------------
export function tip(node, text) {
  if (!text) return node;
  node.setAttribute('title', text);
  return node;
}

// ---------------- общие элементы ----------------

export function btn(label, { icon: ic = null, cls = '', onClick = null, title = '', size = '', iconOnly = false, disabled = false } = {}) {
  const b = el('button', {
    class: `btn ${cls} ${size}`.trim(),
    type: 'button',
    title: title || (iconOnly ? label : ''),
    'aria-label': iconOnly ? label : null,
    disabled: disabled || null,
  }, ic ? icon(ic) : null, iconOnly ? null : label);
  if (onClick) {
    // асинхронная кнопка блокируется на время работы: двойной клик
    // не создаёт две кампании и не удаляет дважды
    b.addEventListener('click', async (e) => {
      if (b.dataset.busy === '1') return;
      const out = onClick(e);
      if (out && typeof out.then === 'function') {
        b.dataset.busy = '1';
        b.classList.add('busy');
        try { await out; } finally { delete b.dataset.busy; b.classList.remove('busy'); }
      }
    });
  }
  return b;
}

export function iconBtn(ic, title, onClick, cls = 'ghost') {
  return el('button', { class: `btn ${cls} icon`, type: 'button', title, 'aria-label': title, onclick: onClick }, icon(ic));
}

export function badge(text, tone = '') {
  return el('span', { class: `badge ${tone}` }, text);
}

export function chips(items, { value = null, multi = false, onPick = null, className = '' } = {}) {
  const host = el('div', { class: `chips ${className}` });
  let selected = multi ? new Set(value || []) : value;
  const render = () => {
    host.replaceChildren(...items.map(it => {
      const id = it.id ?? it;
      const labelText = it.label ?? it;
      const n = it.n != null ? el('span', { class: 'n' }, String(it.n)) : null;
      const on = multi ? selected.has(id) : selected === id;
      return el('button', {
        class: `chip ${on ? 'on' : ''}`, type: 'button',
        onclick: () => {
          if (multi) {
            if (selected.has(id)) selected.delete(id); else selected.add(id);
          } else selected = on && !it.keep ? null : id;
          render();
          onPick?.(multi ? [...selected] : selected, it);
        },
      }, labelText, n);
    }));
  };
  render();
  host.getValue = () => multi ? [...selected] : selected;
  host.setValue = (v) => { selected = multi ? new Set(v || []) : v; render(); };
  return host;
}

export function segmented(items, { value = null, onPick = null, gold = false } = {}) {
  const host = el('div', { class: `seg ${gold ? 'gold' : ''}` });
  let sel = value;
  const render = () => {
    host.replaceChildren(...items.map(it => {
      const id = it.id ?? it;
      return el('button', {
        class: sel === id ? 'on' : '', type: 'button', title: it.title || '',
        onclick: () => { sel = id; render(); onPick?.(id, it); },
      }, it.icon ? icon(it.icon) : null, it.label ?? it);
    }));
  };
  render();
  host.getValue = () => sel;
  host.setValue = (v) => { sel = v; render(); };
  return host;
}

export function emptyState({ icon: ic = 'scroll', title = 'Пусто', text = '', actions = [] } = {}) {
  return el('div', { class: 'empty' },
    icon(ic),
    el('div', { class: 'big' }, title),
    text ? el('div', { class: 'small' }, text) : null,
    actions.length ? el('div', { class: 'actions' }, ...actions) : null,
  );
}

export function avatar(name, { src = null, size = '', cls = '' } = {}) {
  const a = el('div', {
    class: `avatar ${size} ${cls}`,
    style: src ? {} : { background: `linear-gradient(135deg, ${colorFromString(name || '?')}, ${shade(colorFromString(name || '?'))})` },
  }, src ? el('img', { src, alt: '' }) : initials(name));
  return a;
}

function shade(hsl) {
  try {
    const m = hsl.match(/hsl\((\d+)\s+(\d+)%\s+(\d+)%\)/);
    if (!m) return hsl;
    return `hsl(${m[1]} ${m[2]}% ${Math.max(18, +m[3] - 22)}%)`;
  } catch { return hsl; }
}

export function field(label, control, { hint = '', cls = '' } = {}) {
  return el('div', { class: `field ${cls}` },
    label ? el('label', {}, label) : null,
    control,
    hint ? el('div', { class: 'tiny faint' }, hint) : null,
  );
}

export function input(value = '', attrs = {}) {
  return el('input', { class: 'input', value, ...attrs });
}
export function textarea(value = '', attrs = {}) {
  const t = el('textarea', { class: 'textarea', ...attrs });
  t.value = value;
  return t;
}
export function select(options, value = null, attrs = {}) {
  const s = el('select', { class: 'select', ...attrs });
  for (const o of options) {
    const opt = el('option', { value: o.value ?? o, disabled: o.disabled || null }, o.label ?? o);
    if (String(o.value ?? o) === String(value ?? '')) opt.selected = true;
    s.append(opt);
  }
  return s;
}

export function searchInput(placeholder, onChange, { cls = '' } = {}) {
  const i = el('input', { class: `input ${cls}`, placeholder, type: 'search' });
  const d = debounce(v => onChange(v), 160);
  i.addEventListener('input', () => d(i.value.trim()));
  return i;
}

export function statPill(label, value, tone = '') {
  return el('div', { class: `badge ${tone}`, style: { flexDirection: 'column', alignItems: 'flex-start', padding: '5px 10px', borderRadius: '10px', gap: '1px' } },
    el('span', { style: { fontSize: '9px', letterSpacing: '.1em', opacity: '.7', textTransform: 'uppercase' } }, label),
    el('span', { style: { fontSize: '13px' } }, String(value)),
  );
}

// копирование
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toastOk('Скопировано');
    return true;
  } catch {
    try {
      const ta = el('textarea', { style: { position: 'fixed', opacity: '0' } });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toastOk('Скопировано');
      return true;
    } catch { toastErr('Не удалось скопировать'); return false; }
  }
}

// простая форма из описаний полей
export function form(fields, { columns = 1 } = {}) {
  const host = el('div', { class: 'grid', style: { gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` } });
  const controls = {};
  for (const f of fields) {
    if (f.type === 'row') { host.append(el('div', { class: 'row', style: { gridColumn: '1 / -1' } }, ...f.children)); continue; }
    let c;
    if (f.type === 'textarea') c = textarea(f.value, f.attrs);
    else if (f.type === 'select') c = select(f.options, f.value, f.attrs);
    else if (f.type === 'checkbox') c = el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: f.value || null, ...f.attrs }), f.labelText || '');
    else if (f.type === 'custom') c = f.control;
    else c = input(f.value, { type: f.type || 'text', placeholder: f.placeholder || '', ...f.attrs });
    if (f.type !== 'checkbox') controls[f.name] = c;
    else controls[f.name] = c.querySelector('input');
    const node = el('div', { class: 'field', style: f.span ? { gridColumn: `1 / -1` } : {} },
      f.type !== 'checkbox' && f.label ? el('label', {}, f.label) : null, c);
    host.append(node);
  }
  host.values = () => {
    const o = {};
    for (const [k, c] of Object.entries(controls)) o[k] = c.type === 'checkbox' ? c.checked : c.value;
    return o;
  };
  return host;
}
