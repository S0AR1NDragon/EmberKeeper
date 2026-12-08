import { el } from '../core/util.js';
import { FRAME_STYLES } from '../core/token-art.js';

// Общие элементы листа мастера и приложения игрока; состояние и сохранение
// остаются у вызывающей стороны, в том числе при работе игрока офлайн.
export function heroFrameControls(settings, onChange) {
  const color = el('input', { type:'color', value:settings.frameColor, 'aria-label':'Цвет рамки фишки',
    onchange:e=>onChange({frameColor:e.target.value}) });
  const material = el('select', { 'aria-label':'Материал рамки фишки', onchange:e=>onChange({frameStyle:e.target.value}) },
    ...FRAME_STYLES.map(option=>el('option', { value:option.value }, option.label)));
  material.value=settings.frameStyle;
  return el('section', { class:'hero-frame-control' },
    el('div', { class:'hero-frame-heading' }, 'Рамка фишки'),
    el('div', { class:'hero-frame-fields' },
      el('label', {}, el('span', {}, 'Цвет'), color),
      el('label', {}, el('span', {}, 'Материал'), material)),
    el('div', { class:'hero-frame-hint' }, 'Применяется к фишкам этого героя на всех картах и к новым фишкам.'));
}
