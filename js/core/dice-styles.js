// A roll carries a bounded appearance, not arbitrary shader/material data.
export const DICE_MODELS = Object.freeze({
  sharp: { name: 'Классические', description: 'Острые грани · чёткие цифры', font: 'helvetiker', bevel: 0 },
  soft: { name: 'Округлые', description: 'Мягкие края · изящные цифры', font: 'gentilis', bevel: 0.12 },
  faceted: { name: 'Огранённые', description: 'Широкая огранка · выразительные цифры', font: 'optimer', bevel: 0.24 },
});
export const DICE_MATERIALS = Object.freeze({
  opaque: { name: 'Непрозрачный', opacity: 1, metalness: 0.10, roughness: 0.34 },
  transparent: { name: 'Полупрозрачный', opacity: 0.84, metalness: 0.03, roughness: 0.12 },
  metallic: { name: 'Металлический', opacity: 1, metalness: 0.8, roughness: 0.23 },
});
// URLs are resolved against the module, so desktop, Android and subpaths agree.
const textureImage = name => new URL(`../../assets/img/dice-textures/${name}.jpg`, import.meta.url).href;
export const DICE_TEXTURES = Object.freeze({
  plain: { name: 'Гладкая', image: null },
  marble: { name: 'Мрамор', image: textureImage('marble') },
  galaxy: { name: 'Космос', image: textureImage('galaxy') },
  glitter: { name: 'Звёздная пыль', image: textureImage('glitter') },
  stone: { name: 'Кристальный камень', image: textureImage('stone') },
  pearl: { name: 'Перламутр', image: textureImage('pearl') },
  wood: { name: 'Древесина', image: textureImage('wood') },
  scales: { name: 'Чешуя дракона', image: textureImage('scales') },
});
export const DICE_GLITTER = Object.freeze({
  none: 'Без блёсток', silver: 'Серебряные', gold: 'Золотые', iridescent: 'Радужные',
});
export const DICE_COLOR_MIX = Object.freeze({ single: 'Один цвет', layered: 'Два цвета слоями', swirl: 'Два цвета с разводами' });
export const DEFAULT_DICE_STYLE = Object.freeze({ model: 'soft', material: 'opaque', color: '#e9e0cd', texture: 'plain', glitter: 'none', colorMix: 'single', color2: '#4e62ba', random: false });
const KEY = 'emberkeeper.dice.appearance';
const LEGACY = {
  ivory: ['opaque', '#e9e0cd'], obsidian: ['opaque', '#121720'], arcane: ['metallic', '#1260d4'],
  amethyst: ['transparent', '#8d32c9'], emerald: ['transparent', '#07895f'], ruby: ['opaque', '#a1142a'],
  galaxy: ['opaque', '#1e2260'], amber: ['transparent', '#cb700e'], silver: ['metallic', '#92a2b5'], bronze: ['metallic', '#9d632c'],
};
export function normalizeDiceAppearance(value) {
  const old = typeof value?.preset === 'string' && Object.hasOwn(LEGACY, value.preset) ? LEGACY[value.preset] : null;
  return {
    random: value?.random === true,
    model: typeof value?.model === 'string' && Object.hasOwn(DICE_MODELS, value.model) ? value.model : DEFAULT_DICE_STYLE.model,
    material: typeof value?.material === 'string' && Object.hasOwn(DICE_MATERIALS, value.material) ? value.material : old?.[0] || DEFAULT_DICE_STYLE.material,
    texture: typeof value?.texture === 'string' && Object.hasOwn(DICE_TEXTURES, value.texture) ? value.texture : DEFAULT_DICE_STYLE.texture,
    glitter: typeof value?.glitter === 'string' && Object.hasOwn(DICE_GLITTER, value.glitter) ? value.glitter : DEFAULT_DICE_STYLE.glitter,
    colorMix: typeof value?.colorMix === 'string' && Object.hasOwn(DICE_COLOR_MIX, value.colorMix) ? value.colorMix : DEFAULT_DICE_STYLE.colorMix,
    color2: typeof value?.color2 === 'string' && /^#[0-9a-f]{6}$/i.test(value.color2) ? value.color2.toLowerCase() : DEFAULT_DICE_STYLE.color2,
    color: typeof value?.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color.toLowerCase() : old?.[1] || DEFAULT_DICE_STYLE.color,
  };
}
// A roll ID and a die index determine the same palette on every client; this
// never consumes the game's random numbers and never changes the roll result.
export function diceAppearanceForDie(appearance, rollSeed, dieIndex) {
  const style = normalizeDiceAppearance(appearance);
  if (!style.random) return style;
  let state = 2166136261;
  for (const ch of `${String(rollSeed ?? '')}:${dieIndex}`) state = Math.imul(state ^ ch.charCodeAt(0), 16777619) >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const pick = values => values[Math.floor(random() * values.length)];
  const hue = random(), saturation = .58 + random() * .37, lightness = .3 + random() * .32;
  const f = n => { const k = (n + hue * 12) % 12, a = saturation * Math.min(lightness, 1 - lightness); return lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  const color = '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  return { ...style, model: pick(Object.keys(DICE_MODELS)), material: pick(Object.keys(DICE_MATERIALS)), texture: pick(Object.keys(DICE_TEXTURES)), color };
}

export function loadDiceAppearance() {
  try { return normalizeDiceAppearance(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ...DEFAULT_DICE_STYLE }; }
}
export function saveDiceAppearance(value) {
  const safe = normalizeDiceAppearance(value);
  try { localStorage.setItem(KEY, JSON.stringify(safe)); } catch {}
  return safe;
}
