// Wire-safe description of the already calculated dice, shared by server and clients.
export const VISUAL_DICE_LIMIT = 24;

export function percentileDice(value, outcome) {
  if (!Number.isInteger(value) || value < 1 || value > 100) return [];
  const mark = outcome === 'high' || outcome === 'low' ? { outcome } : {};
  // 10 is the second die's tenth face. Thus 100 is 90 + 10.
  return [
    { sides: 10, value: Math.floor((value - 1) / 10) * 10, kind: 'percent-tens', ...mark },
    { sides: 10, value: ((value - 1) % 10) + 1, kind: 'percent-ones', ...mark },
  ];
}

export function validVisualDice(dice) {
  if (!Array.isArray(dice)) return [];
  const result = [];
  for (const d of dice.slice(0, VISUAL_DICE_LIMIT)) {
    const sides = Number(d?.sides), value = Number(d?.value);
    if (!Number.isInteger(sides) || !Number.isInteger(value)) continue;
    const mark = d.outcome === 'high' || d.outcome === 'low' ? { outcome: d.outcome } : {};
    if (sides === 100 && !d.kind) {
      const pair = percentileDice(value, d.outcome);
      if (result.length + pair.length > VISUAL_DICE_LIMIT) break;
      result.push(...pair); continue;
    }
    const kind = d.kind;
    if (kind === 'percent-tens') {
      if (sides !== 10 || value < 0 || value > 90 || value % 10 !== 0) continue;
      result.push({ sides, value, kind, ...mark });
    } else if (kind === 'percent-ones') {
      if (sides !== 10 || value < 1 || value > 10) continue;
      result.push({ sides, value, kind, ...mark });
    } else if (!kind && sides >= 2 && sides <= 1000 && value >= 1 && value <= sides) {
      result.push({ sides, value, ...mark });
    }
    if (result.length >= VISUAL_DICE_LIMIT) break;
  }
  return result;
}

export function diceFromResult(result) {
  if (!result) return [];
  let entries = [];
  const modeRolls = Array.isArray(result.modeRolls) && result.modeRolls.length === 2 ? result.modeRolls : null;
  if (modeRolls) {
    const winner = result.mode === 'dis'
      ? (modeRolls[0].total <= modeRolls[1].total ? 0 : 1)
      : (modeRolls[0].total >= modeRolls[1].total ? 0 : 1);
    modeRolls.forEach((roll, index) => {
      const outcome = index === winner ? (result.mode === 'dis' ? 'low' : 'high') : undefined;
      for (const p of roll.parts || []) if (p.type === 'dice') for (const value of p.rolls || []) entries.push({ sides: p.sides, value, outcome });
    });
  } else {
    for (const p of result.parts || []) {
      if (p.type !== 'dice') continue;
      const choices = p.sides === 20 && p.rolls?.length === 2 && p.keep === 1 && (p.select === 'kh' || p.select === 'kl');
      const selected = choices ? (p.select === 'kh' ? Math.max(...p.rolls) : Math.min(...p.rolls)) : null;
      let marked = false;
      for (const value of p.rolls || []) {
        const chosen = choices && !marked && value === selected;
        if (chosen) marked = true;
        entries.push({ sides: p.sides, value, outcome: chosen ? (p.select === 'kh' ? 'high' : 'low') : undefined });
      }
    }
  }
  return validVisualDice(entries);
}

export function visualFaceValue(die, distance) {
  if (die.kind === 'percent-tens') return String(((die.value / 10 + distance) % 10) * 10).padStart(2, '0');
  return ((die.value - 1 + distance) % die.sides) + 1;
}
