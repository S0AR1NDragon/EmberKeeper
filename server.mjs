#!/usr/bin/env node
// ============================================================
// EmberForge · LAN-сервер для живого стола
//   node server.mjs            → http://<lan-ip>:8080
//   node server.mjs --port 9000
// Без зависимостей: статика + WebSocket-трансляция состояния.
// ============================================================

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARGV = process.argv.slice(2);
const flag = (name) => ARGV.includes(name);
const PORT = Number((flag('--port') && ARGV[ARGV.indexOf('--port') + 1]) || process.env.PORT || 8080);
const QUIET = flag('--quiet');          // без баннера: вывод читает приложение
const OPEN_PLAYER = flag('--open-player'); // ярлык «EmberForge Player» для телефонов
const MAX_PLAYERS = 12;
const BODY_CAP = 8 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};

const INVITE = (crypto.randomBytes(3).toString('hex')).toUpperCase();
const ROOM = { host: null, players: new Set(), state: null };

function lanIPs() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
  }
  return out;
}

// ---------------- статика ----------------

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://local');
  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ app: 'emberforge', invite: INVITE, players: ROOM.players.size, max: MAX_PLAYERS, ips: lanIPs() }));
    return;
  }
  if (url.pathname === '/player.html') {
    const file = path.join(__dirname, 'player.html');
    if (fs.existsSync(file)) return sendFile(res, file);
  }
  let p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '') p = '/index.html';
  const target = path.join(__dirname, p);
  // защита от выхода за пределы каталога
  if (!target.startsWith(__dirname + path.sep) && target !== __dirname) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  // не отдаём служебные файлы
  if (/\/\.(git|env|arena)|node_modules|\/data\/library\.json\.map/i.test(p)) { res.writeHead(404); res.end('not found'); return; }
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // SPA-фолбэк для клиентских маршрутов
    const idx = path.join(__dirname, 'index.html');
    if (fs.existsSync(idx) && !path.extname(p)) return sendFile(res, idx);
    res.writeHead(404); res.end('not found'); return;
  }
  sendFile(res, target);
});

// библиотека — 19 МБ JSON; gzip сжимает её до ~3.7 МБ, brotli до ~2.2 МБ
const COMPRESSIBLE = new Set(['.json', '.js', '.mjs', '.css', '.html', '.svg', '.webmanifest']);
const compressionCache = new Map(); // file → { etag, gzip, br }

function compressedBody(file, stat) {
  const key = file;
  const hit = compressionCache.get(key);
  if (hit && hit.etag === `${stat.size}-${stat.mtimeMs}`) return hit;
  const raw = fs.readFileSync(file);
  const entry = {
    etag: `${stat.size}-${stat.mtimeMs}`,
    gzip: zlib.gzipSync(raw, { level: 6 }),
    br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }),
  };
  compressionCache.set(key, entry);
  // держим кэш маленьким: библиотека + пара файлов
  if (compressionCache.size > 6) compressionCache.delete(compressionCache.keys().next().value);
  return entry;
}

function sendFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(file);
  const etag = `W/"${stat.size}-${stat.mtimeMs}"`;
  if (res.req?.headers['if-none-match'] === etag) { res.writeHead(304); res.end(); return; }

  const accept = String(res.req?.headers['accept-encoding'] || '');
  const wants = COMPRESSIBLE.has(ext) && stat.size > 4096 && !String(res.req?.headers['range'] || '');

  if (wants && (accept.includes('br') || accept.includes('gzip'))) {
    const body = compressedBody(file, stat);
    const useBr = accept.includes('br');
    const buf = useBr ? body.br : body.gzip;
    res.writeHead(200, {
      'content-type': type,
      'content-length': buf.length,
      'content-encoding': useBr ? 'br' : 'gzip',
      vary: 'Accept-Encoding',
      etag,
      'cache-control': ext === '.json' ? 'no-cache' : 'public, max-age=300',
      'access-control-allow-origin': '*',
    });
    res.end(buf);
    return;
  }

  res.writeHead(200, {
    'content-type': type,
    'content-length': stat.size,
    etag,
    'cache-control': ext === '.json' ? 'no-cache' : 'public, max-age=300',
    'access-control-allow-origin': '*',
  });
  fs.createReadStream(file).pipe(res);
}

// ---------------- WebSocket (руками, без зависимостей) ----------------

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://local');
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  const role = url.searchParams.get('role') === 'dm' ? 'dm' : 'player';
  const code = (url.searchParams.get('code') || '').toUpperCase();

  if (role === 'dm') {
    if (ROOM.host) { try { ROOM.host.destroy(); } catch {} }
  } else {
    if (code !== INVITE) { reject(socket, 401, 'неверный код приглашения'); return; }
    if (ROOM.players.size >= MAX_PLAYERS) { reject(socket, 429, 'слишком много игроков'); return; }
  }

  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  socket.setNoDelay(true);

  const client = { socket, role, alive: true, name: '' };
  if (role === 'dm') ROOM.host = socket;
  else ROOM.players.add(socket);

  const hello = { type: 'players', count: ROOM.players.size, max: MAX_PLAYERS, invite: INVITE };
  send(socket, hello);
  if (ROOM.host && ROOM.host !== socket) send(ROOM.host, { type: 'players', count: ROOM.players.size, max: MAX_PLAYERS, invite: INVITE });
  if (ROOM.state) send(socket, { type: 'stage', payload: ROOM.state });
  log(`+ ${role}${role === 'player' ? ' (всего ' + ROOM.players.size + ')' : ''}`);

  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    // разбор кадров
    while (buf.length >= 2) {
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); offset = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); offset = 10; }
      if (len > BODY_CAP) { close(socket, 1009, 'too big'); return; }
      const maskOffset = offset;
      if (masked) offset += 4;
      if (buf.length < offset + len) return;
      let payload = buf.subarray(offset, offset + len);
      if (masked) {
        const mask = buf.subarray(maskOffset, maskOffset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      buf = buf.subarray(offset + len);

      if (opcode === 0x8) { close(socket, 1000); return; }
      if (opcode === 0x9) { sendFrame(socket, 0xA, payload); continue; }
      if (opcode !== 0x1) continue;

      let msg;
      try { msg = JSON.parse(payload.toString('utf8')); } catch { continue; }
      handle(client, msg);
      if (!fin) { /* фрагментацию не используем, но не падаем */ }
    }
  });

  const bye = () => {
    if (client.role === 'dm') { if (ROOM.host === socket) ROOM.host = null; }
    else ROOM.players.delete(socket);
    if (ROOM.host) send(ROOM.host, { type: 'players', count: ROOM.players.size, max: MAX_PLAYERS, invite: INVITE });
    log(`- ${client.role}${client.role === 'player' ? ' (осталось ' + ROOM.players.size + ')' : ''}`);
  };
  socket.on('close', bye);
  socket.on('error', bye);
});

function handle(client, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'hello') {
    client.name = String(msg.name || '').slice(0, 40);
    if (ROOM.host) send(ROOM.host, { type: 'players', count: ROOM.players.size, max: MAX_PLAYERS, invite: INVITE });
    return;
  }
  if (msg.type === 'stage' && client.role === 'dm') {
    // состояние от мастера: кэшируем и раздаём всем игрокам
    ROOM.state = msg.payload;
    for (const p of ROOM.players) send(p, { type: 'stage', payload: msg.payload });
    return;
  }
  if (msg.type === 'chat') {
    const text = String(msg.text || '').slice(0, 500);
    if (!text) return;
    const out = { type: 'chat', from: client.name || (client.role === 'dm' ? 'Мастер' : 'Игрок'), text, at: Date.now() };
    if (ROOM.host) send(ROOM.host, out);
    for (const p of ROOM.players) send(p, out);
    return;
  }
  if (msg.type === 'ping') send(client.socket, { type: 'pong', at: Date.now() });
}

function reject(socket, code, text) {
  socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

function send(socket, obj) {
  try { sendFrame(socket, 0x1, Buffer.from(JSON.stringify(obj), 'utf8')); } catch {}
}

function sendFrame(socket, opcode, payload) {
  if (!socket.writable) return;
  const len = payload.length;
  let header;
  if (len < 126) header = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function close(socket, code = 1000, reason = '') {
  try {
    const body = Buffer.alloc(2 + Buffer.byteLength(reason));
    body.writeUInt16BE(code, 0);
    body.write(reason, 2);
    sendFrame(socket, 0x8, body);
  } catch {}
  socket.end();
}

const log = (msg) => {
  const t = new Date().toLocaleTimeString('ru-RU');
  console.log(`\x1b[90m[${t}]\x1b[0m ${msg}`);
};

// heartbeat: закрываем мёртвые соединения
setInterval(() => {
  for (const p of ROOM.players) send(p, { type: 'ping' });
}, 25000).unref?.();

server.listen(PORT, '0.0.0.0', () => {
  const ips = lanIPs();
  if (QUIET) {
    // машиночитаемая строка для настольного приложения: по ней оно узнаёт,
    // что сервер поднялся, и какой адрес давать игрокам
    console.log(JSON.stringify({
      ready: true, port: PORT, invite: INVITE,
      local: `http://localhost:${PORT}/`,
      players: ips.map((ip) => `http://${ip.address}:${PORT}/player.html`),
    }));
    return;
  }
  console.log('');
  console.log('  \x1b[1m\x1b[33m🔥 EmberForge · живой стол\x1b[0m');
  console.log('');
  console.log('  \x1b[1mКод приглашения:\x1b[0m \x1b[33m' + INVITE + '\x1b[0m');
  console.log('  \x1b[1mЛокально:\x1b[0m  http://localhost:' + PORT);
  for (const ip of ips) console.log('  \x1b[1mПо сети:\x1b[0m   http://' + ip.address + ':' + PORT + '/player.html');
  console.log('');
  console.log('  \x1b[90mМастер: «Стол» → «LAN» → введите адрес и код.');
  console.log('  Игроки открывают /player.html и вводят код. Ctrl+C — остановить.\x1b[0m');
  console.log('');
  if (OPEN_PLAYER) {
    const target = ips.length ? `http://${ips[0].address}:${PORT}/player.html` : `http://localhost:${PORT}/player.html`;
    console.log('  \x1b[1mЭкран игроков:\x1b[0m ' + target);
  }
});

process.on('SIGINT', () => {
  console.log('\nсервер остановлен');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
});
