// Существующий счётчик остаётся в meta.clock для совместимости с журналом.
export function allClocks(meta) {
  return [meta?.clock, ...(Array.isArray(meta?.extraClocks) ? meta.extraClocks : [])].filter(c => c && typeof c === 'object');
}

export function clockNumbers(clock) {
  const max = Math.max(1, Math.min(40, Math.trunc(Number(clock?.max) || 8)));
  const value = Math.max(0, Math.min(max, Math.trunc(Number(clock?.value) || 0)));
  return { max, value };
}

// Только явно открытые мастером строки попадают в сообщения и на экран игрока.
export function publicClocks(meta) {
  return allClocks(meta).filter(c => c.visible === true).map(c => ({
    name: String(c.name || 'Часы').slice(0, 100),
    group: String(c.group || '').slice(0, 100),
    ...clockNumbers(c),
  }));
}
