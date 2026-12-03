// ============================================================
// EmberKeeper · оформление токена: портрет, рамки, ауры, свет
// ============================================================

import { el, icon, clamp, fileToDataURL } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import { btn, openModal, field, input, select, toast } from '../core/ui.js';


const FRAMES = [
  { id: 'none', label: 'Без рамки' },
  { id: 'gold', label: 'Золотая' },
  { id: 'iron', label: 'Железная' },
  { id: 'arcane', label: 'Магическая' },
  { id: 'ember', label: 'Пламенная' },
];
const AURAS = [
  { id: 'sage', label: 'Зелёная', color: '#8fae7d' },
  { id: 'gold', label: 'Золотая', color: '#f0c27b' },
  { id: 'teal', label: 'Бирюзовая', color: '#6fb0aa' },
  { id: 'violet', label: 'Фиолетовая', color: '#a487c9' },
  { id: 'rose', label: 'Алая', color: '#d05a54' },
  { id: 'frost', label: 'Морозная', color: '#7b9dd4' },
];

const KINDS = [
  { id: 'human', label: 'Человек' },
  { id: 'elf', label: 'Эльф' },
  { id: 'orc', label: 'Орк' },
  { id: 'demon', label: 'Демон' },
  { id: 'beast', label: 'Зверь' },
  { id: 'undead', label: 'Нежить' },
];

export function openTokenDesigner(t, { map, renderer, onSave } = {}) {
  if (!t) return;
  const previewCanvas = el('canvas', { width: '180', height: '180', style: { borderRadius: '14px', background: '#15100c', width: '180px', height: '180px' } });
  const pctx = previewCanvas.getContext('2d');
  const colorI = el('input', { type: 'color', value: t.color || '#d99b4a', class: 'input', style: { height: '34px', padding: '3px' } });
  const frameSel = select(FRAMES.map(f => ({ value: f.id, label: f.label })), t.frame || 'none');
  const auraSel = select(AURAS.map(a => ({ value: a.id, label: a.label })), t.auraStyle || 'sage');
  const auraFtI = input(String(t.auraFt || 10), { type: 'number', min: 5, max: 60, step: 5 });
  const lightFtI = input(String(t.lightFt || 30), { type: 'number', min: 5, max: 120, step: 5 });
  const kindSel = select(KINDS.map(k => ({ value: k.id, label: k.label })), t.emblem || 'human');
  const seedName = input(t.name || '', { placeholder: 'Имя для эмблемы' });
  const scaleI = el('input', { type: 'range', min: 60, max: 200, value: String(Math.round((t.imgScale || 1) * 100)), class: 'input', style: { padding: '2px' } });
  const rotI = el('input', { type: 'range', min: -180, max: 180, value: String(t.rotation || 0), class: 'input', style: { padding: '2px' } });

  let customImg = null; // data-url
  let emblemCache = null;

  const imagePrev = el('div', { class: 'preview-thumb', style: {
    width: '84px', height: '84px', borderRadius: '50%', background: 'var(--panel-3)',
    display: 'grid', placeItems: 'center', overflow: 'hidden', border: '2px solid var(--line)',
    fontSize: '10px', color: 'var(--muted)', textAlign: 'center',
  } }, 'нет изображения');

  function drawPreview() {
    const d = window.devicePixelRatio || 1;
    const W = 180;
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, W, W);
    pctx.scale(d, d);
    // фон
    const bg = t.color || '#d99b4a';
    const g = pctx.createLinearGradient(0, 0, W, W);
    g.addColorStop(0, bg); g.addColorStop(1, '#231a13');
    pctx.fillStyle = g; pctx.beginPath(); pctx.arc(W / 2, W / 2, W / 2 - 4, 0, 7); pctx.fill();
    // аура
    if (t.auraOn) {
      pctx.strokeStyle = (AURAS.find(a => a.id === (t.auraStyle || 'sage')) || AURAS[0]).color;
      pctx.lineWidth = 4; pctx.setLineDash([6, 5]);
      pctx.beginPath(); pctx.arc(W / 2, W / 2, W / 2 - 9, 0, 7); pctx.stroke(); pctx.setLineDash([]);
    }
    // изображение
    const img = customImg ? (imageCache.src === customImg ? imageCache.img : null) : null;
    if (img?.complete) {
      const r = W / 2 - 14;
      pctx.save(); pctx.beginPath(); pctx.arc(W / 2, W / 2, r, 0, 7); pctx.clip();
      const s = (r * 2) / Math.min(img.width, img.height) * (t.imgScale || 1);
      pctx.translate(W / 2, W / 2);
      pctx.rotate((t.rotation || 0) * Math.PI / 180);
      pctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
      pctx.restore();
    } else {
      if (!emblemCache || emblemCache.key !== (seedName.value || 'x') + (t.emblem || 'human')) {
        emblemCache = { key: (seedName.value || 'x') + (t.emblem || 'human'), img: new Image() };
        emblemCache.img.src = portraitDataURL(seedName.value || 'x', { kind: t.emblem });
      }
      const r = W / 2 - 14;
      if (emblemCache.img.complete) {
        pctx.save(); pctx.beginPath(); pctx.arc(W / 2, W / 2, r, 0, 7); pctx.clip();
        pctx.drawImage(emblemCache.img, W / 2 - r, W / 2 - r, r * 2, r * 2);
        pctx.restore();
      }
    }
    // рамка
    const fr = t.frame || 'none';
    const colors = { gold: ['#f0c27b', '#a67c33'], iron: ['#b9b6ae', '#5c5a55'], arcane: ['#a487c9', '#4a3a6e'], ember: ['#e28a4a', '#7c2a1c'] };
    if (fr !== 'none') {
      const [c1, c2] = colors[fr] || colors.gold;
      const grad = pctx.createLinearGradient(0, 0, W, W);
      grad.addColorStop(0, c1); grad.addColorStop(1, c2);
      pctx.strokeStyle = grad; pctx.lineWidth = 5;
      pctx.beginPath(); pctx.arc(W / 2, W / 2, W / 2 - 10, 0, 7); pctx.stroke();
      if (fr === 'ember') {
        pctx.fillStyle = 'rgba(240,120,60,.35)';
        pctx.beginPath(); pctx.arc(W / 2, W / 2, W / 2 - 6, 0, 7); pctx.fill();
      }
    } else {
      pctx.strokeStyle = 'rgba(255,255,255,.3)'; pctx.lineWidth = 2;
      pctx.beginPath(); pctx.arc(W / 2, W / 2, W / 2 - 4, 0, 7); pctx.stroke();
    }
  }
  const imageCache = { src: null, img: new Image() };
  imageCache.img.onload = () => drawPreview();

  const fileInput = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    let url = await fileToDataURL(f);
    // сжимаем до 512px
    const img = new Image();
    img.onload = () => {
      const max = 512;
      const sc = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      customImg = cv.toDataURL('image/png');
      t.image = customImg;
      imageCache.src = customImg; imageCache.img.src = customImg;
      imagePrev.replaceChildren(el('img', { src: customImg, style: { width: '100%', height: '100%', objectFit: 'cover' } }));
      drawPreview();
    };
    img.src = url;
  });

  const body = el('div', { class: 'row', style: { alignItems: 'flex-start', gap: '18px' } },
    el('div', { class: 'stack-2', style: { flex: 'none', alignItems: 'center' } },
      previewCanvas,
      el('div', { class: 'row tight' },
        btn('Загрузить', { icon: 'upload', size: 'sm', onClick: () => fileInput.click() }),
        btn('Сброс', { size: 'sm', onClick: () => { t.image = ''; customImg = null; imageCache.src = null; imagePrev.textContent = 'нет изображения'; drawPreview(); } }),
      ),
      fileInput,
      imagePrev,
      el('div', { class: 'tiny faint', style: { maxWidth: '180px', textAlign: 'center' } },
        'Если картинки нет — рисуется эмблема из имени и типа.'),
    ),
    el('div', { class: 'stack-2 grow' },
      el('div', { class: 'grid cols-2' },
        field('Цвет токена', colorI),
        field('Рамка', frameSel),
      ),
      el('div', { class: 'grid cols-2' },
        field('Эмблема', kindSel),
        field('Имя эмблемы', seedName),
      ),
      el('div', { class: 'field' }, el('label', {}, 'Масштаб изображения'),
        el('div', { class: 'row' }, scaleI, el('span', { class: 'tiny muted', id: 'scaleVal' }, (t.imgScale || 1).toFixed(2) + '×'))),
      el('div', { class: 'field' }, el('label', {}, 'Поворот'),
        el('div', { class: 'row' }, rotI, el('span', { class: 'tiny muted', id: 'rotVal' }, (t.rotation || 0) + '°'))),
      el('div', { class: 'divider' }),
      el('label', { class: 'switch' },
        el('input', { type: 'checkbox', checked: t.auraOn || null, onchange: (e) => { t.auraOn = e.target.checked; drawPreview(); } }),
        el('span', { class: 'grow' }, 'Аура вокруг токена'),
      ),
      el('div', { class: 'row' },
        el('div', { class: 'field grow' }, el('label', {}, 'Стиль ауры'), auraSel),
        el('div', { class: 'field', style: { width: '110px' } }, el('label', {}, 'Радиус, фт'), auraFtI),
      ),
      el('label', { class: 'switch' },
        el('input', { type: 'checkbox', checked: t.lightOn || null, onchange: (e) => { t.lightOn = e.target.checked; drawPreview(); } }),
        el('span', { class: 'grow' }, 'Свет вокруг токена (туман войны)'),
      ),
      el('div', { class: 'field', style: { maxWidth: '150px' } }, el('label', {}, 'Радиус света, фт'), lightFtI),
      el('div', { class: 'row tight' },
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.flipX || null, onchange: (e) => { t.flipX = e.target.checked; drawPreview(); } }), 'Отразить ↔'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: t.flipY || null, onchange: (e) => { t.flipY = e.target.checked; drawPreview(); } }), 'Отразить ↕'),
      ),
    ),
  );

  const commit = () => {
    t.color = colorI.value;
    t.frame = frameSel.value;
    t.emblem = kindSel.value;
    t.auraStyle = auraSel.value;
    t.auraFt = clamp(parseInt(auraFtI.value, 10) || 10, 5, 120);
    t.lightFt = clamp(parseInt(lightFtI.value, 10) || 30, 5, 240);
    t.imgScale = clamp(parseInt(scaleI.value, 10) || 100, 40, 220) / 100;
    t.rotation = parseInt(rotI.value, 10) || 0;
    if (!t.image && customImg) t.image = customImg;
    onSave?.();
    renderer?.paint();
  };

  for (const i of [colorI, auraSel, kindSel, seedName]) {
    i.addEventListener('input', () => { drawPreview(); commit(); });
    i.addEventListener('change', () => { drawPreview(); commit(); });
  }
  scaleI.addEventListener('input', () => { document.getElementById('scaleVal').textContent = (scaleI.value / 100).toFixed(2) + '×'; drawPreview(); commit(); });
  rotI.addEventListener('input', () => { document.getElementById('rotVal').textContent = rotI.value + '°'; drawPreview(); commit(); });
  [auraFtI, lightFtI, frameSel].forEach(i => i.addEventListener('change', commit));
  document.getElementById('scaleVal').textContent = (t.imgScale || 1).toFixed(2) + '×';
  document.getElementById('rotVal').textContent = (t.rotation || 0) + '°';
  if (t.image) { customImg = t.image; imageCache.src = customImg; imageCache.img.src = customImg;
    imagePrev.replaceChildren(el('img', { src: t.image, style: { width: '100%', height: '100%', objectFit: 'cover' } })); }

  const m = openModal({
    title: 'Оформление токена', sub: t.name, size: 'md', body,
    foot: [
      el('button', { class: 'btn', onclick: () => m.close() }, 'Закрыть'),
      el('button', { class: 'btn primary', onclick: () => { commit(); m.close(); toast('Оформление сохранено', { type: 'ok' }); } }, 'Готово'),
    ],
  });
  drawPreview();
  return m;
}

/** эмблема-превью в виде data-url для превью токена в списках */
export function tokenPreview(t) {
  if (t.image) return t.image;
  return portraitDataURL(t.name || '?', { kind: t.emblem || (t.type === 'player' ? 'human' : t.type === 'npc' ? 'elf' : 'beast') });
}
