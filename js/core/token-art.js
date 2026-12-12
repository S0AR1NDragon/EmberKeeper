// Общая геометрия и металлическая рамка карты и редактора токенов.
export function tokenRole(token) {
  if (['hero', 'enemy', 'ally', 'neutral', 'object'].includes(token.role)) return token.role;
  if (token.type === 'player') return 'hero';
  if (token.type === 'npc') return 'neutral';
  return 'enemy';
}

export function tokenShape(token) {
  const role = tokenRole(token);
  return role === 'hero' ? 'hexagon' : role === 'enemy' ? 'circle' : role === 'object' ? 'square' : 'octagon';
}

export function tokenPath(ctx, shape, cx, cy, radius) {
  ctx.beginPath();
  if (shape === 'circle') ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  else {
    const sides = shape === 'hexagon' ? 6 : shape === 'octagon' ? 8 : 4;
    const angle = shape === 'hexagon' ? -Math.PI / 2 : -Math.PI / 2 + Math.PI / sides;
    for (let i = 0; i < sides; i++) {
      const a = angle + i * Math.PI * 2 / sides;
      const x = cx + Math.cos(a) * radius, y = cy + Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }
  ctx.closePath();
}

export const FRAME_STYLES = [
  { value: 'metal', label: 'Кованый металл' },
  { value: 'solid', label: 'Одноцветная' },
  { value: 'wood', label: 'Резное дерево' },
  { value: 'stone', label: 'Древний камень' },
  { value: 'crystal', label: 'Магический кристалл' },
];
// Настройка рамки листа применяется только к связанным фишкам героя.
export function sanitizeHeroFramePatch(patch) {
  const out={};
  if(typeof patch?.frameColor==='string' && /^#[0-9a-f]{6}$/i.test(patch.frameColor))out.frameColor=patch.frameColor;
  if(FRAME_STYLES.some(style=>style.value===patch?.frameStyle))out.frameStyle=patch.frameStyle;
  return out;
}
export function heroFrameSettings(hero,maps=[]) {
  const token=(Array.isArray(maps)?maps:[]).flatMap(map=>map?.tokens||[]).find(t=>t.type==='player'&&t.refId===hero?.id);
  const own=sanitizeHeroFramePatch(hero),legacy=sanitizeHeroFramePatch(token);
  const fallback=/^#[0-9a-f]{6}$/i.test(hero?.color||'')?hero.color:'#d99b4a';
  return {frameColor:own.frameColor||legacy.frameColor||(/^#[0-9a-f]{6}$/i.test(token?.color||'')?token.color:fallback),frameStyle:own.frameStyle||legacy.frameStyle||'metal'};
}
export function applyHeroFrameToTokens(maps,heroId,patch) {
  if(!heroId)return false;
  const values=sanitizeHeroFramePatch(patch);let changed=false;
  for(const map of Array.isArray(maps)?maps:[])for(const token of map?.tokens||[]){
    if(token.type!=='player'||token.refId!==heroId)continue;
    for(const [key,value] of Object.entries(values))if(token[key]!==value){token[key]=value;changed=true;}
  }
  return changed;
}

export const SPECIAL_FRAMES = [
  { value: 'none', label: 'Без особой рамки', shape: null },
  { value: 'boss-dragon', label: 'Босс · Драконий металл', shape: 'circle' },
  { value: 'boss-skull', label: 'Босс · Костяной владыка', shape: 'circle' },
  { value: 'npc-royal', label: 'НПС · Королевская', shape: 'octagon' },
  { value: 'npc-arcane', label: 'НПС · Тайная магия', shape: 'octagon' },
  { value: 'boss-infernal', label: 'Босс · Адское пламя', shape: 'circle', size: 3.71 },
  { value: 'boss-necromancer', label: 'Босс · Некромант', shape: 'circle', size: 3.536 },
  { value: 'boss-spider', label: 'Босс · Паутина', shape: 'circle', size: 3.546 },
  { value: 'boss-abyss', label: 'Босс · Глубины', shape: 'circle', size: 3.36 },
  { value: 'boss-warlord', label: 'Босс · Военачальник', shape: 'circle', size: 3.657 },
  { value: 'ally-forest', label: 'Союзник · Лесные цветы', shape: 'octagon', size: 2.964 },
  { value: 'ally-celestial', label: 'Союзник · Небесная', shape: 'octagon', size: 3.369 },
  { value: 'ally-druid', label: 'Союзник · Друид', shape: 'octagon', size: 2.949 },
  { value: 'ally-knight', label: 'Союзник · Рыцарь', shape: 'octagon', size: 3.17 },
  { value: 'ally-moon', label: 'Союзник · Лунная ночь', shape: 'octagon', size: 3.072 },
  { value: 'boss-plague', label: 'Босс · Чумной доктор', shape: 'circle', size: 3.689 },
  { value: 'boss-vampire', label: 'Босс · Вампир', shape: 'circle', size: 3.647 },
  { value: 'boss-glacier', label: 'Босс · Ледяной владыка', shape: 'circle', size: 3.6 },
  { value: 'boss-clockwork', label: 'Босс · Механизм', shape: 'circle', size: 3.821 },
  { value: 'boss-void', label: 'Босс · Пустота', shape: 'circle', size: 3.926 },
  { value: 'ally-ocean', label: 'Союзник · Морская', shape: 'octagon', size: 3.188 },
  { value: 'ally-dwarven', label: 'Союзник · Дворфийская', shape: 'octagon', size: 3.145 },
  { value: 'ally-sun', label: 'Союзник · Солнечная', shape: 'octagon', size: 3.024 },
  { value: 'ally-bard', label: 'Союзник · Бард', shape: 'octagon', size: 2.979 },
  { value: 'ally-arcane', label: 'Союзник · Волшебник', shape: 'octagon', size: 3.213 },
];
export function specialFrameOptions(token) {
  const shape = tokenShape(token);
  return SPECIAL_FRAMES.filter(frame => !frame.shape || frame.shape === shape);
}
// Artwork assets have different opening sizes. The portrait and the outer
// ornament must be sized independently: scaling the portrait by each image's
// historical `size` leaves a visible gap inside newer, thicker frames.
const FRAME_OPENING = Object.freeze({
  'boss-dragon': .662, 'boss-skull': .578, 'npc-royal': .644, 'npc-arcane': .628,
  'boss-infernal': .619, 'boss-necromancer': .616, 'boss-spider': .659, 'boss-abyss': .653,
  'boss-warlord': .584, 'boss-plague': .584, 'boss-vampire': .650, 'boss-glacier': .613,
  'boss-clockwork': .559, 'boss-void': .600, 'ally-forest': .750, 'ally-celestial': .666,
  'ally-druid': .694, 'ally-knight': .634, 'ally-moon': .681, 'ally-ocean': .637,
  'ally-dwarven': .684, 'ally-sun': .688, 'ally-bard': .716, 'ally-arcane': .644,
});
export const SPECIAL_FRAME_OUTER_DIAMETER = 2.05;
function selectedSpecialFrame(token) {
  return SPECIAL_FRAMES.find(f => f.value === token.specialFrame && f.shape && f.shape === tokenShape(token));
}
// Boss ornament is visual only: it does not increase the creature's occupied cells.
export function specialFrameVisualScale(token) {
  const frame = selectedSpecialFrame(token);
  return !frame ? 1 : frame.value.startsWith('boss-') ? 1.4 : 1.25;
}
export function specialFramePortraitRadius(token, radius) {
  const frame = selectedSpecialFrame(token);
  if (!frame) return radius;
  const opening = FRAME_OPENING[frame.value] || .70;
  const shapeInset = frame.shape === 'octagon' ? Math.cos(Math.PI / 8) : 1;
  return radius * specialFrameVisualScale(token) * Math.max(.72, (opening * SPECIAL_FRAME_OUTER_DIAMETER / 2 + .025) / shapeInset);
}

export const REMAINS_STYLES = [
  { value: 'remains', label: 'Обычные кости', group: 'medium', scale: 1.32 },
  { value: 'remains-humanoid-2', label: 'Разрозненные кости', group: 'medium', scale: 1.02 },
  { value: 'remains-humanoid-3', label: 'Древние кости', group: 'medium', scale: 1.02 },
  { value: 'remains-beast-1', label: 'Кости зверя', group: 'large', scale: 1.02 },
  { value: 'remains-beast-2', label: 'Кости рогатого зверя', group: 'large', scale: 1.02 },
  { value: 'remains-titan-1', label: 'Кости дракона', group: 'huge', scale: 1.02 },
  { value: 'remains-titan-2', label: 'Кости чудовища', group: 'huge', scale: 1.02 },
];
export function remainsStyle(token) {
  const picked = REMAINS_STYLES.find(s => s.value === token.remainsStyle);
  if (picked) return picked;
  const group = (Number(token.cells) || 1) >= 3 ? 'huge' : (Number(token.cells) || 1) >= 2 ? 'large' : 'medium';
  const options = REMAINS_STYLES.filter(s => s.group === group);
  let hash = 2166136261;
  for (const ch of String(token.id || token.name || '')) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return options[(hash >>> 0) % options.length];
}

export const REMAINS_ROTATIONS = [
  { value: 'auto', label: 'Случайное положение' },
  ...Array.from({ length: 8 }, (_, i) => ({ value: String(i * 45), label: `${i * 45}°` })),
];
export function remainsRotation(token) {
  if (typeof token.remainsRotation === 'number' && Number.isFinite(token.remainsRotation)) {
    return ((token.remainsRotation % 360) + 360) % 360;
  }
  let hash = 2166136261;
  for (const ch of `rotation:${token.id || token.name || ''}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return ((hash >>> 0) % 8) * 45;
}

export const REMAINS_FLIPS = [
  { value: 'auto', label: 'Случайное отражение' },
  { value: 'none', label: 'Без отражения' },
  { value: 'horizontal', label: 'По горизонтали' },
  { value: 'vertical', label: 'По вертикали' },
  { value: 'both', label: 'По обеим осям' },
];
export function remainsFlip(token) {
  const choices = ['none', 'horizontal', 'vertical', 'both'];
  if (choices.includes(token.remainsFlip)) return token.remainsFlip;
  let hash = 2166136261;
  for (const ch of `flip:${token.id || token.name || ''}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  // Используем старшие биты, чтобы отражение не повторяло закономерность поворота.
  return choices[(hash >>> 16) % choices.length];
}

const specialFrameCache = new Map();
export function drawSpecialFrame(ctx, token, cx, cy, r, onReady = null) {
  const frame = selectedSpecialFrame(token);
  if (!frame || typeof Image === 'undefined') return false;
  let entry = specialFrameCache.get(frame.value);
  if (!entry) {
    const image = new Image();
    entry = { image, ready: false, failed: false, listeners: new Set() };
    specialFrameCache.set(frame.value, entry);
    image.onload = () => { entry.ready = true; for (const fn of entry.listeners) fn(); entry.listeners.clear(); };
    image.onerror = () => { entry.failed = true; for (const fn of entry.listeners) fn(); entry.listeners.clear(); };
    image.src = `assets/img/frames/${frame.value}.png`;
  }
  if (!entry.ready && !entry.failed && onReady) entry.listeners.add(onReady);
  if (entry.ready) {
    const size = r * SPECIAL_FRAME_OUTER_DIAMETER * specialFrameVisualScale(token);
    ctx.drawImage(entry.image, cx - size / 2, cy - size / 2, size, size);
    return true;
  }
  return false;
}

export const AURA_STYLES = [
  { value: 'magic', label: 'Магическое сияние' },
  { value: 'darkness', label: 'Тьма' },
  { value: 'tentacles', label: 'Щупальца' },
  { value: 'fire', label: 'Огонь' },
  { value: 'frost', label: 'Мороз' },
  { value: 'radiance', label: 'Священный свет' },
  { value: 'storm', label: 'Гроза и молнии' },
  { value: 'nature', label: 'Сила природы' },
  { value: 'poison', label: 'Ядовитый туман' },
  { value: 'mist', label: 'Магический туман · область' },
  { value: 'fill', label: 'Цветная заливка' },
  { value: 'bubble', label: 'Мерцающий пузырь' },
  { value: 'barrier', label: 'Волшебный купол' },
];

function metalColor(hex, target, amount) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return '#' + c.map((v, i) => Math.round(v + (target[i] - v) * amount).toString(16).padStart(2, '0')).join('');
}

export function tokenFrame(ctx, shape, cx, cy, r, color, style = 'metal') {
  ctx.save();
  ctx.lineJoin = 'round';
  const base = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#b08948';
  if (style === 'solid') {
    tokenPath(ctx, shape, cx, cy, r);
    ctx.strokeStyle = base; ctx.lineWidth = Math.max(2, r * .15); ctx.stroke();
    ctx.restore(); return;
  }
  if (style === 'wood' || style === 'stone' || style === 'crystal') {
    const light = metalColor(base, [255, 255, 255], style === 'crystal' ? .72 : .38);
    const dark = metalColor(base, [0, 0, 0], .72);
    const grad = ctx.createLinearGradient(cx-r, cy-r, cx+r, cy+r);
    grad.addColorStop(0, light); grad.addColorStop(.4, base); grad.addColorStop(.72, dark); grad.addColorStop(1, light);
    tokenPath(ctx, shape, cx, cy, r); ctx.strokeStyle = dark; ctx.lineWidth = Math.max(3, r * .26); ctx.stroke();
    tokenPath(ctx, shape, cx, cy, r); ctx.strokeStyle = grad; ctx.lineWidth = Math.max(2, r * .19); ctx.stroke();
    tokenPath(ctx, shape, cx, cy, r * .90); ctx.strokeStyle = light; ctx.lineWidth = Math.max(.6, r * .025); ctx.stroke();
    if (r >= 14) {
      // Фактура остаётся окрашиваемой: жилки дерева, сколы камня и грани кристалла.
      ctx.save();
      if (style === 'wood') {
        for (let j = 0; j < 3; j++) {
          tokenPath(ctx, shape, cx, cy, r * (.95 + j * .035));
          ctx.setLineDash([Math.max(2, r * (.13 + j * .03)), Math.max(1, r * .055)]);
          ctx.lineWidth = Math.max(.5, r * .012); ctx.strokeStyle = j === 1 ? light : dark; ctx.stroke();
        }
      } else if (style === 'stone') {
        tokenPath(ctx, shape, cx, cy, r * 1.035);
        ctx.setLineDash([Math.max(1, r * .055), Math.max(2, r * .13)]);
        ctx.lineWidth = Math.max(.6, r * .025); ctx.strokeStyle = light; ctx.stroke();
      } else {
        tokenPath(ctx, shape, cx, cy, r * 1.04);
        ctx.setLineDash([Math.max(2, r * .15), Math.max(1, r * .06)]);
        ctx.lineWidth = Math.max(.7, r * .03); ctx.strokeStyle = light; ctx.stroke();
      }
      ctx.restore();
      const n = style === 'wood' ? 18 : style === 'stone' ? 12 : 8;
      const sides = shape === 'hexagon' ? 6 : shape === 'octagon' ? 8 : shape === 'square' ? 4 : 0;
      const start = shape === 'hexagon' ? -Math.PI / 2 : -Math.PI / 2 + (sides ? Math.PI / sides : 0);
      for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n;
        // Радиус пересечения луча с гранью правильного многоугольника.
        const angle = sides ? ((a - start + Math.PI * 8) % (Math.PI * 2 / sides)) - Math.PI / sides : 0;
        const dist = sides ? r * Math.cos(Math.PI / sides) / Math.cos(angle) : r;
        const x = cx + Math.cos(a) * dist, y = cy + Math.sin(a) * dist;
        ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * r * .07, y - Math.sin(a) * r * .07);
        ctx.lineTo(x + Math.cos(a + (style === 'wood' ? .08 : .2)) * r * .07, y + Math.sin(a + (style === 'wood' ? .08 : .2)) * r * .07);
        ctx.strokeStyle = style === 'crystal' ? light : dark; ctx.lineWidth = Math.max(.6, r * .025); ctx.stroke();
      }
    }
    ctx.restore(); return;
  }
  const light = metalColor(base, [255, 255, 255], .75);
  const shine = metalColor(base, [255, 255, 255], .46);
  const dark = metalColor(base, [0, 0, 0], .72);
  const deep = metalColor(base, [0, 0, 0], .88);
  const line = (radius, width, stroke) => {
    tokenPath(ctx, shape, cx, cy, radius);
    ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.stroke();
  };
  // Толстая кованая основа, затем полированная поверхность с отражениями.
  line(r, Math.max(2.8, r * .25), 'rgba(8,7,7,.9)');
  const metal = ctx.createLinearGradient(cx - r * .7, cy - r, cx + r * .7, cy + r);
  for (const [at, col] of [[0, light], [.12, shine], [.28, base], [.42, dark], [.52, shine], [.62, base], [.82, dark], [1, deep]]) metal.addColorStop(at, col);
  line(r, Math.max(2.2, r * .19), metal);
  // Кромки фасок и тонкая тень создают ощущение толщины на любом масштабе.
  const bevel = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
  bevel.addColorStop(0, light); bevel.addColorStop(.42, shine); bevel.addColorStop(1, deep);
  line(r * 1.065, Math.max(.6, r * .028), bevel);
  line(r * .91, Math.max(.8, r * .042), deep);
  line(r * .875, Math.max(.55, r * .022), shine);
  // Заклёпки на гранях; на мелких фишках они не превращаются в шум.
  if (r >= 16) {
    const count = shape === 'circle' ? 4 : shape === 'hexagon' ? 6 : shape === 'octagon' ? 8 : 4;
    const offset = shape === 'circle' ? -Math.PI / 2 : shape === 'hexagon' ? -Math.PI / 2 : -Math.PI / 2 + Math.PI / count;
    const distance = shape === 'circle' ? r : r * Math.cos(Math.PI / count);
    const dot = Math.max(1, r * .034);
    for (let i = 0; i < count; i++) {
      const angle = offset + (i + (shape === 'circle' ? 0 : .5)) * 2 * Math.PI / count;
      const x = cx + Math.cos(angle) * distance, y = cy + Math.sin(angle) * distance;
      ctx.beginPath(); ctx.arc(x, y, dot * 1.35, 0, Math.PI * 2); ctx.fillStyle = deep; ctx.fill();
      ctx.beginPath(); ctx.arc(x - dot * .18, y - dot * .22, dot * .7, 0, Math.PI * 2); ctx.fillStyle = light; ctx.fill();
    }
  }
  ctx.restore();
}

// Аура — декоративная и не является источником света или зрения.
export const AURA_COLORS = {
  magic: '#a777e8', darkness: '#60417e', tentacles: '#8258a7',
  fire: '#f07522', frost: '#7cd7f1', radiance: '#f2c65e',
  storm: '#74bfff', nature: '#86cf60', poison: '#99d843',
  mist: '#8b7ae8', fill: '#70a3a2', bubble: '#8bdce7', barrier: '#66bfff',
};

export function auraSuggestedColor(previousStyle, previousColor, nextStyle) {
  const prior = AURA_COLORS[previousStyle] || '#70a3a2';
  return !previousColor || previousColor.toLowerCase() === prior || previousColor.toLowerCase() === '#70a3a2'
    ? (AURA_COLORS[nextStyle] || AURA_COLORS.magic) : previousColor;
}

// Независимые прозрачные слои движутся с разной скоростью и направлением.
export const AURA_LAYERS = {
  magic: [{ id: 'magic', speed: .45, alpha: .95, scale: 1.25 }, { id: 'layer-mist', speed: -.24, alpha: .38 }],
  darkness: [{ id: 'darkness', speed: -.4, alpha: .9, scale: 1.16 }, { id: 'layer-mist', speed: .23, alpha: .62 }],
  tentacles: [{ id: 'tentacles', speed: .34, alpha: .9, scale: 1.1, wave: true }, { id: 'layer-tentacles', speed: -.45, alpha: .75, wave: true }, { id: 'layer-mist', speed: .22, alpha: .3 }],
  fire: [{ id: 'fire', speed: .38, alpha: .9, scale: 1.2, wave: true }, { id: 'layer-fire', speed: -.28, alpha: .75 }],
  frost: [{ id: 'frost', speed: .38, alpha: .95, scale: 1.16 }, { id: 'layer-frost', speed: -.25, alpha: .8 }],
  radiance: [{ id: 'layer-light', speed: -.48, alpha: .65 }, { id: 'radiance-ring', speed: .52, alpha: .95, scale: 1.23 }, { id: 'small-feathers', speed: -.85, alpha: .95, scale: 1.06 }],
  storm: [{ id: 'storm', speed: .52, alpha: .92, scale: 1.15, wave: true }, { id: 'layer-frost', speed: -.48, alpha: .55 }],
  nature: [{ id: 'nature', speed: .38, alpha: .95, scale: 1.2 }, { id: 'nature', speed: -.17, alpha: .2, scale: .8 }],
  poison: [{ id: 'poison', speed: -.4, alpha: .9, scale: 1.2, wave: true }, { id: 'poison', speed: .22, alpha: .32, scale: .82 }],
  mist: [{ id: 'mist', speed: .35, alpha: .72, scale: 1.08, wave: true }, { id: 'layer-mist', speed: -.22, alpha: .35 }],
  bubble: [{ id: 'bubble', speed: .38, alpha: .95, scale: 1.08 }, { id: 'layer-light', speed: -.19, alpha: .22 }],
  barrier: [{ id: 'barrier', speed: .38, alpha: .9, scale: 1.055 }, { id: 'layer-frost', speed: -.2, alpha: .3 }],
  fill: [],
};
export const AURA_GROUNDS = Object.fromEntries(Object.keys(AURA_LAYERS).filter(kind => kind !== 'fill').map(kind => [kind, kind === 'bubble' || kind === 'barrier' ? kind : `ground-${kind}`]));
export const AURA_IMAGES = Object.fromEntries([...new Set([...Object.values(AURA_LAYERS).flat().map(layer => layer.id), ...Object.values(AURA_GROUNDS)])]
  .map(id => [id, `assets/img/auras/${id}.png`]));
const auraImages = new Map();
const tintedAuras = new Map();
function auraImage(id, onReady) {
  if (typeof Image === 'undefined') return null;
  let entry = auraImages.get(id);
  // В сменившемся окружении (второе окно или тестовый Image) старые объекты не переиспользуются.
  if (entry && !(entry.image instanceof Image)) { auraImages.delete(id); entry = null; }
  if (!entry) {
    const image = new Image();
    entry = { image, ready: false, failed: false, listeners: new Set() };
    auraImages.set(id, entry);
    image.onload = () => { entry.ready = true; for (const fn of entry.listeners) fn(); entry.listeners.clear(); };
    image.onerror = () => { entry.failed = true; for (const fn of entry.listeners) fn(); entry.listeners.clear(); };
    image.src = AURA_IMAGES[id];
  }
  if (!entry.ready && !entry.failed && onReady) entry.listeners.add(onReady);
  return entry.ready ? entry.image : null;
}
// Прогрев общих слоёв, чтобы первое заклинание не начиналось с заглушки.
export function primeAuraStyles(styles) {
  for (const kind of styles) {
    if (AURA_GROUNDS[kind]) auraImage(AURA_GROUNDS[kind]);
    for (const layer of AURA_LAYERS[kind] || []) auraImage(layer.id);
  }
}
function coloredAura(image, id, kind, color) {
  if (!color || color.toLowerCase() === AURA_COLORS[kind] || typeof document === 'undefined') return image;
  const key = `${id}:${kind}:${color}`;
  if (tintedAuras.has(key)) return tintedAuras.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || image.width; canvas.height = image.naturalHeight || image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.width || !canvas.height) return image;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = .46; ctx.fillStyle = color; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (tintedAuras.size >= 32) tintedAuras.delete(tintedAuras.keys().next().value);
  tintedAuras.set(key, canvas);
  return canvas;
}
export function auraMotion(time, kind, layer = 0) {
  const t = time / 1000;
  const config = (AURA_LAYERS[kind] || AURA_LAYERS.magic)[layer] || AURA_LAYERS.magic[0];
  const flicker = kind === 'storm' ? .60 + .40 * Math.abs(Math.sin(t * 5.5 + layer)) : .90 + .10 * Math.sin(t * 1.8 + layer);
  return { rotation: (t * config.speed) % (2 * Math.PI), scale: config.scale || .96, alpha: config.alpha * flicker };
}

// Плавное искажение отдельных полос создаёт движение щупалец, а не масштабирование всей картинки.
function drawWavyLayer(ctx, image, size, time) {
  const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
  if (!w || !h) return;
  const strips = 32, sh = h / strips, dh = size / strips;
  for (let i = 0; i < strips; i++) {
    const displacement = Math.sin(i / strips * Math.PI * 3 + time / 580) * size * .03;
    ctx.drawImage(image, 0, i * sh, w, sh + .5, -size / 2 + displacement, -size / 2 + i * dh, size, dh + .5);
  }
}

export function drawTokenAura(ctx, cx, cy, radius, style, color, time = 0, onReady = null, options = {}) {
  const r = Math.max(2, Math.min(radius, 2000));
  const kind = AURA_LAYERS[style] ? style : 'magic';
  const base = /^#[0-9a-f]{6}$/i.test(color || '') ? color : AURA_COLORS[kind];
  const opacity = typeof options.opacity === 'number' && Number.isFinite(options.opacity) ? Math.max(0, Math.min(1, options.opacity)) : 1;
  ctx.save(); ctx.translate(cx, cy);
  // Художественные слои свободно выходят за радиус; точную границу показывает пунктир.
  // Обрезка полем зрения игроков задаётся снаружи, в рендерере карты.
  // Подложка индивидуальна для каждого эффекта; чистая заливка остаётся цветом.
  if (kind === 'fill') {
    ctx.globalAlpha = opacity * (.34 + .16 * (.5 + .5 * Math.sin(time / 500)));
    ctx.fillStyle = base; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  } else {
    const groundId = AURA_GROUNDS[kind];
    const ground = auraImage(groundId, onReady);
    if (ground) {
      const texture = coloredAura(ground, groundId, kind, base);
      // Изображения пузыря и барьера также являются их подложкой: не накладываем дубликат.
      if (groundId !== kind) {
        ctx.save(); ctx.rotate((-time / 35000) % (2 * Math.PI)); ctx.globalAlpha = opacity * .38;
        ctx.drawImage(texture, -r * 1.04, -r * 1.04, r * 2.08, r * 2.08);
        ctx.restore();
      }
    }
  }
  let painted = kind === 'fill';
  AURA_LAYERS[kind].forEach((layer, index) => {
    const image = auraImage(layer.id, onReady);
    if (!image) return;
    const motion = auraMotion(time, kind, index);
    const texture = coloredAura(image, layer.id, kind, base);
    ctx.save(); ctx.rotate(motion.rotation); ctx.globalAlpha = opacity * motion.alpha;
    const size = r * 2 * motion.scale;
    if (layer.wave) drawWavyLayer(ctx, texture, size, time);
    else ctx.drawImage(texture, -size / 2, -size / 2, size, size);
    ctx.restore(); painted = true;
  });
  if (!painted) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, base + '00'); g.addColorStop(.65, base + '20'); g.addColorStop(1, base + '00');
    ctx.globalAlpha = opacity; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  }
  if (options.dashed) {
    ctx.beginPath(); ctx.arc(0, 0, Math.max(0, r - 1.5), 0, Math.PI * 2);
    ctx.setLineDash([Math.max(3, r * .055), Math.max(3, r * .04)]);
    ctx.lineWidth = Math.max(1.2, Math.min(3, r * .016));
    ctx.strokeStyle = base; ctx.globalAlpha = (typeof options.dashOpacity === 'number' && Number.isFinite(options.dashOpacity) ? Math.max(0, Math.min(1, options.dashOpacity)) : 1) * .95; ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
}

// Изображение самого токена имеет приоритет; старые привязанные токены
// без собственного изображения берут его из листа героя или НПС.
export function linkedTokenImage(token, campaign) {
  if (token.image) return token.image;
  if (!campaign || !token.refId) return '';
  if (token.type === 'player') {
    const hero = campaign.heroes?.find(h => h.id === token.refId);
    return hero?.tokenImage || hero?.portrait || '';
  }
  if (token.type === 'npc') return campaign.npcs?.find(n => n.id === token.refId)?.portrait || '';
  return '';
}
