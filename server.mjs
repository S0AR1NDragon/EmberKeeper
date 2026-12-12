#!/usr/bin/env node
// ============================================================
// EmberKeeper · LAN-сервер для живого стола
//   node server.mjs            → http://<lan-ip>:8080
//   node server.mjs --port 9000
// Без зависимостей: статика + WebSocket-трансляция состояния.
// ============================================================

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Room, LIMITS, randomCode } from './server-room.mjs';
import { assistantRequest, isAssistantRequestLocal, pullRecommendedModel, checkOllama, hasRecommendedModel, installOllama } from './assistant-gateway.mjs';
import { createImageAiGateway } from './image-ai-gateway.mjs';
import { createImageModelSetup, createImageGenerationSetup } from './image-model-setup.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// версия приложения: по ней настольное окно понимает, что подключилось к «своему» серверу
const VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || '0.0.0';
  } catch { return '0.0.0'; }
})();
const ARGV = process.argv.slice(2);
const flag = (name) => ARGV.includes(name);
const PORT = Number((flag('--port') && ARGV[ARGV.indexOf('--port') + 1]) || process.env.PORT || 8080);
const QUIET = flag('--quiet');          // без баннера: вывод читает приложение
const OPEN_PLAYER = flag('--open-player'); // ярлык «EmberKeeper Player» для телефонов
// настольная оболочка передаёт --host: только в этом режиме сервер
// принимает команду установки обновления (и только с этой машины)
const HOST_MODE = flag('--host');
// файл-метка: «это не падение, а остановка на обновление» — её читает лаунчер
const STOP_FLAG = (flag('--stop-flag') && ARGV[ARGV.indexOf('--stop-flag') + 1]) || '';
const MAX_PLAYERS = LIMITS.players;
const BODY_CAP = LIMITS.bodyBytes;
// Disabled unless trusted local process configuration provides paths. There is
// no browser-supplied model path and no model download from this endpoint.
const IMAGE_ENGINE=process.env.EMBERKEEPER_IMAGE_ENGINE;
const IMAGE_GENERATION_MODEL=process.env.EMBERKEEPER_IMAGE_MODEL;
const IMAGE_EDIT_MODEL=process.env.EMBERKEEPER_IMAGE_EDIT_MODEL;
let IMAGE_AI = createImageAiGateway({executable:IMAGE_ENGINE,generationModel:IMAGE_GENERATION_MODEL,editingModel:IMAGE_EDIT_MODEL});
// Explicit experimental opt-in only. The default build does not download AI
// assets or present an unfinished installer. Browser input never picks paths.
const IMAGE_SETUP = process.env.EMBERKEEPER_EXPERIMENTAL_IMAGE_SETUP === '1' && path.isAbsolute(IMAGE_ENGINE || '')
  ? createImageModelSetup({directory:path.join(os.homedir(),'.emberkeeper','image-models')}) : null;
const IMAGE_GENERATION_SETUP = IMAGE_SETUP ? createImageGenerationSetup({directory:path.join(os.homedir(),'.emberkeeper','image-models')}) : null;
let preparedEditingPath=null,preparedGenerationPath=null;
async function activatePreparedImageModel() {
  if (!IMAGE_SETUP) return;
  const [prepared,generated]=await Promise.all([IMAGE_EDIT_MODEL?null:IMAGE_SETUP.modelPath(),IMAGE_GENERATION_MODEL?null:IMAGE_GENERATION_SETUP.modelPath()]);
  if(prepared && prepared!==preparedEditingPath && IMAGE_AI.setEditingModel(prepared)) preparedEditingPath=prepared;
  if(generated && generated!==preparedGenerationPath && IMAGE_AI.setGenerationModel(generated)) preparedGenerationPath=generated;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};

const log = (msg) => {
  const t = new Date().toLocaleTimeString('ru-RU');
  console.log(`\x1b[90m[${t}]\x1b[0m ${msg}`);
};
const ROOM = new Room(log);
ROOM.version = VERSION;   // окно сверяет её со своей сборкой
const INVITE = ROOM.invite;

function lanIPs() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
  }
  return out;
}

// ---------------- проверка «свой» ----------------

// Хост и Origin — только этот компьютер: 127.0.0.1 / localhost / [::1].
const LOOPBACK = /^(https?:\/\/)?(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/** Запрос пришёл с этой машины (окно приложения), а не из локальной сети. */
function isLocalRequest(req) {
  const host = String(req.headers.host || '');
  const origin = String(req.headers.origin || '');
  if (!LOOPBACK.test(host)) return false;
  // у fetch из WebView2 Origin — адрес страницы; null бывает у file://
  if (origin && origin !== 'null' && !LOOPBACK.test(origin)) return false;
  const addr = String(req.socket?.remoteAddress || '');
  return !addr || addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

// ---------------- статика ----------------

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://local');
  if (url.pathname.startsWith('/api/')) {
    // тело читаем только для POST и с ограничением размера
    if (req.method === 'POST') {
      let body = '';
      let over = false;
      req.on('data', (c) => {
        body += c;
        if (body.length > 5 * 1024 * 1024) { over = true; req.destroy(); }
      });
      req.on('end', () => {
        if (over) return;
        if (['/api/image-ai/setup/status','/api/image-ai/setup/install','/api/image-ai/setup/generation/status','/api/image-ai/setup/generation/install'].includes(url.pathname)) {
          res.setHeader('cache-control','no-store');
          if (!HOST_MODE || !isAssistantRequestLocal(req)) {res.writeHead(403,{'content-type':'application/json'});res.end(JSON.stringify({error:'Доступно только в локальном окне мастера.'}));return;}
          if(body!=='{}') {res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({error:'Некорректный запрос.'}));return;}
          const isStatus=url.pathname.endsWith('/status');
          const setup=url.pathname.includes('/generation/') ? IMAGE_GENERATION_SETUP : IMAGE_SETUP;
          if (!setup) {res.writeHead(isStatus?200:403,{'content-type':'application/json'});res.end(JSON.stringify(isStatus?{available:false}:{error:'Экспериментальная установка недоступна.'}));return;}
          if(isStatus) {
            Promise.all([setup.status(),fs.promises.stat(IMAGE_ENGINE).then(s=>s.isFile()).catch(()=>false)])
              .then(([state,engineReady])=>{if(!res.destroyed){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({...state,available:engineReady}));}})
              .catch(()=>{if(!res.destroyed){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:'Не удалось проверить модель.'}));}});
            return;
          }
          fs.promises.stat(IMAGE_ENGINE).then(info=>{
            if(!info.isFile())throw new Error('Движок недоступен.');
            if(res.destroyed)return;
            const controller=new AbortController();res.on('close',()=>{if(!res.writableEnded)controller.abort();});
            res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','x-content-type-options':'nosniff'});
            let last=0;
            const send=event=>{if(!res.destroyed)res.write(JSON.stringify(event)+'\n');};
            setup.install({signal:controller.signal,onProgress:event=>{const now=Date.now();if(event.phase!=='download'||event.received===event.total||now-last>=250){last=now;send(event);}}})
              .then(async()=>{await activatePreparedImageModel();send({phase:'done'});if(!res.destroyed)res.end();})
              .catch(error=>{send({error:String(error.message||'Не удалось установить модель.')});if(!res.destroyed)res.end();});
          }).catch(()=>{if(!res.destroyed){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'Движок недоступен.'}));}});
          return;
        }
        if (['/api/image-ai/status','/api/image-ai/generate','/api/image-ai/edit'].includes(url.pathname)) {
          res.setHeader('cache-control','no-store');
          res.setHeader('content-type','application/json; charset=utf-8');
          if (!HOST_MODE || !isAssistantRequestLocal(req)) {res.writeHead(403);res.end(JSON.stringify({error:'Доступно только в локальном окне мастера.'}));return;}
          let data;
          try {data=JSON.parse(body);} catch {res.writeHead(400);res.end(JSON.stringify({error:'Некорректный запрос.'}));return;}
          const action=url.pathname.split('/').at(-1);
          const controller=new AbortController();
          res.on('close',()=>{if(!res.writableEnded)controller.abort();});
          const job=activatePreparedImageModel().then(()=>action==='status' ? (body==='{}' ? IMAGE_AI.status() : Promise.reject(new Error('Некорректный запрос.'))) : IMAGE_AI.request(action,data,controller.signal));
          job.then(result=>{if(!res.destroyed){res.writeHead(200);res.end(JSON.stringify(result));}}).catch(()=>{if(!res.destroyed){res.writeHead(400);res.end(JSON.stringify({error:'Не удалось выполнить операцию. Проверьте доступность модели и параметры.'}));}});
          return;
        }
        if (url.pathname === '/api/assistant/runtime/status' || url.pathname === '/api/assistant/runtime/install') {
          res.setHeader('cache-control', 'no-store');
          if (!isAssistantRequestLocal(req)) { res.writeHead(403, {'content-type':'application/json'}); res.end(JSON.stringify({error:'Доступно только в локальном окне мастера.'})); return; }
          if (body !== '{}') { res.writeHead(400, {'content-type':'application/json'}); res.end(JSON.stringify({error:'Некорректный запрос.'})); return; }
          if (url.pathname.endsWith('/status')) { Promise.all([checkOllama(),hasRecommendedModel()]).then(([ready,installed])=>{if(!res.destroyed){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ready,installed,windows:process.platform==='win32'}));}}); }
          else installOllama(res);
          return;
        }
        if (url.pathname === '/api/assistant/install') {
          res.setHeader('cache-control', 'no-store');
          if (!isAssistantRequestLocal(req)) { res.writeHead(403, {'content-type':'application/json'}); res.end(JSON.stringify({error:'Установка доступна только в локальном окне мастера.'})); return; }
          if (body !== '{}') { res.writeHead(400, {'content-type':'application/json'}); res.end(JSON.stringify({error:'Некорректный запрос.'})); return; }
          pullRecommendedModel(res);
          return;
        }
        if (url.pathname === '/api/assistant') {
          res.setHeader('cache-control', 'no-store');
          res.setHeader('content-type', 'application/json; charset=utf-8');
          if (!isAssistantRequestLocal(req)) { res.writeHead(403); res.end(JSON.stringify({error:'Помощник доступен только в локальном окне мастера.'})); return; }
          if (body.length > 70000) { res.writeHead(413); res.end(JSON.stringify({error:'Запрос слишком большой.'})); return; }
          assistantRequest(body,res).then(text=>{if(!res.destroyed){res.writeHead(200);res.end(JSON.stringify({text}));}}).catch(e=>{if(!res.destroyed){res.writeHead(400);res.end(JSON.stringify({error:e.name === 'SyntaxError' ? 'Некорректный запрос.' : String(e.message || 'Ошибка помощника.')}));}});
          return;
        }
        if (url.pathname === '/api/update') {
          // Установку заказывает только окно приложения на этой машине.
          // Секрет лаунчера сюда передать нельзя: он живёт в памяти .exe и
          // в браузерную страницу не попадает (из-за этого обновление из
          // приложения не запускалось вовсе — «доступно только в приложении»).
          // Поэтому проверяем то, что отличает окно от чужого клиента:
          // режим --host, запрос с этого компьютера и Origin этой же страницы.
          if (!HOST_MODE || !isLocalRequest(req)) {
            res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'обновление доступно только в приложении' }));
            return;
          }
          handleUpdate(body, res);
          return;
        }
        if (!ROOM.http(req.method, url, body, res)) notFound(res);
      });
      return;
    }
    if (url.pathname === '/api/license-device') {
      // Код выдаётся только локальному настольному окну, не игрокам по LAN.
      res.setHeader('cache-control', 'no-store');
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (!HOST_MODE || !isLocalRequest(req)) { res.writeHead(403); res.end(JSON.stringify({ error: 'local only' })); return; }
      if (process.platform !== 'win32') { res.writeHead(200); res.end(JSON.stringify({ kind: 'other' })); return; }
      try {
        const output = execFileSync('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
        const guid = output.match(/MachineGuid\s+REG_\w+\s+([0-9a-f-]+)/i)?.[1]?.toLowerCase();
        if (!guid) throw new Error('MachineGuid missing');
        const digest = createHash('sha256').update('EmberKeeper device v1:W:' + guid).digest('hex').slice(0, 32).toUpperCase();
        res.writeHead(200); res.end(JSON.stringify({ kind: 'windows', code: `EK1-W-${digest}` }));
      } catch { res.writeHead(200); res.end(JSON.stringify({ kind: 'windows', code: null })); }
      return;
    }
    if (url.pathname === '/api/context') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({
        app: 'emberkeeper', version: VERSION, host: HOST_MODE,
        platform: process.platform, arch: process.arch, canUpdate: HOST_MODE && process.platform === 'win32',
      }));
      return;
    }
    if (url.pathname === '/api/info') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(ROOM.info({ ips: lanIPs() })));
      return;
    }
    if (!ROOM.http(req.method, url, '', res)) notFound(res);
    return;
  }
  if (url.pathname === '/player.html' || url.pathname === '/play' || url.pathname === '/app') {
    // /player.html — зеркало стола, /play и /app — приложение игрока
    const name = url.pathname === '/player.html' ? 'player.html' : 'app.html';
    const file = path.join(__dirname, name);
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

// ---------------- обновление приложения ----------------
// Просто запускаем свой же EmberKeeper.exe с флагом --apply-update: он сам
// скачает новый установщик, проверит его и переустановит поверх, сохранив данные.
function handleUpdate(body, res) {
  let plan = {};
  try { plan = JSON.parse(body || '{}') || {}; } catch { plan = {}; }
  const exe = process.execPath;                       // это встроенный node.exe
  const launcher = path.join(path.dirname(exe), 'EmberKeeper.exe');
  const reply = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };
  if (process.platform !== 'win32') return reply(400, { ok: false, error: 'обновление поддерживается в Windows' });
  if (!fs.existsSync(launcher)) return reply(400, { ok: false, error: 'рядом нет EmberKeeper.exe — обновитесь вручную' });
  const link = String(plan.url || '');
  if (!/^https:\/\/github\.com\/S0AR1NDragon\/EmberKeeper\/releases\/download\/[\w.\-]+\/[\w.\-]+\.exe$/i.test(link)) {
    return reply(400, { ok: false, error: 'ссылка на установщик не с официального релиза' });
  }
  try {
    const args = ['--apply-update', `--update-url=${plan.url}`, `--update-sha256=${plan.sha256 || ''}`, `--update-version=${plan.version || ''}`];
    const child = spawn(launcher, args, { detached: true, stdio: 'ignore', cwd: path.dirname(launcher) });
    child.unref();
    console.log('обновление: передан запуск ' + launcher + ' ' + args.join(' '));
    // сообщаем оболочке, что уход сервера — намеренный: она закроет окно и не покажет ошибку
    if (STOP_FLAG) { try { fs.writeFileSync(STOP_FLAG, args.join('\n')); } catch { } }
    reply(200, { ok: true, started: true });
    // сервер должен освободить порт, чтобы приложение перезапустилось чисто
    setTimeout(() => process.exit(0), 1200);
  } catch (e) {
    reply(500, { ok: false, error: String(e?.message || e) });
  }
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'not found' }));
}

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

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://local');
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  ROOM.attach(req, socket, url);
});

// heartbeat: пинг всем, чтобы мёртвые соединения отваливались
setInterval(() => {
  for (const c of ROOM.clients) {
    try { if (c.socket.writable) c.socket.write(Buffer.from([0x89, 0x00])); } catch { }
  }
}, 25000).unref?.();

server.on('error', (err) => {
  // порт занят — это самая частая причина «сервер не запустился»
  if (err && err.code === 'EADDRINUSE') {
    if (QUIET) console.log(JSON.stringify({ ready: false, error: 'port-busy', port: PORT }));
    console.error(`порт ${PORT} уже занят другим процессом. Закройте старый EmberKeeper или укажите другой порт: node server.mjs --port 8090`);
    process.exit(2);
  }
  if (err && err.code === 'EACCES') {
    if (QUIET) console.log(JSON.stringify({ ready: false, error: 'port-denied', port: PORT }));
    console.error(`нет прав на порт ${PORT} — выберите порт выше 1024`);
    process.exit(4);
  }
  console.error('ошибка сервера: ' + (err?.stack || err));
  process.exit(3);
});

// ни одна ошибка не должна выглядеть как «упал с кодом 1» без объяснений
process.on('uncaughtException', (err) => {
  console.error('необработанная ошибка:\n' + (err?.stack || err));
  if (QUIET) console.log(JSON.stringify({ ready: false, error: 'crash', message: String(err?.message || err) }));
  process.exit(3);
});
process.on('unhandledRejection', (err) => {
  console.error('необработанный отказ промиса:\n' + (err?.stack || err));
  process.exit(3);
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = lanIPs();
  if (QUIET) {
    // машиночитаемая строка для настольного приложения: по ней оно узнаёт,
    // что сервер поднялся, и какой адрес давать игрокам
    console.log(JSON.stringify({
      ready: true, port: PORT, invite: INVITE, version: VERSION,
      local: `http://localhost:${PORT}/`,
      players: ips.map((ip) => `http://${ip.address}:${PORT}/app`),
      mirror: ips.map((ip) => `http://${ip.address}:${PORT}/player.html`),
    }));
    return;
  }
  console.log('');
  console.log('  \x1b[1m\x1b[33m🔥 EmberKeeper · живой стол\x1b[0m');
  console.log('');
  console.log('  \x1b[1mКод приглашения:\x1b[0m \x1b[33m' + INVITE + '\x1b[0m');
  console.log('  \x1b[1mЛокально:\x1b[0m  http://localhost:' + PORT);
  for (const ip of ips) console.log('  \x1b[1mПо сети:\x1b[0m   http://' + ip.address + ':' + PORT + '/player.html');
  console.log('');
  console.log('  \x1b[90mМастер: «Стол» → «LAN» → введите адрес и код.');
  console.log('  Игроки открывают /app (или приложение EmberKeeper Player) и вводят код.');
  console.log('  Ctrl+C — остановить.\x1b[0m');
  console.log('');
  if (OPEN_PLAYER) {
    const target = ips.length ? `http://${ips[0].address}:${PORT}/app` : `http://localhost:${PORT}/app`;
    console.log('  \x1b[1mПриложение игрока:\x1b[0m ' + target);
  }
});

process.on('SIGINT', () => {
  console.log('\nсервер остановлен');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
});
