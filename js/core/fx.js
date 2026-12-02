// ============================================================
// EmberForge · фабрика аватарок и иконок предметов (без внешних ассетов)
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
 * Портрет-«эмблема»: цветной фон + силуэт головы с индивидуальными чертами.
 * Возвращает data-URL (SVG).
 */
export function portraitDataURL(name, { kind = 'human' } = {}) {
  const seed = hash(name || 'безымянный');
  const [bg1, bg2] = PALETTES[seed % PALETTES.length];
  const skin = pick(SKIN, seed, 1);
  const hair = pick(HAIR, seed, 2);
  const eye = pick(EYE, seed, 3);
  const isOrc = /орк|orc|гоблин|goblin|тролль/i.test(name || '');
  const isDwarf = /дварф|гном|dwarf/i.test(name || '');
  const isElf = /эльф|elf|фея/i.test(name || '');
  const horns = /\bдемон|тифл|исчад|дракон|демон/i.test(name || '') || seed % 9 === 0;
  const ears = isElf ? 'elf' : isOrc ? 'orc' : 'human';
  const beard = isDwarf || (!isElf && seed % 4 === 0);
  const w = 160, h = 160;

  const earPath = (side) => {
    const s = side === 'l' ? -1 : 1;
    if (ears === 'elf') return `<path d="M ${80 + s * 26} 62 q ${s * 20} -12 ${s * 24} 6 q ${s * 2} 14 ${s * -20} 22 z" fill="${skin}"/>`;
    if (ears === 'orc') return `<path d="M ${80 + s * 24} 58 l ${s * 20} -12 l ${s * -4} 22 z" fill="${skin}"/>`;
    return `<ellipse cx="${80 + s * 27}" cy="76" rx="7" ry="10" fill="${skin}"/>`;
  };

  const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/>
    </linearGradient>
    <radialGradient id="gl" cx=".5" cy=".35" r=".8">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".28"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <rect width="${w}" height="${h}" fill="url(#gl)"/>
  <g opacity=".16" fill="#fff"><circle cx="28" cy="24" r="2"/><circle cx="138" cy="40" r="1.4"/><circle cx="118" cy="18" r="1"/><circle cx="40" cy="140" r="1.6"/></g>
  ${horns ? `<path d="M56 46 q -14 -26 -2 -34 q 8 12 4 26 z" fill="#e9dcc3"/><path d="M104 46 q 14 -26 2 -34 q -8 12 -4 26 z" fill="#e9dcc3"/>` : ''}
  ${earPath('l')}${earPath('r')}
  <path d="M80 118 q -30 2 -34 38 h 68 q -4 -36 -34 -38 z" fill="#2b211a"/>
  <ellipse cx="80" cy="74" rx="27" ry="32" fill="${skin}"/>
  <path d="M53 62 q 4 -26 27 -26 q 25 0 28 26 q -8 -12 -28 -12 q -19 0 -27 12 z" fill="${hair}"/>
  ${beard ? `<path d="M58 92 q 6 24 22 24 q 16 0 22 -24 q -10 8 -22 8 q -12 0 -22 -8 z" fill="${hair}" opacity=".92"/>` : ''}
  <ellipse cx="68" cy="73" rx="4.6" ry="3" fill="#fff"/><ellipse cx="92" cy="73" rx="4.6" ry="3" fill="#fff"/>
  <circle cx="69" cy="73.4" r="2.1" fill="${eye}"/><circle cx="93" cy="73.4" r="2.1" fill="${eye}"/>
  <path d="M73 86 q 7 6 14 0" stroke="#8a5a4a" stroke-width="1.6" fill="none" stroke-linecap="round"/>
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
};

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
