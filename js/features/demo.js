// ============================================================
// EmberKeeper · демо-кампания «Угли Врат» — чтобы первый запуск
// сразу показывал все возможности
// ============================================================

import { uid, todayISO, nowISO } from '../core/util.js';
import { Campaign, flushAll, linkLegacyMapTokens, applyDemoPortraits, applyDemoNpcPortraits, applyDemoMapPortraits, newMap, newScene, newHero, newNpc, newToken, newWall, newProp, newTemplate, newLight } from '../core/store.js';
import { db } from '../core/db.js';

export const DEMO_ID = 'demo';

const TAVERN = 'assets/battlemaps/house-1.jpg';
const DUNGEON = 'assets/battlemaps/dungeon-1.jpg';

export async function seedDemo({ copy = false } = {}) {
  const reg = (await db.get('campaigns', null)) || { list: [], active: '' };
  if (!copy && reg.list.some(c => c.id === DEMO_ID)) {
    reg.active = DEMO_ID;
    await db.set('campaigns', reg);
    return;
  }

  const c = new Campaign(DEMO_ID);

  // ---------- мета ----------
  c.meta.name = 'Угли Врат';
  c.meta.dm = 'Мастер';
  c.meta.summary = 'Маленький городок у перевала. Караваны исчезают, а в старом трактире «Пьяный грифон» по ночам кто-то поёт на незнакомом языке. Партия ищет пропавшего кузнеца и находит куда больше.';
  c.meta.nextSession = '';
  c.meta.xpTotal = 900;
  c.meta.edition = '2014';
  c.meta.createdAt = nowISO();
  c.meta.sessionLog = [
    { id: uid('ses_'), no: 1, title: 'Прибытие в Тихий Брод', date: todayISO(), xp: 300, notes: 'Партия познакомилась в трактире, отбила нападение гоблинов на караван. Староста попросил найти кузнеца Брана.', loot: '45 ЗМ, лунный камень', lootGold: 45 },
    { id: uid('ses_'), no: 2, title: 'Мельница и голоса', date: todayISO(), xp: 600, notes: 'В подвале мельницы нашли вход в старые катакомбы. Сразились с гигантскими крысами и скелетами. Появился первый слух о «Безмолвной» гильдии.', loot: 'серебряное кольцо с гравировкой', lootGold: 0 },
  ];
  c.meta.clock = { name: 'Тревога города', value: 3, max: 8, visible: false };
  c.meta.handouts = [
    { id: uid('h_'), title: 'Записка старосты', text: '«Мастер, если вы читаете это — значит, караван снова не пришёл. Кузнец Бран закрыл лавку три дня назад и не отвечает. Его дочь говорит, что слышала песню под полом. Плата: 50 золотых и наша благодарность».', image: '', shared: false },
    { id: uid('h_'), title: 'Обрывок карты', text: 'На куске пергамента — очертания перевала и три отметки: мельница, колодец и храм. Третья перечёркнута углём.', image: '', shared: false },
  ];

  // ---------- герои ----------
  const heroes = [
    {
      ...newHero('Серена Дюбуа'),
      player: 'Аня', race: 'Человек', klass: 'Жрец', subclass: 'Домен Света', background: 'Послушница', alignment: 'Нейтрально-добрая',
      level: 4, xp: 900, ac: 16, hp: 27, maxHp: 30, initiative: 1, speed: 30, darkvision: 0,
      abilities: { str: 10, dex: 12, con: 14, int: 11, wis: 16, cha: 13 },
      saves: ['wis', 'cha'], skills: { medicine: 1, insight: 1, religion: 1, perception: 1 },
      spellDc: 13, spellAtk: 5, slots: [0, 3, 2, 0, 0, 0, 0, 0, 0],
      attacks: 'Светлый жезл. +5 к попаданию, 1к8+3 радиантного урона\nМолот. +2 к попаданию, 1к8 дробящего',
      equipment: 'Кольчуга, щит с солнцем, жезл, священные символы, 3 зелья лечения',
      currency: 'ЗМ 25, СМ 22',
      features: 'Направление: Тёмное пламя. Радиантный служитель: сопротивляйтесь нежити.\nБожественное пламя: действие, 1к8 радиантного на цель в 30 фт.',
      traits: 'Прямолинейна до неловкости, верит в людей больше, чем в богов.',
      notes: 'Ищет младшую сестру, которую забрала «Безмолвная» гильдия три года назад.',
      color: '#c9a227',
    },
    {
      ...newHero('Тарн Каменный Флаг'),
      player: 'Миша', race: 'Дварф', klass: 'Воин', subclass: 'Мастер боя', background: 'Солдат', alignment: 'Законно-нейтральный',
      level: 4, xp: 900, ac: 18, hp: 40, maxHp: 40, initiative: 0, speed: 25, darkvision: 60,
      abilities: { str: 17, dex: 10, con: 16, int: 9, wis: 12, cha: 8 },
      saves: ['str', 'con'], skills: { athletics: 1, intimidation: 1, survival: 1, perception: 1 },
      attacks: 'Боевой молот. +6 к попаданию, 1к8+3 дробящего урона\nМетательное копьё. +5 к попаданию, 1к6+3 колющего',
      equipment: 'Кольчуга, щит, боевой молот, 4 копья, верёвка 50 фт., набор для разжигания огня',
      currency: 'ЗМ 12',
      features: 'Второе дыхание: 1к10+4 хитов в качестве бонусного действия.\nБоевой стиль: защита (+1 КД).\nПревосходство: 4 кости, блок, подсечка, опережение.',
      traits: 'Считает, что любая проблема решается молотом и хорошим планом из двух шагов.',
      notes: 'Остался последний долг перед старым полком. Хочет вернуть фамильный знак.',
      color: '#8a5a32',
    },
    {
      ...newHero('Лира Совиный Ветер'),
      player: 'Даша', race: 'Полуэльф', klass: 'Плут', subclass: 'Тайный убийца', background: 'Беспризорник', alignment: 'Хаотично-нейтральная',
      level: 4, xp: 900, ac: 15, hp: 22, maxHp: 24, initiative: 4, speed: 30, darkvision: 60,
      abilities: { str: 8, dex: 18, con: 12, int: 13, wis: 12, cha: 14 },
      saves: ['dex', 'int'], skills: { stealth: 2, sleight: 2, perception: 1, deception: 1, investigation: 1 },
      attacks: 'Рапира. +7 к попаданию, 1к8+4 колющего (скрытая атака +2к6)\nКороткий лук. +7 к попаданию, 1к6+4 колющего',
      equipment: 'Кожаный доспех, рапира, два кинжала, воровские инструменты, 30 фт. верёвки',
      currency: 'ЗМ 40, СМ 15',
      features: 'Скрытая атака 2к6, экспертиза, хитрый удар.\nКоманда «Тень»: раз в короткий отдых исчезнуть из вида.',
      traits: 'Улыбается, когда врёт. Всегда знает, где выход.',
      notes: 'Работала на «Безмолвную» гильдию и ушла, забрав чужой секрет. Он тянет её назад.',
      color: '#6fb0aa',
    },
    {
      ...newHero('Олли Гром'),
      player: 'Костя', race: 'Полурослик', klass: 'Бард', background: 'Коллегия Знаний', alignment: 'Хаотично-добрая',
      level: 4, xp: 900, ac: 14, hp: 25, maxHp: 25, initiative: 3, speed: 25, darkvision: 0,
      abilities: { str: 8, dex: 14, con: 12, int: 12, wis: 10, cha: 17 },
      saves: ['dex', 'cha'], skills: { performance: 1, persuasion: 1, deception: 1, arcana: 1 },
      spellDc: 13, spellAtk: 5, slots: [0, 4, 3, 0, 0, 0, 0, 0, 0],
      attacks: 'Лютня. +4 к попаданию, 1к6+2 (звук)',
      equipment: 'Лютня с треснувшим корпусом, кинжал, карты, фляга с вишнёвым сидром',
      currency: 'ЗМ 8',
      features: 'Бардовское вдохновение: 1к6 вдохновениям. 4 использования.\nПеснь отдыха: союзники восстанавливают 1к6 в короткий отдых.',
      traits: 'Собирает истории, даже если за них надо платить неприятностями.',
      notes: 'Слышал ту самую песню под мельницей в детстве. Не думал, что услышит снова.',
      color: '#a487c9',
    },
  ];
  c.heroes = heroes;
  applyDemoPortraits(c);

  // ---------- НПС ----------
  c.npcs = [
    {
      ...newNpc('Староста Ивар'),
      race: 'Человек', klass: '', role: 'Староста', hp: 12, ac: 10, level: 2,
      faction: 'Совет Тихого Брода', city: 'Тихий Брод', location: 'Ратуша',
      tags: ['власть', 'квест'], voice: 'Прерывается, будто извиняется',
      motive: 'Сохранить город и не дать слухам расползтись',
      secret: 'Знает, что караваны исчезают виноваты не гоблины, а люди из гильдии',
      quote: '«Я не прошу вас о геройстве. Прошу о тишине».',
      appearance: 'Полный, усталый, в старом мундире', notes: 'Платит мало, но даёт доступ к архивам ратуши.',
      music: '', color: '#8fae7d',
    },
    {
      ...newNpc('Бран Бронзовый'),
      race: 'Дварф', klass: 'Кузнец', role: 'Кузнец', hp: 24, ac: 13, level: 4,
      faction: '', city: 'Тихий Брод', location: 'Кузница у моста',
      tags: ['кузнец', 'пропавший'], voice: 'Хриплый, с кашлем',
      motive: 'Вернуться к дочери и закрыть долг',
      secret: 'Ковал печати для гильдии, не зная, для чего их используют',
      quote: '«Металл помнит руки. Люди — нет».',
      appearance: 'Борода заплетена, ожог на левой руке', notes: 'Пропал три дня назад. Его дочь Мира живёт у старосты.',
      color: '#b08948',
    },
    {
      ...newNpc('Мира'),
      race: 'Полурослик', klass: '', role: 'Девочка', hp: 4, ac: 10, level: 1,
      faction: '', city: 'Тихий Брод', location: 'Ратуша',
      tags: ['дети', 'тайна'], voice: 'Тихий, слишком спокойный',
      motive: 'Найти отца',
      secret: 'Слышит песню, которая приводит в катакомбы — она связана с мельницей',
      quote: '«Под полом поют. Разве вы не слышите?»',
      appearance: 'Растрёпанные волосы, босая', notes: 'Не спит третью ночь. Утверждает, что песня зовёт по имени.',
      color: '#c96a6a',
    },
    {
      ...newNpc('Сестра Вейн'),
      race: 'Человек', klass: 'Жрица', role: 'Настоятельница', hp: 18, ac: 12, level: 3,
      faction: 'Храм Света', city: 'Тихий Брод', location: 'Часовня у водопада',
      tags: ['храм', 'союзник'], voice: 'Медленный, певучий',
      motive: 'Спасти город от того, что под ним',
      secret: 'Нашла в архивах упоминание о «поющем колодце» и сожгла страницу',
      quote: '«Свет не всегда греет. Иногда он обжигает».',
      appearance: 'Седые волосы, серые глаза', notes: 'Поможет лечением, но потребует обещания не трогать колодец.',
      color: '#c9a227',
    },
    {
      ...newNpc('Соловей'),
      race: 'Неизвестно', klass: '', role: 'Глава гильдии', hp: 40, ac: 16, level: 8,
      faction: 'Безмолвная гильдия', city: '—', location: '—',
      tags: ['злодей', 'гильдия'], voice: 'Всегда шёпотом, всегда на выдохе',
      motive: 'Разбудить то, что спит под городом',
      secret: 'Бывший друг семьи Миры',
      quote: '«Тишина — это тоже песня. Просто её никто не слушает».',
      appearance: 'Маска из белого дерева, плащ без швов', notes: 'Никто не видел его лица. Лира знает больше, чем говорит.',
      color: '#7c2a2c',
    },
  ];
  applyDemoNpcPortraits(c);
  // связи
  c.relations = {
    nodes: [
      { id: c.heroes[0].id, kind: 'hero', name: c.heroes[0].name, refId: c.heroes[0].id, x: 0.16, y: 0.22 },
      { id: c.heroes[1].id, kind: 'hero', name: c.heroes[1].name, refId: c.heroes[1].id, x: 0.16, y: 0.48 },
      { id: c.heroes[2].id, kind: 'hero', name: c.heroes[2].name, refId: c.heroes[2].id, x: 0.16, y: 0.74 },
      { id: c.heroes[3].id, kind: 'hero', name: c.heroes[3].name, refId: c.heroes[3].id, x: 0.32, y: 0.86 },
      { id: c.npcs[0].id, kind: 'npc', name: c.npcs[0].name, refId: c.npcs[0].id, x: 0.48, y: 0.18 },
      { id: c.npcs[1].id, kind: 'npc', name: c.npcs[1].name, refId: c.npcs[1].id, x: 0.52, y: 0.44 },
      { id: c.npcs[2].id, kind: 'npc', name: c.npcs[2].name, refId: c.npcs[2].id, x: 0.62, y: 0.62 },
      { id: c.npcs[3].id, kind: 'npc', name: c.npcs[3].name, refId: c.npcs[3].id, x: 0.5, y: 0.8 },
      { id: c.npcs[4].id, kind: 'npc', name: c.npcs[4].name, refId: c.npcs[4].id, x: 0.84, y: 0.4 },
      { id: 'node_place_1', kind: 'place', name: 'Мельница', refId: null, x: 0.72, y: 0.12 },
      { id: 'node_fac_1', kind: 'faction', name: 'Безмолвная гильдия', refId: null, x: 0.84, y: 0.7 },
      { id: 'node_fac_2', kind: 'faction', name: 'Совет Тихого Брода', refId: null, x: 0.34, y: 0.04 },
    ],
    links: [
      { id: uid('l_'), a: c.heroes[0].id, b: c.npcs[0].id, label: 'заказчик', style: 'ally' },
      { id: uid('l_'), a: c.heroes[1].id, b: c.npcs[1].id, label: 'старый друг', style: 'ally' },
      { id: uid('l_'), a: c.heroes[2].id, b: c.npcs[4].id, label: 'бывший наниматель', style: 'enemy' },
      { id: uid('l_'), a: c.heroes[2].id, b: 'node_fac_1', label: 'долг', style: 'secret' },
      { id: uid('l_'), a: c.heroes[3].id, b: c.npcs[2].id, label: 'нянька на полставки', style: 'neutral' },
      { id: uid('l_'), a: c.npcs[1].id, b: c.npcs[2].id, label: 'отец и дочь', style: 'ally' },
      { id: uid('l_'), a: c.npcs[1].id, b: 'node_place_1', label: 'ковал печати', style: 'secret' },
      { id: uid('l_'), a: c.npcs[3].id, b: 'node_place_1', label: 'сожгла запись', style: 'secret' },
      { id: uid('l_'), a: c.npcs[4].id, b: 'node_fac_1', label: 'глава', style: 'ally' },
      { id: uid('l_'), a: c.npcs[4].id, b: c.npcs[2].id, label: 'знает её', style: 'secret' },
      { id: uid('l_'), a: c.npcs[0].id, b: 'node_fac_2', label: 'представитель', style: 'ally' },
    ],
  };

  // ---------- карты ----------
  const map1 = newMap('Таверна «Пьяный грифон»', { cols: 26, rows: 18, background: TAVERN });
  map1.fogOn = true;
  map1.visionMode = true;
  map1.notes = 'Первый этаж: общий зал, стойка, кухня, лестница на второй этаж. Подвал закрыт на замок (СЛ 13).';
  // стены по периметру внутренних комнат
  map1.walls = [
    newWall({ x1: 3, y1: 3, x2: 23, y2: 3 }), newWall({ x1: 3, y1: 3, x2: 3, y2: 15 }),
    newWall({ x1: 3, y1: 15, x2: 23, y2: 15 }), newWall({ x1: 23, y1: 3, x2: 23, y2: 15 }),
    newWall({ x1: 3, y1: 8, x2: 10, y2: 8 }), newWall({ x1: 3, y1: 12, x2: 12, y2: 12 }),
    newWall({ x1: 12, y1: 8, x2: 12, y2: 12 }),
    newWall({ x1: 17, y1: 3, x2: 17, y2: 7 }), newWall({ x1: 17, y1: 7, x2: 23, y2: 7 }),
    newWall({ x1: 10, y1: 8, x2: 10, y2: 8.001 }),
    newWall({ x1: 16, y1: 3, x2: 16, y2: 3.001 }),
  ];
  // двери
  map1.walls.push(newWall({ x1: 10, y1: 8, x2: 11, y2: 8, kind: 'door', open: false }));
  map1.walls.push(newWall({ x1: 17, y1: 7, x2: 17, y2: 7.001 }));
  map1.props = [
    newProp({ x: 5, y: 5, icon: 'fire', name: 'Очаг', cells: 1 }),
    newProp({ x: 14, y: 4, icon: 'barrel', name: 'Бочки с элем', cells: 1 }),
    newProp({ x: 15, y: 5, icon: 'barrel', name: 'Бочки с элем', cells: 1 }),
    newProp({ x: 8, y: 13, icon: 'stairs', name: 'Лестница вверх', cells: 1 }),
    newProp({ x: 20, y: 9, icon: 'chest', name: 'Сундук хозяина', cells: 1 }),
    newProp({ x: 21, y: 12, icon: 'door', name: 'Подвал (заперт)', cells: 1 }),
    newProp({ x: 6, y: 10, icon: 'note', name: 'Доска объявлений', cells: 1 }),
  ];
  map1.tokens = [
    newToken({ x: 7, y: 7, name: 'Серена', type: 'player', refId: c.heroes[0].id, hp: 27, maxHp: 30, ac: 16, init: 1, color: '#c9a227' }),
    newToken({ x: 8, y: 7, name: 'Тарн', type: 'player', refId: c.heroes[1].id, hp: 40, maxHp: 40, ac: 18, init: 0, color: '#8a5a32' }),
    newToken({ x: 9, y: 6, name: 'Лира', type: 'player', refId: c.heroes[2].id, hp: 22, maxHp: 24, ac: 15, init: 4, color: '#6fb0aa', visionFt: 60 }),
    newToken({ x: 10, y: 8, name: 'Олли', type: 'player', refId: c.heroes[3].id, hp: 25, maxHp: 25, ac: 14, init: 3, color: '#a487c9' }),
    newToken({ x: 18, y: 5, name: 'Гоблин-разведчик', type: 'mob', hp: 7, maxHp: 7, ac: 15, init: 2, color: '#7c5a2c', hidden: true, notes: 'ОП 1/4 · прячется за бочками' }),
    newToken({ x: 6, y: 6, name: 'Ивар', type: 'npc', refId: c.npcs[0].id, hp: 12, maxHp: 12, ac: 10, init: 1, color: '#8fae7d' }),
  ];
  map1.templates = [newTemplate({ x: 12, y: 8, kind: 'circle', sizeFt: 15, color: '#d99a4a', label: 'Лужа эля' })];
  map1.lights = [newLight({ x: 5.5, y: 5.5, ft: 20, color: '#ffb066' }), newLight({ x: 18, y: 10, ft: 15, color: '#ffd79b' })];
  map1.pins = [{ id: uid('pin_'), x: 21.5, y: 12.5, title: 'Подвал', text: 'Заперт. Под полом слышна музыка. Ключ у хозяина на поясе.' }];

  const map2 = newMap('Катакомбы под мельницей', { cols: 30, rows: 20, background: DUNGEON });
  map2.fogOn = true;
  map2.visionMode = true;
  map2.notes = 'Сырые туннели, три зала. Во втором — алтарь с «поющим колодцем». В третьем — выход к реке.';
  map2.walls = [
    // внешний контур
    newWall({ x1: 2, y1: 3, x2: 28, y2: 3 }), newWall({ x1: 2, y1: 3, x2: 2, y2: 17 }),
    newWall({ x1: 2, y1: 17, x2: 28, y2: 17 }), newWall({ x1: 28, y1: 3, x2: 28, y2: 17 }),
    // зал 1 → коридор
    newWall({ x1: 10, y1: 3, x2: 10, y2: 8 }), newWall({ x1: 10, y1: 12, x2: 10, y2: 17 }),
    newWall({ x1: 10, y1: 8, x2: 11, y2: 8, kind: 'door', open: false }), newWall({ x1: 10, y1: 12, x2: 11, y2: 12, kind: 'door', open: true }),
    // коридор
    newWall({ x1: 18, y1: 6, x2: 18, y2: 9 }), newWall({ x1: 18, y1: 13, x2: 18, y2: 17 }),
    newWall({ x1: 18, y1: 6, x2: 19, y2: 6, kind: 'door', open: false }), newWall({ x1: 18, y1: 9, x2: 19, y2: 9, kind: 'window' }),
    // алтарь
    newWall({ x1: 19, y1: 10, x2: 24, y2: 10 }), newWall({ x1: 19, y1: 14, x2: 24, y2: 14 }),
    newWall({ x1: 24, y1: 10, x2: 24, y2: 14 }), newWall({ x1: 24, y1: 14, x2: 28, y2: 14 }),
  ];
  map2.props = [
    newProp({ x: 5, y: 5, icon: 'grave', name: 'Надгробия', cells: 1 }),
    newProp({ x: 7, y: 6, icon: 'grave', name: 'Надгробия', cells: 1 }),
    newProp({ x: 21, y: 12, icon: 'quest', name: 'Поющий колодец', cells: 2 }),
    newProp({ x: 23, y: 6, icon: 'chest', name: 'Сундук гильдии', cells: 1 }),
    newProp({ x: 4, y: 15, icon: 'trap', name: 'Ловушка (плита)', cells: 1 }),
    newProp({ x: 26, y: 16, icon: 'door', name: 'Выход к реке', cells: 1 }),
  ];
  map2.tokens = [
    newToken({ x: 21, y: 11, name: 'Скелет-страж', type: 'mob', hp: 13, maxHp: 13, ac: 13, init: 2, color: '#5a5f6b', notes: 'ОП 1/4' }),
    newToken({ x: 22, y: 11, name: 'Скелет-страж', type: 'mob', hp: 13, maxHp: 13, ac: 13, init: 2, color: '#5a5f6b', notes: 'ОП 1/4' }),
    newToken({ x: 8, y: 11, name: 'Гигантская крыса', type: 'mob', hp: 7, maxHp: 7, ac: 12, init: 2, color: '#7c5a2c', hidden: true }),
    newToken({ x: 8, y: 13, name: 'Гигантская крыса', type: 'mob', hp: 7, maxHp: 7, ac: 12, init: 2, color: '#7c5a2c', hidden: true }),
  ];
  map2.lights = [newLight({ x: 6, y: 9, ft: 20, color: '#8fd0ca' }), newLight({ x: 21.6, y: 12.6, ft: 30, color: '#a487c9' })];
  map2.pins = [{ id: uid('pin_'), x: 21.5, y: 12.2, title: 'Колодец', text: 'Песня складывается в имя «Мира». Если бросить в колодец монету — она исчезает, не долетев до дна.' }];

  c.maps = [map1, map2];
  applyDemoMapPortraits(c);
  c.meta.activeMapId = map1.id;

  // ---------- сцены ----------
  c.scenes = [
    {
      ...newScene('Титул кампании'),
      title: 'Угли Врат', subtitle: 'Кампания D&D 5e · летопись № 3',
      text: 'Караваны не приходят. По ночам тишина поёт. Кто-то собирает угли старого пламени.',
      image: 'assets/battlemaps/forest-1.jpg', theme: 'dark', elements: [],
    },
    {
      ...newScene('Таверна'),
      title: 'Таверна «Пьяный грифон»', subtitle: 'Первый вечер',
      text: 'Тёплый свет, запах эля и мокрой шерсти. Скрипач делает вид, что не видит троих незнакомцев у двери.',
      image: TAVERN, elements: [],
    },
    {
      ...newScene('Катакомбы'),
      title: 'Под мельницей', subtitle: 'Играет музыка',
      text: 'Стены влажные, а песня становится громче, когда факел гаснет. Скелеты стоят так, будто слушают.',
      image: DUNGEON, elements: [],
    },
    {
      ...newScene('Соловей'),
      title: 'Соловей', subtitle: 'Безмолвная гильдия',
      text: '«Тишина — это тоже песня. Просто её никто не слушает».',
      image: 'assets/battlemaps/basement-2.jpg', theme: 'dark', elements: [],
    },
  ];

  // ---------- инициатива ----------
  c.initiative = [
    { id: uid('cb_'), name: 'Лира', init: 18, bonus: 4, hp: 22, maxHp: 24, ac: 15, isPc: true, heroId: c.heroes[2].id, color: '#6fb0aa', conditions: [], notes: 'Плут 4' },
    { id: uid('cb_'), name: 'Скелет-страж', init: 14, bonus: 2, hp: 13, maxHp: 13, ac: 13, isPc: false, color: '#5a5f6b', conditions: [], notes: 'ОП 1/4', xp: 50 },
    { id: uid('cb_'), name: 'Тарн', init: 11, bonus: 0, hp: 38, maxHp: 40, ac: 18, isPc: true, heroId: c.heroes[1].id, color: '#8a5a32', conditions: [], notes: 'Воин 4' },
    { id: uid('cb_'), name: 'Олли', init: 9, bonus: 3, hp: 25, maxHp: 25, ac: 14, isPc: true, heroId: c.heroes[3].id, color: '#a487c9', conditions: [], notes: 'Бард 4' },
    { id: uid('cb_'), name: 'Серена', init: 6, bonus: 1, hp: 27, maxHp: 30, ac: 16, isPc: true, heroId: c.heroes[0].id, color: '#c9a227', conditions: [], notes: 'Жрец 4' },
    { id: uid('cb_'), name: 'Скелет-страж 2', init: 4, bonus: 2, hp: 13, maxHp: 13, ac: 13, isPc: false, color: '#5a5f6b', conditions: [], notes: 'ОП 1/4', xp: 50 },
  ];
  c.meta.initStarted = false;
  c.meta.round = 1;
  c.meta.activeCombatantId = c.initiative[0].id;

  // ---------- хоумбрю ----------
  c.homebrew = [
    {
      id: uid('hb_'), n: 'Соловей в маске', mt: 'Гуманоид', size: 'Средний', cr: '5', xp: 1800,
      hp: 78, ac: 16, init: 3, speed: '30 футов', from: null,
      abilities: { str: 10, dex: 16, con: 14, int: 15, wis: 13, cha: 18 },
      sections: [
        { title: 'Черты', items: [{ n: 'Безмолвие', h: 'В радиусе 15 футов подавляется любое звуковое заклинание. Спасбросок Харизмы СЛ 15, иначе заклинание проваливается.' }] },
        { title: 'Действия', items: [
          { n: 'Клинок-перо', h: '+7 к попаданию, 1к10+5 рубящего урона, или 2к10+5 при атаке с преимуществом.' },
          { n: 'Песня тишины (перезарядка 5–6)', h: 'Все враги в 30 футах совершают спасбросок Мудрости СЛ 15. При провале — 3к8 психического урона и состояние «ошеломлён» до конца их следующего хода.' },
        ] },
        { title: 'Реакции', items: [{ n: 'Отражение', h: 'Когда по нему попадают, он может добавить +3 к КД; если атака промахивается — заклинание отражается в атакующего.' }] },
      ],
    },
    {
      id: uid('hb_'), n: 'Пепельный пёс', mt: 'Зверь', size: 'Средний', cr: '1/2', xp: 100,
      hp: 13, ac: 13, init: 2, speed: '40 футов',
      abilities: { str: 13, dex: 15, con: 12, int: 3, wis: 12, cha: 6 },
      sections: [{ title: 'Действия', items: [
        { n: 'Укус', h: '+4 к попаданию, 1к6+2 колющего урона; при попадании цель должна преуспеть в спасброске Силы СЛ 11, иначе сбита с ног.' },
        { n: 'Пепельный след', h: 'Оставляет за собой облако пепла: пассивное Восприятие в 10 футах получает помеху.' },
      ] }],
    },
  ];

  linkLegacyMapTokens(c);

  // Копия создаётся с новым id и не затрагивает существующую демо-кампанию.
  if (copy) { c.id = uid('demo_'); c.meta.id = c.id; c.meta.name = 'Угли Врат (демо-копия)'; }
  // ---------- сохраняем ----------
  await c.saveMeta();
  await c.saveMaps();
  await c.saveHeroes();
  await c.saveNpcs();
  await c.saveScenes();
  await c.saveInitiative();
  await c.saveRelations();
  await c.saveHomebrew();
  await c.saveSessions();
  await c.saveClues();
  await c.saveDate();

  await flushAll();
  reg.list.unshift({ id: c.id, name: copy ? 'Угли Врат (демо-копия)' : 'Угли Врат (демо)', created: nowISO(), updated: nowISO(), color: '#d99b4a' });
  if (!copy) reg.active = DEMO_ID;
  await db.set('campaigns', reg);

  return c;
}
