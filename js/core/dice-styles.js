// A roll carries a bounded appearance, not arbitrary shader/material data.
export const DICE_MODELS = Object.freeze({
  sharp: { name: 'Классические', description: 'Острые грани · чёткие цифры', font: 'helvetiker', bevel: 0 },
  soft: { name: 'Округлые', description: 'Мягкие края · изящные цифры', font: 'gentilis', bevel: 0.12 },
  faceted: { name: 'Огранённые', description: 'Широкая огранка · выразительные цифры', font: 'optimer', bevel: 0.24 },
});
export const DICE_MATERIALS = Object.freeze({
  opaque: { name: 'Непрозрачный', opacity: 1, metalness: 0.10, roughness: 0.34 },
  transparent: { name: 'Полупрозрачный', opacity: 0.68, metalness: 0.03, roughness: 0.16 },
  metallic: { name: 'Металлический', opacity: 1, metalness: 0.8, roughness: 0.23 },
});
export const DICE_TEXTURES = Object.freeze({
  plain: { name: 'Гладкая', preview: 'linear-gradient(135deg,#fff5,#0004)' },
  marble: { name: 'Мрамор', preview: 'repeating-linear-gradient(135deg,#fff8 0 2px,transparent 3px 13px,#1118 14px 17px,transparent 19px 30px)' },
  galaxy: { name: 'Космос', preview: 'radial-gradient(circle at 30% 30%,#fff 0 1px,transparent 2px), radial-gradient(ellipse at 55% 40%,#f5b9ffbb,transparent 55%), linear-gradient(130deg,#080d2d99,#0003)' },
  glitter: { name: 'Звёздная пыль', preview: 'radial-gradient(circle at 20% 30%,#fff 0 2px,transparent 3px),radial-gradient(circle at 65% 65%,#ffdca8 0 2px,transparent 3px),linear-gradient(130deg,#fff4,#0004)' },
  stone: { name: 'Гранит', preview: 'repeating-radial-gradient(circle at 40% 50%,#eee8 0 1px,#2228 2px 3px,transparent 4px 7px)' },
  pearl: { name: 'Перламутр', preview: 'linear-gradient(130deg,#fff9,#a8e3ff88,#f9b8e888,#ffeaad88,#fff5)' },
  wood: { name: 'Древесина', preview: 'repeating-linear-gradient(80deg,#20120988 0 2px,transparent 4px 8px,#fff5 10px 11px,transparent 13px 17px)' },
  scales: { name: 'Чешуя дракона', preview: 'repeating-radial-gradient(ellipse at 50% 0,#fff8 0 1px,transparent 2px 8px,#0008 9px 10px,transparent 11px 16px)' },
});
export const DEFAULT_DICE_STYLE = Object.freeze({ model: 'soft', material: 'opaque', color: '#e9e0cd', texture: 'plain' });
const KEY = 'emberkeeper.dice.appearance';
const LEGACY = {
  ivory: ['opaque', '#e9e0cd'], obsidian: ['opaque', '#121720'], arcane: ['metallic', '#1260d4'],
  amethyst: ['transparent', '#8d32c9'], emerald: ['transparent', '#07895f'], ruby: ['opaque', '#a1142a'],
  galaxy: ['opaque', '#1e2260'], amber: ['transparent', '#cb700e'], silver: ['metallic', '#92a2b5'], bronze: ['metallic', '#9d632c'],
};
export function normalizeDiceAppearance(value) {
  const old = typeof value?.preset === 'string' && Object.hasOwn(LEGACY, value.preset) ? LEGACY[value.preset] : null;
  return {
    model: typeof value?.model === 'string' && Object.hasOwn(DICE_MODELS, value.model) ? value.model : DEFAULT_DICE_STYLE.model,
    material: typeof value?.material === 'string' && Object.hasOwn(DICE_MATERIALS, value.material) ? value.material : old?.[0] || DEFAULT_DICE_STYLE.material,
    texture: typeof value?.texture === 'string' && Object.hasOwn(DICE_TEXTURES, value.texture) ? value.texture : DEFAULT_DICE_STYLE.texture,
    color: typeof value?.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color.toLowerCase() : old?.[1] || DEFAULT_DICE_STYLE.color,
  };
}
export function loadDiceAppearance() {
  try { return normalizeDiceAppearance(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ...DEFAULT_DICE_STYLE }; }
}
export function saveDiceAppearance(value) {
  const safe = normalizeDiceAppearance(value);
  try { localStorage.setItem(KEY, JSON.stringify(safe)); } catch {}
  return safe;
}
