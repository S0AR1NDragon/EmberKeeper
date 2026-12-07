// ============================================================
// EmberKeeper · журнал сессий, опыт, раздатка, часы кампании
// ============================================================

import { el, icon, clamp, uid, fmtDate, todayISO } from '../core/util.js';
import { assistantEnabled } from '../core/assistant-state.js';
import { openAssistantChat } from './assistant.js';
import { btn, iconBtn, toastOk, openModal, confirmDialog, promptDialog, field, input, textarea, badge, emptyState, contextMenu } from '../core/ui.js';
import { App, bus } from '../core/store.js';
import { publishClockUpdate } from './table.js';

const XP_TABLE = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

export function renderSessions(view, header) {
  const c = App.c;
  const m = c.meta;
  const logHost = el('div', { class: 'timeline' });
  const side = el('div', { class: 'stack-2' });

  const page = el('div', { class: 'page' },
    el('div', { class: 'grid', style: { gridTemplateColumns: 'minmax(0,1fr) 320px', gap: '18px', alignItems: 'start' } },
      el('div', {},
        el('div', { class: 'row between', style: { marginBottom: '12px' } },
          el('div', { class: 'kicker' }, 'Журнал кампании'),
          btn('＋ Сессия', { icon: 'plus', size: 'sm', cls: 'primary', onClick: () => addSession() }),
        ),
        logHost,
      ),
      side,
    ),
  );
  view.replaceChildren(page);

  header.replaceChildren(
    el('div', { class: 'crumb' }, el('span', { class: 'k' }, 'Сессии'), icon('chevron-right', 'i', { width: '12px', height: '12px' }), el('span', { class: 'v' }, 'журнал и опыт')),
    el('div', { class: 'spacer' }),
    el('div', { class: 'tools' },
      ...(assistantEnabled() ? [btn('Чат ИИ', {icon:'sparkles',size:'sm',onClick:()=>openAssistantChat({initialQuestion:'Помоги подготовить запись сессии. Спроси меня о событиях, если данных недостаточно.',onCreated:()=>{drawLog();drawSide();}})})] : []),
      btn('Дать опыт', { icon: 'star', size: 'sm', onClick: giveXp }),
      btn('＋ Сессия', { icon: 'plus', size: 'sm', cls: 'primary', onClick: () => addSession() }),
    ),
  );

  function levelForXp(xp) {
    let lvl = 1;
    for (let i = 0; i < XP_TABLE.length; i++) if (xp >= XP_TABLE[i]) lvl = i + 1;
    return lvl;
  }

  function drawLog() {
    const list = [...(m.sessionLog || [])].sort((a, b) => (a.no || 0) - (b.no || 0)).reverse();
    if (!list.length) {
      logHost.replaceChildren(emptyState({ icon: 'scroll', title: 'Журнал пуст', text: 'Записывайте итоги каждой игры: что случилось, какой опыт и награды.', actions: [btn('＋ Первая сессия', { cls: 'primary', onClick: addSession })] }));
      return;
    }
    logHost.replaceChildren(...list.map((s, idx) => el('div', {
      class: 'tl-item' + (idx === 0 ? ' final' : ''),
      oncontextmenu: (e) => { e.preventDefault(); sessionMenu(e, s); },
    },
      el('div', { class: 'row between' },
        el('div', {},
          el('div', { class: 'tl-title' }, `#${s.no} · ${s.title || 'Без названия'}`),
          el('div', { class: 'tl-date' }, fmtDate(s.date, true)),
        ),
        el('div', { class: 'row tight' },
          s.xp ? badge(`+${s.xp} оп`, 'teal') : null,
          iconBtn('edit', 'Изменить', () => editSession(s), 'ghost'),
          iconBtn('trash', 'Удалить', async () => {
            if (await confirmDialog({ title: 'Удалить запись?', danger: true })) {
              m.sessionLog = m.sessionLog.filter(x => x.id !== s.id);
              c.saveMeta(); drawLog(); drawSide();
            }
          }, 'ghost'),
        ),
      ),
      s.notes ? el('div', { class: 'tl-notes' }, s.notes) : null,
      s.loot ? el('div', { class: 'tiny muted', style: { marginTop: '4px' } }, 'Добыча: ' + s.loot) : null,
    )));
  }

  function drawSide() {
    const totalXp = m.xpTotal || 0;
    const lvl = levelForXp(totalXp);
    const next = lvl < 20 ? XP_TABLE[lvl] : null;
    const prev = XP_TABLE[lvl - 1] || 0;
    const pct = next ? clamp((totalXp - prev) / (next - prev) * 100, 0, 100) : 100;
    const totalSessions = (m.sessionLog || []).length;
    const totalLoot = (m.sessionLog || []).reduce((a, s2) => a + (parseInt(s2.lootGold, 10) || 0), 0);
    side.replaceChildren(
      el('div', { class: 'panel', style: { padding: '16px' } },
        el('div', { class: 'kicker' }, 'Опыт партии'),
        el('div', { class: 'row', style: { alignItems: 'baseline', gap: '8px' } },
          el('div', { style: { fontFamily: 'var(--font-display)', fontSize: '32px' } }, String(totalXp)),
          el('span', { class: 'tiny muted' }, 'оп'),
        ),
        el('div', { class: 'tiny muted' }, next ? `уровень ${lvl} → ${lvl + 1}: ${totalXp - prev} / ${next - prev}` : 'максимальный уровень'),
        el('div', { class: 'hp-bar', style: { marginTop: '6px' } }, el('i', { style: { width: pct + '%' } })),
        el('div', { class: 'row tight', style: { marginTop: '10px' } },
          btn('＋ Опыт', { size: 'sm', cls: 'primary', onClick: giveXp }),
          btn('Поровну', { size: 'sm', onClick: () => giveXp(true) }),
        ),
        el('div', { class: 'divider' }),
        el('div', { class: 'small muted' },
          `Сессий: ${totalSessions}`, el('br'),
          `Добыто золота: ${totalLoot}`, el('br'),
          `Средний опыт за сессию: ${totalSessions ? Math.round(totalXp / totalSessions) : 0}`,
        ),
      ),
      el('div', { class: 'panel', style: { padding: '16px' } },
        el('div', { class: 'kicker' }, 'Часы кампании'),
        (() => {
          const cl = m.clock || { name: 'Давление', value: 0, max: 8 };
          return el('div', {},
            el('div', { class: 'row between', style: { marginBottom: '6px' } },
              el('span', { style: { fontWeight: '700' } }, cl.name),
              badge(`${cl.value || 0}/${cl.max}`, 'gold'),
            ),
            el('div', { class: 'row tight' },
              btn('−1', { size: 'xs', onClick: () => { m.clock.value = clamp((m.clock.value || 0) - 1, 0, m.clock.max); c.saveMeta(); publishClockUpdate(); bus.emit('meta:changed'); header.navigate('sessions'); } }),
              btn('+1', { size: 'xs', cls: 'primary', onClick: () => { m.clock.value = clamp((m.clock.value || 0) + 1, 0, m.clock.max); c.saveMeta(); publishClockUpdate(); bus.emit('meta:changed'); header.navigate('sessions'); } }),
              el('span', { class: 'spacer' }),
              btn('⚙', { size: 'xs', cls: 'ghost', onClick: async () => {
                const name = await promptDialog({ title: 'Название часов', value: cl.name });
                if (name) { m.clock.name = name; c.saveMeta(); publishClockUpdate(); bus.emit('meta:changed'); header.navigate('sessions'); }
              } }),
            ),
          );
        })(),
      ),
      el('div', { class: 'panel', style: { padding: '16px' } },
        el('div', { class: 'kicker' }, 'Награды'),
        btn('Раздать опыт', { icon: 'star', size: 'sm', onClick: giveXp }),
        btn('Раздать золото', { icon: 'chest', size: 'sm', onClick: giveGold }),
        btn('Раздать предмет', { icon: 'sparkles', size: 'sm', onClick: () => toLibrary('items') }),
        btn('Раздать черту', { icon: 'star', size: 'sm', onClick: () => toLibrary('feats') }),
      ),
    );
  }

  function addSession() {
    const no = (m.sessionLog || []).reduce((a, s) => Math.max(a, s.no || 0), 0) + 1;
    const s = { id: uid('ses_'), no, title: 'Сессия ' + no, date: todayISO(), notes: '', xp: 0, loot: '', lootGold: 0 };
    editSession(s, true);
  }

  function editSession(s, isNew = false) {
    const titleI = input(s.title || '');
    const dateI = el('input', { class: 'input', type: 'date', value: (s.date || '').slice(0, 10) });
    const xpI = input(String(s.xp || 0), { type: 'number' });
    const notesI = textarea(s.notes || '', { rows: 6 });
    const lootI = input(s.loot || '');
    const lootGoldI = input(String(s.lootGold || 0), { type: 'number' });
    const mm = openModal({
      title: isNew ? 'Новая сессия' : 'Изменить сессию', size: 'md',
      body: el('div', { class: 'stack-2' },
        el('div', { class: 'grid cols-3' }, field('Название', titleI), field('Дата', dateI), field('Опыт', xpI)),
        field('Что случилось', notesI),
        el('div', { class: 'grid cols-2' }, field('Добыча', lootI), field('Золото, ЗМ', lootGoldI)),
      ),
      foot: [el('button', { class: 'btn', onclick: () => mm.close() }, 'Отмена'),
        el('button', { class: 'btn primary', onclick: () => {
          s.title = titleI.value; s.date = dateI.value; s.xp = clamp(parseInt(xpI.value, 10) || 0, 0, 1e7);
          s.notes = notesI.value; s.loot = lootI.value; s.lootGold = parseInt(lootGoldI.value, 10) || 0;
          m.sessionLog = m.sessionLog || [];
          if (isNew) m.sessionLog.push(s);
          if (s.xp && isNew) {
            m.xpTotal = (m.xpTotal || 0) + s.xp;
            for (const h of c.heroes.filter(h => h.inParty !== false)) {
              h.xp = (h.xp || 0) + Math.round(s.xp / Math.max(1, c.heroes.filter(h => h.inParty !== false).length));
            }
            c.saveHeroes();
          }
          c.saveMeta(); mm.close(); drawLog(); drawSide();
        } }, 'Сохранить')],
    });
  }

  function sessionMenu(e, s) {
    const r = e.target.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 2, [
      { icon: 'edit', label: 'Изменить', onClick: () => editSession(s) },
      { icon: 'star', label: 'Выдать опыт этой сессии', onClick: () => { giveXp(false, s.xp || 0); } },
      { icon: 'trash', label: 'Удалить', danger: true, onClick: () => {
        m.sessionLog = m.sessionLog.filter(x => x.id !== s.id); c.saveMeta(); drawLog(); drawSide();
      } },
    ]);
  }

  async function giveXp(share = false, preset = null) {
    const per = preset || parseInt(await promptDialog({ title: 'Сколько опыта?', value: '300' }), 10);
    if (!Number.isFinite(per) || per <= 0) return;
    const each = share ? Math.round(per / Math.max(1, c.heroes.filter(h => h.inParty !== false).length)) : per;
    m.xpTotal = (m.xpTotal || 0) + per;
    for (const h of c.heroes.filter(h => h.inParty !== false)) h.xp = (h.xp || 0) + each;
    c.saveHeroes(); c.saveMeta();
    toastOk(share ? `По ${each} оп каждому герою` : `+${per} оп героям`);
    header.navigate('sessions');
  }

  async function giveGold() {
    const per = parseInt(await promptDialog({ title: 'Сколько золота на партию?', value: '150' }), 10);
    if (!Number.isFinite(per) || per <= 0) return;
    const note = `\n+${per} ЗМ (${fmtDate(Date.now())})`;
    m.sessionNotes = (m.sessionNotes || '') + note;
    for (const h of c.heroes.filter(h => h.inParty !== false)) h.currency = (h.currency || '') + note;
    c.saveHeroes(); c.saveMeta();
    toastOk(`+${per} ЗМ в листы и заметки`);
  }

  function toLibrary(cat) {
    header.navigate('library', { cat });
  }

  drawLog();
  drawSide();
  return { destroy() {} };
}
