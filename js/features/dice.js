// ============================================================
// EmberKeeper · кубики: парсер, движок, лоток, история
// Поддержка: 3d6, 2d8+1d4+3, d20, 4d6kh3, 2d20kl1, adv/dis, -2
// ============================================================

import { el, icon, clamp, randInt } from '../core/util.js';
import { openModal, toast, btn } from '../core/ui.js';
import { bus } from '../core/store.js';

const HISTORY_MAX = 60;
let history = [];

export function rollHistory() { return history; }
export function clearHistory() { history = []; bus.emit('dice:history'); }

export function pushHistory(entry) {
  history.unshift(entry);
  if (history.length > HISTORY_MAX) history.length = HISTORY_MAX;
  bus.emit('dice:history', entry);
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

  if (f.mode === 'adv' || f.mode === 'dis') {
    const hi = rollDie(f), lo = rollDie(f);
    const chosen = (f.mode === 'adv' ? Math.max(hi.total, lo.total) : Math.min(hi.total, lo.total));
    parts.push({ type: 'mode', mode: f.mode, hi, lo });
    return { formula: f.raw, parts, total: chosen, mode: f.mode, modeRolls: [hi, lo] };
  }
  return { formula: f.raw, parts, total, mode: 'normal' };
}

function rollDie(f) {
  const copy = { terms: f.terms.map(t => ({ ...t })), mode: 'normal' };
  const parts = [];
  let total = 0;
  for (const t of copy.terms) {
    if (t.type === 'mod') { total += t.sign * t.value; continue; }
    let rolls = Array.from({ length: t.count }, () => 1 + Math.floor(Math.random() * t.sides));
    if (t.select === 'kh') rolls = [...rolls].sort((a, b) => b - a).slice(0, t.keep);
    if (t.select === 'kl') rolls = [...rolls].sort((a, b) => a - b).slice(0, t.keep);
    const sum = rolls.reduce((a, b) => a + b, 0);
    total += t.sign * sum;
    parts.push({ ...t, rolls, subtotal: t.sign * sum });
  }
  return { total, parts };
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

    // крупные кости
    const diceRow = el('div', { class: 'dice-faces' });
    for (const p of r.parts) {
      if (p.type !== 'dice') continue;
      p.rolls.forEach((v, i) => {
        const kept = p.kept?.includes(v) || p.kept?.length === p.rolls.length;
        diceRow.append(el('span', { class: 'die' + (kept ? '' : ' dropped'), style: { animationDelay: (i * 30) + 'ms' } }, String(v)));
      });
    }
    if (r.modeRolls) {
      const [hi, lo] = r.modeRolls;
      [hi, lo].forEach((x, i) => {
        const isWinner = x === r.parts[r.parts.length - 1]?.[r.mode === 'adv' ? 'hi' : 'lo'];
        diceRow.append(el('span', { class: 'die d20' + (isWinner ? ' crit' : ' dropped'), style: { animationDelay: (i * 60) + 'ms' } }, String(x.total)));
      });
    }
    resultHost.replaceChildren(card, diceRow);
    pushHistory({ formula: r.formula, total: r.total, mode: r.mode, at: Date.now(), detail: describeRoll(r) });
    renderLog();
    // мелкий звук
    try { click(660 + Math.min(300, r.total * 6)); } catch {}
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

// звук щелчка без ассетов
let audioCtx = null;
function click(freq = 720) {
  if (!(awaitSound())) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 1.7, t + 0.05);
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(audioCtx.destination);
    o.start(t); o.stop(t + 0.13);
  } catch {}
}
function awaitSound() { try { return !localStorage.getItem('emberkeeper.sound.off'); } catch { return true; } }

// ---------------- быстрые броски без окна ----------------

export function quickRoll(formula, flavor = '') {
  const r = rollFormula(formula);
  if (!r) { toast('Плохая формула: ' + formula, { type: 'warn' }); return null; }
  pushHistory({ formula: r.formula, total: r.total, mode: r.mode, at: Date.now(), detail: describeRoll(r), flavor });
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
    const diceRow = el('div', { class: 'dice-faces' });
    for (const p of r.parts) {
      if (p.type !== 'dice') continue;
      p.rolls.forEach((v, i) => {
        const kept = p.kept?.includes(v) || p.kept?.length === p.rolls.length;
        diceRow.append(el('span', { class: 'die d' + p.sides + (kept ? '' : ' dropped') + (p.sides === 20 ? ' d20' : '') + (p.sides === 20 && v === 20 ? ' crit' : '') }, String(v)));
      });
    }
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
    try { click(660 + Math.min(300, r.total * 6)); } catch {}
  };

  const doRoll = (f) => {
    const r = rollFormula(f ?? inputEl.value);
    if (!r) return toast('Не понял формулу. Примеры: d20, 2d6+3, 4d6kh3, d20 adv', { type: 'warn' });
    inputEl.value = f ?? inputEl.value;
    showResult(r);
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
