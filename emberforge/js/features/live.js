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
  const hostI = input(s.host || 'localhost:36741', { placeholder: 'localhost:36741' });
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
      if (live.bc) live.bc.postMessage({ type: 'hello' });
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'players') { status.innerHTML = `<b>${msg.count ?? '?'}</b> игроков подключено · код ${codeI.value}`; }
        else if (msg.type === 'state') live.emit(msg);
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
      el('div', { class: 'codeblock' }, 'node server.mjs\n# затем откройте адрес из консоли: http://192.168.x.x:8080'),
      el('div', { class: 'kicker', style: { marginTop: '8px' } }, '2. Подключите «Стол» к серверу'),
      el('div', { class: 'grid cols-2' }, field('Адрес сервера', hostI), field('Код приглашения', codeI)),
      el('div', { class: 'row tight' }, btn('Подключиться', { icon: 'wifi', cls: 'primary', size: 'sm', onClick: connect }), btn('Скопировать адрес', { icon: 'copy', size: 'sm', onClick: () => copy(`http://${hostI.value}/player.html`) })),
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
