// ============================================================
// EmberKeeper · кубики: парсер, движок, лоток, история
// Поддержка: 3d6, 2d8+1d4+3, d20, 4d6kh3, 2d20kl1, adv/dis, -2
// ============================================================

import { el, icon, clamp, randInt } from '../core/util.js';
import { openModal, toast, btn } from '../core/ui.js';
import { bus } from '../core/store.js';
import { diceFromResult, showDiceRoll, rollId, diceSoundEnabled, setDiceSoundEnabled } from '../core/dice-visual.js';
import { DICE_MODELS, DICE_MATERIALS, DICE_TEXTURES, DICE_GLITTER, DICE_COLOR_MIX, loadDiceAppearance, saveDiceAppearance } from '../core/dice-styles.js';

const HISTORY_MAX = 60;
let history = [];

export function rollHistory() { return history; }
export function clearHistory() { history = []; bus.emit('dice:history'); }

export function pushHistory(entry) {
  history.unshift(entry);
  if (history.length > HISTORY_MAX) history.length = HISTORY_MAX;
  bus.emit('dice:history', entry);
}

const SHARED_DICE_KEY = 'emberkeeper.dice.public';
export function diceShared() { try { return localStorage.getItem(SHARED_DICE_KEY) === '1'; } catch { return false; } }
export function diceVisibilityControl() {
  const check = el('input', { type: 'checkbox', checked: diceShared(), onchange: e => {
    try { localStorage.setItem(SHARED_DICE_KEY, e.target.checked ? '1' : '0'); } catch {}
    document.querySelectorAll('[data-dice-visibility]').forEach(input => { input.checked = e.target.checked; });
  }, 'data-dice-visibility': '1' });
  return el('label', { class: 'dice3d-setting' }, check, ' Показывать броски мастера игрокам');
}
export function diceSoundControl() {
  const check = el('input', { type: 'checkbox', checked: diceSoundEnabled(), onchange: e => {
    setDiceSoundEnabled(e.target.checked);
    document.querySelectorAll('[data-dice-sound]').forEach(input => { input.checked = e.target.checked; });
  }, 'data-dice-sound': '1' });
  return el('label', { class: 'dice3d-setting' }, check, ' Звук броска кубиков');
}
export function diceAppearanceControl() {
  let selected = loadDiceAppearance();
  const choices = el('div', { class: 'dice-model-choices' });
  const material = el('select', { class: 'input', 'aria-label': 'Материал кубиков' }, ...Object.entries(DICE_MATERIALS).map(([id, item]) => el('option', { value: id }, item.name)));
  material.value = selected.material;
  const random = el('input', { type: 'checkbox', checked: selected.random, 'aria-label': 'Случайное оформление каждого кубика', onchange: e => { selected = saveDiceAppearance({ ...selected, random: e.target.checked }); } });
  const textures = el('div', { class: 'dice-texture-choices', 'aria-label': 'Текстура кубиков' });
  const glitter = el('select', { class: 'input', 'aria-label': 'Блёстки кубиков' }, ...Object.entries(DICE_GLITTER).map(([id, name]) => el('option', { value: id }, name)));
  glitter.value = selected.glitter;
  const mix = el('select', { class: 'input', 'aria-label': 'Смешение цветов кубиков' }, ...Object.entries(DICE_COLOR_MIX).map(([id, name]) => el('option', { value: id }, name)));
  mix.value = selected.colorMix;
  const color2 = el('input', { type: 'color', value: selected.color2, 'aria-label': 'Второй цвет кубиков' });
  color2.disabled = selected.colorMix === 'single';
  const color = el('input', { type: 'color', value: selected.color, 'aria-label': 'Цвет кубиков' });
  const refresh = () => choices.replaceChildren(...Object.entries(DICE_MODELS).map(([id, item]) => el('button', {
    type: 'button', class: 'dice-model-choice' + (selected.model === id ? ' selected' : ''),
    'aria-pressed': selected.model === id ? 'true' : 'false',
    onclick: () => { selected = saveDiceAppearance({ ...selected, model: id }); refresh(); },
  }, el('span', { class: { sharp: 'dice-model-icon dice-model-sharp', soft: 'dice-model-icon dice-model-soft', faceted: 'dice-model-icon dice-model-faceted' }[id], style: { backgroundColor: selected.color } }, '20'),
  el('span', {}, el('strong', {}, item.name), el('small', {}, item.description)))));
  const refreshTextures = () => textures.replaceChildren(...Object.entries(DICE_TEXTURES).map(([id, item]) => el('button', {
    type: 'button', class: 'dice-texture-choice' + (selected.texture === id ? ' selected' : ''),
    'aria-pressed': selected.texture === id ? 'true' : 'false', title: item.name, 'data-dice-texture': id,
    onclick: () => { selected = saveDiceAppearance({ ...selected, texture: id }); refreshTextures(); },
  }, el('span', { class: 'dice-texture-swatch', style: { backgroundColor: selected.color, backgroundImage: item.image ? `url("${item.image}")` : 'linear-gradient(135deg,#fff5,#0004)', backgroundSize: 'cover', backgroundBlendMode: item.image ? 'multiply' : 'normal' } }), el('span', {}, item.name))));
  material.addEventListener('change', () => { selected = saveDiceAppearance({ ...selected, material: material.value }); });
  glitter.addEventListener('change', () => { selected = saveDiceAppearance({ ...selected, glitter: glitter.value }); });
  mix.addEventListener('change', () => { selected = saveDiceAppearance({ ...selected, colorMix: mix.value }); color2.disabled = selected.colorMix === 'single'; });
  color2.addEventListener('input', () => { selected = saveDiceAppearance({ ...selected, color2: color2.value }); });
  color.addEventListener('input', () => { selected = saveDiceAppearance({ ...selected, color: color.value }); refresh(); refreshTextures(); });
  refresh(); refreshTextures();
  return el('details', { class: 'dice-style-panel' },
    el('summary', {}, 'Оформление кубиков'),
    // Keep the picker usable if an older cached app.css is still on screen.
    el('style', {}, `.dice-texture-title{font-size:12px;color:var(--muted,#aaa);margin:10px 0 6px}
.dice-texture-choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:6px;margin-bottom:12px}
.dice-texture-choice{display:flex;flex-direction:column;gap:5px;align-items:center;justify-content:center;min-height:64px;padding:6px 3px;border:1px solid var(--line-soft,#55483c);border-radius:9px;background:var(--panel,#211b16);color:var(--text,#eee);font-size:10px;cursor:pointer}
.dice-texture-choice.selected{border-color:var(--accent,#df985d);box-shadow:inset 0 0 0 1px var(--accent,#df985d)}
.dice-texture-choice:focus-visible{outline:2px solid var(--accent,#df985d);outline-offset:2px}
.dice-texture-swatch{display:block;width:42px;height:30px;border-radius:8px;border:1px solid #ffffff70;box-shadow:inset 0 2px 4px #fff6,inset 0 -3px 5px #0006}`), choices,
    el('label', { class: 'dice3d-setting' }, random, ' Случайные — у каждого кубика своя форма, материал, цвет и текстура'),
    el('div', { class: 'dice-style-options' }, el('label', {}, 'Материал', material), el('label', {}, 'Цвет', color)),
    el('div', { class: 'dice-style-options' }, el('label', {}, 'Смешение цветов', mix), el('label', {}, 'Второй цвет', color2), el('label', {}, 'Блёстки', glitter)),
    el('div', { class: 'dice-texture-title' }, 'Текстура'), textures,
    el('button', { type: 'button', class: 'btn sm soft', onclick: () => showDiceRoll({ id: rollId(), from: 'Образец', formula: 'd20 + d6 + d4', total: 24, dice: [{ sides: 20, value: 15 }, { sides: 6, value: 6 }, { sides: 4, value: 3 }], appearance: selected }) }, 'Показать пробный бросок'),
    el('div', { class: 'tiny muted' }, 'У каждого набора своя форма и шрифт. Оформление ваших публичных бросков увидят участники стола.'),
  );
}

export function presentRoll(r, label = '') {
  const dice = diceFromResult(r);
  if (!dice.length) return;
  const msg = { type: 'dice', id: rollId(), from: 'Мастер', formula: r.formula, total: r.total, label, dice, appearance: loadDiceAppearance() };
  showDiceRoll(msg);
  if (!diceShared()) return;
  import('./table.js').then(({ liveBus }) => liveBus().send(msg)).catch(() => {});
}

// ---------------- парсер ----------------

const TOKEN_RE = /([+-])?\s*(\d*)d(\d+|%|100)(?:\s*(adv|dis|advantage|disadvantage|kh|kl)\s*(\d+)?)?|([+-])\s*(\d+)/gi;

export function parseFormula(raw) {
  const src = String(raw || '').trim().toLowerCase();
  if (!src) return null;
  let mode = 'normal';
  let text = src;
  if (/\badv(antage)?\b/.test(text)) mode = 'adv';
  if (/\bdis(advantage)?\b/.test(text)) mode = 'dis';
  text = text.replace(/\b(adv(antage)?|dis(advantage)?)\b/g, ' ');
  // русские слова: «d20 с преимуществом», «помеха», «преим.», «пом.»

  // важное: js \b не работает с кириллицей, поэтому — явные классы
  if (/[А-ЯЁа-яё]/.test(text)) {
    if (/преимуществ|преим\.?|с\s+плюсом/.test(text)) mode = 'adv';
    if (/помех|пом\./.test(text)) mode = 'dis';
    text = text.replace(/с\s+преимуществом|преимущество|преимущества|преим\.?|с\s+плюсом|помеха|помехой|помехи|пом\.|[А-ЯЁа-яё]+/gi, ' ');
  }

  const terms = [];
  let m, lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let cleaned = text.replace(/\s+/g, '');
  // Константа перед костями тоже должна войти в сумму: 3+2d6.
  if (/^\d+(?=[+-])/.test(cleaned)) cleaned = '+' + cleaned;
  if (!/^[+-]?(\d*d(\d+|%)|(\d*d(\d+|%))(kh|kl)\d*|\d+)([+-](\d*d(\d+|%)|\d+))*$/i.test(cleaned)) return null;

  while ((m = TOKEN_RE.exec(cleaned)) !== null) {
    const sign = m[1] === '-' ? -1 : 1;
    if (m[6]) { // flat modifier
      terms.push({ type: 'mod', sign: m[6] === '-' ? -1 : 1, value: parseInt(m[7], 10) });
      continue;
    }
    const count = clamp(parseInt(m[2] || '1', 10), 0, 100);   // 0d6 — допустимая запись, даёт 0
    const sides = clamp(m[3] === '%' ? 100 : parseInt(m[3], 10), 2, 1000);
    let select = null, keep = null;
    if (m[4]) {
      const k = m[4].toLowerCase();
      if (k === 'kh') select = 'kh'; else if (k === 'kl') select = 'kl';
      keep = clamp(parseInt(m[5] || '1', 10), 1, count);
    }
    terms.push({ type: 'dice', sign, count, sides, select, keep });
    lastIndex = TOKEN_RE.lastIndex;
  }
  if (!terms.length) return null;
  return { raw: String(raw).trim(), terms, mode, cleaned };
}

export function rollFormula(raw, { rng = Math.random } = {}) {
  const f = parseFormula(raw);
  if (!f) return null;
  if (f.mode === 'adv' || f.mode === 'dis') {
    const first = rollFormula(f.cleaned, { rng }), second = rollFormula(f.cleaned, { rng });
    const winner = f.mode === 'adv' ? (first.total >= second.total ? first : second) : (first.total <= second.total ? first : second);
    return { formula: f.raw, parts: [...winner.parts, { type: 'mode', mode: f.mode, hi: first, lo: second }], total: winner.total, mode: f.mode, modeRolls: [first, second] };
  }
  const parts = [];
  let total = 0;
  for (const t of f.terms) {
    if (t.type === 'mod') { total += t.sign * t.value; parts.push({ ...t, subtotal: t.sign * t.value }); continue; }
    let rolls = Array.from({ length: t.count }, () => 1 + Math.floor(rng() * t.sides));
    let kept = rolls.slice();
    let dropped = [];
    if (t.select === 'kh') {
      const sorted = [...rolls].sort((a, b) => b - a);
      kept = sorted.slice(0, t.keep);
      dropped = sorted.slice(t.keep);
    } else if (t.select === 'kl') {
      const sorted = [...rolls].sort((a, b) => a - b);
      kept = sorted.slice(0, t.keep);
      dropped = sorted.slice(t.keep);
    }
    const sum = kept.reduce((a, b) => a + b, 0);
    total += t.sign * sum;
    parts.push({ ...t, rolls, kept, dropped, subtotal: t.sign * sum });
  }

  return { formula: f.raw, parts, total, mode: 'normal' };
}

export function describeRoll(r) {
  if (!r) return '';
  const bits = r.parts.map(p => {
    if (p.type === 'mod') return (p.sign < 0 ? '−' : '+') + p.value;
    if (p.type === 'mode') return `${p.mode === 'adv' ? 'преимущество' : 'помеха'} (${p.hi.total}/${p.lo.total})`;
    const sign = p.sign < 0 ? '−' : '';
    const dice = p.kept?.length === p.rolls.length
      ? `[${p.rolls.join(', ')}]`
      : `[${p.kept.join(', ')}${p.dropped?.length ? ' / ' + p.dropped.join(', ') : ''}]`;
    return `${sign}${dice}d${p.sides}`;
  });
  return bits.join(' ');
}

// Render exactly the rolls that contributed to the displayed result.
function diceFaceRow(r) {
  const row = el('div', { class: 'dice-faces' });
  const groups = r.modeRolls || [r];
  const winner = r.modeRolls ? (r.mode === 'dis' ? (groups[0].total <= groups[1].total ? 0 : 1) : (groups[0].total >= groups[1].total ? 0 : 1)) : -1;
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
    for (const p of groups[groupIndex].parts || []) {
      if (p.type !== 'dice') continue;
      const kept = [...(p.kept || p.rolls)];
      p.rolls.forEach((value, index) => {
        const keptIndex = kept.indexOf(value), keep = keptIndex >= 0 && (winner < 0 || groupIndex === winner);
        if (keptIndex >= 0) kept.splice(keptIndex, 1);
        row.append(el('span', { class: 'die d' + p.sides + (keep ? '' : ' dropped') + (p.sides === 20 ? ' d20' : '') + (p.sides === 20 && value === 20 && keep ? ' crit' : ''), style: { animationDelay: `${index * 30}ms` } }, String(value)));
      });
    }
  }
  return row;
}

// ---------------- предустановки ----------------

export const QUICK = [
  { label: 'd20', f: 'd20' },
  { label: 'd20 + преимущество', f: 'd20 adv' },
  { label: 'Атака +5', f: 'd20+5' },
  { label: 'Инициатива', f: 'd20' },
  { label: 'Урон 2d6+3', f: '2d6+3' },
  { label: 'Урон 1d8+4', f: '1d8+4' },
  { label: 'Критический 4d6', f: '4d6' },
  { label: 'Лечение 2d4+2', f: '2d4+2' },
  { label: 'Хиты 5d8', f: '5d8' },
  { label: 'Магическая стрела 3d4+3', f: '3d4+3' },
  { label: 'Скрытность 2d20', f: '2d20kh1' },
  { label: 'Помеха d20', f: 'd20 dis' },
];

// ---------------- лоток кубиков ----------------

let trayRef = null;

export function openDiceTray({ preset = '', title = 'Кости', onResult = null } = {}) {
  if (trayRef) { try { trayRef.close(); } catch {} trayRef = null; }

  const resultHost = el('div', { class: 'dice-result-host' });
  const inputEl = el('input', { class: 'input', placeholder: 'Например: 2d6+3, d20 adv, 4d6kh3', value: preset, spellcheck: 'false' });
  const logHost = el('div', { class: 'dice-log' });

  const doRoll = (formula) => {
    const val = String(formula ?? inputEl.value ?? '').trim();
    if (!val) return;
    inputEl.value = val;
    const r = rollFormula(val);
    if (!r) { toast('Не понял формулу. Примеры: d20, 2d6+3, 4d6kh3, d20 adv', { type: 'warn' }); return; }
    showResult(r);
    presentRoll(r);
    if (onResult) onResult(r);
  };

  const quick = el('div', { class: 'dice-quick' },
    ...QUICK.map(q => el('button', {
      class: 'chip', type: 'button', onclick: () => doRoll(q.f),
    }, q.label))
  );

  const showResult = (r) => {
    const card = el('div', { class: 'dice-card' },
      el('div', { class: 'dice-formula' }, r.formula),
      el('div', { class: 'dice-total' + (r.mode !== 'normal' ? ' ' + r.mode : '') },
        el('span', { class: 'num' }, String(r.total)),
        r.mode !== 'normal' ? el('span', { class: 'mode' }, r.mode === 'adv' ? 'с преимуществом' : 'с помехой') : null,
      ),
      el('div', { class: 'dice-detail' }, describeRoll(r)),
    );

    const diceRow = diceFaceRow(r);
    resultHost.replaceChildren(card, diceRow);
    pushHistory({ formula: r.formula, total: r.total, mode: r.mode, at: Date.now(), detail: describeRoll(r) });
    renderLog();
  };

  const renderLog = () => {
    const items = history.slice(0, 12);
    logHost.replaceChildren(...(items.length ? items.map(h =>
      el('div', { class: 'dice-log-row' },
        el('span', { class: 'f mono' }, h.formula),
        el('span', { class: 'v' }, String(h.total)),
        el('span', { class: 't' }, new Date(h.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })),
      )) : [el('div', { class: 'muted small center', style: { padding: '12px' } }, 'История бросков появится здесь')]));
  };
  renderLog();

  const formulas = el('div', { class: 'row tight' },
    ...['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'].map(s => el('button', {
      class: 'btn sm', type: 'button', onclick: () => doRoll(`d${s}`),
    }, `d${s}`)),
    el('button', { class: 'btn sm soft', type: 'button', onclick: () => doRoll('2d20kh1') }, 'преим.'),
    el('button', { class: 'btn sm soft', type: 'button', onclick: () => doRoll('2d20kl1') }, 'помеха'),
  );

  const body = el('div', { class: 'dice-tray' },
    el('div', { class: 'row', style: { gap: '8px' } },
      el('button', { class: 'btn primary lg', type: 'button', onclick: () => doRoll(), style: { padding: '0 22px' } }, icon('dice'), 'Бросить'),
      inputEl,
    ),
    diceVisibilityControl(),
    diceSoundControl(),
    diceAppearanceControl(),
    formulas,
    quick,
    resultHost,
    el('div', { class: 'divider' }),
    el('div', { class: 'spread' },
      el('div', { class: 'kicker' }, 'Последние броски'),
      el('div', { class: 'row tight' },
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => { clearHistory(); renderLog(); } }, 'Очистить'),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: async () => {
          const { copy } = await import('../core/ui.js');
          copy(history.map(h => `${h.formula} = ${h.total}`).join('\n'));
        } }, 'Копировать'),
      ),
    ),
    logHost,
  );

  if (preset) setTimeout(() => doRoll(preset), 120);

  trayRef = openModal({
    title, sub: 'Формулы, преимущество и история — всё в одном окне', size: 'lg',
    body, onClose: () => { trayRef = null; },
  });
  inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') doRoll(); });
  return trayRef;
}

// ---------------- быстрые броски без окна ----------------

export function quickRoll(formula, flavor = '') {
  const r = rollFormula(formula);
  if (!r) { toast('Плохая формула: ' + formula, { type: 'warn' }); return null; }
  pushHistory({ formula: r.formula, total: r.total, mode: r.mode, at: Date.now(), detail: describeRoll(r), flavor });
  presentRoll(r, flavor);
  toast(`${flavor ? flavor + ': ' : ''}${r.formula} → ${r.total}`, { type: 'ok', ms: 2600 });
  return r;
}

// ---------------- инициатива ----------------

export function rollInitiative(bonus = 0) {
  const a = randInt(1, 20), b = randInt(1, 20);
  return { roll: a, advantageRoll: b, total: Math.max(a, b) + bonus, used: Math.max(a, b) };
}

// ---------------- страница «Кости» ----------------

export function renderDice(view, header) {
  const host = el('div', { class: 'page' });
  const left = el('div', { class: 'stack-3' });
  const right = el('div', { class: 'stack-3' });
  host.append(el('div', { class: 'grid', style: { gridTemplateColumns: 'minmax(0,1.4fr) minmax(280px,1fr)', gap: '18px', alignItems: 'start' } }, left, right));
  view.append(host);
  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Кости'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'броски и история')),
    el('div', { class: 'spacer' }),
    btn('Открыть лоток', { icon: 'dice', size: 'sm', cls: 'primary', onClick: () => openDiceTray({}) }),
  );

  const resultHost = el('div', { class: 'dice-result-host' });
  const inputEl = el('input', { class: 'input', placeholder: '2d6+3, d20 adv, 4d6kh3…', spellcheck: 'false' });
  const logHost = el('div', { class: 'dice-log' });
  const statsHost = el('div', { class: 'tiny muted' });

  const showResult = (r) => {
    if (!r) return;
    const diceRow = diceFaceRow(r);
    resultHost.replaceChildren(
      el('div', { class: 'dice-formula' }, r.formula),
      el('div', { class: 'dice-total' + (r.mode !== 'normal' ? ' ' + r.mode : '') },
        el('span', { class: 'num' }, String(r.total)),
        r.mode !== 'normal' ? el('span', { class: 'mode' }, r.mode === 'adv' ? 'преимущество' : 'помеха') : null,
      ),
      el('div', { class: 'dice-detail' }, describeRoll(r)),
      diceRow,
    );
    pushHistory({ formula: r.formula, total: r.total, mode: r.mode, at: Date.now(), detail: describeRoll(r) });
    drawLog();
  };

  const doRoll = (f) => {
    const r = rollFormula(f ?? inputEl.value);
    if (!r) return toast('Не понял формулу. Примеры: d20, 2d6+3, 4d6kh3, d20 adv', { type: 'warn' });
    inputEl.value = f ?? inputEl.value;
    showResult(r);
    presentRoll(r);
  };

  left.append(
    el('div', { class: 'panel', style: { padding: '18px' } },
      el('div', { class: 'row', style: { gap: '8px' } },
        el('button', { class: 'btn primary lg', onclick: () => doRoll() }, icon('dice'), 'Бросить'),
        inputEl,
      ),
      el('div', { class: 'row tight', style: { marginTop: '10px', flexWrap: 'wrap' } },
        ...['d4', '6', '8', '10', '12', '20', '100'].map(s => el('button', { class: 'btn sm', onclick: () => doRoll(`d${s}`) }, `d${s}`)),
        el('button', { class: 'btn sm soft', onclick: () => doRoll('2d20kh1') }, 'преимущество'),
        el('button', { class: 'btn sm soft', onclick: () => doRoll('2d20kl1') }, 'помеха'),
        el('button', { class: 'btn sm ghost', onclick: () => doRoll('4d6kh3') }, '4d6kh3'),
      ),
      diceVisibilityControl(),
      diceSoundControl(),
      diceAppearanceControl(),
      el('div', { class: 'divider' }),
      resultHost,
      el('div', { style: { marginTop: '10px' } }, statsHost),
    ),
    el('div', { class: 'panel', style: { padding: '16px' } },
      el('div', { class: 'kicker' }, 'Быстрые наборы'),
      el('div', { class: 'dice-quick', style: { marginTop: '8px' } },
        ...QUICK.map(q => el('button', { class: 'chip', onclick: () => doRoll(q.f) }, q.label)),
      ),
    ),
  );

  right.append(
    el('div', { class: 'panel', style: { padding: '16px' } },
      el('div', { class: 'row between' },
        el('div', { class: 'kicker' }, 'История'),
        el('div', { class: 'row tight' },
          el('button', { class: 'btn xs ghost', onclick: () => { clearHistory(); drawLog(); } }, 'Очистить'),
          el('button', { class: 'btn xs ghost', onclick: async () => { const { copy } = await import('../core/ui.js'); copy(history.map(h => `${h.formula} = ${h.total}`).join('\n')); } }, 'Копировать'),
        ),
      ),
      logHost,
    ),
    el('div', { class: 'panel', style: { padding: '16px' } },
      el('div', { class: 'kicker' }, 'Подсказки'),
      el('div', { class: 'tiny muted', style: { lineHeight: '1.7' } },
        'd20 — проверка · 2d6+3 — урон · 4d6kh3 — характеристики · 2d20kh1 — преимущество · d% — процентник · можно смешивать: 1d8+1d6+2',
      ),
    ),
  );

  function drawLog() {
    logHost.replaceChildren(...(history.length ? history.slice(0, 30).map(h =>
      el('div', { class: 'dice-log-row' },
        el('span', { class: 'f' }, h.formula),
        el('span', { class: 'v' }, String(h.total)),
        el('span', { class: 't' }, new Date(h.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })),
      )) : [el('div', { class: 'muted small', style: { padding: '10px' } }, 'Пока пусто.')]));
    if (history.length) {
      const avg = (history.reduce((a, h) => a + h.total, 0) / history.length).toFixed(1);
      const max = Math.max(...history.map(h => h.total));
      statsHost.textContent = `Бросков: ${history.length} · максимум ${max} · среднее ${avg}`;
    }
  }
  drawLog();
  if (!history.length) resultHost.append(el('div', { class: 'muted' }, 'Бросьте кости — результат появится здесь'));
  inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') doRoll(); });
  return { destroy() {} };
}
