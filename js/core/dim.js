// ============================================================
// Самодиагностика «тёмного экрана».
// Если что-то накрыло интерфейс прозрачностью, находим виновника по имени:
// правило CSS, элемент или переменную. Результат виден на странице — можно
// просто прислать скриншот, и не придётся открывать консоль разработчика.
// ============================================================

import { el } from '../core/util.js';

export function dimDiagnostics() {
  const out = { htmlOpacity: '', htmlFilter: '', bodyOpacity: '', veil: '', vars: {}, note: '' };
  const html = document.documentElement;
  out.htmlOpacity = getComputedStyle(html).opacity;
  out.htmlFilter = getComputedStyle(html).filter;
  out.bodyOpacity = getComputedStyle(document.body).opacity;

  // полноэкранный слой поверх интерфейса (наша «пелена»)
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' || cs.pointerEvents !== 'none') continue;
    if (['0px', ''].includes(cs.inset || '0px') === false) continue;
    const r = el.getBoundingClientRect();
    if (r.width < innerWidth * 0.9 || r.height < innerHeight * 0.9) continue;
    const a = Number(String(cs.backgroundColor).match(/[\d.]+/g)?.at(-1) || 0);
    const dark = /rgba?\(\s*\d+,\s*\d+,\s*\d+(?:,\s*([\d.]+))?\)/.exec(cs.backgroundColor);
    const alpha = cs.backgroundColor.startsWith('rgba') ? Number(cs.backgroundColor.split(',').at(-1).replace(')', '')) : 1;
    if (!(alpha > 0 && alpha < 1)) continue;
    if (cs.zIndex === '-1') continue;   // подложка под содержимым — это норма
    out.veil += `${el.tagName.toLowerCase()}.${el.className || '—'} bg=${cs.backgroundColor} z=${cs.zIndex}; `;
  }

  // подозрительные переменные оформления
  try {
    const rootStyle = getComputedStyle(html);
    for (const v of ['--ink', '--bg', '--panel', '--panel-2']) {
      out.vars[v] = String(rootStyle.getPropertyValue?.(v) || '').trim();
    }
  } catch { /* необязательная часть */ }

  // итог: насколько яркий реальный текст
  const probe = document.querySelector('.nav-item .lbl, .kicker, .header .crumb .v, h1, h2') || document.body;
  const col = getComputedStyle(probe).color;
  out.note = `текст ${col}`;

  // решение: что именно надо снять
  const fixes = [];
  if (out.htmlOpacity && Number(out.htmlOpacity) < 1) fixes.push('html.opacity:' + out.htmlOpacity);
  if (out.htmlFilter && out.htmlFilter !== 'none') fixes.push('html.filter:' + out.htmlFilter);
  if (out.bodyOpacity && Number(out.bodyOpacity) < 1) fixes.push('body.opacity:' + out.bodyOpacity);
  if (out.veil) fixes.push('слой поверх: ' + out.veil);
  out.fixes = fixes;
  return out;
}

export function applyDimFix(d) {
  // снимаем найденное и запоминаем, чтобы показать пользователю
  for (const f of d.fixes) {
    if (f.startsWith('html.opacity')) document.documentElement.style.opacity = '1';
    if (f.startsWith('html.filter')) document.documentElement.style.filter = 'none';
    if (f.startsWith('body.opacity')) document.body.style.opacity = '1';
  }
  // «пелену» убираем по факту: любой непрозрачный на вид слой под курсором
  if (d.veil) {
    for (const el of document.body.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' || cs.pointerEvents !== 'none' || cs.zIndex === '-1') continue;
      const r = el.getBoundingClientRect();
      if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) {
        const alpha = cs.backgroundColor.startsWith('rgba')
          ? Number(cs.backgroundColor.split(',').at(-1).replace(')', '')) : 1;
        if (alpha > 0 && alpha < 1) el.style.display = 'none';
      }
    }
  }
}

/** Сообщение-подсказка, если яркость интерфейса явно занижена. */
export function reportDim(d) {
  if (!d.fixes.length) return;
  applyDimFix(d);
  const box = el('div', {
    class: 'dim-report',
    style: {
      position: 'fixed', right: '12px', bottom: '12px', zIndex: '9999', maxWidth: '360px',
      background: '#1a140f', color: '#fbf3e6', border: '1px solid #5a4128', borderRadius: '12px',
      padding: '12px 14px', fontSize: '12px', lineHeight: '1.5', boxShadow: '0 10px 30px rgba(0,0,0,.6)',
    },
  },
    el('div', { style: { fontWeight: '800', marginBottom: '6px' } }, 'интерфейс был затемнён — включил полную яркость'),
    el('div', { style: { color: '#ded0ba' } }, 'нашёл: ' + d.fixes.join(' · ')),
    el('div', { style: { color: '#9b8770', marginTop: '6px', fontSize: '11px' } },
      `html ${d.htmlOpacity} · ${d.htmlFilter} · ${d.note}`),
    el('button', {
      class: 'btn sm', style: { marginTop: '8px' },
      onclick: () => box.remove(),
    }, 'Понятно'),
  );
  document.body.append(box);
}
