import { normalizeDiceAppearance } from './dice-styles.js';
import { validVisualDice } from './dice-data.js';
export { diceFromResult, validVisualDice } from './dice-data.js';
// The animation illustrates an already-calculated roll; it never determines its result.
const seen = new Map();
let active = null;
const SOUND_KEY = 'emberkeeper.sound.off';

export function diceSoundEnabled() {
  try { return !localStorage.getItem(SOUND_KEY); } catch { return true; }
}
export function setDiceSoundEnabled(enabled) {
  try { if (enabled) localStorage.removeItem(SOUND_KEY); else localStorage.setItem(SOUND_KEY, '1'); } catch {}
  if (!enabled) stopSound(active);
}

let soundContext = null;
const soundBuffers = new Map();

function stopSound(roll) {
  if (!roll?.audio) return;
  try { roll.audio.stop(); } catch {}
  roll.audio = null;
}

function playDiceSound(id, roll) {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!diceSoundEnabled() || !Context) return;
  try {
    // Create and resume synchronously during the click, before asynchronous loading.
    soundContext ||= new Context();
    const ctx = soundContext, requestedAt = Date.now();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    let hash = 0;
    for (const ch of String(id || Math.random())) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
    const url = `assets/audio/dice/wood-${1 + hash % 4}.wav`;
    if (!soundBuffers.has(url)) {
      const buffer = fetch(url).then(r => { if (!r.ok) throw new Error('sound'); return r.arrayBuffer(); })
        .then(data => ctx.decodeAudioData(data)).catch(() => { soundBuffers.delete(url); return null; });
      soundBuffers.set(url, buffer);
    }
    soundBuffers.get(url).then(buffer => {
      if (!buffer || roll.disposed || !diceSoundEnabled() || Date.now() - requestedAt > 2000 || ctx.state !== 'running') return;
      const source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = buffer; gain.gain.value = 0.6;
      source.connect(gain); gain.connect(ctx.destination);
      roll.audio = source;
      source.onended = () => { if (roll.audio === source) roll.audio = null; gain.disconnect(); };
      source.start();
    }).catch(() => {});
  } catch { /* playback is optional, including in browsers that block autoplay */ }
}

export function clearDiceRoll() {
  const roll = active;
  active = null;
  if (!roll) return;
  roll.disposed = true;
  clearTimeout(roll.timer);
  stopSound(roll);
  roll.cleanup();
  roll.root.remove();
}

export function rollId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function showDiceRoll(roll) {
  const dice = validVisualDice(roll?.dice);
  if (!dice.length || typeof document === 'undefined') return;
  const now = Date.now();
  for (const [id, time] of seen) if (now - time > 30000) seen.delete(id);
  if (roll.id && seen.has(roll.id)) return;
  if (roll.id) seen.set(roll.id, now);
  clearDiceRoll();
  const root = document.createElement('div');
  root.className = 'dice3d-overlay';
  root.setAttribute('role', 'status');
  const canvas = document.createElement('canvas');
  const caption = document.createElement('div');
  caption.className = 'dice3d-caption';
  caption.textContent = `${String(roll.from || '').slice(0, 60)}${roll.from ? ' · ' : ''}${String(roll.label || roll.formula || '').slice(0, 120)} = ${roll.total}`;
  const details = document.createElement('div');
  details.className = 'dice3d-details';
  details.textContent = dice.map(d => d.kind === 'percent-tens' ? `десятки: ${String(d.value).padStart(2, '0')}` : d.kind === 'percent-ones' ? `единицы: ${d.value}` : `d${d.sides}: ${d.value}`).join('  ·  ');
  root.append(canvas, caption, details);
  const host = document.querySelector('.map-canvas-wrap, .pa-map') || document.body;
  host.append(root);
  const current = { root, disposed: false, timer: null, cleanup: () => {}, audio: null };
  active = current;
  // Play during the initiating gesture when possible; browsers may block remote autoplay.
  playDiceSound(roll.id, current);
  root.style.animationPlayState = 'paused';
  const startLifetime = () => {
    if (current.disposed) return;
    root.style.animationPlayState = 'running';
    current.timer = setTimeout(() => { if (active === current) clearDiceRoll(); }, 6500);
  };
  if (!globalThis.WebGLRenderingContext && !globalThis.WebGL2RenderingContext) {
    canvas.style.display = 'none'; startLifetime(); return;
  }
  import('./dice-webgl.js').then(m => {
    if (current.disposed || !root.isConnected) return;
    current.cleanup = m.animateDice(canvas, dice, roll.id, normalizeDiceAppearance(roll.appearance));
    startLifetime();
  }).catch(() => { if (!current.disposed) { canvas.style.display = 'none'; startLifetime(); } });
}
