// Оценочная стоимость находок в золотых монетах, не официальный прайс-лист.
const TREASURES = [
  ['Свеча из пчелиного воска', 1], ['Медный медальон', 2], ['Резной деревянный кубок', 3],
  ['Серебряная брошь', 5], ['Шёлковый платок', 10], ['Полудрагоценный камень', 10],
  ['Серебряное кольцо', 25], ['Зелье лечения', 50], ['Серебряная статуэтка', 50],
  ['Жемчужина', 100], ['Золотая цепочка', 150], ['Расшитый драгоценностями кубок', 250],
  ['Изящная золотая статуэтка', 500], ['Драгоценный камень', 1000],
  ['Украшенная самоцветами корона', 2500], ['Редкое произведение искусства', 5000],
  ['Сокровище древней династии', 10000],
];
export const MAX_LOOT_GOLD = 1000000;

/** Ровный бюджет в ЗМ; остаток выдаётся монетами. rng можно заменить в тестах. */
export function generateObjectLoot(budget, rng = Math.random) {
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > MAX_LOOT_GOLD) throw new RangeError('Укажите целое число от 1 до 1000000 ЗМ');
  let remaining = budget;
  const items = [];
  const count = 2 + Math.floor(rng() * 4);
  for (let i = 0; i < count; i++) {
    // Сохраняем часть бюджета для других находок и монет.
    const limit = i === count - 1 ? remaining : Math.max(1, Math.floor(remaining * (0.25 + rng() * 0.5)));
    const choices = TREASURES.filter(([, price]) => price <= limit);
    if (!choices.length) break;
    const [name, value] = choices[Math.floor(rng() * choices.length)];
    items.push({ name, value });
    remaining -= value;
    if (!remaining) break;
  }
  return { budget, items, gold: remaining };
}

export function formatObjectLoot(loot) {
  return [`Добыча (оценка: ${loot.budget} ЗМ):`, ...loot.items.map(item => `• ${item.name} — ${item.value} ЗМ`), ...(loot.gold ? [`• Монеты — ${loot.gold} ЗМ`] : [])].join('\n');
}
