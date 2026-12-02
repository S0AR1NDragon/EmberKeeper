// ============================================================
// EmberForge · LAN-сессия: браузерные игроки подключаются по WebSocket
// к локальному серверу server.mjs, который пересылает состояние
// ============================================================

import { el, icon } from '../core/util.js';
import { btn, toast, toastOk, toastWarn, openModal, field, input, copy } from '../core/ui.js';


const LAN_KEY = 'emberforge.lan';

export function lanSettings() {
  try { return JSON.parse(localStorage.getItem(LAN_KEY) || '{}') || {}; } catch { return {}; }
}
export function saveLanSettings(s) {
  localStorage.setItem(LAN_KEY, JSON.stringify({ ...lanSettings(), ...s }));
}

export function openLanDialog() {
  const s = lanSettings();
  const hostI = input(s.host || 'localhost:8080', { placeholder: 'localhost:8080' });
  const codeI = input(s.code || '', { placeholder: 'код приглашения (из консоли сервера)' });
  const roleSeg = el('div', { class: 'seg' },
    el('button', { class: 'on' }, 'Мастер'),
    el('button', { onclick: () => toast('Гостевой режим — откройте player.html на другом устройстве') }, 'Игрок'),
  );

  const status = el('div', { class: 'panel', style: { padding: '10px', fontSize: '12px' } }, 'Статус: не подключено');

  const connect = () => {
    const host = hostI.value.replace(/^wss?:\/\//, '');
    saveLanSettings({ host, code: codeI.value });
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws;
    try { ws = new WebSocket(`${proto}://${host}/ws?role=dm&code=${encodeURIComponent(codeI.value)}`); }
    catch (e) { status.textContent = 'Не удалось создать соединение: ' + e.message; return; }
    status.textContent = 'Подключение…';
    const live = window.__emberLive;
    ws.addEventListener('open', () => {
      status.innerHTML = `<b style="color:var(--sage)">Подключено</b> к ${host}. Трансляция на игроков идёт.`;
      toastOk('LAN-сессия запущена');
      live.ws = ws;
      ws.send(JSON.stringify({ type: 'hello', name: 'Мастер' }));
      // догоняем опоздавших и тех, кто переподключился
      if (live.last) ws.send(JSON.stringify({ type: 'stage', payload: live.last }));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'players') {
          live.players = msg.count;
          live.invite = msg.invite || live.invite;
          status.innerHTML = `<b>${msg.count ?? 0}</b> игроков подключено · код <b>${live.invite || codeI.value || '—'}</b>`;
        } else if (msg.type === 'stage') {
          // сервер пересылает состояние игроков мастеру (чат и т.п.) — показываем в тосте
          if (msg.payload?.chat) toast(`${msg.payload.from}: ${msg.payload.text}`);
        } else if (msg.type === 'state') {
          live.emit(msg);
        } else if (msg.type === 'chat') {
          toast(`${msg.from}: ${msg.text}`);
        }
      } catch {}
    });
    ws.addEventListener('close', () => {
      status.textContent = 'Соединение закрыто.';
      if (live.ws === ws) live.ws = null;
    });
    ws.addEventListener('error', () => { status.textContent = 'Сервер не отвечает. Запустите `node server.mjs` в папке проекта.'; });
  };

  const m = openModal({
    title: 'LAN-сессия', sub: 'игроки подключаются со своих устройств', size: 'md',
    body: el('div', { class: 'stack-2' },
      el('div', { class: 'kicker' }, '1. Запустите сервер'),
      el('div', { class: 'codeblock' }, 'node server.mjs\n# адрес и код приглашения печатаются в консоли:\n# По сети:  http://192.168.x.x:8080/player.html\n# Код:      4F5836'),
      el('div', { class: 'kicker', style: { marginTop: '8px' } }, '2. Подключите «Стол» к серверу'),
      el('div', { class: 'grid cols-2' }, field('Адрес сервера', hostI), field('Код приглашения', codeI)),
      el('div', { class: 'row tight' },
        btn('Подключиться', { icon: 'wifi', cls: 'primary', size: 'sm', onClick: connect }),
        btn('Код с сервера', { icon: 'key', size: 'sm', onClick: async () => {
          const host = hostI.value.replace(/^wss?:\/\//, '').replace(/\/$/, '');
          try {
            const info = await fetch(`${location.protocol === 'https:' ? 'https' : 'http'}://${host}/api/info`).then(r => r.json());
            codeI.value = info.invite || '';
            status.innerHTML = `<b>Код:</b> ${info.invite} · игроков ${info.players}/${info.max}`;
            toastOk('Код приглашения получен');
          } catch { toastWarn('Сервер не ответил — проверьте адрес'); }
        } }),
        btn('Скопировать адрес', { icon: 'copy', size: 'sm', onClick: () => copy(`http://${hostI.value}/player.html`) }),
      ),
      status,
      el('div', { class: 'divider' }),
      el('div', { class: 'kicker' }, '3. Раздайте игрокам'),
      el('div', { class: 'tiny muted' }, 'Игроки открывают player.html с планшета или телефона и вводят код. Экран обновляется автоматически: карта, туман, инициатива, раздатка.'),
      el('div', { class: 'row tight' },
        btn('Открыть «окно игрока»', { icon: 'screen', size: 'sm', onClick: () => { m.close(); window.open(location.href.split('#')[0] + '#/player', 'emberforge-player', 'popup=yes,width=1280,height=800'); } }),
        btn('Проверить соединение', { size: 'sm', onClick: () => { if (window.__emberLive?.ws?.readyState === 1) toastOk('Соединение активно'); else toastWarn('Нет соединения — проверьте сервер'); } }),
      ),
      el('div', { class: 'divider' }),
      el('div', { class: 'tiny faint' }, 'Без интернета работает и так: просто откройте «Стол» на втором мониторе — синхронизация идёт между окнами браузера через BroadcastChannel.'),
    ),
    foot: [el('button', { class: 'btn primary', onclick: () => m.close() }, 'Готово')],
  });
}
