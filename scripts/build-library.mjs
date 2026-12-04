#!/usr/bin/env node
// ============================================================
// EmberKeeper · сборка библиотеки из открытых JSON dnd.su
//   node scripts/build-library.mjs [--src ../data] [--out data/library.json]
//
// Формат данных:
//   2014 — h: описание + "• Действия", p: строки статблока
//   2024 — h: весь статблок с маркерами "•", p: пусто
// На выходе: чистый индекс по категориям + разобранные статблоки монстров.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { cleanArticleText } from '../js/core/library-clean.js';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };

const SRC = path.resolve(root, arg('--src', '../data'));
const OUT = path.resolve(root, arg('--out', 'data/library.json'));
const EDITIONS = ['2014', '2024'];
const CATS = ['spells', 'items', 'feats', 'classes', 'races', 'backgrounds', 'bestiary'];

// ---------------- чистка текста ----------------

const ENTITIES = {
  '&thinsp;': ' ', '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>',
  '&mdash;': '—', '&ndash;': '–', '&laquo;': '«', '&raquo;': '»', '&hellip;': '…',
  '&#39;': "'", '&apos;': "'", '&times;': '×', '&middot;': '·', '&deg;': '°', '&minus;': '−',
  '&plusmn;': '±', '&rsquo;': '’', '&lsquo;': '‘', '&rdquo;': '”', '&ldquo;': '“',
  '&bdquo;': '„', '&frac12;': '½', '&frac14;': '¼', '&sup2;': '²', '&sup3;': '³', '&bull;': '•',
};

function cleanText(raw) {
  if (raw == null) return '';
  let s = cleanArticleText(raw);
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<\/li>/gi, '\n').replace(/<li>/gi, '• ');
  for (const [k, v] of Object.entries(ENTITIES)) s = s.split(k).join(v);
  s = s.replace(/<[^>]{1,120}>/g, '');
  s = s.replace(/&#(\d{1,5});/g, (_, d) => { const c = parseInt(d, 10); return c < 0x10000 ? String.fromCharCode(c) : ''; });
  s = s.replace(/\r/g, '');
  s = s.replace(/[ \t]+/g, ' ');
  s = s.replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}
const cleanList = (arr) => Array.isArray(arr) ? arr.map(cleanText).filter(Boolean) : [];

// ---------------- CR / опыт ----------------

function crValue(cr) {
  if (cr == null) return -1;
  const s = String(cr).trim().replace(',', '.');
  if (s === '1/8') return 0.125;
  if (s === '1/4') return 0.25;
  if (s === '1/2') return 0.5;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : -1;
}
const XP_BY_CR = {
  0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800,
  6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000,
  14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000,
  21: 33000, 22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000,
  28: 120000, 29: 135000, 30: 155000,
};
const xpForCr = (cr) => XP_BY_CR[cr] ?? (cr > 30 ? 155000 : 0);

const MTYPES = ['Аберрация', 'Великан', 'Гуманоид', 'Гоблиноид', 'Дракон', 'Животное', 'Зверь', 'Исчадие',
  'Конструкт', 'Нежить', 'Небожитель', 'Планарий', 'Растение', 'Слизь', 'Фея', 'Элементаль', 'Монстр', 'Умерший'];
const SIZES = { 'Крошечный': 1, 'Маленький': 2, 'Средний': 3, 'Большой': 4, 'Огромный': 5, 'Громадный': 6 };
const SIZE_WORDS_ALT = 'Крошечн|Маленьк|Средн|Больш|Огромн|Громадн';
const SIZE_WORDS = { 'крошеч': 'Крошечный', 'мален': 'Маленький', 'средн': 'Средний',
  'больш': 'Большой', 'огром': 'Огромный', 'грома': 'Громадный' };
const sizeFromWord = (w) => {
  const x = String(w || '').toLowerCase().slice(0, 5);
  for (const k of Object.keys(SIZE_WORDS)) if (x.startsWith(k)) return SIZE_WORDS[k];
  return '';
};

const num = (s) => {
  if (!s) return 0;
  const n = parseInt(String(s).replace('−', '-').replace('+', ''), 10);
  return Number.isFinite(n) ? n : 0;
};

// ---------------- разбор статблока ----------------

const STAT_NOISE = /^(Класс Защиты|Класс Доспеха|Хиты|Скорость|Инициатива|Спасброски|Навыки|Чувства|Языки|Опасность|Бонус мастерства|Сопротивление|Иммунитет|Уязвимость|Слабые места|Среда обитания|Сокровища|Снаряжение|СИЛ|ЛОВ|ТЕЛ|ИНТ|МДР|ХАР|мод|спас|бросок|\d)/i;
const SECTION_MARK = /^(Действия|Бонусные действия|Реакции|Легендарные действия|Описание|Логово|Магические действия|Действия логова|Эффекты логова|Особенности)\s*$/i;
const SIZE_HEADER = /^(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)\w*\??\s/i;
const SECTION_LABELS = {
  'особенности': 'Черты', 'действия': 'Действия', 'бонусные действия': 'Бонусные действия',
  'реакции': 'Реакции', 'легендарные действия': 'Легендарные действия', 'описание': 'Описание',
  'логово': 'Логово', 'магические действия': 'Магические действия',
  'действия логова': 'Действия логова', 'эффекты логова': 'Эффекты логова',
};

const normType = (t) => {
  const x = String(t || '').toLowerCase().replace('ё', 'е');
  if (x.startsWith('гоблин')) return 'Гоблиноид';
  if (x.startsWith('умерш') || x.startsWith('животн')) return x.startsWith('умерш') ? 'Умерший' : 'Зверь';
  const hit = MTYPES.find(m => m.toLowerCase().replace('ё', 'е').startsWith(x.slice(0, 5)));
  return hit || t;
};

function parseMonster(entry, edition) {
  const h = cleanText(entry.h || '');
  const sub = cleanText(entry.s || '');
  const p = (entry.p || []).map(cleanText);
  const all = [sub, h, ...p].join('\n');
  const oneLine = all.replace(/\n/g, ' ');

  // --- базовые числа
  let ac = num((all.match(/Класс (?:Защиты|Доспеха)\s*:?\s*(\d+)/i) || [])[1]);
  let hp = num((all.match(/Хиты\s*:?\s*(\d+)/i) || [])[1]);
  let hpDice = (all.match(/Хиты\s*:?\s*\d+\s*\(\s*([^)]+?)\s*\)/i) || [])[1] || '';
  let init = 0;
  let initPassive = null;
  const im = all.match(/Инициатива\s*:?\s*([+\-−]?\d+)\s*(?:\((\d+)\))?/i);
  if (im) { init = num(im[1]); if (im[2]) initPassive = num(im[2]); }
  if (!init) {
    const dex = all.match(/Лов\s*(\d+)\s*\(\s*([+\-−]?\d*)\s*\)/i);
    if (dex) init = num(dex[2] || '0');
  }
  let speed = (all.match(/Скорость\s*:?\s*([^\n•]+)/i) || [])[1] || '';
  speed = speed.replace(/\s+/g, ' ').trim().slice(0, 120);

  // --- CR
  let cr = cleanText(entry.cr || '');
  const crM = all.match(/Опасность\s*:?\s*([\d/]+)\s*(?:\(([^)]*)\))?/i);
  if (crM) { if (!cr) cr = crM[1].trim(); }
  let xp = 0;
  const xpM = all.match(/\((\d[\d\s]*)\s*опыта/i);
  if (xpM) xp = num(xpM[1].replace(/\s/g, ''));
  const cv = crValue(cr);
  if (!xp) xp = xpForCr(cv);

  // --- характеристики
  const abilities = {};
  const labels = { str: 'Сил', dex: 'Лов', con: 'Тел', int: 'Инт', wis: 'Мдр', cha: 'Хар' };
  for (const [k, l] of Object.entries(labels)) {
    const m = all.match(new RegExp(l + '[а-я]*\\s*:?\\s*(\\d+)', 'i'));
    if (m) abilities[k] = num(m[1]);
  }
  const line = (re) => { const m = all.match(re); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; };
  const skills = line(/Навыки\s*:?\s*([^\n•]+)/i);
  const senses = line(/Чувства\s*:?\s*([^\n•]+)/i);
  const languages = line(/Языки\s*:?\s*([^\n•]+)/i);
  const saves = line(/Спасброски\s*:?\s*([^\n•]+)/i);
  const immunity = line(/(?:Иммунитет к урону|Иммунитет)\s*:?\s*([^\n•]+)/i);
  const resist = line(/Сопротивление(?: урону)?\s*:?\s*([^\n•]+)/i);
  const vulnerable = line(/Уязвимость(?: к урону)?\s*:?\s*([^\n•]+)/i);
  const proficiency = line(/Бонус мастерства\s*:?\s*([+\-−]?\d+)/i);

  // --- размер и тип (шапка: «• Средний? Зверь, без мировоззрения»)
  const head = oneLine.slice(0, 200);
  let size = '';
  const szm = head.match(/(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)\w*/i);
  if (szm) {
    const stem = szm[1].toLowerCase().slice(0, 6);
    size = sizeFromWord(szm[1]);
  }
  if (!size) {
    const s2 = sub.match(/(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)[а-яё]*/i);
    if (s2) size = sizeFromWord(s2[1]);
  }
  let mtype = cleanText(entry.mt || '');
  const subHead = sub.match(/^\s*(?:Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)[а-яё]*\s*\??\s*,?\s*([^,(]+)/i);
  if (!MTYPES.includes(mtype)) {
    mtype = '';
    if (subHead) {
      const w = subHead[1].trim().replace(/[.,].*$/, '');
      const hit = MTYPES.find(t => w.toLowerCase().replace('ё', 'е').startsWith(t.toLowerCase().replace('ё', 'е').slice(0, 5)));
      if (hit) mtype = hit;
    }
    // ищем известный тип сразу после слова размера
    const after = head.match(/(?:Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)[А-ЯЁа-яё]*\??\s+([А-ЯЁA-Z][А-ЯЁа-яёa-z-]+)/);
    if (after) {
      const word = after[1].toLowerCase().replace(/[^а-яё-]/g, '');
      for (const t of MTYPES) {
        const tl = t.toLowerCase().replace(/[^а-яё-]/g, '');
        if (word === tl || tl.startsWith(word.slice(0, Math.max(4, word.length - 2))) || word.startsWith(tl.slice(0, 5))) { mtype = t; break; }
      }
    }
    if (!mtype) for (const t of MTYPES) if (new RegExp('\\b' + t.slice(0, 5), 'i').test(head)) { mtype = t; break; }
  }

  // --- секции текста
  const raw = cleanText((entry.h || '') + (p.length ? '' : ''));
  const lines = raw.split('\n').map(s => s.replace(/^•\s*/, '').replace(/\s+$/, '')).filter(s => s.length > 0);

  const sections = [];
  let cur = { title: 'Особенности', items: [] };
  const push = () => { if (cur.items.length) sections.push(cur); };

  const noise = (s) => {
    if (SIZE_HEADER.test(s) && /\?|без мировоззрения|мировоззрен/i.test(s)) return true;
    if (/^[^.]{0,40}(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)[А-ЯЁа-яё]*\??\s+[А-ЯЁ][^.]{0,50}(без мировоззрения|Нейтральн|Злой|Добрый|Законн|Хаотичн)/i.test(s) && s.length < 110) return true;
    if (STAT_NOISE.test(s) && s.length < 90 && !/\./.test(s)) return true;
    if (/^[\d+\-−\s]+$/.test(s)) return true;
    if (/^(мод|спас|бросок)$/i.test(s)) return true;
    if (/^СИЛ|^ЛОВ|^ТЕЛ|^ИНТ|^МДР|^ХАР/.test(s) && s.length < 40) return true;
    return false;
  };

  // текст секций по маркерам
  let block = [];
  const blocks = [];
  for (const ln of lines) {
    if (SECTION_MARK.test(ln)) {
      if (block.length) blocks.push({ title: cur.title, lines: block });
      block = [];
      const t = SECTION_MARK.exec(ln)[1].toLowerCase();
      cur.title = SECTION_LABELS[t] || SECTION_MARK.exec(ln)[1];
      continue;
    }
    // 2024: строки-заголовки таблиц и мусор выкидываем
    if (noise(ln)) continue;
    block.push(ln);
  }
  if (block.length) blocks.push({ title: cur.title, lines: block });

  const NAME_RE = /^([А-ЯЁI][^.!?\n]{1,60})\.\s*([\s\S]*)$/;
  const looksLikeName = (s) => {
    const t = s.trim();
    if (t.length < 3 || t.length > 60) return false;
    if (!/^[А-ЯЁI]/.test(t)) return false;
    const words = t.split(/\s+/);
    if (words.length > 6) return false;
    // имя не должно быть частью обычной фразы
    if (/^(Он|Она|Оно|Они|Это|Если|Когда|Существо|Цель|Пока|При|Вместо|Каждый|Все|Тот|Эта|Этот)\b/.test(t)) return false;
    return true;
  };

  for (const b of blocks) {
    const items = [];
    let text = b.lines.join('\n').trim();
    if (!text) continue;
    // сначала по строкам: если каждая строка начинается с "Имя."
    const byLine = [];
    let acc = null;
    for (const ln of b.lines) {
      const m = ln.match(NAME_RE);
      if (m && looksLikeName(m[1])) {
        if (acc) byLine.push(acc);
        acc = { name: m[1].trim(), text: m[2].trim() };
      } else if (acc) {
        acc.text += '\n' + ln;
      } else {
        acc = { name: '', text: ln };
      }
    }
    if (acc) byLine.push(acc);
    const named = byLine.filter(x => x.name).length;
    if (named >= 1) {
      items.push(...byLine.map(x => ({ n: x.name, h: x.text.trim() })).filter(x => x.h.length > 2 || x.n));
    } else {
      items.push({ n: '', h: text });
    }
    sections.push({ title: b.title, items });
  }

  // --- добор размера/типа, если в шапке статблока их не было ---
  if (!size || !mtype) {
    const low = sub + '\n' + h + '\n' + p.join('\n');
    if (!size) {
      const mm = sub.match(/^\s*(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)[а-яё]*/i)
        || low.match(/(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)[а-яё]*[\s,]+(?:тип|существо|зверь|нежить|конструкт|монстр|гуманоид|дракон|аберрация|элементаль|исчадие|великан|растение|фея|небожитель|слизь|гоблиноид|умерший)/i);
      if (mm) size = sizeFromWord(mm[1]);
      if (!size) {
        const m2 = sub.match(/(Крошечн|Маленьк|Средн|Больш|Огромн|Громадн)[а-яё]*/i);
        if (m2) size = sizeFromWord(m2[1]);
      }
    }
    if (!mtype) {
      const mm = sub.match(new RegExp('(?:' + SIZE_WORDS_ALT + ')[а-яё]*\\s*\\??\\s*\\,?\\s*(' + MTYPES.join('|') + ')', 'i'))
        || sub.match(new RegExp('(' + MTYPES.join('|') + ')', 'i'))
        || (/(?:гоблиноид|умерший)/i.test(low) ? low.match(/(гоблиноид|умерший)/i) : null);
      if (mm) mtype = normType(mm[1]);
    }
  }

  // если совсем ничего не нашли — один блок
  if (!sections.length && raw) sections.push({ title: 'Описание', items: [{ n: '', h: raw }] });

  return {
    n: cleanText(entry.n), e: cleanText(entry.e || ''), ed: edition,
    cr, xp, mt: mtype, size, ac, hp, hpDice, init, initPassive, speed,
    abilities, saves, skills, senses, languages,
    immunity, resist, vulnerable, proficiency,
    sections,
  };
}

// ---------------- проход по данным ----------------

const out = {
  generated: new Date().toISOString(),
  source: 'dnd.su open data',
  editions: {},
  monsters: {},
};

const counts = {};
const load = (ed, cat) => {
  const file = path.join(SRC, `${ed}-${cat}.json`);
  if (!fs.existsSync(file)) return [];
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
};

// Дополнительные списки классов хранятся отдельно от статей.
const optionsPath = path.join(SRC, 'class-options.json');
const classOptions = fs.existsSync(optionsPath) ? JSON.parse(fs.readFileSync(optionsPath, 'utf8')) : [];

for (const ed of EDITIONS) {
  out.editions[ed] = { bestiary: [] };
  counts[ed] = {};
  for (const cat of CATS) {
    const raw = load(ed, cat);
    if (!raw.length) continue;
    const items = [];
    for (const e of raw) {
      const entry = {
        n: cleanText(e.n), e: cleanText(e.e || ''), s: cleanText(e.s || ''),
        h: cleanText(e.h || ''), p: cleanList(e.p),
      };
      if (e.tb?.length) entry.tb = e.tb.map(r => r.map(cleanText));
      if (e.lvl != null) entry.lvl = e.lvl;
      if (e.sch) entry.sch = cleanText(e.sch);
      if (e.cls?.length) entry.cls = cleanList(e.cls);
      if (e.rar) entry.rar = cleanText(e.rar).toLowerCase();
      if (e.typ) entry.typ = cleanText(e.typ);
      if (e.cr) entry.cr = cleanText(e.cr);
      if (e.mt) entry.mt = cleanText(e.mt);
      if (e.at) entry.at = e.at;
      // Оба варианта источника: dnd.su использует `sub`, старые экспорты — `subs`.
      const sections = Array.isArray(e.subs) && e.subs.length ? e.subs : e.sub;
      if (Array.isArray(sections) && sections.length) entry.subs = sections
        .filter(s => s && typeof s.n === 'string' && typeof s.h === 'string')
        .map(s => ({ n: cleanText(s.n), h: cleanText(s.h) }));
      if (cat === 'classes') {
        const options = classOptions.filter(o => String(o.edition) === ed && o.cls === e.n && Array.isArray(o.items));
        if (options.length) entry.options = options.map(o => ({ name: cleanText(o.tab), kind: o.kind === 'table' ? 'table' : 'options',
          ...(Array.isArray(o.columns) ? { columns: cleanList(o.columns) } : {}),
          items: o.items.filter(i => i && typeof i.n === 'string' && typeof i.h === 'string').map(i => ({ n: cleanText(i.n), h: cleanText(i.h) })) }));
      }


      if (cat === 'bestiary') {
        const key = ed + '|' + entry.n;
        if (!out.monsters[key]) {
          try {
            const m = parseMonster(entry, ed);
            out.monsters[key] = m;
            out.editions[ed].bestiary.push({ n: m.n, cr: m.cr, mt: m.mt, hp: m.hp, ac: m.ac, xp: m.xp, size: m.size });
          } catch (err) { console.warn('bad monster', entry.n, err.message); }
        }
        continue;
      }

      if (cat === 'items' && !entry.rar) {
        const magic = /чудесный предмет|кольцо|палочка|жезл|посох|зелье|свиток/i.test(entry.typ || '');
        entry.rar = magic ? 'необычный' : 'обычный';
      }
      if (cat === 'spells' && !entry.sch) {
        const sch = (entry.s || '').match(/,\s*([А-ЯЁ][а-яё]+)/);
        if (sch) entry.sch = sch[1];
      }
      items.push(entry);
    }
    if (cat !== 'bestiary') out.editions[ed][cat] = items;
    counts[ed][cat] = cat === 'bestiary' ? out.editions[ed].bestiary.length : items.length;
  }
  out.editions[ed].bestiary.sort((a, b) => crValue(a.cr) - crValue(b.cr) || a.n.localeCompare(b.n, 'ru'));
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out), 'utf8');
const size = fs.statSync(OUT).size;

console.log('✔', path.relative(root, OUT), (size / 1024 / 1024).toFixed(2), 'МБ');
for (const ed of EDITIONS) {
  const c = { ...counts[ed] };
  c.bestiary = out.editions[ed].bestiary.length;
  console.log('  ', ed, JSON.stringify(c));
}

fs.writeFileSync(path.join(path.dirname(OUT), 'library.manifest.json'), JSON.stringify({
  built: out.generated,
  editions: EDITIONS,
  counts: Object.fromEntries(EDITIONS.map(ed => [ed, { ...counts[ed], bestiary: out.editions[ed].bestiary.length }])),
  monsters: Object.keys(out.monsters).length,
}, null, 2));
console.log('✔ library.manifest.json');
