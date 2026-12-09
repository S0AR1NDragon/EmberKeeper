// ============================================================
// EmberKeeper · генераторы: имена, таверны, добыча, города,
// подземелья, квесты, погода, ОП-бюджет энкаунтера и ещё
// ============================================================

import { el, icon, artIcon, clamp, randInt, pick, pickMany, uid } from '../core/util.js';
import { assistantEnabled } from '../core/assistant-state.js';
import { openAssistantChat } from './assistant.js';
import { ENCOUNTER_TERRAINS, ENCOUNTER_FORMATIONS, planEncounterMap, mapFromEncounter } from '../core/encounter-map.js';
import { portraitDataURL } from '../core/fx.js';
import { btn, iconBtn, toastOk, toastWarn, zarkanNotice, input, select, field, openModal, badge, emptyState } from '../core/ui.js';
import { App, bus, flush } from '../core/store.js';
import { xpForCr, monsterImage } from './library.js';

// ---------------- словари ----------------

const NAMES = {
  humans: {
    m: ['Артур', 'Бальтазар', 'Гаррет', 'Дариус', 'Игнар', 'Кай', 'Люций', 'Меррик', 'Олдер', 'Рольф', 'Сайлас', 'Торвальд', 'Ульрик', 'Феликс'],
    f: ['Ада', 'Брианна', 'Вальда', 'Гвен', 'Дориана', 'Изольда', 'Кира', 'Лиана', 'Мирабель', 'Нисса', 'Орация', 'Серена', 'Талия', 'Элиза'],
    sur: ['Каменный', 'Тихий', 'Волчий', 'Железный', 'Полночный', 'Холодный', 'Ясный', 'Мшистый', 'Костяной', 'Ветреный'],
  },
  elves: {
    m: ['Аэлан', 'Бранион', 'Элронд', 'Галаэль', 'Лаэрин', 'Терин', 'Фаллар', 'Эрин', 'Сильван', 'Талис'],
    f: ['Аэрин', 'Бриэль', 'Галадриэль', 'Илитра', 'Лаэлин', 'Мерелин', 'Ним', 'Сираэль', 'Тиэль', 'Элени'],
    sur: ['Лиственный', 'Серебряный', 'Звёздный', 'Лунный', 'Сумрачный', 'Росистый'],
  },
  dwarves: {
    m: ['Балин', 'Гимли', 'Даррак', 'Корган', 'Морд', 'Торин', 'Бром', 'Хельгар', 'Сторр', 'Грим'],
    f: ['Брунхильда', 'Дагна', 'Хельга', 'Морга', 'Сигрид', 'Тора', 'Вальда', 'Грида'],
    sur: ['Железнобородый', 'Каменный', 'Крепкорукий', 'Глубинный', 'Молот', 'Наковальня'],
  },
  orcs: {
    m: ['Грулаг', 'Зог', 'Карлаг', 'Морзул', 'Нарг', 'Тракк', 'Углук', 'Харзаг', 'Дурнак', 'Бракка'],
    f: ['Ага', 'Гура', 'Зула', 'Морга', 'Нага', 'Урза', 'Шага', 'Крига'],
    sur: ['Кровожадный', 'Клык', 'Череп', 'Буря', 'Пепел', 'Шрам'],
  },
};
const RACES = ['Человек', 'Эльф', 'Дварф', 'Полурослик', 'Гном', 'Полуорк', 'Тифлинг', 'Драконорождённый', 'Эльф', 'Человек'];
const CLASSES = ['Воин', 'Волшебник', 'Плут', 'Жрец', 'Бард', 'Паладин', 'Следопыт', 'Варвар', 'Друид', 'Монах', 'Колдун', 'Чародей'];
const OCCUPATIONS = ['кузнец', 'трактирщик', 'алхимик', 'картограф', 'наёмник', 'стражник', 'писарь', 'контрабандист', 'жрец', 'аптекарь', 'менестрель', 'ростовщик'];
const SHOPS = ['Лавка «Медный котёл»', 'Кузница «Последняя наковальня»', 'Аптека «Три пера»', 'Таверна «Пьяный грифон»', 'Книжная «Слепой сова»', 'Оружейная «Стальной клык»', 'Лавка травника «Росный лист»'];
const TAVERN_NAMES = ['Пьяный грифон', 'Медный котёл', 'Спящий дракон', 'Тихий причал', 'Последний фонарь', 'Соломенная шляпа', 'Кровавый месяц', 'Весёлый утопленник'];
const TAVERN_DRINKS = ['тёмный эль «Полночь»', 'вишнёвый сидр', 'медовуха «Солнцеворот»', 'настойка на грибах', 'подогретое вино с корицей', 'гномье пиво «Крепкий молот»'];
const TAVERN_PEOPLE = ['одноглазый картограф', 'двое спорят о драконе', 'полурослик играет на флейте', 'жрица в сером капюшоне', 'наёмники делят добычу', 'старик рассказывает про проклятый колодец'];
const RUMORS = ['в подвале старой мельницы слышны голоса', 'шериф берёт взятки у контрабандистов', 'на перевале пропадают караваны', 'в лесу видели белую волчицу с горящими глазами', 'жрец храма потерял святой символ в катакомбах', 'в реке нашли тело человека с клеймом гильдии воров'];
const WEATHER = [['Ясно', '☀', 'легкий ветер'], ['Облачно', '☁', 'прохладно'], ['Туман', '🌫', 'видимость 60 фт.'], ['Дождь', '🌧', 'скользкая земля'], ['Гроза', '⛈', 'помеха дальним атакам'], ['Снег', '❄', 'труднопроходимая местность'], ['Жара', '🔥', 'спасбросок Телосложения каждый час'], ['Буря', '🌀', 'перемещение вдвое медленнее']];
const TAUNTS = ['Ты прольёшь кровь раньше, чем закончишь фразу.', 'Судьба уже написала твоё имя на камне.', 'Твои боги заняты. Я — нет.', 'Знаешь, почему герои умирают молодыми?', 'Твой страх пахнет знакомо.', 'Последний, кто так смотрел, теперь служит мне.'];
const DESERT_DESCRIPTIONS = ['Кости, побелевшие под солнцем, указывают путь.', 'Ветер несёт запах соли и старой крови.', 'Тишина здесь слишком плотная, чтобы быть естественной.'];
const FOREST_DESCRIPTIONS = ['Кроны смыкаются так, что небо исчезает.', 'Мох скрипит под ногами, как старые кости.', 'Пение птиц смолкает за милю до рощи.'];
const DUNGEON_THEMES = ['Заброшенная шахта', 'Крипта забытого ордена', 'Затонувший храм', 'Логово культистов', 'Колодец душ', 'Подземелье алхимика'];
const DUNGEON_FEATURES = ['зал с осколками витражей', 'коридор с шепчущими стенами', 'колодец, отражающий небо', 'зал для посвящений', 'затопленную крипту', 'лабораторию с живыми грибами'];
const DUNGEON_HAZARDS = ['ловушка с падающими камнями (спасбросок Ловкости СЛ 13, 2к10)', 'дремлющий голем-часовой', 'ядовитые споры (спасбросок Телосложения СЛ 12)', 'проклятая статуя, охраняющая проход', 'поток ледяной воды', 'голодный мимик'];
const NPC_QUIRKS = ['постоянно пересчитывает монеты', 'не смотрит в глаза', 'зовёт всех «друг мой»', 'пахнет лавандой', 'стучит пальцами по столу', 'носит перчатку на одной руке'];
const NPC_SECRETS = ['скрывает, что он — беглый дворянин', 'должен крупную сумму гильдии воров', 'на самом деле не человек', 'ищет убийцу своей сестры', 'продаёт сведения врагам города', 'обладает проклятым артефактом'];
const TRINKETS = ['потускневшее серебряное кольцо с гравировкой', 'череп мелкого зверя на цепочке', 'карта, в которой нет знакомых берегов', 'сосуд с песком, который не пересыпается', 'ключ без замка', 'перо, что пишет само', 'стеклянный глаз, что подмигивает'];
const PLOT_STARTERS = ['Пропал ребёнок, но все свидетели утверждают, что его никогда не было.', 'По ночам городской фонтан течёт кровью.', 'Караваны исчезают на дороге, но грузы возвращаются сами.', 'У знаменитого кузнеца украли всё оружие, кроме одного клинка.', 'Священный колокол звонит трижды каждую ночь.', 'В лесу появился круг грибов, который не даёт выйти обратно.'];

// XP-бюджет по правилам 5e (на одного персонажа), % от дневного и пороги энкаунтера
const XP_THRESHOLDS = {
  1: [25, 50, 75, 100], 2: [50, 100, 150, 200], 3: [75, 150, 225, 400], 4: [125, 250, 375, 500],
  5: [250, 500, 750, 1100], 6: [300, 600, 900, 1400], 7: [350, 750, 1100, 1700], 8: [450, 900, 1400, 2100],
  9: [550, 1100, 1600, 2400], 10: [600, 1200, 1900, 2800], 11: [800, 1600, 2400, 3600], 12: [1000, 2000, 3000, 4500],
  13: [1100, 2200, 3400, 5100], 14: [1250, 2500, 3800, 5700], 15: [1400, 2800, 4300, 6400], 16: [1600, 3200, 4800, 7200],
  17: [2000, 3900, 5900, 8800], 18: [2100, 4200, 6300, 9500], 19: [2400, 4900, 7300, 10900], 20: [2800, 5700, 8500, 12700],
};
const DIFFS = ['Слабая', 'Средняя', 'Сложная', 'Смертельная'];
const RARITY_BY_TIER = [['обычный', 'необычный'], ['необычный', 'редкий'], ['редкий', 'очень редкий'], ['очень редкий', 'легендарный']];

const GEMS = ['аметист', 'бирюза', 'гранат', 'опал', 'сапфир', 'топаз', 'хризолит', 'рубин', 'жемчужина', 'алмаз'];
const ART = ['золотая статуэтка ворона', 'расшитая мантия с созвездиями', 'серебряный кубок с рунами', 'гобелен с битвой при Мглистом переходе', 'музыкальная шкатулка', 'инкрустированный кинжал', 'корона из оленьих рогов'];

function d(n, sides) { let s = 0; for (let i = 0; i < n; i++) s += randInt(1, sides); return s; }
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;

function humanName(gender = null) {
  const g = gender || (Math.random() < 0.5 ? 'm' : 'f');
  const set = pick([NAMES.humans, NAMES.elves, NAMES.dwarves, NAMES.orcs]);
  return `${pick(set[g])} ${pick(set.sur)}`;
}

function firstFit(list, seed) {
  if (!list.length) return seed;
  return list[Math.abs(seed) % list.length];
}

// ---------------- сами генераторы ----------------

const GENERATORS = [
  {
    id: 'npc', title: 'НПС с характером', icon: 'users', desc: 'Имя, роль, мотив, тайна, манера',
    run() {
      const gender = Math.random() < 0.5 ? 'm' : 'f';
      const name = humanName(gender);
      const race = pick(RACES);
      const role = pick(OCCUPATIONS);
      const klass = pick(CLASSES);
      return {
        title: name,
        main: `${cap(race)} · ${cap(role)}`,
        caption: 'Голос, мотив и тайна — для первой встречи партии',
        rows: [
          ['Класс', `уровень ${randInt(1, 6)}, ${klass}`],
          ['Внешность', `${pick(['высокий', 'коренастый', 'худой', 'неприметный', 'элегантный'])}; ${pick(NPC_QUIRKS)}`],
          ['Голос', pick(['низкий и медленный', 'быстрый, сбивчивый', 'шелестящий', 'звонкий, насмешливый', 'тихий, почти шёпот'])],
          ['Хочет', pick(['вернуть долг', 'найти пропавшего брата', 'получить место в совете', 'разбогатеть любой ценой', 'спасти репутацию семьи', 'отомстить за старую обиду'])],
          ['Боится', pick(['огня', 'глубины', 'предательства', 'стать тем, кем был его отец', 'потерять имя'])],
          ['Секрет', pick(NPC_SECRETS)],
          ['Цитата', `«${pick(['В эти времена каждый выживает как умеет.', 'Я не герой, но и не дурак.', 'Слухи стоят дороже золота.', 'Вам бы не стоило спрашивать об этом.'])}»`],
        ],
        portrait: portraitDataURL(name),
        actions: [
          { label: 'Сохранить как НПС', primary: true, fn: () => saveNpcFromGen(name, race, role, klass) },
          { label: 'НПС с боем', fn: () => saveAsEnemy(name) },
        ],
      };
    },
  },
  {
    id: 'tavern', title: 'Таверна', icon: 'gen-tavern', desc: 'Название, выпивка, посетители, слухи',
    run() {
      const name = pick(TAVERN_NAMES);
      return {
        title: name,
        main: 'Таверна на перекрёстке',
        rows: [
          ['Выпивка', pick(TAVERN_DRINKS)],
          ['Кто внутри', pick(TAVERN_PEOPLE)],
          ['Слух', pick(RUMORS)],
          ['Странность', pick(['все стены увешаны старыми картами', 'бармен не отражается в зеркалах', 'в углу кто-то постоянно играет в кости', 'под полом слышен стук', 'на двери вырезано предупреждение'])],
          ['Хозяин', `${humanName()} — ${pick(['подозрительный', 'гостеприимный', 'уставший', 'слишком весёлый'])}`],
        ],
      };
    },
  },
  {
    id: 'loot', title: 'Добыча', icon: 'chest', desc: 'Монеты, камни, предметы, безделушки',
    run({ level = 3 } = {}) {
      const tier = clamp(Math.ceil(level / 5) - 1, 0, 3);
      const gold = d(2 + tier, 6) * (10 ** tier);
      const gems = pickMany(GEMS, randInt(1, 3)).join(', ');
      return {
        title: 'Сокровище',
        main: `${gold} ЗМ`,
        rows: [
          ['Камни', `${pickMany(GEMS, randInt(1, 2)).join(', ')} (${d(2, 4) * 5} ЗМ)`],
          ['Искусство', `${pick(ART)} (${d(3, 6) * 25} ЗМ)`],
          ['Безделушка', pick(TRINKETS)],
          ['Редкость предмета', pick(RARITY_BY_TIER[tier])],
          ['Магический предмет', Math.random() < 0.35 + tier * 0.1 ? 'есть! Бросьте по таблице редкости' : 'нет'],
        ],
        actions: [{ label: 'Записать в заметки', fn: () => saveToNotes('Добыча', `${gold} золота; ${gems}`) }],
      };
    },
  },
  {
    id: 'encounter', title: 'Энкаунтер по ОП', icon: 'clash', desc: 'Подбор противников и проверка бюджета',
    run() {
      // форма — в render, поэтому здесь заглушка
      return { title: 'Подбор энкаунтера', main: 'Считаем бюджет ОП', rows: [], builder: true };
    },
  },
  {
    id: 'city', title: 'Город', icon: 'gen-city', desc: 'Кварталы, власть, проблемы',
    run() {
      const name = pick(['Врата Бальдура', 'Мглистый перевал', 'Тихий Брод', 'Кровавый утёс', 'Серебряная гавань', 'Пепельный холм']);
      return {
        title: name,
        main: `Население ${pick(['3 000', '12 000', '40 000', '800'])}`,
        rows: [
          ['Власть', pick(['мэр-вдовец с долгами', 'тарн в изгнании', 'жреческий совет', 'гильдия торговцев', 'военный губернатор'])],
          ['Кварталы', pickMany(['ремесленный', 'храмовый', 'портовый', 'аристократический', 'трущобы', 'казармы', 'рынок'], 3).join(', ')],
          ['Достопримечательность', pick(['часовня у водопада', 'мост из костей', 'башня без лестниц', 'арена на старом кладбище', 'городские часы, что идут назад'])],
          ['Проблема', pick(['банда «Красные шрамы» требует дань', 'запасы зерна гниют', 'пропадают дети', 'колодец отравлен', 'нежить по ночам в катакомбах'])],
          ['Тайна', pick(['мэр подписал договор с демоном', 'храм стоит на могиле дракона', 'под городом — ворота в Нижний мир'])],
        ],
        actions: [{ label: 'Создать локацию', fn: () => createMapFromGen(name) }],
      };
    },
  },
  {
    id: 'dungeon', title: 'Подземелье', icon: 'gen-dungeon', desc: 'Комнаты, опасности, награда',
    run() {
      const theme = pick(DUNGEON_THEMES);
      return {
        title: theme,
        main: `${randInt(4, 9)} комнат`,
        rows: [
          ['Вход', pick(['обвалившийся колодец', 'дверь со старой печатью', 'расщелина за водопадом', 'лестница в корнях старого дуба'])],
          ['Ключевая комната', pick(DUNGEON_FEATURES)],
          ['Опасность', pick(DUNGEON_HAZARDS)],
          ['Обитатель', pick(['культисты в масках', 'стая гигантских крыс', 'голем из обломков', 'плакальщица в белом', 'грибной троглодит'])],
          ['Награда', pick(['сундук с монетами и картой', 'проклятый клинок', 'свиток телепортации', 'семейная реликвия', 'ключ от старого храма'])],
          ['Секрет', pick(['стены — живые', 'в центре — портал в прошлое', 'за одной дверью — город, которого нет на картах'])],
        ],
        actions: [{ label: 'Создать карту', fn: () => createMapFromGen(theme) }],
      };
    },
  },
  {
    id: 'quest', title: 'Заказ / сюжет', icon: 'gen-quest', desc: 'Крючок, осложнение, награда',
    run() {
      return {
        title: 'Контракт',
        main: pick(PLOT_STARTERS),
        rows: [
          ['Заказчик', pick(['местный совет', 'таинственная фигура в плаще', 'гильдия торговцев', 'старый друг партии', 'жрица на закате'])],
          ['Осложнение', pick(['срок — до новолуния', 'в деле замешан союзник партии', 'награда — не золото, а услуга', 'двое заказчиков хотят разного'])],
          ['Награда', `${d(3, 6) * 10} ЗМ и ${pick(['покровительство', 'доступ в архив', 'корабль на неделю', 'магический предмет']) }`],
          ['Провал', pick(['город закрывает ворота', 'союзник гибнет', 'фракция объявляет партию врагами'])],
          ['Тайна', pick(NPC_SECRETS)],
        ],
        actions: [{ label: 'Добавить в заметки', fn: () => saveToNotes('Квест', pick(PLOT_STARTERS)) }],
      };
    },
  },
  {
    id: 'weather', title: 'Погода и время', icon: 'gen-weather', desc: 'Атмосфера дороги',
    run() {
      const w = pick(WEATHER);
      return {
        title: `${w[1]} ${w[0]}`,
        main: `Время суток: ${pick(['рассвет', 'утро', 'полдень', 'вечер', 'сумерки', 'ночь'])}`,
        rows: [
          ['Эффект', w[2]],
          ['Видимость', pick(['обычная', '60 футов', '30 футов', 'сквозь помехи'])],
          ['Случайная встреча', `${Math.random() < 0.4 ? 'да' : 'нет'}${Math.random() < 0.2 ? ' (проверьте по бестиарию)' : ''}`],
        ],
      };
    },
  },
  {
    id: 'name', title: 'Имена', icon: 'gen-name', desc: 'Быстрые имена по народам',
    run() {
      const list = [];
      for (const race of ['Люди', 'Эльфы', 'Дварфы', 'Орки']) {
        const set = { 'Люди': NAMES.humans, 'Эльфы': NAMES.elves, 'Дварфы': NAMES.dwarves, 'Орки': NAMES.orcs }[race];
        list.push([race, pickMany(set.m, 3).concat(pickMany(set.f, 3)).map(n => n + ' ' + pick(set.sur)).join(' · ')]);
      }
      return { title: 'Имена', main: 'Сразу по народам', rows: list, dense: true };
    },
  },
  {
    id: 'shop', title: 'Лавка', icon: 'gen-shop', desc: 'Товары, цены, торговец',
    run() {
      const stock = pickMany(['зелье лечения', 'свиток «Опознание»', 'факелы x10', 'верёвка 50 фт.', 'кожаный доспех', 'компас', 'фонарь-бык', 'жемчужина на 100 ЗМ', 'противовес', 'набор для грима'], 5);
      return {
        title: pick(SHOPS),
        main: `Торговец: ${humanName()}`,
        rows: [
          ['Товары', stock.join(', ')],
          ['Цены', pick(['дорого, +20% к обычным', 'обычные', 'распродажа, −15%'])],
          ['Секрет', pick(['под прилавком — люк', 'торговец заказывает товар у контрабандистов', 'должен денег гильдии'])],
        ],
      };
    },
  },
  {
    id: 'item', title: 'Магический предмет', icon: 'gen-relic', desc: 'Свойства и проклятие',
    run() {
      const base = pick(['Плащ', 'Кольцо', 'Амулет', 'Клинок', 'Жезл', 'Щит', 'Сапоги', 'Перчатки', 'Книга']);
      const rarity = pick(['обычный', 'необычный', 'редкий', 'очень редкий']);
      const effect = pick(['даёт +1 к КД', 'позволяет дышать под водой', 'добавляет 1к6 урона огнём', 'скрывает от нежити', 'даёт ночное зрение 60 фт.', 'позволяет говорить с животными', 'позволяет раз в день телепортироваться на 30 фт.']);
      const curse = Math.random() < 0.3 ? pick(['проклятие: не отдаётся добровольно', 'носящий не может лгать', 'каждую ночь — кошмары', 'привлекает нежить']) : 'нет';
      return {
        title: `${base} ${pick(['странника', 'пепла', 'глубин', 'последнего огня', 'семи ветров'])}`,
        main: cap(rarity),
        rows: [['Эффект', effect], ['Проклятие', curse], ['Источник', pick(['создан жрецами Света', 'выкован в кузнях Мглистого перевала', 'найден в могиле короля'])], ['Цена', pick(['не продаётся', '500 ЗМ', '2 000 ЗМ', 'обмен на услугу'])]],
        actions: [{ label: 'Сохранить в хоумбрю', fn: () => saveToNotes('Предмет', `${base}: ${effect}`) }],
      };
    },
  },
  {
    id: 'taunt', title: 'Реплика', icon: 'gen-voice', desc: 'Угроза или пророчество',
    run() {
      return { title: 'Реплика злодея', main: `«${pick(TAUNTS)}»`, rows: [['Контекст', pick(['перед боем', 'в момент триумфа', 'в ответ на дерзость', 'в последний вздох'])]] };
    },
  },
  {
    id: 'landscape', title: 'Описание места', icon: 'gen-land', desc: 'Сенсорные детали',
    run() {
      const kind = pick([['лес', FOREST_DESCRIPTIONS], ['пустошь', DESERT_DESCRIPTIONS], ['побережье', ['Волны бьются о чёрные скалы.', 'Соль оседает на губах и клинках.', 'Горизонт теряется в мутной дымке.']], ['горы', ['Ветер здесь режет, как нож.', 'Облака плывут ниже тропы.', 'Камни помнят шаги древних.']]]);
      return {
        title: cap(kind[0]),
        main: pick(kind[1]),
        rows: [
          ['Звук', pick(['шорох листвы', 'капель', 'далёкий вой', 'скрип дерева', 'монотонный гул'])],
          ['Запах', pick(['сырой земли', 'гари', 'диких трав', 'старого железа', 'морской соли'])],
          ['Деталь', pick(['следы копыт', 'обрывок алой ткани', 'костёр, ещё тёплый', 'надпись на камне', 'птица, что не улетает'])],
        ],
      };
    },
  },
  {
    id: 'trinket', title: 'Безделушка', icon: 'gen-trinket', desc: 'Маленькая странность в кармане',
    run() {
      return { title: 'Безделушка', main: pick(TRINKETS), rows: [['Происхождение', pick(['унаследована', 'найдена в руинах', 'выиграна в кости', 'подарена умирающим'])], ['Секрет', pick(['один раз спасёт от смерти', 'открывает дверь в забытом храме', 'назовёт имя предателя', 'ничего, просто цепляет взгляд'])]] };
    },
  },
  {
    id: 'gossip', title: 'Слухи', icon: 'gen-gossip', desc: 'Что говорят на рынке',
    run() {
      const list = pickMany(RUMORS, 4);
      return { title: 'Слухи трактира', main: list[0], rows: [['Ещё говорят', list.slice(1).join(' · ')], ['Правдивость', pick(['1 из 3 правдив', 'правда наполовину', 'ложь, но красивая', 'всё правда — и это страшнее'])]] };
    },
  },
];

// ---------------- сохранение ----------------

function saveNpcFromGen(name, race, role, klass) {
  const c = App.c;
  if (!c) return toastWarn('Нет активной кампании');
  zarkanNotice(name);
  const n = {
    id: uid('n_'), name, race, klass, role, hp: randInt(8, 30), ac: randInt(10, 15),
    level: randInt(1, 5), faction: '', city: '', org: '', location: '', tags: ['сгенерирован'],
    voice: '', motive: '', secret: '', quote: '', appearance: '', notes: '',
    music: '', portrait: portraitDataURL(name), color: '#8fae7d', relations: [],
  };
  c.npcs.push(n); c.saveNpcs();
  bus.emit('npc:changed');
  toastOk(`«${name}» сохранён в НПС`);
}

function saveAsEnemy(name) {
  const c = App.c;
  if (!c) return;
  c.homebrew = c.homebrew || [];
  c.homebrew.push({
    id: uid('hb_'), n: name + ' (стражник)', mt: 'Гуманоид', size: 'Средний', cr: 1,
    xp: xpForCr('1'), hp: 22, ac: 15, init: 1, speed: '30 футов',
    abilities: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
    sections: [{ title: 'Действия', items: [{ n: 'Копьё', h: '+3 к попаданию, 1к6+1 колющего урона.' }] }],
  });
  c.saveHomebrew();
  toastOk('Сохранён в хоумбрю-бестиарий');
}

function saveToNotes(title, text) {
  const c = App.c;
  if (!c) return;
  c.meta.sessionNotes = (c.meta.sessionNotes || '') + `\n[${title}] ${text}`;
  c.saveMeta();
  toastOk('Добавлено в заметки кампании');
}

function createMapFromGen(name) {
  const c = App.c;
  if (!c) return;
  import('../core/store.js').then(({ newMap }) => {
    const m = newMap(name, { cols: 30, rows: 20 });
    c.maps.push(m);
    c.meta.activeMapId = m.id;
    c.saveMaps(); c.saveMeta();
    toastOk(`Локация «${name}» создана`);
  });
}

// ---------------- ОП-бюджет энкаунтера ----------------

export function buildEncounter({ partySize = 4, partyLevel = 3, diff = 1, budget = null } = {}) {
  const per = XP_THRESHOLDS[clamp(partyLevel, 1, 20)] || XP_THRESHOLDS[3];
  const target = budget ?? per[clamp(diff, 0, 3)] * partySize;
  const pools = {
    low: [['гоблин', 50, '1/4'], ['волк', 50, '1/4'], ['бандит', 25, '1/8'], ['гигантская крыса', 25, '1/8'], ['скелет', 50, '1/4']],
    mid: [['орк', 100, '1/2'], ['огр', 450, '2'], ['гоблин-босс', 200, '1'], ['мимик', 450, '2'], ['гигантский паук', 200, '1']],
    high: [['тролль', 1800, '5'], ['молодой дракон', 2300, '6'], ['рыцарь', 1800, '5'], ['гигант огня', 7200, '11'], ['вампир', 5900, '10']],
  };
  const tier = target < 200 * partySize ? 'low' : target < 1200 * partySize ? 'mid' : 'high';
  const pool = pools[tier];
  const picked = [];
  let spent = 0, guard = 0;
  while (spent < target * 0.85 && guard++ < 24) {
    const cand = pool.filter(p => p[1] + spent <= target * 1.1);
    if (!cand.length) break;
    const c2 = pick(cand);
    picked.push(c2);
    spent += c2[1];
  }
  if (!picked.length) { picked.push(pool[0]); spent = pool[0][1]; }
  const count = {};
  for (const p of picked) count[p[0]] = (count[p[0]] || 0) + 1;
  return {
    target, spent, diff: DIFFS[clamp(diff, 0, 3)], partySize, partyLevel,
    monsters: Object.entries(count).map(([name, n]) => {
      const raw = picked.find(p => p[0] === name);
      return { name, n, cr: raw[2], xpEach: raw[1], xpTotal: raw[1] * n };
    }),
  };
}

function budgetTable(partyLevel, partySize) {
  const per = XP_THRESHOLDS[clamp(partyLevel, 1, 20)] || XP_THRESHOLDS[3];
  return per.map((v, i) => ({ diff: DIFFS[i], xp: v * partySize }));
}

// ---------------- рендер страницы ----------------

export function renderGenerator(view, header) {
  const state = { id: 'npc', partySize: 4, partyLevel: 3, diff: 1, last: null };

  const genList = el('div', { class: 'gen-list' });
  const toolbar = el('div', { class: 'gen-toolbar' });
  const out = el('div', { class: 'stack-3' });
  const page = el('div', { class: 'page' },
    el('div', { class: 'gen-layout' },
      el('div', {},
        el('div', { class: 'kicker', style: { marginBottom: '8px' } }, 'Инструменты'),
        genList,
      ),
      el('div', {}, toolbar, out),
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Генераторы'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'вдохновение за секунду')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Перебросить', { icon: 'dice', size: 'sm', cls: 'primary', onClick: () => run() }),
    ),
  );

  function drawNav() {
    genList.replaceChildren(...GENERATORS.map(g => el('button', {
      class: 'gen-item' + (state.id === g.id ? ' on' : ''),
      onclick: () => { state.id = g.id; state.last = null; drawNav(); drawToolbar(); run(); },
    },
      el('div', { class: 'ic' }, artIcon(g.icon)),
      el('div', { class: 'grow' },
        el('div', { class: 't' }, g.title),
        el('div', { class: 'd' }, g.desc),
      ),
    )));
  }

  function encounterPartyLevel() {
    const party=(App.c?.heroes || []).filter(h=>h.inParty!==false);
    return party.length ? Math.max(1,Math.min(20,Math.round(party.reduce((sum,h)=>sum+(Number(h.level)||1),0)/party.length))) : state.partyLevel;
  }
  let creatingEncounter=false;
  async function createEncounterMap(options,modal=null) {
    if(creatingEncounter)return;
    const c=App.c;if(!c)return;
    creatingEncounter=true;
    try {
      const plan=planEncounterMap(c,{...options,xpForCr});
      const map=mapFromEncounter(plan,{monsterImage:m=>monsterImage(m,'',c)});
      if(App.c!==c)throw new Error('Кампания сменилась. Повторите создание стычки.');
      c.maps.push(map);c.meta.activeMapId=map.id;c.saveMaps();c.saveMeta();
      await flush(`campaign:${c.id}:maps`);await flush(`campaign:${c.id}:meta`);
      modal?.close();toastOk(`Стычка создана: ${plan.template.label}, ${plan.layout.label.toLowerCase()}. Проверьте баланс и позиции.`);
      header.navigate('map');
    } catch(e) {toastWarn(String(e.message || 'Не удалось создать карту стычки.'));}
    finally {creatingEncounter=false;}
  }
  function configureEncounterMap() {
    const terrain=select([{value:'random',label:'Случайная'},...ENCOUNTER_TERRAINS.map(t=>({value:t.id,label:t.label}))],'random',{'aria-label':'Местность стычки'});
    const formation=select([{value:'random',label:'Случайное'},...ENCOUNTER_FORMATIONS.map(f=>({value:f.id,label:f.label}))],'random',{'aria-label':'Расположение врагов'});
    const difficulty=select([{value:'random',label:'Случайная'},...DIFFS.map((label,i)=>({value:String(i),label}))],String(state.diff),{'aria-label':'Сложность стычки'});
    const level=input(String(encounterPartyLevel()),{type:'number',min:'1',max:'20','aria-label':'Уровень партии для стычки'});
    const modal=openModal({title:'Создать карту стычки',sub:'Партия и враги сразу появятся на новой карте',body:el('div',{class:'stack-2'},
      el('p',{class:'small'},'Выберите местность, сложность и расположение. Случайный вариант подбирается автоматически.'),
      el('div',{class:'grid cols-2'},field('Местность',terrain),field('Расположение врагов',formation),field('Сложность',difficulty),field('Средний уровень партии',level)),
      el('p',{class:'tiny muted'},'На карту попадут все герои активной партии и случайные существа из личного бестиария. Выбор местности определяет фон, но не ограничивает виды врагов. Бюджет учитывает количество врагов по правилам 2014 года, но сложность приблизительна; учитывайте способности существ. Для засады враги изначально скрыты от игроков. Существование препятствий на картинке не создаёт стены автоматически.'),
      el('p',{class:'tiny muted'},'Создаётся новая карта; существующие карты и записи существ не изменяются. При необходимости позиции можно поправить вручную.')),
      foot:[btn('Отмена',{onClick:()=>modal.close()}),btn('Создать карту',{cls:'primary',onClick:()=>createEncounterMap({terrain:terrain.value,formation:formation.value,difficulty:difficulty.value,partyLevel:Number(level.value)||1},modal)})]});
  }

  function drawToolbar() {
    const gen = GENERATORS.find(g => g.id === state.id);
    const items = [];
    if (gen?.id === 'encounter') {
      items.push(
        el('div', { class: 'row tight', style: { flexWrap: 'wrap' } },
          el('span', { class: 'tiny muted' }, 'Партия'),
          input(String(state.partySize), { type: 'number', class: 'input sm', style: { width: '56px', textAlign: 'center' }, onchange: (e) => { state.partySize = clamp(parseInt(e.target.value, 10) || 4, 1, 12); run(); } }),
          el('span', { class: 'tiny muted' }, '× ур.'),
          input(String(state.partyLevel), { type: 'number', class: 'input sm', style: { width: '56px', textAlign: 'center' }, onchange: (e) => { state.partyLevel = clamp(parseInt(e.target.value, 10) || 3, 1, 20); run(); } }),
          el('div', { class: 'seg' },
            ...DIFFS.map((dLabel, i) => el('button', { class: state.diff === i ? 'on' : '', onclick: () => { state.diff = i; drawToolbar(); run(); } }, dLabel)),
          ),
        ),
      );
    }
    if (gen?.id === 'loot') {
      items.push(el('span', { class: 'tiny muted' }, 'Уровень партии'),
        input(String(state.partyLevel), { type: 'number', class: 'input sm', style: { width: '56px' }, onchange: (e) => { state.partyLevel = clamp(parseInt(e.target.value, 10) || 3, 1, 20); run(); } }));
    }
    toolbar.replaceChildren(
      ...[
        ...items,
        btn('Сгенерировать', { icon: 'sparkles', cls: 'primary', onClick: () => run() }),
        assistantEnabled() ? btn('Создать с ИИ', {icon:'sparkles',onClick:()=>openAssistantChat({initialQuestion:`Создай оригинальный и подробный результат для генератора «${gen?.title || 'приключение'}». ${gen?.desc || ''} Партия: ${state.partySize} героев, уровень ${state.partyLevel}. Предложи несколько выразительных деталей и игровые зацепки.`,onGenerated:text=>showAiResult(gen,text)})}) : null,
        state.last ? btn('Копировать', { icon: 'copy', onClick: () => copyResult() }) : null,
        gen?.id==='encounter' ? btn('Случайная стычка на карту', {icon:'map',onClick:()=>createEncounterMap({terrain:'random',formation:'random',difficulty:'random',partyLevel:encounterPartyLevel()})}) : null,
        gen?.id==='encounter' ? btn('Настроить стычку', {icon:'settings',onClick:configureEncounterMap}) : null,
        el('span', { class: 'spacer' }),
      ].filter(Boolean),
    );
    if (!items.length) toolbar.prepend(el('div', { class: 'tiny muted' }, gen?.desc || ''));
  }

  function showAiResult(gen,text) {
    const title=gen?.title || 'Результат';
    state.last={title,main:text,rows:[]};drawToolbar();
    out.replaceChildren(el('div',{class:'result-card'},el('div',{class:'row between'},el('div',{class:'kicker'},title+' · ИИ'),iconBtn('copy','Копировать',()=>copyResult(),'ghost')),el('div',{class:'assistant-answer'},text)));
  }

  function run() {
    const gen = GENERATORS.find(g => g.id === state.id);
    if (!gen) return;
    if (gen.id === 'encounter') { drawEncounter(); return; }
    const res = gen.run({ level: state.partyLevel });
    state.last = res;
    drawToolbar();
    out.replaceChildren(el('div', { class: 'result-card' },
      el('div', { class: 'row between' },
        el('div', { class: 'kicker' }, gen.title),
        iconBtn('copy', 'Копировать', () => copyResult(), 'ghost'),
      ),
      res.portrait ? el('div', { class: 'row', style: { gap: '12px', alignItems: 'center' } },
        el('img', { src: res.portrait, style: { width: '68px', height: '68px', borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--line)' } }),
        el('div', {}, el('div', { class: 'rc-title' }, res.title), el('div', { class: 'rc-main' }, res.main), el('div', { class: 'rc-caption' }, res.caption || '')),
      ) : el('div', {}, el('div', { class: 'rc-title' }, res.title), el('div', { class: 'rc-main' }, res.main || ''), res.caption ? el('div', { class: 'rc-caption' }, res.caption) : null),
      el('div', { class: 'rc-rows' }, ...(res.rows || []).map(([k, v]) => el('div', { class: 'rc-row' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v))),
      ),
      res.actions?.length ? el('div', { class: 'rc-actions' },
        ...res.actions.map(a => el('button', { class: 'btn sm' + (a.primary ? ' primary' : ''), onclick: () => a.fn() }, a.label)),
      ) : null,
    ));
  }

  function copyResult() {
    if (!state.last) return;
    const r = state.last;
    const txt = [r.title, r.main, ...(r.rows || []).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join('\n');
    navigator.clipboard?.writeText(txt);
    toastOk('Скопировано');
  }

  function drawEncounter() {
    const enc = buildEncounter(state);
    const budgets = budgetTable(state.partyLevel, state.partySize);
    const pct = clamp(enc.spent / Math.max(1, enc.target), 0, 1.6);
    const barColor = pct > 1 ? 'var(--rose)' : pct > 0.8 ? 'var(--gold)' : 'var(--sage)';
    state.last = { title: `Энкаунтер: ${enc.diff}`, main: `${enc.spent} / ${enc.target} ОП`, rows: enc.monsters.map(m => [`${m.n} × ${m.name}`, `ОП ${m.cr} · ${m.xpEach} ОП каждый · итого ${m.xpTotal}`]) };

    const card = el('div', { class: 'result-card' },
      el('div', { class: 'row between' },
        el('div', { class: 'kicker' }, 'Подбор энкаунтера'),
        badge(`Партия ${state.partySize} × ур. ${state.partyLevel}`, ''),
      ),
      el('div', { class: 'row between' },
        el('div', { class: 'rc-title' }, `${enc.diff} сложность`),
        el('div', { class: 'rc-main' }, `${enc.spent} ОП`),
      ),
      el('div', { style: { height: '10px', borderRadius: '6px', background: 'var(--panel-3)', overflow: 'hidden' } },
        el('i', { style: { display: 'block', height: '100%', width: clamp(pct * 100, 0, 100) + '%', background: barColor, transition: 'width .3s' } }),
      ),
      el('div', { class: 'tiny muted' }, `Бюджет: ${enc.target} ОП · использовано ${Math.round(pct * 100)}%`),
      el('div', { class: 'rc-rows' },
        ...enc.monsters.map(m => el('div', { class: 'rc-row' },
          el('div', { class: 'k' }, `${m.n} × ${m.name}`),
          el('div', { class: 'v' }, `ОП ${m.cr} · ${m.xpEach} ОП каждый · итого ${m.xpTotal}`),
        )),
      ),
      el('div', { class: 'row tight', style: { flexWrap: 'wrap' } },
        ...enc.monsters.map(m => btn(`+ ${m.n} ${m.name} в инициативу`, { size: 'xs', onClick: () => {
          const c = App.c;
          if (!c) return;
          for (let i = 0; i < m.n; i++) {
            c.initiative.push({
              id: uid('cb_'), name: m.name + (m.n > 1 ? ' ' + (i + 1) : ''), init: 0, bonus: 0,
              hp: Math.max(4, Math.round(m.xpEach / 12)), maxHp: Math.max(4, Math.round(m.xpEach / 12)), ac: 12,
              isPc: false, color: '#7c2a2c', conditions: [], notes: 'ОП ' + m.cr, xp: m.xpEach,
            });
          }
          c.saveInitiative(); bus.emit('init:changed');
          toastOk('Добавлено в инициативу');
        } })),
      ),
      el('div', { class: 'divider' }),
      el('div', { class: 'row between' },
        el('div', { class: 'tiny muted' }, 'Пороги на партию: ' + budgets.map(b => `${b.diff} ${b.xp}`).join(' · ')),
        btn('Заметки', { size: 'xs', onClick: () => saveToNotes('Энкаунтер', state.last.rows.map(r => r.join(': ')).join('; ')) }),
      ),
      el('div', { class: 'tiny faint' }, 'Этот список — пример из справочника. При создании карты враги подбираются заново из личного бестиария; подбор учитывает множитель количества; сложность приблизительная.'),
    );
    out.replaceChildren(card);
  }

  drawNav();
  drawToolbar();
  out.replaceChildren(emptyState({ icon: 'sparkles', title: 'Выберите инструмент', text: 'Каждый генератор выдаёт готовый результат с кнопками «сохранить».' }));

  // автозапуск первого
  setTimeout(run, 60);

  return { destroy() {} };
}

export { GENERATORS }; 
