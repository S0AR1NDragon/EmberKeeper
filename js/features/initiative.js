// ============================================================
// EmberKeeper · инициатива: трекер раундов, состояния, урон,
// синхронизация с картой и листами героев
// ============================================================

import { el, icon, clamp, uid, debounce } from '../core/util.js';

import { btn, iconBtn, toast, toastOk, toastWarn, openModal, confirmDialog, promptDialog, field, input, emptyState, contextMenu, chips } from '../core/ui.js';
import { App, bus } from '../core/store.js';
import { ACTION_CONDITIONS } from '../core/map-actions.js';
import { applyHeroConditions, applyTokenConditions } from '../core/token-conditions.js';
import { quickRoll } from './dice.js';
import { applyCompositeDelta, mapGroups, syncCompositeInitiative } from '../core/token-groups.js';

const CONDITIONS = ACTION_CONDITIONS;

export function renderInitiative(view, header) {
  const c = App.c;
  const listHost = el('div', { class: 'init-list' });
  const stage = el('div', { class: 'init-stage' });
  const side = el('div', { class: 'stack-2' });

  const page = el('div', { class: 'page' },
    el('div', { class: 'init-layout' },
      el('div', {}, stage, listHost),
      side,
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Инициатива'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'бой')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      btn('Экран игроков', { icon: 'screen', size: 'sm', onClick: () => header.navigate('table', { mode: 'init' }) }),
      btn('Добавить', { icon: 'plus', size: 'sm', onClick: () => addEntry() }),
      btn('Бросить всё', { icon: 'dice', size: 'sm', cls: 'primary', onClick: rollAll }),
    ),
  );

  const init = () => c.initiative;

  function sorted() {
    const list = [...init()];
    // если ничего не начато — по значению
    if (!c.meta.initStarted) return list.sort((a, b) => (b.init - a.init) || (a.name.localeCompare(b.name, 'ru')));
    return list;
  }

  function currentIndex() {
    return init().findIndex(x => x.id === c.meta.activeCombatantId);
  }

  function current() {
    return init().find(x => x.id === c.meta.activeCombatantId) || null;
  }

  function drawStage() {
    const cur = current();
    const round = c.meta.round || 1;
    stage.replaceChildren(
      el('div', { class: 'init-round' },
        el('div', {},
          el('div', { class: 'k' }, 'Раунд'),
          el('div', { class: 'num' }, String(round)),
        ),
        el('div', { class: 'grow' },
          el('div', { class: 'k' }, cur ? 'Ход' : 'Бой не начат'),
          el('div', { class: 'who' }, cur ? cur.name : (c.meta.initStarted ? 'Бой завершён' : 'Кликните «Начать бой»')),
          cur ? el('div', { class: 'tiny muted' }, [cur.notes, cur.maxHp ? `ХП ${cur.hp}/${cur.maxHp}` : '', cur.ac ? `КД ${cur.ac}` : ''].filter(Boolean).join(' · ')) : null,
        ),
        el('div', { class: 'turn-controls' },
          btn('◀ Назад', { size: 'sm', onClick: prevTurn }, ),
          c.meta.initStarted
            ? btn(cur ? 'Следующий ▶' : 'Начать заново', { size: 'sm', cls: 'primary', onClick: nextTurn })
            : btn('Начать бой', { size: 'sm', cls: 'primary', onClick: startBattle }),
          iconBtn('more', 'Меню', (e) => battleMenu(e)),
        ),
      ),
      el('div', { class: 'row between', style: { marginTop: '10px' } },
        el('div', { class: 'tiny muted' }, `Участников: ${init().length} · повержено: ${init().filter(x => x.hp <= 0).length}`),
        el('div', { class: 'row tight' },
          btn('↺ Сброс', { size: 'xs', cls: 'ghost', onClick: resetBattle }),
          btn('＋ из карты', { size: 'xs', cls: 'ghost', onClick: addFromMap }),
          btn('＋ из партии', { size: 'xs', cls: 'ghost', onClick: addFromParty }),
        ),
      ),
    );
  }

  function drawList() {
    const list = sorted();
    if (!list.length) {
      listHost.replaceChildren(emptyState({
        icon: 'clash', title: 'Трекер пуст',
        text: 'Добавьте героев партии, монстров из бестиария или токены с карты.',
        actions: [
          btn('Из партии', { cls: 'primary', onClick: addFromParty }),
          btn('С карты', { onClick: addFromMap }),
        ],
      }));
      return;
    }
    const cur = current();
    listHost.replaceChildren(...list.map((cb, idx) => {
      const isCur = cur?.id === cb.id;
      const next = c.meta.initStarted && list[(idx + 1) % list.length]?.id === cur?.id;
      const hpBar = el('div', { class: 'hp-bar', style: { width: '76px' } },
        el('i', { style: { width: clamp((cb.hp / Math.max(1, cb.maxHp)) * 100, 0, 100) + '%' } }));
      return el('div', {
        class: 'init-row' + (isCur ? ' current' : '') + (cb.hp <= 0 ? ' dead' : '') + (next ? ' next-turn' : ''),
        id: 'init-' + cb.id,
      },
        el('div', { class: 'initval', title: 'Инициатива', onclick: () => editInit(cb) }, String(cb.init)),
        el('div', { style: { minWidth: 0 } },
          el('div', { class: 'nm' }, cb.name),
          el('div', { class: 'meta' },
            [cb.ac ? `КД ${cb.ac}` : '', cb.hp > 0 ? '' : 'повержен', cb.isPc ? 'игрок' : ''].filter(Boolean).join(' · ') || '—',
          ),
        ),
        cb.groupId && cb.groupKind!=='composite' ? el('span',{class:'tiny muted'},'Общий ход') : el('div', { class: 'hp-inline', title: 'Хиты' },
          el('input', { class: 'input xs', type: 'number', value: String(cb.hp), onchange: (e) => setHp(cb, parseInt(e.target.value, 10)) }),
          el('span', { class: 'tiny faint' }, '/'), el('span', { class: 'tiny muted' }, String(cb.maxHp)),
          hpBar,
        ),
        el('div', { class: 'init-order-tools' },
          cb.conditions?.length ? el('div', { class: 'conds' }, ...cb.conditions.map(cd => el('span', { class: 'condition-chip' }, cd))) : null,
          el('button', { class: 'btn sm icon ghost', title: 'Условия', onclick: (e) => conditionsMenu(e, cb) }, icon('flame')),
          el('button', { class: 'btn sm icon ghost', title: 'Меню', onclick: (e) => rowMenu(e, cb) }, icon('more')),
        ),
      );
    }));
  }

  function setHp(cb, n) {
    if(cb.groupId&&cb.groupKind!=='composite'){toast('У обычной группы нет общего запаса хитов.');return;}
    cb.hp = clamp(Number.isFinite(n) ? n : 0, 0, cb.maxHp);
    if(cb.groupId&&cb.groupKind==='composite'){const map=c.map(cb.groupMapId),group=mapGroups(map).find(g=>g.id===cb.groupId);if(group){if(group.version===2){const main=map.tokens.find(t=>t.id===group.mainTokenId);if(main){const old=main.hp;main.hp=cb.hp;applyCompositeDelta(map,main,old);cb.groupKind=group.kind;syncCompositeInitiative(c,map,group,uid);}}else group.hp=cb.hp;c.saveMaps();bus.emit('map:changed');}}
    if (cb.hp === 0 && cb.isPc === false) toast(`${cb.name} повержен`);
    c.saveInitiative();
    syncFromInitiative(cb);
    drawList(); drawStage();
  }

  function syncFromInitiative(cb) {
    // герой
    if (cb.heroId) {
      const h = c.hero(cb.heroId);
      if (h) { h.hp = cb.hp; h.maxHp = cb.maxHp; c.saveHeroes(); }
    }
    // токен
    const tok = (c.maps || []).flatMap(m => m.tokens).find(t => (cb.heroId && t.refId === cb.heroId) || (cb.tokenId && t.id === cb.tokenId));
    if (tok) { const previousHp=tok.hp;tok.hp = cb.hp; tok.maxHp = cb.maxHp;const map=(c.maps||[]).find(m=>m.tokens?.includes(tok)),group=map&&applyCompositeDelta(map,tok,previousHp);if(group)syncCompositeInitiative(c,map,group,uid); if (tok.type !== 'player' && tok.role !== 'object' && group?.version!==2) tok.dead = tok.hp === 0; c.saveMaps(); }
    bus.emit('init:changed');
    bus.emit('map:changed');
  }

  function startBattle() {
    const list = sorted();
    if (!list.length) return toastWarn('Нет участников');
    // пересортировать с бонусами
    list.sort((a, b) => b.init - a.init);
    c.initiative = list;
    c.meta.initStarted = true;
    c.meta.round = 1;
    c.meta.activeIndex = 0;
    c.meta.activeCombatantId = list[0].id;
    c.saveInitiative(); c.saveMeta();
    drawAll();
    toastOk('Бой начат');
  }

  function nextTurn() {
    const list = sorted();
    if (!list.length) return;
    if (!c.meta.initStarted) return startBattle();
    let i = list.findIndex(x => x.id === c.meta.activeCombatantId);
    i++;
    if (i >= list.length) {
      i = 0;
      c.meta.round = (c.meta.round || 1) + 1;
      toast(`Раунд ${c.meta.round}`, { type: 'info' });
    }
    c.meta.activeCombatantId = list[i].id;
    c.saveMeta();
    drawAll();
    document.getElementById('init-' + list[i].id)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }

  function prevTurn() {
    const list = sorted();
    if (!list.length) return;
    let i = list.findIndex(x => x.id === c.meta.activeCombatantId);
    if (i < 0) return startBattle();
    i--;
    if (i < 0) {
      i = list.length - 1;
      c.meta.round = Math.max(1, (c.meta.round || 1) - 1);
    }
    c.meta.activeCombatantId = list[i].id;
    c.saveMeta();
    drawAll();
  }

  function resetBattle() {
    c.meta.initStarted = false;
    c.meta.round = 1;
    c.meta.activeCombatantId = null;
    c.saveMeta();
    drawAll();
  }

  function rollAll() {
    for (const cb of init()) {
      cb.init = (1 + Math.floor(Math.random() * 20)) + (cb.bonus || 0);
    }
    c.initiative.sort((a, b) => b.init - a.init);
    c.saveInitiative();
    drawAll();
    toast('Броски инициативы сделаны');
  }

  function addFromParty() {
    let n = 0;
    for (const h of c.heroes.filter(h => h.inParty !== false)) {
      if(init().some(cb=>{const m=c.map(cb.groupMapId),g=mapGroups(m).find(g=>g.id===cb.groupId);return g&&(m.tokens||[]).some(t=>t.type==='player'&&t.refId===h.id&&g.tokenIds?.includes(t.id));}))continue;
      if (init().some(cb => cb.heroId === h.id)) continue;
      c.initiative.push({
        id: uid('cb_'), name: h.name, init: h.lastInit ?? 0, bonus: h.initiative || 0,
        hp: h.hp, maxHp: h.maxHp, ac: h.ac, isPc: true, heroId: h.id,
        color: h.color, conditions: [...(h.conditions || [])], notes: h.klass || '',
      });
      n++;
    }
    c.saveInitiative(); drawAll();
    toast(n ? `Добавлено: ${n}` : 'Все герои уже в трекере');
  }

  function addFromMap() {
    const map = c.activeMap;
    if (!map) return;
    let n = 0;
    for (const t of map.tokens) {
      if (t.hidden) continue;
      if(init().some(cb=>cb.groupId&&cb.groupMapId===map.id&&mapGroups(map).some(g=>g.id===cb.groupId&&g.tokenIds?.includes(t.id))))continue;
      if (init().some(cb => cb.tokenId === t.id || (t.refId && cb.heroId === t.refId))) continue;
      c.initiative.push({
        id: uid('cb_'), name: t.name, init: 0, bonus: t.init || 0,
        hp: t.hp, maxHp: t.maxHp, ac: t.ac, isPc: t.type === 'player',
        heroId: t.refId || null, tokenId: t.id, color: t.color, conditions: [], notes: '',
      });
      n++;
    }
    c.saveInitiative(); drawAll();
    toast(n ? `Добавлено с карты: ${n}` : 'На карте нет новых токенов');
  }

  async function addEntry() {
    const nameI = input('', { placeholder: 'Имя' });
    const initI = input('0', { type: 'number' });
    const hpI = input('10', { type: 'number' });
    const acI = input('10', { type: 'number' });
    const isPcI = el('input', { type: 'checkbox' });
    const m = openModal({
      title: 'Новый участник', size: 'sm',
      body: el('div', { class: 'stack-2' },
        field('Имя', nameI),
        el('div', { class: 'grid cols-3' }, field('Инициатива', initI), field('Хиты', hpI), field('КД', acI)),
        el('label', { class: 'check' }, isPcI, 'Это игрок'),
      ),
      foot: [
        el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => {
          c.initiative.push({
            id: uid('cb_'), name: nameI.value.trim() || 'Безымянный', init: parseInt(initI.value, 10) || 0,
            bonus: 0, hp: clamp(parseInt(hpI.value, 10) || 1, 0, 9999), maxHp: clamp(parseInt(hpI.value, 10) || 1, 1, 9999),
            ac: parseInt(acI.value, 10) || 10, isPc: isPcI.checked, color: '#8d7a66', conditions: [], notes: '',
          });
          c.saveInitiative(); m.close(); drawAll();
        } }, 'Добавить'),
      ],
    });
    nameI.focus();
  }

  async function editInit(cb) {
    const v = await promptDialog({ title: `Инициатива: ${cb.name}`, value: String(cb.init) });
    const n = parseInt(v, 10);
    if (Number.isFinite(n)) { cb.init = n; c.saveInitiative(); drawList(); }
  }

  function conditionsMenu(e, cb) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, CONDITIONS.map(cd => ({
      label: (cb.conditions || []).includes(cd) ? '✓ ' + cd : cd,
      onClick: () => {
        cb.conditions = cb.conditions || [];
        if (cb.conditions.includes(cd)) cb.conditions = cb.conditions.filter(x => x !== cd);
        else cb.conditions.push(cd);
        const token=(c.maps||[]).flatMap(m=>m.tokens||[]).find(t=>t.id===cb.tokenId);
        const result=token ? applyTokenConditions(c,token,cb.conditions) : cb.heroId ? applyHeroConditions(c,cb.heroId,cb.conditions) : null;
        if(result?.maps){c.saveMaps();bus.emit('map:changed');}if(result?.heroes){c.saveHeroes();bus.emit('hero:changed');}
        c.saveInitiative(); bus.emit('init:changed'); drawList();
      },
    })));
  }

  function rowMenu(e, cb) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, [
      { icon: 'dice', label: 'Бросить инициативу', onClick: () => { cb.init = (1 + Math.floor(Math.random() * 20)) + (cb.bonus || 0); c.saveInitiative(); drawList(); } },
      { icon: 'heart', label: 'Урон / лечение…', onClick: async () => {
        const v = await promptDialog({ title: `Хиты: ${cb.name}`, label: 'Отрицательное — урон, положительное — лечение', value: '-5' });
        const n = parseInt(v, 10);
        if (Number.isFinite(n)) setHp(cb, cb.hp + n);
      } },
      { icon: 'skull', label: cb.hp <= 0 ? 'Оживить (1 хп)' : 'Повержен', onClick: () => setHp(cb, cb.hp <= 0 ? 1 : 0) },
      { icon: 'eye', label: 'Показать игрокам', onClick: () => { bus.emit('stage:flash', { name: cb.name, hp: cb.hp, maxHp: cb.maxHp }); toastOk('Отправлено на экран игроков'); } },
      { sep: true },
      { icon: 'edit', label: 'Изменить', onClick: () => editEntry(cb) },
      { icon: 'trash', label: 'Убрать из боя', danger: true, onClick: () => {
        c.initiative = c.initiative.filter(x => x.id !== cb.id);
        if (c.meta.activeCombatantId === cb.id) c.meta.activeCombatantId = c.initiative[0]?.id || null;
        c.saveInitiative(); c.saveMeta(); drawAll();
      } },
    ]);
  }

  function editEntry(cb) {
    const nameI = input(cb.name);
    const maxI = input(String(cb.maxHp), { type: 'number' });
    const bonusI = input(String(cb.bonus || 0), { type: 'number' });
    const acI = input(String(cb.ac), { type: 'number' });
    const notesI = input(cb.notes || '');
    const m = openModal({
      title: 'Участник', size: 'sm',
      body: el('div', { class: 'stack-2' }, field('Имя', nameI),
        el('div', { class: 'grid cols-3' }, field('Макс. хиты', maxI), field('Бонус иниц.', bonusI), field('КД', acI)),
        field('Заметка', notesI)),
      foot: [el('button', { class: 'btn', onclick: () => m.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => {
          cb.name = nameI.value; cb.maxHp = Math.max(1, parseInt(maxI.value, 10) || 1);
          cb.hp = clamp(cb.hp, 0, cb.maxHp);
          cb.bonus = parseInt(bonusI.value, 10) || 0; cb.ac = parseInt(acI.value, 10) || 10;
          cb.notes = notesI.value;
          c.saveInitiative(); m.close(); drawAll(); syncFromInitiative(cb);
        } }, 'Сохранить')],
    });
  }

  function battleMenu(e) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, [
      { icon: 'dice', label: 'Перебросить всю инициативу', onClick: rollAll },
      { icon: 'plus', label: 'Добавить участника', onClick: () => addEntry() },
      { icon: 'map', label: 'Добавить всех с карты', onClick: addFromMap },
      { icon: 'user', label: 'Добавить партию', onClick: addFromParty },
      { sep: true },
      { icon: 'copy', label: 'Скопировать порядок', onClick: () => {
        const txt = sorted().map((cb, i) => `${i + 1}. ${cb.name} — ${cb.init} (${cb.hp}/${cb.maxHp})`).join('\n');
        navigator.clipboard?.writeText(txt);
        toastOk('Порядок скопирован');
      } },
      { icon: 'trash', label: 'Очистить трекер', danger: true, onClick: async () => {
        if (await confirmDialog({ title: 'Очистить инициативу?', danger: true, ok: 'Очистить' })) {
          c.initiative = []; c.meta.initStarted = false; c.meta.round = 1; c.meta.activeCombatantId = null;
          c.saveInitiative(); c.saveMeta(); drawAll();
        }
      } },
    ]);
  }

  function drawSide() {
    const cur = current();
    side.replaceChildren(
      el('div', { class: 'panel', style: { padding: '14px' } },
        el('div', { class: 'kicker' }, 'Состояния текущего'),
        cur ? (cur.conditions?.length
          ? el('div', { class: 'chips' }, ...cur.conditions.map(cd => el('span', { class: 'condition-chip' }, cd)))
          : el('div', { class: 'tiny muted' }, 'Нет состояний.'))
          : el('div', { class: 'tiny muted' }, 'Бой не начат.'),
        cur ? el('div', { class: 'row tight', style: { marginTop: '8px' } },
          btn('＋ Состояние', { size: 'xs', onClick: (e) => conditionsMenu(e, cur) })) : null,
      ),
      el('div', { class: 'panel', style: { padding: '14px' } },
        el('div', { class: 'kicker' }, 'Быстрые броски'),
        el('div', { class: 'dice-quick' },
          ...[['Атака', 'd20'], ['Урон 1к8', '1d8'], ['Спасброс', 'd20'], ['Сложность', 'd20']].map(([l, f]) =>
            el('button', { class: 'btn sm', onclick: () => quickRoll(f, l) }, l)),
        ),
        el('div', { class: 'row tight', style: { marginTop: '8px' } },
          btn('d20 с преимуществом', { size: 'xs', onClick: () => quickRoll('d20adv', 'Преимущество') }),
          btn('с помехой', { size: 'xs', onClick: () => quickRoll('d20dis', 'Помеха') }),
        ),
      ),
      el('div', { class: 'panel', style: { padding: '14px' } },
        el('div', { class: 'kicker' }, 'Экран игроков'),
        el('div', { class: 'tiny muted', style: { marginBottom: '8px' } }, 'Порядок хода, хиты и состояния — на большом экране в реальном времени.'),
        el('div', { class: 'grid', style: { gap: '6px' } },
          btn('Инициатива', { icon: 'clash', size: 'sm', onClick: () => header.navigate('table', { mode: 'init' }) }),
          btn('Карта', { icon: 'map', size: 'sm', onClick: () => header.navigate('table', { mode: 'map' }) }),
          btn('Партия', { icon: 'user', size: 'sm', onClick: () => header.navigate('table', { mode: 'heroes' }) }),
        ),
      ),
    );
  }

  function drawAll() { drawStage(); drawList(); drawSide(); }

  drawAll();
  const off = bus.on('init:changed', debounce(() => { drawStage(); drawList(); }, 80));
  return { destroy() { off(); } };
}
