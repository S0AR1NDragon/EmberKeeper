// ============================================================
// EmberKeeper · утилиты
// ============================================================

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  // кнопка без явного типа внутри формы отправила бы её — по умолчанию «button»
  if (tag === 'button' && !('type' in (attrs || {}))) node.type = 'button';
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function svg(name, cls = 'i') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-' + name);
  s.append(use);
  return s;
}

export function icon(name, cls = 'i', style = null) {
  const s = svg(name, cls);
  if (style) Object.assign(s.style, style);
  return s;
}

// Иллюстрированные значки разделов; рабочие управляющие пиктограммы остаются SVG.
export const ART_ICONS = {
  home: 'home', map: 'map', clash: 'clash', screen: 'screen', user: 'user', users: 'users',
  link: 'link', book: 'book', skull: 'skull', scroll: 'scroll', sparkles: 'sparkles',
  image: 'image', dice: 'dice', clock: 'clock', settings: 'settings', chest: 'chest',
  shield: 'shield', star: 'star', 'gen-tavern': 'gen-tavern', 'gen-city': 'gen-city',
  'gen-dungeon': 'gen-dungeon', 'gen-quest': 'scroll', 'gen-weather': 'image',
  'gen-name': 'user', 'gen-shop': 'chest', 'gen-relic': 'sparkles', 'gen-voice': 'user',
  'gen-land': 'map', 'gen-trinket': 'star', 'gen-gossip': 'users',
};
export function artIcon(name) {
  const asset = ART_ICONS[name];
  if (!asset) return icon(name);
  const line = icon(name, 'i section-icon-line');
  const src = `assets/img/ui-art/${asset}.png`;
  const image = el('img', {
    class: 'art-icon', src, alt: '', 'aria-hidden': 'true',
    onerror: e => { e.currentTarget.remove(); line.classList.add('image-fallback'); },
  });
  const wrapper = el('span', { class: 'section-icon', 'aria-hidden': 'true' }, image, line);
  // Пути фиксированы реестром ART_ICONS; CSS-маска повторяет прозрачность рисунка.
  let maskSrc = src;
  try { maskSrc = new URL(src, document.baseURI).href; } catch { /* document without a hierarchical base */ }
  wrapper.style.setProperty('--art-icon-mask', `url("${maskSrc}")`);
  image.addEventListener('error', () => wrapper.classList.add('art-icon-missing'));
  return wrapper;
}

export const uid = (prefix = '') =>
  prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

// NaN и не-числа прижимаются к нижней границе: иначе NaN утекает в размеры,
// проценты полосок здоровья и координаты на карте
export const clamp = (v, a, b) => {
  const n = Number(v);
  return Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));
};
export const lerp = (a, b, t) => a + (b - a) * t;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function debounce(fn, ms = 250) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  return d;
}

export function throttle(fn, ms = 60) {
  let last = 0, timer = null, lastArgs;
  return (...a) => {
    lastArgs = a;
    const now = performance.now();
    if (now - last >= ms) { last = now; fn(...a); }
    else if (!timer) {
      timer = setTimeout(() => { timer = null; last = performance.now(); fn(...lastArgs); }, ms - (now - last));
    }
  };
}

export function deepClone(v) {
  if (typeof structuredClone === 'function') { try { return structuredClone(v); } catch {} }
  return JSON.parse(JSON.stringify(v));
}

export function fmtDate(ts, withTime = false) {
  if (!ts) return '—';
  const d = new Date(ts);
  const opts = withTime
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' };
  return d.toLocaleDateString('ru-RU', opts);
}

export function fmtRelative(ts) {
  if (!ts) return 'никогда';
  const diff = Date.now() - ts;
  if (diff < 60e3) return 'только что';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} мин назад`;
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} ч назад`;
  if (diff < 7 * 86400e3) return `${Math.floor(diff / 86400e3)} дн назад`;
  return fmtDate(ts);
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function colorFromString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hues = [14, 32, 48, 88, 140, 172, 198, 232, 268, 312, 344];
  return `hsl(${hues[h % hues.length]} 46% 48%)`;
}

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export function signed(n) { return (n > 0 ? '+' : '') + n; }
export function mod(score) { return Math.floor((Number(score) - 10) / 2); }

export function rollDie(sides, rng = Math.random) { return 1 + Math.floor(rng() * sides); }
export function rollDice(count, sides, bonus = 0, rng = Math.random) {
  const rolls = Array.from({ length: Math.max(1, count | 0) }, () => rollDie(sides, rng));
  return { rolls, total: rolls.reduce((a, b) => a + b, 0) + bonus, bonus };
}
export function randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
export function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
export function pickMany(arr, n) {
  const copy = arr.slice(), out = [];
  while (copy.length && out.length < n) out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  return out;
}
export function party(heroes, fallbackSize = 4, fallbackLevel = 3) {
  if (heroes?.length) {
    const lv = heroes.map(h => clamp(parseInt(h.level) || 1, 1, 20));
    return { count: heroes.length, avgLevel: Math.round(lv.reduce((a, b) => a + b, 0) / lv.length) };
  }
  return { count: fallbackSize, avgLevel: fallbackLevel };
}

// «1, 2, 5–7» из массива чисел
export function compressRanges(nums) {
  const s = [...new Set(nums)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(i === j ? String(s[i]) : `${s[i]}–${s[j]}`);
    i = j;
  }
  return out.join(', ');
}

export function download(filename, data, type = 'application/json') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function fileToDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

// GIFs must remain intact: a canvas conversion would flatten their animation.
export function isGifSource(src) {
  return typeof src === 'string' && (/^data:image\/gif(?:;|,)/i.test(src) || /\.gif(?:[?#]|$)/i.test(src));
}

/**
 * Картинка → dataURL, уменьшенная до maxDim по большей стороне.
 * Портреты и фоны попадают в IndexedDB и в экспорт кампании:
 * 4 МБ с телефона превращаются в ~60 КБ и не раздувают бэкап.
 * При любой ошибке (нет canvas, битый файл) отдаём исходный dataURL.
 */
export async function imageToDataURL(file, maxDim = 720, quality = 0.82) {
  const raw = await fileToDataURL(file);
  if (/^data:[^,]*;base64,R0lGOD(?:dh|lh)/i.test(raw)) return raw.replace(/^data:[^,]*/i, 'data:image/gif;base64');
  if (isGifSource(raw)) return raw;
  if (!/^data:image\//.test(raw)) return raw;
  try {
    // декодирование может не дать ни onload, ни onerror (битый файл, отмена) —
    // поэтому страхуемся таймаутом, иначе диалог висит вечно
    const img = await new Promise((res, rej) => {
      const i = new Image();
      const t = setTimeout(() => rej(new Error('decode timeout')), 1500);
      i.onload = () => { clearTimeout(t); res(i); };
      i.onerror = () => { clearTimeout(t); rej(new Error('decode failed')); };
      i.src = raw;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    if (scale >= 1 && raw.length < 300_000) return raw;      // уже маленькая
    const w = Math.max(1, Math.round((img.width || maxDim) * scale));
    const h = Math.max(1, Math.round((img.height || maxDim) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return raw;
    ctx.drawImage(img, 0, 0, w, h);
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const out = canvas.toDataURL(type, quality);
    return out.length < raw.length ? out : raw;
  } catch {
    return raw;
  }
}

export function readTextFile(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsText(file, 'utf-8');
  });
}

export function chooseFile({ accept = '*/*', multiple = false } = {}) {
  return new Promise(res => {
    const input = el('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    document.body.append(input);
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      input.remove();
      res(multiple ? files : files[0] || null);
    });
    input.click();
  });
}

// простой хеш для сравнения картинок
export function hashString(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function pluralizeRu(n, forms) { return plural(n, ...forms); }

// снапшот-дата для отчётов
export function todayISO() { return new Date().toISOString().slice(0, 10); }
export function nowISO() { return new Date().toISOString(); }
