import * as THREE from '../../assets/vendor/three.module.min.js';

// Offline, deterministic pigment patterns: the chosen colour remains the base
// pigment, while the map adds veins, flecks and inclusions to every surface.
export function createDiceTexture(kind) {
  if (kind === 'plain') return null;
  const size = 512, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(size, size);
  let state = 381241;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = random(), wave = Math.sin(x * 0.035 + Math.sin(y * 0.025) * 2.1 + Math.sin((x + y) * 0.012) * 2);
    let v = 0.85, r = 1, g = 1, b = 1;
    if (kind === 'marble') {
      const vein = Math.pow(Math.max(0, Math.sin(x * .035 + y * .024 + 2.7 * Math.sin(y * .013) + Math.sin(x * .02))), 20);
      v = .91 - vein * .43 + wave * .045 + n * .04;
    } else if (kind === 'galaxy') {
      const cloud = Math.sin(x * .018 + Math.sin(y * .017) * 3) * Math.cos(y * .022 + Math.sin(x * .013) * 2);
      v = .47 + .36 * Math.max(0, cloud) + n * .09;
      r = .88 + .12 * Math.max(0, cloud); g = .82 + .12 * Math.max(0, -cloud); b = 1;
      if (n > .996) v = 1.3;
    } else if (kind === 'glitter') {
      v = .72 + n * .15 + wave * .06;
      if (n > .955) { v = 1.25; r = 1; g = .93; b = .72 + random() * .28; }
    } else if (kind === 'stone') {
      v = .62 + n * .27 + wave * .09;
      if (n > .93) v = .99; else if (n < .055) v = .34;
    } else if (kind === 'pearl') {
      const stripe = Math.sin(x * .035 + y * .014 + Math.sin(y * .025) * 3);
      v = .84 + .13 * stripe;
      r = .93 + .07 * Math.sin(x * .012); g = .94 + .06 * Math.sin(y * .015 + 2); b = .93 + .07 * Math.cos((x+y) * .009);
    } else if (kind === 'wood') {
      const grain = Math.sin(x * .11 + 2.8 * Math.sin(y * .009) + Math.sin(x * .03 + y * .01));
      v = .74 + .16 * grain + n * .06;
    } else if (kind === 'scales') {
      const row = Math.floor(y / 40), sx = ((x + (row % 2) * 24) % 48) - 24, sy = (y % 40) - 6;
      const edge = Math.abs(Math.sqrt((sx / 24) ** 2 + (sy / 36) ** 2) - .94);
      v = (edge < .075 && sy > 0 ? .45 : .77 + .13 * (1 - Math.min(1, Math.abs(sx) / 24))) + n * .05;
    }
    const i = (y * size + x) * 4;
    image.data[i] = Math.min(255, 255 * v * r); image.data[i+1] = Math.min(255, 255 * v * g); image.data[i+2] = Math.min(255, 255 * v * b); image.data[i+3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  if (kind === 'glitter' || kind === 'galaxy') {
    for (let i = 0; i < (kind === 'glitter' ? 500 : 100); i++) {
      const x = random() * size, y = random() * size, radius = random() * (kind === 'glitter' ? 1.8 : 1.3) + .4;
      ctx.fillStyle = random() > .35 ? 'rgba(255,255,255,.9)' : 'rgba(255,220,169,.8)';
      ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
      if (i % 13 === 0) { ctx.fillRect(x - radius * 3, y, radius * 6, .6); ctx.fillRect(x, y - radius * 3, .6, radius * 6); }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}
