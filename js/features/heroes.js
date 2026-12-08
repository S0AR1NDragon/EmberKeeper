// ============================================================
// EmberKeeper · листы героев: характеристики, навыки, заклинания,
// снаряжение, импорт JSON и Long Story Short, уровень и отдых
// ============================================================

import { el, icon, clamp, uid, mod, signed, chooseFile, deepClone, imageToDataURL } from '../core/util.js';
import { portraitDataURL } from '../core/fx.js';
import {
  btn, iconBtn, toast, toastOk, toastErr, toastWarn, openModal, confirmDialog,
  promptDialog, field, input, textarea, badge, emptyState, contextMenu,
} from '../core/ui.js';
import { App, bus, newHero, hasMapToken } from '../core/store.js';
import { quickRoll, openDiceTray, rollInitiative } from './dice.js';
import { heroFrameSettings, applyHeroFrameToTokens } from '../core/token-art.js';
import { ACTION_CONDITIONS } from '../core/map-actions.js';
import { applyHeroConditions } from '../core/token-conditions.js';
import { heroFrameControls } from './hero-frame.js';

const ABIL = [
  { k: 'str', label: 'Сила', short: 'СИЛ' },
  { k: 'dex', label: 'Ловкость', short: 'ЛОВ' },
  { k: 'con', label: 'Телосложение', short: 'ТЕЛ' },
  { k: 'int', label: 'Интеллект', short: 'ИНТ' },
  { k: 'wis', label: 'Мудрость', short: 'МДР' },
  { k: 'cha', label: 'Харизма', short: 'ХАР' },
];

export const SKILLS = [
  { k: 'athletics', label: 'Атлетика', a: 'str' },
  { k: 'acrobatics', label: 'Акробатика', a: 'dex' },
  { k: 'sleight', label: 'Ловкость рук', a: 'dex' },
  { k: 'stealth', label: 'Скрытность', a: 'dex' },
  { k: 'arcana', label: 'Аркана', a: 'int' },
  { k: 'history', label: 'История', a: 'int' },
  { k: 'investigation', label: 'Расследование', a: 'int' },
  { k: 'nature', label: 'Природа', a: 'int' },
  { k: 'religion', label: 'Религия', a: 'int' },
  { k: 'perception', label: 'Восприятие', a: 'wis' },
  { k: 'insight', label: 'Проницательность', a: 'wis' },
  { k: 'medicine', label: 'Медицина', a: 'wis' },
  { k: 'survival', label: 'Выживание', a: 'wis' },
  { k: 'animal', label: 'Обращение с животными', a: 'wis' },
  { k: 'intimidation', label: 'Запугивание', a: 'cha' },
  { k: 'deception', label: 'Обман', a: 'cha' },
  { k: 'performance', label: 'Выступление', a: 'cha' },
  { k: 'persuasion', label: 'Убеждение', a: 'cha' },
];

const SLOT_LABELS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];

const xpToLevel = (xp) => {
  const T = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
  let lvl = 1;
  for (let i = 0; i < T.length; i++) if (xp >= T[i]) lvl = i + 1;
  return lvl;
};

export function proficiencyBonus(level) { return 2 + Math.floor((Math.max(1, level) - 1) / 4); }

export function renderHeroes(view, header) {
  const c = App.c;
  const state = {
    q: '', filter: c.hero(header.params?.id)?.inParty === false ? 'reserve' : 'party', id: header.params?.id || c.heroes.find(h => h.inParty !== false)?.id || c.heroes[0]?.id || null,
    tab: header.params?.tab || 'sheet',
  };

  const listHost = el('div', { class: 'hero-list' });
  const sheetHost = el('div', { class: 'sheet' });
  const page = el('div', { class: 'page' },
    el('div', { class: 'sheet-layout' },
      el('div', {},
        el('div', { class: 'row between', style: { marginBottom: '8px' } },
          el('div', { class: 'kicker' }, 'Партия'),
          badge(`${c.heroes.length}`, 'gold'),
        ),
        el('div', { class: 'searchbox', style: { marginBottom: '8px' } }, icon('search'),
          input('', { placeholder: 'Поиск героя…', value: state.q, oninput: (e) => { state.q = e.target.value; drawList(); } })),
        el('div', { class: 'seg', style: { marginBottom: '10px' } },
          ...[['party', 'Партия'], ['reserve', 'Вне партии'], ['all', 'Все']].map(([id, label]) => el('button', {
            class: state.filter === id ? 'on' : '', style: { flex: 1 },
            onclick: (e) => { state.filter = id; for (const b of e.currentTarget.parentNode.children) b.classList.toggle('on', b === e.currentTarget); drawList(); },
          }, label)),
        ),
        listHost,
        el('div', { class: 'row tight', style: { marginTop: '10px' } },
          btn('＋ Герой', { icon: 'plus', cls: 'primary', size: 'sm', onClick: () => createHero() }),
          btn('Импорт', { icon: 'upload', size: 'sm', onClick: () => importHeroMenu() }),
          btn('Отдых', { icon: 'heart', size: 'sm', onClick: () => openRestMenu() }),
        ),
      ),
      sheetHost,
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Герои'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'листы персонажей')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Инициатива', { icon: 'clash', size: 'sm', onClick: () => { rollAllInitiative(); header.navigate('initiative'); } }),
      btn('Экспорт партии', { icon: 'download', size: 'sm', onClick: exportParty }),
      btn('＋ Герой', { icon: 'plus', size: 'sm', cls: 'primary', onClick: () => createHero() }),
    ),
  );

  function filtered() {
    let list = c.heroes;
    if (state.q) {
      const q = state.q.toLowerCase();
      list = list.filter(h => (h.name + ' ' + h.klass + ' ' + h.player + ' ' + (h.race || '')).toLowerCase().includes(q));
    }
    if (state.filter === 'party') list = list.filter(h => h.inParty !== false);
    if (state.filter === 'reserve') list = list.filter(h => h.inParty === false);
    return list;
  }

  function drawList() {
    const list = filtered();
    if (!list.length) {
      listHost.replaceChildren(emptyState({ icon: 'user', title: 'Нет героев', text: 'Создайте персонажа или импортируйте JSON.' }));
      return;
    }
    listHost.replaceChildren(...list.map(h => el('div', {
      class: 'hero-card' + (state.id === h.id ? ' on' : ''),
      onclick: () => { state.id = h.id; drawList(); drawSheet(); },
      oncontextmenu: (e) => { e.preventDefault(); heroMenu(e, h); },
    },
      portraitNode(h, 40),
      el('div', { class: 'grow', style: { minWidth: 0 } },
        el('div', { class: 'nm' }, h.name),
        el('div', { class: 'sub' }, [h.klass, h.level ? `${h.level} ур.` : '', h.player].filter(Boolean).join(' · ') || '—'),
        el('div', { class: 'row', style: { marginTop: '4px', gap: '4px' } },
          badge(`♥ ${h.hp}/${h.maxHp}`, h.hp / Math.max(1, h.maxHp) < 0.34 ? 'rose' : 'sage'),
          badge(`КД ${h.ac}`, ''),
        ),
      ),
    )));
  }

  function portraitNode(h, size) {
    const src = h.portrait || portraitDataURL(h.name || '?');
    return el('div', {
      class: 'avatar', style: {
        width: size + 'px', height: size + 'px', flex: 'none', borderRadius: '50%',
        backgroundImage: `url("${src}")`, backgroundSize: 'cover', backgroundPosition: 'center',
        border: '2px solid color-mix(in srgb, var(--gold) 35%, transparent)',
      },
    });
  }

  function drawSheet() {
    const h = c.hero(state.id);
    if (!h) { sheetHost.replaceChildren(emptyState({ icon: 'user', title: 'Выберите героя' })); return; }
    sheetHost.replaceChildren(
      sheetHead(h),
      heroFrameControls(heroFrameSettings(h,c.maps), patch => {
        Object.assign(h,patch);c.saveHeroes();
        if(applyHeroFrameToTokens(c.maps,h.id,patch)){c.saveMaps();bus.emit('map:changed');}
        bus.emit('hero:changed',h);
      }),
      el('div', { class: 'grid cols-2', style: { gap: '12px', alignItems: 'start' } },
        el('div', { class: 'panel', style: { padding: '14px' } }, abilitySection(h), el('div', { class: 'divider' }), savesSkills(h)),
        el('div', { class: 'stack-2' }, combatSection(h), conditionsSection(h)),
      ),
      spellsSection(h),
      attacksSection(h),
      el('div', { class: 'grid cols-2', style: { gap: '12px', alignItems: 'start' } },
        textPanel(h, 'equipment', 'Снаряжение', 'Верёвка 50 фт., факелы x10…'),
        textPanel(h, 'currency', 'Монеты', 'ЗМ 25, СМ 40, ММ 120…'),
      ),
      textPanel(h, 'features', 'Умения и способности', 'Классовые умения, черты, особенности…'),
      textPanel(h, 'spells', 'Заклинания (заметки)', 'Список заклинаний, копируйте из библиотеки'),
      textPanel(h, 'notes', 'Заметки и предыстория', 'Что важно помнить о персонаже'),
    );
  }

  function sheetHead(h) {
    const nameI = el('input', { class: 'name-field', value: h.name, onchange: (e) => { h.name = e.target.value; c.saveHeroes(); drawList(); bus.emit('hero:changed'); } });
    const playerI = input(h.player || '', { placeholder: 'Игрок', onchange: (e) => { h.player = e.target.value; c.saveHeroes(); } });
    const klassI = input(h.klass || '', { placeholder: 'Класс', onchange: (e) => { h.klass = e.target.value; c.saveHeroes(); drawList(); } });
    const raceI = input(h.race || '', { placeholder: 'Вид', onchange: (e) => { h.race = e.target.value; c.saveHeroes(); drawList(); } });
    const subI = input(h.subclass || '', { placeholder: 'Подкласс', onchange: (e) => { h.subclass = e.target.value; c.saveHeroes(); } });
    const bgI = input(h.background || '', { placeholder: 'Предыстория', onchange: (e) => { h.background = e.target.value; c.saveHeroes(); } });
    const alI = input(h.alignment || '', { placeholder: 'Мировоззрение', onchange: (e) => { h.alignment = e.target.value; c.saveHeroes(); } });

    const xpNext = () => {
      const lv = h.level || 1;
      const T = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
      if (lv >= 20) return { cur: 1, need: 1, label: 'максимум' };
      const a = T[lv - 1], b = T[lv];
      return { cur: h.xp - a, need: b - a, label: `${h.xp} / ${b} оп` };
    };
    const xp = xpNext();

    const av = portraitNode(h, 64);
    av.style.cursor = 'pointer';
    av.title = 'Сменить портрет';
    av.onclick = async () => {
      const f = await chooseFile('image/*');
      if (!f) return;
      h.portrait = await imageToDataURL(f, 512, 0.85);
      c.saveHeroes(); drawSheet(); drawList();
      bus.emit('hero:changed', h); bus.emit('map:changed');
      toastOk('Портрет обновлён');
    };

    return el('div', { class: 'sheet-head' },
      av,
      el('div', { class: 'grow', style: { minWidth: '220px' } },
        nameI,
        btn(h.inParty === false ? 'Вернуть в партию' : 'Убрать из партии', {size:'xs', onClick:()=>{h.inParty=h.inParty===false; c.saveHeroes(); drawList(); drawSheet(); bus.emit('hero:changed');}}),
        el('div', { class: 'row', style: { gap: '6px', marginTop: '5px', flexWrap: 'wrap' } },
          el('div', { style: { width: '108px' } }, klassI),
          el('div', { style: { width: '108px' } }, raceI),
          el('div', { style: { width: '108px' } }, subI),
          el('div', { style: { width: '104px' } }, playerI),
          el('div', { style: { width: '120px' } }, bgI),
          el('div', { style: { width: '120px' } }, alI),
        ),
        el('div', { class: 'subline', style: { marginTop: '6px' } },
          `Бонус мастерства ${signed(proficiencyBonus(h.level))} · пассивное Восприятие ${passivePerception(h)} · спасброски от смерти 3`,
        ),
      ),
      el('div', { class: 'stack-2', style: { alignItems: 'flex-end' } },
        el('div', { class: 'row tight' },
          el('button', { class: 'btn sm icon ghost', title: '− уровень', onclick: () => { h.level = clamp(h.level - 1, 1, 20); c.saveHeroes(); drawSheet(); } }, '−'),
          el('div', { class: 'level-badge', style: { fontFamily: 'var(--font-display)', fontSize: '20px', minWidth: '58px', textAlign: 'center' } }, `${h.level} ур.`),
          el('button', { class: 'btn sm icon ghost', title: '+ уровень', onclick: () => { h.level = clamp(h.level + 1, 1, 20); c.saveHeroes(); drawSheet(); } }, '+'),
        ),
        el('div', { class: 'tiny muted' }, xp.label),
        el('div', { class: 'xp-bar', style: { width: '160px', height: '5px', borderRadius: '3px', background: 'var(--panel-3)', overflow: 'hidden' } },
          el('i', { style: { display: 'block', height: '100%', width: clamp((xp.cur / xp.need) * 100 || 0, 0, 100) + '%', background: 'linear-gradient(90deg,var(--gold-2),var(--gold))' } }),
        ),
        el('div', { class: 'row tight' },
          btn('Кости', { icon: 'dice', size: 'xs', onClick: () => openDiceTray({}) }),
          btn('Отдых', { icon: 'heart', size: 'xs', onClick: () => openRestMenu(h) }),
          iconBtn('more', 'Ещё', (e) => heroMenu(e, h)),
        ),
      ),
    );
  }

  function abilitySection(h) {
    const block = el('div', { class: 'ability-block' });
    const draw = () => {
      block.replaceChildren(...ABIL.map(a => {
        const score = h.abilities[a.k] ?? 10;
        const inp = el('input', { value: String(score), type: 'number', onchange: (e) => { h.abilities[a.k] = clamp(parseInt(e.target.value, 10) || 10, 1, 30); c.saveHeroes(); drawSheet(); } });
        const m = mod(score);
        return el('div', { class: 'ability-card' },
          el('div', { class: 'ab' }, a.short),
          el('div', { class: 'mod', title: 'Модификатор', onclick: () => quickRoll(`d20${signed(m)}`, `${a.label} ${h.name}`) }, signed(m)),
          inp,
          el('button', { class: 'btn xs ghost', style: { marginTop: '3px', fontSize: '9px' }, onclick: () => quickRoll(`d20${signed(m)}`, `Проверка ${a.label}`) }, 'к20'),
        );
      }));
    };
    draw();
    return el('div', {}, el('div', { class: 'kicker' }, 'Характеристики'), block);
  }

  function savesSkills(h) {
    const prof = proficiencyBonus(h.level);
    const saveRow = (a) => {
      const key = a.k;
      const isProf = (h.saves || []).includes(key);
      const val = mod(h.abilities[key] ?? 10) + (isProf ? prof : 0);
      return el('div', { class: 'save-row' },
        el('div', {
          class: 'prof' + (isProf ? ' on' : ''),
          title: 'Владение спасброском',
          onclick: () => {
            h.saves = h.saves || [];
            if (isProf) h.saves = h.saves.filter(x => x !== key); else h.saves.push(key);
            c.saveHeroes(); drawSheet();
          },
        }, isProf ? '•' : ''),
        el('span', { class: 'nm' }, a.label),
        el('span', { class: 'val', style: { cursor: 'pointer' }, onclick: () => quickRoll(`d20${signed(val)}`, `Спасбросок ${a.label}`) }, signed(val)),
      );
    };

    const skillRow = (s) => {
      const v = h.skills?.[s.k];
      const lvl = v === 2 ? 2 : v ? 1 : 0;
      const val = mod(h.abilities[s.a] ?? 10) + lvl * prof;
      const abilShort = ABIL.find(a => a.k === s.a)?.short || '';
      return el('div', { class: 'skill-row' },
        el('div', {
          class: 'prof' + (lvl ? (lvl === 2 ? ' exp' : ' on') : ''),
          title: 'Владение / экспертиза',
          onclick: () => {
            h.skills = h.skills || {};
            const cur = h.skills[s.k] || 0;
            const next = cur === 0 ? 1 : cur === 1 ? 2 : 0;
            if (next === 0) delete h.skills[s.k]; else h.skills[s.k] = next;
            c.saveHeroes(); drawSheet();
          },
        }, lvl === 2 ? '◆' : lvl ? '•' : ''),
        el('span', { class: 'ab' }, abilShort),
        el('span', { class: 'nm' }, s.label),
        el('span', { class: 'val', style: { cursor: 'pointer' }, onclick: () => quickRoll(`d20${signed(val)}`, `Проверка ${s.label}`) }, signed(val)),
      );
    };

    return el('div', { class: 'saveskills' },
      el('div', {},
        el('div', { class: 'kicker' }, 'Спасброски'),
        ...ABIL.map(saveRow),
      ),
      el('div', {},
        el('div', { class: 'kicker' }, el('span', {}, 'Навыки'), el('span', { class: 'tiny faint' }, '• владение · ◆ экспертиза')),
        ...SKILLS.map(skillRow),
      ),
    );
  }

  function passivePerception(h) {
    const prof = proficiencyBonus(h.level);
    const v = h.skills?.perception ? (h.skills.perception === 2 ? 2 : 1) : 0;
    return 10 + mod(h.abilities.wis ?? 10) + v * prof;
  }

  function combatSection(h) {
    const hpBar = el('div', { class: 'hp-bar' });
    const paintHp = () => {
      const frac = clamp(h.hp / Math.max(1, h.maxHp), 0, 1);
      hpBar.className = 'hp-bar' + (frac <= 0.25 ? ' low' : frac <= 0.5 ? ' mid' : '');
      hpBar.replaceChildren(el('i', { style: { width: frac * 100 + '%' } }));
    };
    const hpNum = el('div', { class: 'nums' }, el('span', { class: 'cur' }, String(h.hp)), el('span', { class: 'max' }, '/ ' + h.maxHp + ' хитов'));
    const dmg = (n) => {
      h.hp = clamp(h.hp - n, 0, h.maxHp);
      if (h.hp === 0) toastWarn(`${h.name} падает без сознания!`);
      hpNum.replaceChildren(el('span', { class: 'cur' }, String(h.hp)), el('span', { class: 'max' }, '/ ' + h.maxHp + ' хитов'));
      c.saveHeroes(); paintHp(); syncToken(h); bus.emit('hero:changed');
    };
    const heal = (n) => { h.hp = clamp(h.hp + n, 0, h.maxHp); hpNum.replaceChildren(el('span', { class: 'cur' }, String(h.hp)), el('span', { class: 'max' }, '/ ' + h.maxHp + ' хитов')); c.saveHeroes(); paintHp(); syncToken(h); };
    paintHp();

    const num = (label, key, opts = {}) => {
      const i = input(String(h[key] ?? ''), { class: 'input', type: 'number', onchange: (e) => {
        h[key] = clamp(parseInt(e.target.value, 10) || 0, opts.min ?? 0, opts.max ?? 999);
        if (key === 'maxHp') h.hp = clamp(h.hp, 0, h.maxHp);
        c.saveHeroes(); bus.emit('hero:changed');
      } });
      return el('div', { class: 'stat-input' }, el('label', {}, label), i);
    };

    return el('div', { class: 'panel', style: { padding: '14px' } },
      el('div', { class: 'kicker' }, 'Бой'),
      el('div', { class: 'hp-widget', style: { marginBottom: '12px' } },
        hpNum,
        hpBar,
        el('div', { class: 'btns' },
          ...[-1, -5, -10].map(n => el('button', { class: 'btn sm', onclick: () => dmg(-n) }, String(n))),
          el('button', { class: 'btn sm soft', onclick: () => heal(1) }, '+1'),
          el('button', { class: 'btn sm soft', onclick: () => heal(5) }, '+5'),
          el('button', { class: 'btn sm ghost', title: 'Свой урон/лечение', onclick: async () => {
            const v = await promptDialog({ title: 'Урон или лечение', label: 'Положительное — лечение, отрицательное — урон', value: '5' });
            const n = parseInt(v, 10);
            if (Number.isFinite(n)) n >= 0 ? heal(n) : dmg(-n);
          } }, '±'),
        ),
        el('div', { class: 'row tight', style: { marginTop: '4px' } },
          el('span', { class: 'tiny muted' }, 'Временные хп'),
          input(String(h.tempHp || 0), { type: 'number', class: 'input xs', style: { width: '56px' }, onchange: (e) => { h.tempHp = Math.max(0, parseInt(e.target.value, 10) || 0); c.saveHeroes(); } }),
        ),
      ),
      el('div', { class: 'combat-grid' },
        num('КД', 'ac'),
        num('Скорость, фт', 'speed'),
        num('Инициатива', 'initiative', { min: -10 }),
        num('Хиты макс.', 'maxHp', { min: 1 }),
        num('Тёмное зрение', 'darkvision'),
        num('СЛ заклинаний', 'spellDc'),
        num('Атака закл.', 'spellAtk', { min: -10 }),
        num('Кость хитов', 'hitDiceCurrent'),
      ),
      el('div', { class: 'row tight', style: { marginTop: '10px' } },
        el('span', { class: 'tiny muted' }, 'Кость хитов:'),
        input(h.hitDice || '1к8', { class: 'input xs', style: { width: '64px' }, onchange: (e) => { h.hitDice = e.target.value; c.saveHeroes(); } }),
        btn('Потратить', { size: 'xs', onClick: () => {
          if ((h.hitDiceCurrent || 0) <= 0) return toastWarn('Костей хитов не осталось');
          h.hitDiceCurrent--;
          const f = (h.hitDice || '1к8').replace('к', 'd');
          const r = quickRoll(`${f}+${mod(h.abilities.con ?? 10)}`, `Кость хитов ${h.name}`);
          c.saveHeroes(); drawSheet();
        } }),
        btn('Длинный отдых', { size: 'xs', cls: 'soft', onClick: () => longRest(h) }),
      ),
    );
  }

  function syncToken(h) {
    const t = (App.c.maps || []).flatMap(m => m.tokens).find(t2 => t2.refId === h.id);
    if (t) { t.hp = h.hp; t.maxHp = h.maxHp; t.ac = h.ac; t.init = h.initiative; App.c.saveMaps(); bus.emit('map:changed'); }
  }

  function conditionsSection(h) {
    const CONDS = ACTION_CONDITIONS;
    h.conditions = h.conditions || [];
    const host = el('div', { class: 'chips' });
    const draw = () => host.replaceChildren(...CONDS.map(cd => el('button', {
      class: 'chip' + (h.conditions.includes(cd) ? ' on' : ''),
      onclick: () => {
        if (h.conditions.includes(cd)) h.conditions = h.conditions.filter(x => x !== cd);
        else h.conditions.push(cd);
        const sync=applyHeroConditions(c,h.id,h.conditions);if(sync.maps){c.saveMaps();bus.emit('map:changed');}if(sync.initiative){c.saveInitiative();bus.emit('init:changed');}
        c.saveHeroes(); draw(); bus.emit('hero:changed');
      },
    }, cd)));
    draw();
    return el('div', { class: 'panel', style: { padding: '14px' } },
      el('div', { class: 'kicker' }, 'Состояния'),
      host,
      el('div', { class: 'row tight', style: { marginTop: '8px' } },
        btn('Показать игрокам', { icon: 'screen', size: 'xs', onClick: () => header.navigate('table', { mode: 'heroes' }) }),
        btn('На карту', { icon: 'map', size: 'xs', onClick: () => addHeroToMap(h) }),
        btn('В инициативу', { icon: 'clash', size: 'xs', onClick: () => addHeroToInit(h) }),
      ),
    );
  }

  function spellsSection(h) {
    const slots = h.slots || [];
    let used = h.slotsUsed || {};
    h.slotsUsed = h.slotsUsed || {};
    used = h.slotsUsed;
    const rows = [];
    for (let i = 0; i < 9; i++) {
      const max = slots[i] || 0;
      if (!max) continue;
      const spent = used[i] || 0;
      const pips = el('div', { class: 'slot-pips' });
      for (let j = 0; j < max; j++) {
        pips.append(el('div', {
          class: 'slot-pip' + (j < max - spent ? ' on' : ''),
          title: j < max - spent ? 'Доступен' : 'Потрачен',
          onclick: () => {
            used[i] = (j + 1 <= max - spent) ? max - j : max - j - 1;
            h.slotsUsed = used;
            c.saveHeroes(); drawSheet();
          },
        }));
      }
      rows.push(el('div', { class: 'slot-row' },
        el('span', { class: 'k', style: { width: '26px', fontWeight: '700', color: 'var(--gold)' } }, SLOT_LABELS[i]),
        pips,
        el('span', { class: 'tiny muted' }, `${max - spent}/${max}`),
        btn('−', { size: 'xs', cls: 'ghost', onClick: () => { used[i] = clamp((used[i] || 0) + 1, 0, max); h.slotsUsed = used; c.saveHeroes(); drawSheet(); } }),
        btn('+', { size: 'xs', cls: 'ghost', onClick: () => { used[i] = clamp((used[i] || 0) - 1, 0, max); h.slotsUsed = used; c.saveHeroes(); drawSheet(); } }),
      ));
    }

    const slotEditor = el('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(9, 1fr)', gap: '5px' } },
      ...SLOT_LABELS.map((lbl, i) => el('div', { class: 'field' },
        el('label', { style: { fontSize: '8px' } }, lbl),
        input(String(slots[i] || 0), { type: 'number', min: 0, max: 9, class: 'input xs', style: { textAlign: 'center' }, onchange: (e) => {
          h.slots = h.slots || [];
          h.slots[i] = clamp(parseInt(e.target.value, 10) || 0, 0, 9);
          c.saveHeroes(); drawSheet();
        } }),
      )),
    );

    return el('div', { class: 'panel', style: { padding: '14px' } },
      el('div', { class: 'row between' },
        el('div', { class: 'kicker' }, 'Ячейки заклинаний'),
        el('span', { class: 'tiny faint' }, 'Пипсы: клик — потратить/восстановить'),
      ),
      el('div', { class: 'grid cols-2', style: { gap: '18px', alignItems: 'start' } },
        el('div', { class: 'stack-2' }, rows.length ? rows : el('div', { class: 'muted tiny' }, 'Ячейки не заданы.'), el('div', { class: 'divider' }), slotEditor),
        el('div', {},
          el('div', { class: 'row tight', style: { marginBottom: '6px' } },
            btn('Библиотека заклинаний', { icon: 'sparkles', size: 'sm', onClick: () => { header.navigate('library', { cat: 'spells' }); } }),
            btn('Бросок атаки', { icon: 'dice', size: 'sm', onClick: () => quickRoll(`d20${signed(h.spellAtk || 0)}`, `Атака заклинанием · СЛ ${h.spellDc}`) }),
          ),
          el('div', { class: 'tiny muted' }, 'Добавляйте заклинания из библиотеки кнопкой «В лист» или впишите в заметки ниже.'),
        ),
      ),
    );
  }

  function attacksSection(h) {
    const host = el('div', { class: 'monster-actions' });
    const draw = () => {
      const rows = (h.attacks || '').split('\n').filter(Boolean);
      if (!rows.length) {
        host.replaceChildren(el('div', { class: 'muted tiny' }, 'Атаки не заданы. Формат строки: «Меч. +5, 1к8+3 рубящий». Каждая строка — отдельная атака.'));
        return;
      }
      host.replaceChildren(...rows.map((line, i) => {
        const hit = line.match(/([+-]\d+)\s*(?:к попаданию)?/);
        const dmg = line.match(/(\d+[кd]\d+(?:\s*[+-]\s*\d+)?)/);
        const name = line.replace(/\.\s*[+-].*$/, '').replace(/,.*$/, '');
        return el('div', { class: 'action-row' },
          el('b', {}, name + '. '),
          el('span', {}, line),
          el('div', { class: 'row tight' },
            hit ? btn(`Атака ${hit[0]}`, { size: 'xs', cls: 'ghost', onClick: () => quickRoll(`d20${hit[1]}`, 'Атака: ' + name) }) : null,
            dmg ? btn(`Урон ${dmg[1]}`, { size: 'xs', cls: 'ghost', onClick: () => quickRoll(dmg[1].replace(/к/g, 'd').replace(/\s/g, ''), 'Урон: ' + name) }) : null,
          ),
        );
      }));
    };
    draw();
    return el('div', { class: 'panel', style: { padding: '14px' } },
      el('div', { class: 'row between' }, el('div', { class: 'kicker' }, 'Атаки'), iconBtn('edit', 'Изменить', () => drawEditor(), 'ghost')),
      host,
    );
  }

  function drawEditor() {
    const h = c.hero(state.id);
    const ta = textarea(h.attacks || '', { rows: 6, placeholder: 'Длинный меч. +5 к попаданию, 1к8+3 рубящего урона' });
    const m = openModal({
      title: 'Атаки', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Каждая строка — атака', ta), el('div', { class: 'tiny muted' }, 'Бонус к попаданию и кость урона распознаются автоматически.')),
      foot: [el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => { h.attacks = ta.value; c.saveHeroes(); m.close(); drawSheet(); } }, 'Сохранить')],
    });
    ta.onclick = () => ta.contentEditable = 'true';
  }

  function textPanel(h, key, label, placeholder) {
    const ta = textarea(h[key] || '', { rows: 3, placeholder, oninput: (e) => { h[key] = e.target.value; c.saveHeroes(); } });
    ta.classList.add('autosize');
    return el('div', { class: 'panel', style: { padding: '14px' } },
      el('div', { class: 'row between' }, el('div', { class: 'kicker' }, label),
        el('span', { class: 'tiny faint' }, 'сохраняется автоматически')),
      ta,
    );
  }

  // ------------- действия -------------

  function heroMenu(e, h) {
    const x = e.clientX || (e.target.getBoundingClientRect().left + 12);
    const y = e.clientY || (e.target.getBoundingClientRect().bottom + 4);
    contextMenu(x, y, [
      { icon: 'edit', label: 'Открыть лист', onClick: () => { state.id = h.id; drawList(); drawSheet(); } },
      { icon: 'clash', label: 'В инициативу', onClick: () => addHeroToInit(h) },
      { icon: 'map', label: 'На карту', onClick: () => addHeroToMap(h) },
      { icon: 'screen', label: 'Показать на экране игроков', onClick: () => header.navigate('table', { mode: 'heroes', heroId: h.id }) },
      { sep: true },
      { icon: 'copy', label: 'Дублировать', onClick: () => {
        const cp = deepClone(h); cp.id = uid('h_'); cp.name = h.name + ' (копия)';
        c.heroes.push(cp); c.saveHeroes(); drawList(); state.id = cp.id; drawSheet();
      } },
      { icon: 'download', label: 'Экспорт JSON', onClick: () => exportHero(h) },
      { icon: 'upload', label: 'Импорт JSON', onClick: importHeroMenu },
      { sep: true },
      { icon: 'trash', label: 'Удалить', danger: true, onClick: async () => {
        if (await confirmDialog({ title: 'Удалить героя?', text: h.name, danger: true, ok: 'Удалить' })) {
          if (hasMapToken(c, 'player', h.id)) { toast('Сначала уберите все фишки с карт', { type: 'warn' }); return; }
            c.heroes = c.heroes.filter(x => x.id !== h.id);
          c.saveHeroes(); state.id = c.heroes[0]?.id; drawList(); drawSheet();
        }
      } },
    ]);
  }

  async function createHero() {
    const h = newHero('Новый герой');
    const name = await promptDialog({ title: 'Как зовут героя?', value: 'Новый герой' });
    if (!name) return;
    h.name = name;
    h.portrait = portraitDataURL(name);
    c.heroes.push(h); c.saveHeroes();
    state.id = h.id; drawList(); drawSheet();
    toastOk('Герой создан');
  }

  function addHeroToMap(h) {
    const map = c.activeMap;
    if (!map) return;
    if (map.tokens.some(t => t.type === 'player' && t.refId === h.id)) { toastWarn('Этот герой уже на карте'); return; }
    const { newToken: mk } = window.__emberModel;
    const t = mk({ name: h.name, type: 'player', refId: h.id, hp: h.hp, maxHp: h.maxHp, ac: h.ac, init: h.initiative || 0, color: h.color, ...heroFrameSettings(h,c.maps), conditions:[...(h.conditions||[])], image: h.tokenImage || h.portrait || '', visionFt: h.darkvision || 0 });
    const occ = new Set(map.tokens.map(x => `${Math.round(x.x)},${Math.round(x.y)}`));
    let x = 2, y = 2;
    outer: for (let r = 0; r < map.rows; r++) for (let cc = 0; cc < map.cols; cc++) if (!occ.has(`${cc},${r}`)) { x = cc; y = r; break outer; }
    t.x = x; t.y = y;
    map.tokens.push(t); c.saveMaps(); bus.emit('map:changed');
    toastOk(`${h.name} на карте`);
  }

  function addHeroToInit(h) {
    c.initiative.push({
      id: uid('cb_'), name: h.name, init: 0, bonus: h.initiative || 0,
      hp: h.hp, maxHp: h.maxHp, ac: h.ac, isPc: true, heroId: h.id,
      color: h.color, conditions: h.conditions || [], notes: h.klass || '',
    });
    c.saveInitiative(); bus.emit('init:changed');
    toastOk(`${h.name} в инициативе`);
  }

  function rollAllInitiative() {
    for (const h of c.heroes.filter(h => h.inParty !== false)) {
      const r = rollInitiative(h.initiative || 0);
      h.lastInit = r.total;
    }
    c.saveHeroes();
    toast('Броски инициативы: ' + c.heroes.filter(h => h.inParty !== false).map(h => `${h.name} ${h.lastInit}`).join(' · '));
  }

  function longRest(h) {
    h.hp = h.maxHp;
    h.tempHp = 0;
    h.hitDiceCurrent = h.level;
    h.slotsUsed = {};
    h.conditions = [];
    const resetConditions=applyHeroConditions(c,h.id,[]);if(resetConditions.maps){c.saveMaps();bus.emit('map:changed');}if(resetConditions.initiative){c.saveInitiative();bus.emit('init:changed');}
    c.saveHeroes(); syncToken(h); drawSheet(); drawList();
    toastOk(`${h.name}: длинный отдых — все хиты и ячейки восстановлены`);
  }

  function openRestMenu(h) {
    const target = h || c.hero(h && h.id ? h.id : state.id) || c.heroes[0];
    const m = openModal({
      title: 'Отдых', size: 'sm',
      body: el('div', { class: 'stack-2' },
        el('div', { class: 'muted' }, 'Короткий отдых тратит кости хитов, длинный — восстанавливает всё.'),
        el('div', { class: 'grid cols-2' },
          el('button', { class: 'mode-card', onclick: () => { shortRest(); m.close(); } },
            el('div', { class: 't' }, 'Короткий отдых'),
            el('div', { class: 'd' }, 'Потратить кость хитов')),
          el('button', { class: 'mode-card', onclick: () => { if (target) longRest(target); m.close(); } },
            el('div', { class: 't' }, 'Длинный отдых'),
            el('div', { class: 'd' }, 'Полное восстановление')),
        ),
        target ? el('div', { class: 'tiny muted' }, 'Цель длинного отдыха: ' + target.name) : null,
      ),
    });
    function shortRest() {
      const t = target;
      if (!t) return;
      if ((t.hitDiceCurrent || 0) <= 0) return toastWarn('Костей хитов не осталось');
      t.hitDiceCurrent--;
      const f = (t.hitDice || '1к8').replace('к', 'd');
      const r = quickRoll(`${f}+${mod(t.abilities.con ?? 10)}`, `Короткий отдых ${t.name}`);
      if (r?.total > 0) { t.hp = clamp(t.hp + r.total, 0, t.maxHp); c.saveHeroes(); syncToken(t); drawSheet(); drawList(); }
    }
  }

  function exportHero(h) {
    const data = JSON.stringify({ app: 'emberkeeper', kind: 'hero', version: 1, hero: h }, null, 2);
    const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: `${h.name.replace(/\s+/g, '-').toLowerCase()}.emberhero.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toastOk('Файл героя выгружен');
  }

  function exportParty() {
    const data = JSON.stringify({ app: 'emberkeeper', kind: 'party', version: 1, heroes: c.heroes }, null, 2);
    const a = el('a', { href: URL.createObjectURL(new Blob([data], { type: 'application/json' })), download: 'party.emberheroes.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importHeroMenu() {
    const m = openModal({
      title: 'Импорт героя', size: 'sm',
      body: el('div', { class: 'stack-2' },
        el('div', { class: 'modes' },
          el('button', { class: 'mode-card', onclick: () => { m.close(); importFromFile(); } },
            el('div', { class: 't' }, 'Из файла'),
            el('div', { class: 'd' }, 'JSON EmberKeeper, D&D Beyond или обычный JSON')),
          el('button', { class: 'mode-card', onclick: () => { m.close(); importLSS(); } },
            el('div', { class: 't' }, 'Long Story Short'),
            el('div', { class: 'd' }, 'Экспорт приложения Long Story Short')),
        ),
        el('div', { class: 'tiny muted' }, 'Формат распознаётся автоматически: имена полей на русском и английском.'),
      ),
    });
  }

  async function importFromFile() {
    const f = await chooseFile('.json,application/json');
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const heroes = data.heroes || (data.hero ? [data.hero] : [data]);
      let n = 0;
      for (const raw of heroes) {
        const h = mapImport(raw);
        c.heroes.push(h); n++;
      }
      c.saveHeroes();
      state.id = c.heroes[c.heroes.length - 1].id;
      drawList(); drawSheet();
      toastOk(`Импортировано героев: ${n}`);
    } catch (e) { toastErr('Не удалось прочитать JSON: ' + e.message); }
  }

  async function importLSS() {
    const f = await chooseFile('.json,application/json');
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const h = mapLSS(data);
      c.heroes.push(h);
      c.saveHeroes();
      state.id = h.id;
      drawList(); drawSheet();
      toastOk(`Импортирован «${h.name}»`);
    } catch (e) { toastErr('Это не похоже на экспорт Long Story Short: ' + e.message); }
  }

  // ------------- распознавание форматов -------------

  function pickNum(obj, keys, def) {
    for (const k of keys) {
      const v = obj?.[k];
      if (v != null && v !== '' && Number.isFinite(parseInt(v, 10))) return parseInt(v, 10);
    }
    return def;
  }
  function pickStr(obj, keys, def = '') {
    for (const k of keys) if (typeof obj?.[k] === 'string' && obj[k].trim()) return obj[k].trim();
    return def;
  }

  function mapImport(raw) {
    const src = raw?.data || raw?.character || raw?.hero || raw;
    const h = newHero(pickStr(src, ['name', 'characterName', 'charName', 'имя', 'Имя'], 'Импортированный герой'));
    h.inParty = src.inParty !== false;
    h.player = pickStr(src, ['player', 'playerName', 'owner', 'игрок']);
    h.race = pickStr(src, ['race', 'species', 'вид', 'раса']);
    h.klass = pickStr(src, ['class', 'klass', 'classes', 'класс']);
    h.subclass = pickStr(src, ['subclass', 'archetype', 'подкласс']);
    h.background = pickStr(src, ['background', 'предыстория']);
    h.alignment = pickStr(src, ['alignment', 'мировоззрение']);
    h.level = pickNum(src, ['level', 'lvl', 'уровень'], 1);
    h.xp = pickNum(src, ['xp', 'experience', 'опыт'], 0);
    h.ac = pickNum(src, ['ac', 'armorClass', 'armor_class', 'кд'], 10);
    h.hp = pickNum(src, ['hp', 'hitPoints', 'currentHp', 'current_hp', 'хиты'], 10);
    h.maxHp = pickNum(src, ['maxHp', 'maxHP', 'max_hp', 'hitPointsMax', 'хиты_max'], h.hp);
    if (!h.hp || h.hp > h.maxHp) h.hp = h.maxHp;
    h.speed = pickNum(src, ['speed', 'скорость'], 30);
    h.initiative = pickNum(src, ['initiative', 'init', 'инициатива'], mod(h.abilities.dex));
    h.spellDc = pickNum(src, ['spellDc', 'spellSaveDc', 'spell_save_dc', 'сл'], 13);
    h.spellAtk = pickNum(src, ['spellAtk', 'spellAttackBonus', 'spell_atk'], mod(h.abilities.dex) + 2);

    const ab = src.abilities || src.stats || src.attributes || {};
    for (const [key, variants] of Object.entries({
      str: ['str', 'strength', 'сила'], dex: ['dex', 'dexterity', 'ловкость'],
      con: ['con', 'constitution', 'телосложение'], int: ['int', 'intelligence', 'интеллект'],
      wis: ['wis', 'wisdom', 'мудрость'], cha: ['cha', 'charisma', 'харизма'],
    })) {
      const v = pickNum(ab, variants, null) ?? pickNum(src, variants, null);
      if (v != null) h.abilities[key] = v;
    }

    const prof = Array.isArray(src.saves) ? src.saves : Array.isArray(src.savingThrows) ? src.savingThrows : [];
    h.saves = prof.map(s => String(s).toLowerCase().slice(0, 3)).filter(s => ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(s));

    const skills = src.skills || {};
    if (Array.isArray(skills)) {
      for (const item of skills) {
        const nm = String(item.name || item).toLowerCase();
        const key = SKILLS.find(s => s.label.toLowerCase().startsWith(nm.slice(0, 5)) || s.k === nm);
        if (key) h.skills[key.k] = item.expertise ? 2 : 1;
      }
    } else {
      for (const [k, v] of Object.entries(skills)) {
        const key = SKILLS.find(s => s.k === k.toLowerCase() || s.label.toLowerCase().startsWith(String(k).toLowerCase().slice(0, 5)));
        if (key) h.skills[key.k] = v === 2 || v === 'expertise' ? 2 : v ? 1 : 0;
        if (h.skills[key?.k] === 0) delete h.skills[key.k];
      }
    }

    const slots = src.slots || src.spellSlots || {};
    if (Array.isArray(slots)) h.slots = slots.slice(0, 9).map(n => parseInt(n, 10) || 0);
    else for (let i = 1; i <= 9; i++) h.slots[i - 1] = parseInt(slots[i] ?? slots['level' + i] ?? 0, 10) || 0;

    h.attacks = pickStr(src, ['attacks', 'атаки']);
    h.equipment = typeof src.equipment === 'string' ? src.equipment : (Array.isArray(src.inventory) ? src.inventory.map(i => i.name || i).join('\n') : pickStr(src, ['inventory', 'снаряжение']));
    h.spells = typeof src.spells === 'string' ? src.spells : (Array.isArray(src.spells) ? src.spells.map(s => s.name || s).join('\n') : '');
    h.features = typeof src.features === 'string' ? src.features : (Array.isArray(src.features) ? src.features.map(f => f.name || f).join('\n') : '');
    h.notes = pickStr(src, ['notes', 'bio', 'backstory', 'заметки']);
    h.portrait = pickStr(src, ['portrait', 'image', 'avatar']);
    if (!h.portrait) h.portrait = portraitDataURL(h.name);
    if (!h.klass && Array.isArray(src.classes)) {
      h.klass = src.classes.map(c2 => typeof c2 === 'string' ? c2 : (c2.name || c2.class || '')).filter(Boolean).join(' / ');
      const lv = src.classes.reduce((a, c2) => a + (parseInt(c2.level, 10) || 0), 0);
      if (lv) h.level = lv;
    }
    return h;
  }

  function mapLSS(raw) {
    // Long Story Short: гибко ищем поля в разных вариантах структуры
    const d = raw?.character || raw?.data || raw;
    const h = mapImport(d);
    h.name = pickStr(d, ['name', 'character_name'], h.name);
    const info = d.info || d.bio || {};
    h.race = pickStr(info, ['race', 'species'], h.race);
    h.klass = pickStr(d, ['class', 'className'], h.klass) || (Array.isArray(d.classes) ? d.classes.map(c2 => c2.name || c2.class || '').join(' / ') : h.klass);
    if (d.level) h.level = parseInt(d.level, 10) || h.level;
    h.player = pickStr(d, ['player_name', 'player'], h.player);
    h.xp = pickNum(d, ['xp', 'experience'], h.xp);
    const hp = d.hp || d.hitPoints || {};
    h.maxHp = parseInt(hp.max ?? hp.maximum ?? hp.total ?? h.maxHp, 10) || h.maxHp;
    h.hp = parseInt(hp.current ?? h.hp ?? h.hpCurrent ?? h.maxHp, 10) || h.maxHp;
    h.ac = parseInt(d.ac ?? d.armorClass ?? h.ac, 10) || h.ac;
    const stats = d.stats || d.abilities || {};
    for (const [key, variants] of Object.entries({ str: ['str', 'strength'], dex: ['dex', 'dexterity'], con: ['con', 'constitution'], int: ['int', 'intelligence'], wis: ['wis', 'wisdom'], cha: ['cha', 'charisma'] })) {
      const v = pickNum(stats, variants, null);
      if (v != null) h.abilities[key] = v;
    }
    if (Array.isArray(d.skills)) {
      for (const s of d.skills) {
        const nm = String(s.name || s).toLowerCase();
        const key = SKILLS.find(k => k.label.toLowerCase().startsWith(nm.slice(0, 5)) || k.k === nm);
        if (key) h.skills[key.k] = s.expertise ? 2 : 1;
      }
    }
    if (Array.isArray(d.inventory)) h.equipment = d.inventory.map(i => (i.name || i) + (i.quantity > 1 ? ` x${i.quantity}` : '')).join('\n');
    if (Array.isArray(d.attacks)) h.attacks = d.attacks.map(a => `${a.name || 'Атака'}. ${a.toHit ? '+ ' + a.toHit + ' к попаданию, ' : ''}${a.damage || ''}`).join('\n');
    if (!h.portrait) h.portrait = portraitDataURL(h.name);
    h.source = h.source || { cat: 'import', edition: 'lss', name: 'Long Story Short' };
    return h;
  }

  drawList();
  drawSheet();

  const off = bus.on('hero:changed', changed => {
    if (changed?.id !== state.id) return;
    const controls=sheetHost.querySelector('.hero-frame-control');if(!controls)return;
    const frame=heroFrameSettings(changed,c.maps);
    const color=controls.querySelector('[aria-label="Цвет рамки фишки"]'), material=controls.querySelector('[aria-label="Материал рамки фишки"]');
    if(color)color.value=frame.frameColor;if(material)material.value=frame.frameStyle;
  });
  return { destroy() { off(); } };
}
