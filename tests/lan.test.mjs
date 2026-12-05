#!/usr/bin/env node
// ============================================================
// Сквозной тест живого стола: server.mjs + WebSocket-протокол.
//   node tests/lan.test.mjs
// Поднимает настоящий сервер, говорит с ним по RFC 6455 руками.
// ============================================================

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8123 + Math.floor(Math.random() * 200);

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? (pass++, console.log('  ✓ ' + name)) : (fail++, console.log('  ✗ ' + name)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, ['server.mjs', '--port', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
const stop = () => { try { server.kill('SIGKILL'); } catch {} };

try {
  await wait(900);
  const info = await fetch(`http://127.0.0.1:${PORT}/api/info`).then((r) => r.json());
  ok('сервер отвечает на /api/info', info.app === 'emberkeeper');
  ok('код приглашения — 6 символов', typeof info.invite === 'string' && info.invite.length === 6);

  const indexHtml = await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.text());
  ok('статика отдаёт index.html', indexHtml.includes('EmberKeeper'));

  const traversal = await fetch(`http://127.0.0.1:${PORT}/%2e%2e%2f%2e%2e%2fetc%2fpasswd`);
  ok('обход каталога закрыт', traversal.status === 403 || traversal.status === 404);

  const diceSound = await fetch(`http://127.0.0.1:${PORT}/assets/audio/dice/wood-1.wav`);
  ok('сервер отдаёт запись костей с правильным MIME', diceSound.ok && diceSound.headers.get('content-type') === 'audio/wav');

  // сжатие: библиотека должна ужаться в разы
  const plain = await fetch(`http://127.0.0.1:${PORT}/css/app.css`, { headers: { 'accept-encoding': 'identity' } });
  const plainLen = Number(plain.headers.get('content-length') || 0);
  const gz = await fetch(`http://127.0.0.1:${PORT}/css/app.css`, { headers: { 'accept-encoding': 'gzip' } });
  const gzLen = Number(gz.headers.get('content-length') || 0);
  ok('gzip включён для css', gz.headers.get('content-encoding') === 'gzip');
  ok('css сжимается заметно', plainLen > 0 && gzLen > 0 && gzLen < plainLen * 0.6);
  const br = await fetch(`http://127.0.0.1:${PORT}/js/main.js`, { headers: { 'accept-encoding': 'br' } });
  ok('brotli включён для js', br.headers.get('content-encoding') === 'br');
  const etag = plain.headers.get('etag');
  const revalidated = await fetch(`http://127.0.0.1:${PORT}/css/app.css`, { headers: { 'if-none-match': etag } });
  ok('повторный запрос отдаёт 304', revalidated.status === 304);

  // --- WebSocket-клиент ---
  function client(code, role) {
    const sock = net.connect(PORT, '127.0.0.1');
    const key = crypto.randomBytes(16).toString('base64');
    let buf = Buffer.alloc(0), hs = false;
    const inbox = [];
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!hs) {
        const i = buf.indexOf('\r\n\r\n');
        if (i < 0) return;
        hs = true;
        buf = buf.subarray(i + 4);
      }
      while (buf.length >= 2) {
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        try { inbox.push(JSON.parse(buf.subarray(off, off + len).toString('utf8'))); } catch {}
        buf = buf.subarray(off + len);
      }
    });
    sock.once('connect', () => sock.write(
      `GET /ws?role=${role}&code=${code} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\n` +
      `Connection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
    ));
    const send = (obj) => {
      const payload = Buffer.from(JSON.stringify(obj));
      const mask = crypto.randomBytes(4);
      let head;
      if (payload.length < 126) head = Buffer.from([0x81, 0x80 | payload.length]);
      else { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 0x80 | 126; head.writeUInt16BE(payload.length, 2); }
      const body = Buffer.from(payload);
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      sock.write(Buffer.concat([head, mask, body]));
    };
    return { sock, send, inbox };
  }

  const dm = client('', 'dm');
  await wait(150);
  const players = [];
  for (let i = 0; i < 3; i++) {
    players.push(client(info.invite, 'player'));
    await wait(80);
  }
  await wait(350);

  ok('мастер видит подключение игроков', dm.inbox.some((m) => m.type === 'players' && m.count === 3));

  dm.send({ type: 'stage', payload: { mode: 'init', round: 2 } });
  await wait(250);
  ok('состояние боя ушло всем игрокам', players.every((c) => c.inbox.some((m) => m.type === 'stage' && m.payload.mode === 'init')));

  players[0].send({ type: 'hello', name: 'Аня' });
  players[0].send({ type: 'chat', text: 'возвращаемся в таверну' });
  await wait(250);
  ok('чат игрока видит мастер', dm.inbox.some((m) => m.type === 'chat' && /таверну/.test(m.text)));
  ok('чат видят другие игроки', players[1].inbox.some((m) => m.type === 'chat' && /таверну/.test(m.text)));

  dm.send({ type: 'stage', payload: { mode: 'handout', handoutId: 'h_2' } });
  await wait(200);
  ok('смена режима стола доходит до всех', players.every((c) => c.inbox.some((m) => m.type === 'stage' && m.payload.mode === 'handout')));

  const late = client(info.invite, 'player');
  await wait(350);
  ok('опоздавший игрок получает текущее состояние', late.inbox.some((m) => m.type === 'stage' && m.payload.mode === 'handout'));

  const wrong = client('000000', 'player');
  await wait(250);
  ok('неверный код приглашения закрывает соединение', wrong.sock.destroyed || wrong.sock.readableEnded);
  ok('неверный код не шлёт сообщений', wrong.inbox.length === 0);

  for (const c of [dm, ...players, late, wrong]) { try { c.sock.destroy(); } catch {} }
} catch (e) {
  fail++;
  console.log('  ✗ исключение: ' + e.message);
} finally {
  stop();
}

console.log(`\n${fail ? '✗' : '✓'} ${pass} прошло, ${fail} провалилось`);
process.exit(fail ? 1 : 0);
