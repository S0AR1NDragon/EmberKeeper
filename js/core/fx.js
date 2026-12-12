// ============================================================
// EmberKeeper · фабрика аватарок и иконок предметов (без внешних ассетов)
// ============================================================

import { svg } from './util.js';

const PALETTES = [
  ['#3a2a1c', '#c8913f'], ['#1e2f2c', '#6fb0aa'], ['#2c1f2e', '#a487c9'],
  ['#2f2418', '#8fae7d'], ['#33191b', '#c96a6a'], ['#1c2633', '#7b9dd4'],
  ['#2e2a16', '#c9a227'], ['#33221a', '#d99b4a'], ['#22271e', '#9bb87a'],
  ['#2a1e1a', '#e08a5a'],
];

const SKIN = ['#e6b48c', '#c98f63', '#9a6643', '#6f4a33', '#d9a679', '#b57b52', '#f0c9a3'];
const HAIR = ['#2b1d14', '#4a3020', '#6b4a2f', '#8a5a32', '#b87333', '#3a2a20', '#1f1a17', '#c9b28a', '#7a3b2e'];
const EYE = ['#3b2a1a', '#2a3b2a', '#2a2a3b', '#4a3a22', '#1f2a33'];

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s || '').length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const rnd = (seed, i) => {
  let x = (seed ^ (i * 2654435761)) >>> 0;
  x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0;
  return x / 4294967296;
};
const pick = (arr, seed, i) => arr[Math.floor(rnd(seed, i) * arr.length) % arr.length];

/**
 * Портрет персонажа — рисованная геральдическая эмблема, а не «лицо из шариков»:
 * щит с градиентом, металлическая окантовка, лавровые ветви и символ класса
 * (меч, посох, лук, лира, череп…). Узнаваемо, аккуратно и без внешних файлов.
 */

// классы и их символы: подпись ищется в имени/роде/классе персонажа
const CLASSES = [
  { id: 'warrior', re: /воин|боец|паладин|варвар|борец|рыцар|fighter|paladin|barbarian|warrior|knight/i, label: 'Воин', colors: ['#3a2418', '#8c4a2a'], metal: '#f0c27b' },
  { id: 'rogue', re: /плут|вор|мошен|ассасин|разбойник|rogue|thief|assassin/i, label: 'Плут', colors: ['#1c2230', '#3d4d66'], metal: '#cfd8e6' },
  { id: 'mage', re: /маг|волшеб|чарод|колдун|ведьм|бард|wizard|sorcer|warlock|mage/i, label: 'Маг', colors: ['#241c38', '#4a3a78'], metal: '#d9c2ff' },
  { id: 'cleric', re: /жрец|клер|паладин|монах|друид|cleric|monk|druid|priest/i, label: 'Жрец', colors: ['#2a2412', '#6b5a24'], metal: '#ffe9a8' },
  { id: 'ranger', re: /следопыт|рейнджер|охотник|ranger|hunter/i, label: 'Следопыт', colors: ['#1b2a1c', '#3f6b3a'], metal: '#bfe0a8' },
  { id: 'bard', re: /бард|певец|сказит|bard|minstrel/i, label: 'Бард', colors: ['#331f2c', '#7a3f66'], metal: '#f5c9df' },
  { id: 'monster', re: /дракон|демон|тифл|исчад|тролль|орк|гоблин|лич|вампир|demon|dragon|orc|goblin|litch|vampire/i, label: 'Чудовище', colors: ['#2a1414', '#6b2020'], metal: '#e8a08c' },
];
const FALLBACK = [
  ['#2a2119', '#57432c'], ['#1d2626', '#33585a'], ['#241d2e', '#4a3a5e'],
  ['#2b2318', '#5c4a24'], ['#2a1c1c', '#5e3030'], ['#1c2230', '#3b4c68'],
];

/** стабильный хеш строки: по нему выбираются цвета эмблемы */
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s || '').length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const GLYPHS = {
  // меч остриём вниз
  warrior: (m) => `<g stroke="${m}" stroke-width="5.5" stroke-linecap="round" fill="none">
      <path d="M80 40v56"/><path d="M63 54h34"/><path d="M80 96v14"/><path d="M70 110h20"/></g>`,
  // два кинжала крест-накрест
  rogue: (m) => `<g stroke="${m}" stroke-width="4.6" stroke-linecap="round" fill="none">
      <path d="M58 44l28 60M102 44L74 104"/><path d="M52 52l10-8M108 52l-10-8"/></g>`,
  // магический посох со звездой
  mage: (m) => `<g stroke="${m}" stroke-width="4.6" fill="none" stroke-linecap="round">
      <path d="M80 46v66"/><path d="M80 40l5 9 10 2-7 7 2 10-10-5-10 5 2-10-7-7 10-2z" fill="${m}" stroke-width="2.4"/></g>`,
  // молот/солнце веры
  cleric: (m) => `<g stroke="${m}" stroke-width="4.6" stroke-linecap="round" fill="none">
      <circle cx="80" cy="66" r="15"/><path d="M80 40v-6M80 98v6M54 66h-6M112 66h6M62 48l-4-4M102 48l4-4M62 84l-4 4M102 84l4 4"/></g>`,
  // лук со стрелой
  ranger: (m) => `<g stroke="${m}" stroke-width="4.6" fill="none" stroke-linecap="round">
      <path d="M98 42c-26 14-26 34 0 52"/><path d="M98 42l-38 26 38 26"/><path d="M56 68h52"/><path d="M104 62l6 6-6 6"/></g>`,
  // лира
  bard: (m) => `<g stroke="${m}" stroke-width="4.4" fill="none" stroke-linecap="round">
      <path d="M64 44v34a16 16 0 0 0 32 0V44"/><path d="M64 44h32"/><path d="M72 52v30M80 52v34M88 52v30"/><path d="M80 100v8"/></g>`,
  // череп чудовища
  monster: (m) => `<g stroke="${m}" stroke-width="4.4" fill="none" stroke-linecap="round">
      <path d="M80 38c-13 0-22 9-22 21v10l-5 8 6 4v10h10l3 6 8-4 8 4 3-6h10V70l-5-4 5-8v-10c0-12-9-21-22-21z"/>
      <circle cx="71" cy="62" r="2.6" fill="${m}"/><circle cx="89" cy="62" r="2.6" fill="${m}"/></g>`,
  // герб: щит с мечом и полумесяцем
  hero: (m) => `<g stroke="${m}" stroke-width="4.6" fill="none" stroke-linecap="round">
      <path d="M56 46h48v30c0 22-16 32-24 38-8-6-24-16-24-38z"/><path d="M80 56v44"/><path d="M70 66h20"/><circle cx="80" cy="94" r="4" fill="${m}"/></g>`,
};

// «строгий» стиль: та же эмблема, но приглушённая и без цветных градиентов
const isCompact = () => {
  try { return document.documentElement.dataset.icons === 'compact'; } catch { return false; }
};

export function portraitDataURL(name, { kind = 'human', cls = '' } = {}) {
  const text = `${name || ''} ${cls || ''} ${kind || ''}`;
  const seed = hashStr(text || 'безымянный');
  const klass = CLASSES.find((k) => k.re.test(text));
  const [bg1, bg2] = klass ? klass.colors : FALLBACK[seed % FALLBACK.length];
  const metal = klass ? klass.metal : ['#f0c27b', '#cfd8e6', '#bfe0a8', '#d9c2ff'][seed % 4];
  const glyph = GLYPHS[klass ? klass.id : 'hero'];
  const compact = isCompact();
  const bgA = compact ? '#1a1714' : bg1, bgB = compact ? '#241f19' : bg2;
  const ink = compact ? '#cbb9a2' : metal;
  const w = 160, h = 160;
  const id = 'e' + (seed % 100000);
  const shield = 'M80 26c14 6 24 7 30 7v40c0 26-14 42-30 51-16-9-30-25-30-51V33c6 0 16-1 30-7z';

  const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="a${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${bgA}"/><stop offset="1" stop-color="${bgB}"/>
    </linearGradient>
    <linearGradient id="m${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff8ec" stop-opacity=".95"/>
      <stop offset=".45" stop-color="${ink}" stop-opacity=".9"/>
      <stop offset="1" stop-color="${ink}" stop-opacity=".55"/>
    </linearGradient>
    <radialGradient id="g${id}" cx=".5" cy=".32" r=".8">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".22"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#a${id})"/>
  <rect width="${w}" height="${h}" fill="url(#g${id})"/>
  <g opacity=".13" stroke="#fff" stroke-width="1.1" fill="none">
    <circle cx="80" cy="80" r="62"/><circle cx="80" cy="80" r="52"/>
  </g>
  <g opacity=".16" fill="#fff">
    <circle cx="26" cy="24" r="1.8"/><circle cx="136" cy="36" r="1.2"/>
    <circle cx="120" cy="16" r="1"/><circle cx="38" cy="140" r="1.4"/><circle cx="126" cy="132" r="1.1"/>
  </g>
  <path d="${shield}" fill="rgba(0,0,0,.22)" transform="translate(2.5,3)"/>
  <path d="${shield}" fill="url(#a${id})" stroke="url(#m${id})" stroke-width="3.4" stroke-linejoin="round"/>
  <path d="${shield}" fill="none" stroke="url(#m${id})" stroke-width="1.1" opacity=".7" transform="translate(0,0) scale(.93,.93) translate(6,6)"/>
  <g opacity=".9">${glyph(ink)}</g>
  <path d="M44 118c-10 6-16 14-18 22" stroke="url(#m${id})" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".55"/>
  <path d="M116 118c10 6 16 14 18 22" stroke="url(#m${id})" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".55"/>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
}

export function portraitSvg(name, opts = {}) {
  const img = document.createElement('img');
  img.src = portraitDataURL(name, opts);
  img.alt = '';
  img.loading = 'lazy';
  return img;
}

/** стилизованная миникартинка для токена, если нет изображения */
export function tokenEmblem(name, { kind = 'human', size = 128 } = {}) {
  return portraitDataURL(name || '?', { kind });
}

/** данные для иконок предметов: символ, подпись, цвет */
export const PROPS = {
  chest: { label: 'Сундук', color: '#b08948' },
  door: { label: 'Дверь', color: '#8a6a4a' },
  stairs: { label: 'Лестница', color: '#9c8b78' },
  bed: { label: 'Кровать', color: '#8fae7d' },
  fire: { label: 'Костёр', color: '#e28a4a' },
  barrel: { label: 'Бочка', color: '#a07a52' },
  potion: { label: 'Зелье', color: '#6fb0aa' },
  weapon: { label: 'Оружие', color: '#b7a794' },
  trap: { label: 'Ловушка', color: '#c96a6a' },
  quest: { label: 'Квест', color: '#f0c27b' },
  note: { label: 'Заметка', color: '#e9dcc3' },
  grave: { label: 'Могила', color: '#6f6f78' },
  rune: { label: 'Магическая руна', color: '#a777e8' },
  crystal: { label: 'Кристалл', color: '#70b9e2' },
  skeleton: { label: 'Скелет', color: '#cbbda6' },
  portal: { label: 'Портал', color: '#7c8ce5' },
  cage: { label:'Клетка', color:'#8b8a80' },
  altar: { label:'Алтарь', color:'#aaa69a' },
  coffin_closed: { label:'Гроб закрытый', color:'#aaa69a' },
  coffin_open: { label:'Гроб открытый', color:'#aaa69a' },
  coffin_upright: { label:'Гроб у стены', color:'#aaa69a' },
  column_whole: { label:'Колонна', color:'#aaa69a' },
  column_broken: { label:'Разрушенная колонна', color:'#aaa69a' },
  pillar_square: { label:'Квадратная колонна 1×1', color:'#aaa69a' },
  pillar_round: { label:'Круглая колонна 1×1', color:'#aaa69a' },
  pillar_broken: { label:'Обломок колонны 1×1', color:'#aaa69a' },
  torch_lit: { label:'Факел горящий', color:'#d78b42' },
  torch_out: { label:'Факел потухший', color:'#938779' },
  torch_floor: { label:'Факел на полу', color:'#938779' },
  web: { label:'Паутина', color:'#cbc6b9' },
  statue: {label:'Статуя',color:'#aaa69a'}, fountain: {label:'Фонтан',color:'#6b919b'},
  library: {label:'Книжная полка',color:'#a07a52'}, workbench: {label:'Рабочий стол',color:'#a07a52'},
  dining_table: {label:'Обеденный стол',color:'#a07a52'}, chains: {label:'Цепи и кандалы',color:'#938779'},
  crates: {label:'Ящики и бочки',color:'#a07a52'}, sacks: {label:'Мешки',color:'#a07a52'},
  floor_rune: {label:'Руническая мозаика',color:'#b08948'}, ritual: {label:'Ритуальный стол',color:'#b08948'},
  blood: {label:'Пятно крови',color:'#8a3432'}, puddle: {label:'Лужа',color:'#728a83'},
  cracks: {label:'Трещины',color:'#938779'}, moss: {label:'Мох',color:'#718168'},
  rubble: {label:'Завал',color:'#938779'}, ruins: {label:'Каменные обломки',color:'#938779'},
  debris: {label:'Развалины',color:'#938779'}, bones: {label:'Кости',color:'#cbbda6'},
};

// Готовые иллюстрации для предметов карты. Пользовательское изображение имеет приоритет.
export const PROP_ART = Object.fromEntries(['chest', 'door', 'stairs', 'bed', 'fire', 'barrel', 'potion', 'weapon', 'trap', 'grave', 'quest', 'note', 'rune', 'crystal', 'skeleton', 'portal']
  .map(id => [id, `assets/img/props/${id}.jpg`]));
// Top-down assets for dungeon maps; user-supplied art always takes priority.
export const DUNGEON_PROP_ART = {
  chest:'assets/img/dungeon/props/chest.webp', rune:'assets/img/dungeon/props/rune.webp',
  portal:'assets/img/dungeon/props/portal.webp', stairs:'assets/img/dungeon/props/stairs.webp',
  trap:'assets/img/dungeon/props/trap.webp', door:'assets/img/dungeon/props/door.webp',
  barrel:'assets/img/dungeon/props/barrel.webp', crystal:'assets/img/dungeon/props/crystal.webp',
  bed:'assets/img/dungeon/decor/bedroll.webp', fire:'assets/img/dungeon/decor/camp.webp',
  grave:'assets/img/dungeon/decor/sarcophagus.webp', skeleton:'assets/img/dungeon/decor/skeleton.webp',
  cage:'assets/img/dungeon/decor/cage.webp', altar:'assets/img/dungeon/decor/altar.webp',
  coffin_closed:'assets/img/dungeon/decor/sarcophagus.webp', coffin_open:'assets/img/dungeon/decor/coffin-open.webp',
  coffin_upright:'assets/img/dungeon/decor/coffin-upright.webp', column_whole:'assets/img/dungeon/decor/column-whole.webp',
  column_broken:'assets/img/dungeon/decor/column-broken.webp', pillar_round:'assets/img/dungeon/decor/column-whole.webp',
  pillar_square:'assets/img/dungeon/decor/pillar-square.webp', pillar_broken:'assets/img/dungeon/decor/pillar-broken-small.webp', torch_lit:'assets/img/dungeon/decor/torch-lit.webp',
  torch_out:'assets/img/dungeon/decor/torch-out.webp', torch_floor:'assets/img/dungeon/decor/torch-floor.webp', web:'assets/img/dungeon/decor/web.webp',
  statue:'assets/img/dungeon/decor/statue.webp', fountain:'assets/img/dungeon/decor/fountain.webp',
  library:'assets/img/dungeon/decor/library.webp', workbench:'assets/img/dungeon/decor/workbench.webp',
  dining_table:'assets/img/dungeon/decor/table-dining.webp', chains:'assets/img/dungeon/decor/chains.webp',
  crates:'assets/img/dungeon/decor/crates.webp', sacks:'assets/img/dungeon/decor/sacks.webp',
  floor_rune:'assets/img/dungeon/decor/rune.webp', ritual:'assets/img/dungeon/decor/ritual.webp',
  blood:'assets/img/dungeon/decor/blood.webp', puddle:'assets/img/dungeon/decor/puddle.webp',
  cracks:'assets/img/dungeon/decor/cracks.webp', moss:'assets/img/dungeon/decor/moss.webp',
  rubble:'assets/img/dungeon/decor/rubble.webp', ruins:'assets/img/dungeon/decor/ruins.webp',
  debris:'assets/img/dungeon/decor/debris.webp', bones:'assets/img/dungeon/decor/bones.webp',
};
// Each item occurs in exactly one discoverable palette group.
export const PROP_GROUPS = [
  {id:'architecture',label:'Архитектура и святыни',items:['door','stairs','cage','altar','statue','fountain','column_whole','column_broken','pillar_round','pillar_square','pillar_broken']},
  {id:'furniture',label:'Мебель и привал',items:['bed','fire','library','workbench','dining_table','ritual']},
  {id:'storage',label:'Запасы и добыча',items:['chest','barrel','crates','sacks','potion','weapon']},
  {id:'crypt',label:'Гробницы и останки',items:['grave','coffin_closed','coffin_open','coffin_upright','skeleton','bones','chains']},
  {id:'light',label:'Освещение',items:['torch_lit','torch_out','torch_floor']},
  {id:'magic',label:'Магия и ловушки',items:['rune','floor_rune','crystal','portal','trap']},
  {id:'details',label:'Следы и разрушения',items:['web','blood','puddle','cracks','moss','rubble','ruins','debris']},
  {id:'markers',label:'Метки',items:['quest','note']},
];
export function propImageSrc(prop) { return prop?.image || PROP_ART[prop?.icon] || DUNGEON_PROP_ART[prop?.icon] || ''; }

/** примитивный рисунок иконки предмета на canvas (2D-контекст) */
export function drawPropIcon(ctx, icon, cx, cy, r, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = Math.max(1.2, r * 0.14);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (icon) {
    case 'chest': {
      ctx.strokeRect(-r * 0.6, -r * 0.35, r * 1.2, r * 0.8);
      ctx.beginPath(); ctx.moveTo(-r * 0.6, -r * 0.02); ctx.lineTo(r * 0.6, -r * 0.02); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.42, Math.PI, 0); ctx.stroke();
      ctx.fillRect(-r * 0.06, r * 0.02, r * 0.12, r * 0.2);
      break;
    }
    case 'door': {
      ctx.strokeRect(-r * 0.35, -r * 0.6, r * 0.7, r * 1.2);
      ctx.beginPath(); ctx.arc(r * 0.16, 0, r * 0.07, 0, 7); ctx.fill();
      break;
    }
    case 'stairs': {
      for (let i = 0; i < 4; i++) ctx.fillRect(-r * 0.55 + i * r * 0.28, -r * 0.4 + i * r * 0.22, r * 0.28, r * 0.12);
      break;
    }
    case 'bed': {
      ctx.strokeRect(-r * 0.6, -r * 0.3, r * 1.2, r * 0.6);
      ctx.strokeRect(-r * 0.5, -r * 0.22, r * 0.4, r * 0.28);
      break;
    }
    case 'fire': {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.55);
      ctx.quadraticCurveTo(r * 0.45, -r * 0.1, r * 0.25, r * 0.4);
      ctx.quadraticCurveTo(0, r * 0.7, -r * 0.25, r * 0.4);
      ctx.quadraticCurveTo(-r * 0.45, -r * 0.1, 0, -r * 0.55);
      ctx.fill();
      break;
    }
    case 'barrel': {
      ctx.strokeRect(-r * 0.4, -r * 0.5, r * 0.8, r);
      ctx.beginPath(); ctx.moveTo(-r * 0.44, -r * 0.18); ctx.lineTo(r * 0.44, -r * 0.18);
      ctx.moveTo(-r * 0.44, r * 0.18); ctx.lineTo(r * 0.44, r * 0.18); ctx.stroke();
      break;
    }
    case 'potion': {
      ctx.beginPath(); ctx.moveTo(-r * 0.16, -r * 0.55); ctx.lineTo(-r * 0.16, -r * 0.2);
      ctx.quadraticCurveTo(-r * 0.5, r * 0.1, -r * 0.32, r * 0.45);
      ctx.quadraticCurveTo(0, r * 0.7, r * 0.32, r * 0.45);
      ctx.quadraticCurveTo(r * 0.5, r * 0.1, r * 0.16, -r * 0.2);
      ctx.lineTo(r * 0.16, -r * 0.55); ctx.closePath(); ctx.stroke();
      break;
    }
    case 'weapon': {
      ctx.beginPath(); ctx.moveTo(-r * 0.4, r * 0.4); ctx.lineTo(r * 0.35, -r * 0.45); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-r * 0.45, r * 0.15); ctx.lineTo(-r * 0.1, r * 0.48); ctx.stroke();
      break;
    }
    case 'trap': {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rr = i % 2 === 0 ? r * 0.5 : r * 0.18;
        const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.fill();
      break;
    }
    case 'quest': {
      ctx.beginPath();
      ctx.arc(0, -r * 0.15, r * 0.16, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, r * 0.02); ctx.lineTo(0, r * 0.55); ctx.stroke();
      break;
    }
    case 'note': {
      ctx.strokeRect(-r * 0.35, -r * 0.45, r * 0.7, r * 0.9);
      ctx.beginPath();
      for (let i = 0; i < 3; i++) { ctx.moveTo(-r * 0.22, -r * 0.28 + i * r * 0.2); ctx.lineTo(r * 0.22, -r * 0.28 + i * r * 0.2); }
      ctx.stroke();
      break;
    }
    case 'grave': {
      ctx.beginPath(); ctx.moveTo(-r * 0.35, r * 0.55); ctx.lineTo(-r * 0.35, -r * 0.15);
      ctx.arc(0, -r * 0.15, r * 0.35, Math.PI, 0); ctx.lineTo(r * 0.35, r * 0.55); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -r * 0.4); ctx.lineTo(0, r * 0.05); ctx.moveTo(-r * 0.18, -r * 0.12); ctx.lineTo(r * 0.18, -r * 0.12); ctx.stroke();
      break;
    }
    case 'coin': {
      ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, 7); ctx.stroke();
      break;
    }
    default: {
      ctx.strokeRect(-r * 0.4, -r * 0.4, r * 0.8, r * 0.8);
    }
  }
  ctx.restore();
}
