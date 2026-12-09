// ============================================================
// EmberKeeper · оформление токена: портрет, рамки, ауры, свет
// ============================================================

import { el, icon, clamp, imageToDataURL, isGifSource } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import { tokenShape, tokenPath, tokenFrame, linkedTokenImage, FRAME_STYLES, AURA_STYLES, AURA_COLORS, drawTokenAura, auraSuggestedColor, specialFrameOptions, drawSpecialFrame, specialFramePortraitRadius, specialFrameVisualScale, REMAINS_STYLES, REMAINS_ROTATIONS, REMAINS_FLIPS, tokenRole } from '../core/token-art.js';
import { App } from '../core/store.js';
import { btn, openModal, field, input, select, toast } from '../core/ui.js';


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
  const frameColorI = el('input', { type: 'color', value: t.frameColor || t.color || '#b08948', class: 'input', 'aria-label': 'Цвет рамки', style: { height: '34px', padding: '3px' } });
  const frameSel = select(FRAME_STYLES, t.frameStyle || 'metal', { 'aria-label': 'Материал рамки' });
  let specialFrames = specialFrameOptions(t);
  const roleSel = select([{value:'hero',label:'Герой'}, {value:'enemy',label:'Враг / босс'}, {value:'ally',label:'Союзник'}, {value:'neutral',label:'Нейтральный НПС'}, {value:'object',label:'Предмет'}], tokenRole(t), {'aria-label':'Роль и форма токена'});
  const specialFrameSel = select(specialFrames, t.specialFrame || 'none', { 'aria-label': 'Особая рамка' });
  const remainsSel = select([{ value: 'auto', label: 'Автоматически по размеру' }, ...REMAINS_STYLES], t.remainsStyle || 'auto', { 'aria-label': 'Вид останков' });
  const remainsRotationSel = select(REMAINS_ROTATIONS, typeof t.remainsRotation === 'number' && Number.isFinite(t.remainsRotation) ? String(t.remainsRotation) : 'auto', { 'aria-label': 'Поворот останков' });
  const remainsFlipSel = select(REMAINS_FLIPS, REMAINS_FLIPS.some(o => o.value === t.remainsFlip) ? t.remainsFlip : 'auto', { 'aria-label': 'Отражение останков' });
  const auraSel = select(AURA_STYLES, AURA_STYLES.some(a => a.value === t.auraStyle) ? t.auraStyle : 'magic', { 'aria-label': 'Вид ауры' });
  const auraColorI = el('input', { type: 'color', value: t.auraColor || '#70a3a2', class: 'input', 'aria-label': 'Цвет ауры', style: { height: '34px', padding: '3px' } });
  const auraTransparencyI = el('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round((1 - (typeof t.auraOpacity === 'number' ? clamp(t.auraOpacity, 0, 1) : 1)) * 100), 'aria-label': 'Прозрачность ауры' });
  const auraTransparencyVal = el('span', { class: 'tiny muted' }, auraTransparencyI.value + '%');
  const dashTransparencyI = el('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round((1 - (typeof t.auraDashOpacity === 'number' ? clamp(t.auraDashOpacity, 0, 1) : 1)) * 100), 'aria-label': 'Прозрачность пунктира' });
  const dashTransparencyVal = el('span', { class: 'tiny muted' }, dashTransparencyI.value + '%');
  const auraFtI = input(String(t.auraFt || 10), { type: 'number', min: 5, max: 60, step: 5 });
  const lightFtI = input(String(t.lightFt || 30), { type: 'number', min: 5, max: 120, step: 5 });
  const kindSel = select(KINDS.map(k => ({ value: k.id, label: k.label })), t.emblem || 'human');
  const seedName = input(t.name || '', { placeholder: 'Имя для эмблемы' });
  const scaleI = el('input', { type: 'range', min: 60, max: 200, value: String(Math.round((t.imgScale || 1) * 100)), class: 'input', style: { padding: '2px' } });
  const rotI = el('input', { type: 'range', min: -180, max: 180, value: String(t.rotation || 0), class: 'input', style: { padding: '2px' } });
  const scaleVal = el('span', { class: 'tiny muted' }, (t.imgScale || 1).toFixed(2) + '×');
  const rotVal = el('span', { class: 'tiny muted' }, (t.rotation || 0) + '°');

  let customImg = null; // data-url
  let emblemCache = null;

  const imagePrev = el('div', { class: 'preview-thumb', style: {
    width: '84px', height: '84px', borderRadius: '50%', background: 'var(--panel-3)',
    display: 'grid', placeItems: 'center', overflow: 'hidden', border: '2px solid var(--line)',
    fontSize: '10px', color: 'var(--muted)', textAlign: 'center',
  } }, 'нет изображения');

  function drawPreview() {
    const W = 180;
    const shape = tokenShape(t);
    const frameToken = { ...t, specialFrame: specialFrameSel.value };
    const outerRadius = (t.auraOn && specialFrameSel.value === 'none' ? 59 : 80) / specialFrameVisualScale(frameToken);
    const radius = specialFramePortraitRadius(frameToken, outerRadius);
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, W, W);
    // фон
    const bg = t.color || '#d99b4a';
    const g = pctx.createLinearGradient(0, 0, W, W);
    g.addColorStop(0, bg); g.addColorStop(1, '#231a13');
    if (t.auraOn) drawTokenAura(pctx, W / 2, W / 2, 87, auraSel.value, auraColorI.value, t.auraAnimated === false || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : performance.now(), drawPreview, { dashed: t.auraDashed, opacity: t.auraOpacity, dashOpacity: t.auraDashOpacity });
    pctx.fillStyle = g; tokenPath(pctx, shape, W / 2, W / 2, radius); pctx.fill();
    // изображение
    const img = customImg ? (imageCache.src === customImg ? imageCache.img : null) : null;
    if (img?.complete) {
      const r = radius - 4;
      pctx.save(); tokenPath(pctx, shape, W / 2, W / 2, r); pctx.clip();
      const s = (r * 2) / Math.min(img.width, img.height) * (t.imgScale || 1);
      pctx.translate(W / 2, W / 2);
      pctx.rotate((t.rotation || 0) * Math.PI / 180);
      pctx.scale(t.flipX ? -1 : 1, t.flipY ? -1 : 1);
      pctx.drawImage(img, -img.width * s / 2, -img.height * s / 2, img.width * s, img.height * s);
      pctx.restore();
    } else {
      if (!emblemCache || emblemCache.key !== (seedName.value || 'x') + (t.emblem || 'human')) {
        emblemCache = { key: (seedName.value || 'x') + (t.emblem || 'human'), img: new Image() };
        emblemCache.img.src = portraitDataURL(seedName.value || 'x', { kind: t.emblem });
      }
      const r = radius - 4;
      if (emblemCache.img.complete) {
        pctx.save(); tokenPath(pctx, shape, W / 2, W / 2, r); pctx.clip();
        pctx.drawImage(emblemCache.img, W / 2 - r, W / 2 - r, r * 2, r * 2);
        pctx.restore();
      }
    }
    if (!drawSpecialFrame(pctx, frameToken, W / 2, W / 2, outerRadius, drawPreview)) {
      tokenFrame(pctx, shape, W / 2, W / 2, radius, frameColorI.value, frameSel.value);
    }
  }
  const imageCache = { src: null, img: new Image() };
  imageCache.img.onload = () => drawPreview();

  const fileInput = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    const url = await imageToDataURL(f,512);
    if (isGifSource(url)) {
      customImg=url; t.image=url; imageCache.src=url; imageCache.img.src=url;
      imagePrev.replaceChildren(el('img', {src:url,style:{width:'100%',height:'100%',objectFit:'cover'}}));
      if(f.size>3*1024*1024)toast('Большой GIF может замедлить передачу игрокам.',{type:'warn'});
      return;
    }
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
        btn('Сброс', { size: 'sm', onClick: () => { t.image = ''; customImg = linkedTokenImage(t, App.c) || null; imageCache.src = customImg; if (customImg) imageCache.img.src = customImg; imagePrev.textContent = customImg ? 'Портрет из листа' : 'нет изображения'; drawPreview(); } }),
      ),
      fileInput,
      imagePrev,
      el('div', { class: 'tiny faint', style: { maxWidth: '180px', textAlign: 'center' } },
        'Если картинки нет — рисуется эмблема из имени и типа.'),
    ),
    el('div', { class: 'stack-2 grow' },
      el('div', { class: 'grid cols-2' },
        field('Цвет токена', colorI),
        field('Цвет рамки', frameColorI),
      ),
      field('Роль и форма', roleSel),
      field('Материал рамки', frameSel),
      field('Особая рамка', specialFrameSel),
      el('div',{class:'tiny muted'}, 'Для рамки босса выберите роль «Враг / босс». Роль влияет на форму фишки, но не меняет запись в базе.'),
      t.type !== 'player' && tokenRole(t) !== 'object' ? field('Останки', remainsSel) : null,
      t.type !== 'player' && tokenRole(t) !== 'object' ? field('Поворот останков', remainsRotationSel) : null,
      t.type !== 'player' && tokenRole(t) !== 'object' ? field('Отражение останков', remainsFlipSel) : null,
      el('div', { class: 'grid cols-2' },
        field('Эмблема', kindSel),
        field('Имя эмблемы', seedName),
      ),
      el('div', { class: 'field' }, el('label', {}, 'Масштаб изображения'),
        el('div', { class: 'row' }, scaleI, scaleVal)),
      el('div', { class: 'field' }, el('label', {}, 'Поворот'),
        el('div', { class: 'row' }, rotI, rotVal)),
      el('div', { class: 'divider' }),
      el('label', { class: 'switch' },
        el('input', { type: 'checkbox', checked: t.auraOn || null, onchange: (e) => { t.auraOn = e.target.checked; commit(); drawPreview(); } }),
        el('span', { class: 'grow' }, 'Аура вокруг токена'),
      ),
      el('div', { class: 'row' },
        el('div', { class: 'field grow' }, el('label', {}, 'Стиль ауры'), auraSel),
        el('div', { class: 'field', style: { width: '110px' } }, el('label', {}, 'Радиус, фт'), auraFtI),
      ),
      field('Цвет ауры', el('div', { class: 'row tight' }, auraColorI, btn('Сбросить цвет', { size: 'sm', onClick: () => { auraColorI.value = AURA_COLORS[auraSel.value] || AURA_COLORS.magic; commit(); drawPreview(); } }))),
      field('Прозрачность ауры', el('div', { class: 'row tight' }, auraTransparencyI, auraTransparencyVal)),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', 'aria-label': 'Анимация ауры', checked: t.auraAnimated !== false, onchange: e => { t.auraAnimated = e.target.checked; commit(); drawPreview(); } }), 'Анимация ауры'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', 'aria-label': 'Пунктирная граница ауры', checked: t.auraDashed || null, onchange: e => { t.auraDashed = e.target.checked; commit(); drawPreview(); } }), 'Пунктирная граница ауры'),
      field('Прозрачность пунктира', el('div', { class: 'row tight' }, dashTransparencyI, dashTransparencyVal)),
      el('div', { class: 'tiny muted' }, 'Аура декоративная и не освещает карту. Настройте источник света отдельно.'),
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
    t.frameColor = frameColorI.value;
    t.frameStyle = frameSel.value;
    t.specialFrame = specialFrameSel.value || 'none';
    if (t.type !== 'player' && tokenRole(t) !== 'object') {
      t.remainsStyle = remainsSel.value === 'auto' ? '' : remainsSel.value;
      t.remainsRotation = remainsRotationSel.value === 'auto' ? null : Number(remainsRotationSel.value);
      t.remainsFlip = remainsFlipSel.value === 'auto' ? '' : remainsFlipSel.value;
    }
    t.emblem = kindSel.value;
    t.auraStyle = auraSel.value;
    t.auraColor = auraColorI.value;
    t.auraOpacity = 1 - Number(auraTransparencyI.value) / 100;
    t.auraDashOpacity = 1 - Number(dashTransparencyI.value) / 100;
    t.auraFt = clamp(parseInt(auraFtI.value, 10) || 10, 5, 120);
    t.lightFt = clamp(parseInt(lightFtI.value, 10) || 30, 5, 240);
    t.imgScale = clamp(parseInt(scaleI.value, 10) || 100, 40, 220) / 100;
    t.rotation = parseInt(rotI.value, 10) || 0;
    onSave?.();
    renderer?.paint();
  };

  roleSel.addEventListener('change', () => {
    t.role=roleSel.value;
    const selected=specialFrameSel.value;
    specialFrames=specialFrameOptions(t);
    specialFrameSel.replaceChildren(...specialFrames.map(f=>el('option',{value:f.value},f.label)));
    specialFrameSel.value=specialFrames.some(f=>f.value===selected) ? selected : 'none';
    commit(); drawPreview();
  });

  const suggestAuraColor = () => { auraColorI.value = auraSuggestedColor(t.auraStyle, auraColorI.value, auraSel.value); };
  auraSel.addEventListener('input', suggestAuraColor);
  auraSel.addEventListener('change', suggestAuraColor);

  for (const i of [colorI, frameColorI, frameSel, specialFrameSel, remainsSel, remainsRotationSel, remainsFlipSel, auraSel, auraColorI, kindSel, seedName]) {
    i.addEventListener('input', () => { commit(); drawPreview(); });
    i.addEventListener('change', () => { commit(); drawPreview(); });
  }
  dashTransparencyI.addEventListener('input', () => { dashTransparencyVal.textContent = dashTransparencyI.value + '%'; commit(); drawPreview(); });
  auraTransparencyI.addEventListener('input', () => { auraTransparencyVal.textContent = auraTransparencyI.value + '%'; commit(); drawPreview(); });
  scaleI.addEventListener('input', () => { scaleVal.textContent = (scaleI.value / 100).toFixed(2) + '×'; drawPreview(); commit(); });
  rotI.addEventListener('input', () => { rotVal.textContent = rotI.value + '°'; drawPreview(); commit(); });
  [auraFtI, lightFtI].forEach(i => i.addEventListener('change', commit));
  scaleVal.textContent = (t.imgScale || 1).toFixed(2) + '×';
  rotVal.textContent = (t.rotation || 0) + '°';
  const initialImage = linkedTokenImage(t, App.c);
  if (initialImage) { customImg = initialImage; imageCache.src = customImg; imageCache.img.src = customImg;
    imagePrev.replaceChildren(el('img', { src: initialImage, style: { width: '100%', height: '100%', objectFit: 'cover' } })); }

  let previewTimer = null;
  const m = openModal({
    title: 'Оформление токена', sub: t.name, size: 'md', body,
    onClose: () => clearInterval(previewTimer),
    foot: [
      el('button', { class: 'btn', onclick: () => m.close() }, 'Закрыть'),
      el('button', { class: 'btn primary', onclick: () => { commit(); m.close(); toast('Оформление сохранено', { type: 'ok' }); } }, 'Готово'),
    ],
  });
  drawPreview();
  if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) previewTimer = setInterval(() => { if (t.auraOn && t.auraAnimated !== false && !document.hidden) drawPreview(); }, 50);
  return m;
}

/** эмблема-превью в виде data-url для превью токена в списках */
export function tokenPreview(t) {
  if (t.image) return t.image;
  return portraitDataURL(t.name || '?', { kind: t.emblem || (t.type === 'player' ? 'human' : t.type === 'npc' ? 'elf' : 'beast') });
}
