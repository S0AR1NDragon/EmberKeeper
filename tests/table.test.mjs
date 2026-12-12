// ============================================================
// EmberKeeper · живой стол: мастер ↔ сервер ↔ приложение игрока
//   node tests/table.test.mjs
//
// Поднимает настоящий server.mjs и подключается к нему двумя
// WebSocket-клиентами без библиотек. Проверяет то, что нельзя
// проверить в браузерных тестах: приватность листов, права,
// доставку чата, бросков и просьб мастера.
// ============================================================

import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8300 + Math.floor(Math.random() * 60);

let passed = 0, failed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + String(e.message).split('\n').slice(0,3).join(' / ')); }
};

/* ---------- WebSocket-клиент на голых сокетах ---------- */

function wsConnect(pathname) {
  return new Promise((resolve, reject) => {
    const key = Buffer.from(String(Math.random())).toString('base64').slice(0, 22);
    const req = http.request({
      port: PORT, host: '127.0.0.1', path: pathname,
      headers: {
        Connection: 'Upgrade', Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key,
      },
    });
    req.on('error', reject);
    req.on('response', (res) => reject(new Error('ответ ' + res.statusCode + ' вместо upgrade')));
    req.end();
    req.on('upgrade', (_res, socket, head) => {
      const messages = [];
      const listeners = [];
      let buf = Buffer.alloc(0);
      let handshakeDone = false;
      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        // заголовки 101 могут прийти в одном пакете с первым кадром
        // Обычно Node срезает заголовки 101 сам, но если они пришли
        // одним пакетом с первым кадром — убираем их вручную.
        if (!handshakeDone) {
          handshakeDone = true;
          if (buf.subarray(0, 5).toString('latin1') === 'HTTP/') {
            const end = buf.indexOf('\r\n\r\n');
            if (end === -1) { handshakeDone = false; return; }
            buf = buf.subarray(end + 4);
          }
        }
        for (;;) {
          if (buf.length < 2) break;
          const op = buf[0] & 0x0f;
          let len = buf[1] & 0x7f;
          let off = 2;
          if (len === 126) { if (buf.length < 4) break; len = buf.readUInt16BE(2); off = 4; }
          if (len === 127) { if (buf.length < 10) break; len = Number(buf.readBigUInt64BE(2)); off = 10; }
          if (buf.length < off + len) break;
          const payload = buf.subarray(off, off + len);
          buf = buf.subarray(off + len);
          if (op === 1) {
            try {
              const msg = JSON.parse(payload.toString('utf8'));
              messages.push(msg);
              for (const fn of listeners.slice()) fn(msg);
            } catch { /* не JSON — пропускаем */ }
          }
        }
      });
      const api = {
        messages,
        send(obj) {
          const data = Buffer.from(JSON.stringify(obj));
          const mask = Buffer.from([1, 2, 3, 4]);
          const masked = Buffer.from(data.map((b, i) => b ^ mask[i & 3]));
          const head = data.length < 126
            ? Buffer.from([0x81, 0x80 | data.length])
            : Buffer.concat([Buffer.from([0x81, 0x80 | 126]), (() => { const b = Buffer.alloc(2); b.writeUInt16BE(data.length); return b; })()]);
          socket.write(Buffer.concat([head, mask, masked]));
        },
        wait(type, ms = 2500, match = null) {
          const ok = (m) => m.type === type && (!match || match(m));
          const hit = messages.filter(ok).at(-1);
          if (hit) return Promise.resolve(hit);
          return new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error('не дождались сообщения «' + type + '»')), ms);
            listeners.push((m) => { if (ok(m)) { clearTimeout(t); res(m); } });
          });
        },
        seen(type) { return messages.filter((m) => m.type === type); },
        clear() { messages.length = 0; },
        close() { try { socket.destroy(); } catch { } },
      };
      // Node may deliver the first WebSocket frames in the HTTP upgrade head.
      if (head.length) socket.unshift(head);
      resolve(api);
    });
  });
}

/* ---------- запуск сервера ---------- */

const child = spawn(process.execPath, ['server.mjs', '--port', String(PORT), '--quiet'], {
  cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (d) => { serverLog += d.toString(); });
child.stderr.on('data', (d) => { serverLog += d.toString(); });

async function waitServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/info`);
      if (res.ok) return res.json();
    } catch { /* ещё не поднялся */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('сервер не поднялся:\n' + serverLog);
}

const info = await waitServer();
const INVITE = info.invite;

const CAMPAIGN = {
  meta: {
    name: 'Угли Врат',
    edition: '2014',
    round: 2,
    handouts: [
      { id: 'ho1', title: 'Письмо', text: 'Приходите в таверну', shared: true },
      { id: 'ho2', title: 'СЕКРЕТ', text: 'предатель — бургомистр', shared: false },
    ],
  },
  heroes: [
    { id: 'heroA', name: 'Арина', player: 'Катя', hp: 12, maxHp: 20, ac: 15, notes: 'тайна Арины', abilities: { str: 8, dex: 14, con: 12, int: 17, wis: 11, cha: 13 } },
    { id: 'heroB', name: 'Торн', player: 'Миша', hp: 30, maxHp: 34, ac: 17, notes: 'секрет Торна' },
  ],
  initiative: [
    { id: 'i1', name: 'Гоблин', init: 15, hp: 5, maxHp: 7 },
    { id: 'i2', name: 'Скрытый убийца', hidden: true },
  ],
  scenes: [{ id: 's1', name: 'Таверна', title: 'Таверна', text: 'Пахнет элем' }],
};

const dm = await wsConnect(`/ws?role=dm&code=${INVITE}`);
const player = await wsConnect(`/ws?role=player&code=${INVITE}&hero=heroA&name=${encodeURIComponent('Катя')}`);
await new Promise((r) => setTimeout(r, 150));

/* ---------- тесты ---------- */

await test('сервер представился и выдал код приглашения', () => {
  assert.equal(info.app, 'emberkeeper');
  assert.match(INVITE, /^[0-9A-F]{6}$/);
  assert.equal(info.max, 12);
});

await test('неверный код приглашения не пускает к столу', async () => {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/join`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'ZZZZZZ' }),
  });
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.match(body.error, /код/i);
});

await test('игрок получает кампанию без секретов мастера', async () => {
  dm.send({ type: 'campaign', payload: CAMPAIGN });
  const msg = await player.wait('campaign');
  assert.equal(msg.payload.meta.name, 'Угли Врат');
  assert.equal(msg.payload.handouts.length, 1, 'должна прийти только открытая раздатка');
  assert.equal(msg.payload.handouts[0].id, 'ho1');
  assert.ok(!JSON.stringify(msg.payload).includes('бургомистр'), 'секрет не должен утекать');
});

await test('скрытые бойцы не видны игрокам', async () => {
  const msg = player.seen('campaign').at(-1);
  assert.equal(msg.payload.initiative.length, 1);
  assert.equal(msg.payload.initiative[0].name, 'Гоблин');
});

await test('чужие листы — только визитка, без заметок и целей', async () => {
  const msg = player.seen('campaign').at(-1);
  const other = msg.payload.party.find((h) => h.id === 'heroB');
  assert.equal(other.name, 'Торн');
  assert.equal(other.hp, 30);
  assert.ok(!('notes' in other), 'заметки чужого героя не отдаём');
  assert.ok(!('abilities' in other), 'характеристики чужого героя не отдаём');
});

await test('свой лист приходит целиком', async () => {
  const me = await player.wait('me');
  assert.equal(me.payload.id, 'heroA');
  assert.equal(me.payload.notes, 'тайна Арины');
  assert.equal(me.payload.abilities.int, 17);
});

await test('правка игрока доходит до мастера и не может подменить id', async () => {
  dm.clear();
  player.send({ type: 'hero', heroId: 'heroA', patch: { hp: 7, id: 'ВЗЛОМ', evil: true } });
  const changed = await dm.wait('hero:changed');
  assert.equal(changed.heroId, 'heroA');
  assert.equal(changed.patch.hp, 7);
  assert.equal(changed.patch.id, undefined, 'id менять нельзя');
  assert.equal(changed.patch.evil, undefined, 'произвольные поля не проходят');
});

await test('владелец получает свой обновлённый лист', async () => {
  const mine = player.seen('me').at(-1);
  assert.equal(mine.payload.hp, 7);
});

await test('после переподключения игрок сразу получает состояние стола', async () => {
  player.clear();
  dm.send({ type: 'stage', payload: { mode: 'scene', sceneId: 's1' } });
  const first = await player.wait('stage');
  assert.equal(first.payload.sceneId, 's1');
  const again = await wsConnect(`/ws?role=player&code=${INVITE}&hero=heroA&name=${encodeURIComponent('Катя')}`);
  const stage = await again.wait('stage');
  assert.equal(stage.payload.mode, 'scene');
  assert.equal(stage.payload.sceneId, 's1');
  const camp = await again.wait('campaign');
  assert.equal(camp.payload.meta.name, 'Угли Врат');
  again.close();
});

await test('сосед видит обновление только визиткой', async () => {
  const second = await wsConnect(`/ws?role=player&code=${INVITE}&hero=heroB&name=${encodeURIComponent('Миша')}`);
  await new Promise((r) => setTimeout(r, 120));
  player.send({ type: 'hero', heroId: 'heroA', patch: { hp: 4 } });
  const upd = await second.wait('party:update');
  assert.equal(upd.payload.id, 'heroA');
  assert.equal(upd.payload.hp, 4);
  assert.ok(!('notes' in upd.payload));
  second.close();
});

await test('игрок не может править чужого героя', async () => {
  await new Promise((r) => setTimeout(r, 300));   // дождаться доставки прошлой правки
  dm.clear();
  player.send({ type: 'hero', heroId: 'heroB', patch: { hp: 1 } });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(dm.seen('hero:changed').length, 0, 'чужая правка не должна применяться');
});

await test('чат доходит в обе стороны с правильными именами', async () => {
  player.clear();
  dm.send({ type: 'chat', text: 'Начинаем через пять минут' });
  const atPlayer = await player.wait('chat', 2500, (m) => m.role === 'dm');
  assert.equal(atPlayer.text, 'Начинаем через пять минут');
  assert.equal(atPlayer.role, 'dm');

  player.send({ type: 'chat', text: 'Я готова' });
  const atDm = await dm.wait('chat', 2500, (m) => m.role === 'player');
  assert.equal(atDm.text, 'Я готова');
  assert.equal(atDm.role, 'player');
  assert.equal(atDm.from, 'Катя');
});

await test('бросок игрока виден мастеру', async () => {
  player.send({ type: 'dice', formula: '1к20+3', total: 17, label: 'Скрытность' });
  const atDm = await dm.wait('dice');
  assert.equal(atDm.total, 17);
  assert.equal(atDm.label, 'Скрытность');
  assert.equal(atDm.from, 'Катя');
});

await test('кубики передаются всем с исходными значениями и проверяются сервером', async () => {
  player.clear(); dm.clear();
  dm.send({ type: 'dice', id: 'visual-test', formula: 'd20+2d6', total: 22, appearance: { model: 'faceted', material: 'transparent', color: '#8d32c9', texture: 'galaxy', glitter: 'gold', colorMix: 'swirl', color2: '#245abc', random: true }, dice: [
    { sides: 20, value: 15 }, { sides: 6, value: 3 }, { sides: 6, value: 4 }, { sides: 6, value: 999 },
  ] });
  const roll = await player.wait('dice', 2500, m => m.id === 'visual-test');
  assert.deepEqual(roll.dice, [{ sides: 20, value: 15 }, { sides: 6, value: 3 }, { sides: 6, value: 4 }]);
  assert.equal(roll.total, 22);
  assert.deepEqual(roll.appearance, { model: 'faceted', material: 'transparent', color: '#8d32c9', texture: 'galaxy', glitter: 'gold', colorMix: 'swirl', color2: '#245abc', random: true });
  dm.send({ type: 'dice', id: 'bad-style', formula: 'd6', total: 1, dice: [{ sides: 6, value: 1 }], appearance: { preset: '__proto__', model: 'bad', material: 'bad', color: 'red' } });
  const sanitized = await player.wait('dice', 2500, m => m.id === 'bad-style');
  assert.deepEqual(sanitized.appearance, { model: 'soft', material: 'opaque', color: '#e9e0cd', texture: 'plain', glitter: 'none', colorMix: 'single', color2: '#4e62ba', random: false });
});

await test('d100 и подсветка преимущества и помехи передаются без потерь', async () => {
  player.clear(); dm.clear();
  dm.send({ type: 'dice', id: 'percent-and-colors', formula: 'd100+2d20kh1', total: 73, dice: [
    { sides: 10, value: 50, kind: 'percent-tens' }, { sides: 10, value: 4, kind: 'percent-ones' },
    { sides: 20, value: 2 }, { sides: 20, value: 19, outcome: 'high' },
    { sides: 20, value: 3, outcome: 'low' }, { sides: 10, value: 15, kind: 'percent-tens' },
  ] });
  const msg = await player.wait('dice', 2500, m => m.id === 'percent-and-colors');
  assert.deepEqual(msg.dice, [
    { sides: 10, value: 50, kind: 'percent-tens' }, { sides: 10, value: 4, kind: 'percent-ones' },
    { sides: 20, value: 2 }, { sides: 20, value: 19, outcome: 'high' }, { sides: 20, value: 3, outcome: 'low' },
  ]);
  assert.equal(msg.total, 73);
});

await test('мастер просит конкретного героя бросить проверку', async () => {
  player.clear();
  dm.send({ type: 'roll:request', heroId: 'heroA', label: 'Восприятие', dc: 14 });
  const req = await player.wait('roll:request');
  assert.equal(req.label, 'Восприятие');
  assert.equal(req.dc, 14);
});

await test('просьба не уходит другим героям', async () => {
  const second = await wsConnect(`/ws?role=player&code=${INVITE}&hero=heroB&name=${encodeURIComponent('Миша')}`);
  await new Promise((r) => setTimeout(r, 120));
  second.clear();
  dm.send({ type: 'roll:request', heroId: 'heroA', label: 'Только Арине', dc: 10 });
  await player.wait('roll:request');
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(second.seen('roll:request').length, 0);
  second.close();
});

await test('HTTP-резерв для правки листа работает и проверяет код', async () => {
  const ok = await fetch(`http://127.0.0.1:${PORT}/api/hero`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: INVITE, heroId: 'heroA', patch: { tempHp: 5 } }),
  });
  const okBody = await ok.json();
  assert.equal(okBody.ok, true);
  assert.deepEqual(okBody.applied, ['tempHp']);

  const bad = await fetch(`http://127.0.0.1:${PORT}/api/hero`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'ZZZZZZ', heroId: 'heroA', patch: { hp: 1 } }),
  });
  assert.equal(bad.status, 401);
});

await test('приложение игрока и его файлы отдаются сервером', async () => {
  for (const p of ['/app', '/app.html', '/manifest-player.json', '/css/player-app.css', '/js/player-app.js']) {
    const res = await fetch(`http://127.0.0.1:${PORT}${p}`);
    assert.equal(res.status, 200, p);
  }
  const html = await (await fetch(`http://127.0.0.1:${PORT}/app`)).text();
  assert.match(html, /EmberKeeper/);
  assert.match(html, /pa-tabs|js\/player-app\.js/);
});

await test('зеркало стола /player.html продолжает работать', async () => {
  const res = await fetch(`http://127.0.0.1:${PORT}/player.html`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /экран игрока/i);
});

await test('13-й игрок получает отказ (проверка на уровне комнаты)', async () => {
  const { Room, LIMITS } = await import('../server-room.mjs');
  const room = new Room(() => { });
  const fakeSocket = () => {
    const frames = [];
    return {
      frames,
      write(chunk) { frames.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); },
      setNoDelay() { }, destroy() { }, on() { },
    };
  };
  const sockets = [];
  for (let i = 0; i < LIMITS.players; i++) {
    const sock = fakeSocket();
    room.attach(
      { headers: { 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==' } },
      sock,
      new URL(`http://x/ws?role=player&code=${room.invite}&hero=h${i}`),
    );
    sockets.push(sock);
  }
  assert.equal(room.count, 12, 'должно подключиться ровно 12');
  const extra = fakeSocket();
  room.attach(
    { headers: { 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==' } },
    extra,
    new URL(`http://x/ws?role=player&code=${room.invite}&hero=h99`),
  );
  const refused = extra.frames.map((b) => b.toString('latin1')).join('');
  assert.match(refused, /^HTTP\/1\.1 429/, 'сверх лимита — 429, а не подключение');
  assert.equal(room.count, 12, 'счётчик не должен расти');
  sockets.forEach((s) => assert.ok(s.frames.length, 'каждому подключённому ушло приветствие'));
});

await test('занятый порт объясняется, а не молча падает с кодом 1', async () => {
  const { spawn } = await import('node:child_process');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  // порт уже занят нашим сервером
  const second = spawn(process.execPath, ['server.mjs', '--port', String(PORT), '--quiet'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  second.stdout.on('data', (d) => { out += d.toString(); });
  second.stderr.on('data', (d) => { out += d.toString(); });
  const code = await new Promise((res) => second.on('exit', res));
  assert.equal(code, 2, 'ожидался код 2 «порт занят», получен ' + code + ': ' + out.slice(0, 200));
  assert.match(out, /port-busy|уже занят/, 'нет объяснения про занятый порт');
});

await test('сервер сообщает версию — окно не подключится к чужой сборке', async () => {
  const body = await (await fetch(`http://127.0.0.1:${PORT}/api/info`)).json();
  assert.match(String(body.version), /^\d+\.\d+\.\d+$/, 'версия в /api/info: ' + body.version);
});

/* ---------- итог ---------- */

dm.close();
player.close();
child.kill();
await new Promise((r) => setTimeout(r, 150));

console.log(`\n${failed ? '✗' : '✓'} ${passed} прошло, ${failed} провалилось`);
if (failed) {
  console.log('\nлог сервера:\n' + serverLog.slice(-2000));
  process.exit(1);
}
if (!fs.existsSync(path.join(ROOT, 'app.html'))) process.exit(1);
