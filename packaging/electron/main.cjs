// ============================================================
// EmberKeeper · Electron-обёртка (десктоп Windows/Linux/macOS)
// Запускает штатный server.mjs на свободном порту и показывает
// его в окне. Внешних зависимостей, кроме electron, нет.
// ============================================================

const { app, BrowserWindow, Menu, shell, dialog, nativeTheme } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');

// Запросы строго на 127.0.0.1 и в обход системного прокси/VPN: иначе
// «localhost» может уйти в прокси и повиснуть (та же беда, что в лаунчере).
const loopback = { host: '127.0.0.1', family: 4, agent: false };
function httpGetJson(url, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const req = http.get(url, loopback, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => { try { finish(JSON.parse(body)); } catch { finish(null); } });
    });
    req.setTimeout(timeoutMs, () => { req.destroy(); finish(null); });
    req.on('error', () => finish(null));
  });
}

const ROOT = path.join(__dirname, '..');           // каталог с server.mjs
let serverProc = null;
let hostToken = '';
let win = null;
let baseUrl = null;

/* ---------- порт ---------- */

function freePort(preferred = 8080) {
  return new Promise((resolve) => {
    let port = preferred;
    const tryOnce = () => {
      const srv = net.createServer();
      srv.once('error', () => { port += 1; if (port < preferred + 40) tryOnce(); else resolve(preferred); });
      srv.once('listening', () => srv.close(() => resolve(port)));
      srv.listen(port, '127.0.0.1');
    };
    tryOnce();
  });
}

/* ---------- сервер ---------- */

function startServer(port) {
  return new Promise((resolve, reject) => {
    const serverJs = path.join(ROOT, 'server.mjs');
    if (!fs.existsSync(serverJs)) return reject(new Error('server.mjs не найден рядом с приложением'));
    // секрет окна: команду «обнови себя» сервер принимает только от нас
    hostToken = crypto.randomBytes(16).toString('hex');
    serverProc = spawn(process.env.EMBERKEEPER_NODE || 'node', [serverJs, '--port', String(port), '--quiet', '--host', '--token', hostToken], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let settled = false;
    let log = '';
    serverProc.stdout.on('data', (d) => {
      log += d.toString();
      if (!settled && log.includes('"ready":true')) { settled = true; resolve(`http://127.0.0.1:${port}/`); }
    });
    serverProc.stderr.on('data', (d) => { log += d.toString(); });
    serverProc.on('exit', (code) => {
      if (!settled) { settled = true; reject(new Error(`сервер завершился (код ${code}).\n${log.slice(0, 500)}`)); }
    });
    setTimeout(() => {
      if (settled) return;
      // на случай, если stdout не поймали — проверяем HTTP напрямую, без прокси
      httpGetJson(`http://127.0.0.1:${port}/api/info`).then((info) => {
        if (!settled && info) { settled = true; resolve(`http://127.0.0.1:${port}/`); }
      });
    }, 1500);
    setTimeout(() => {
      if (!settled) { settled = true; reject(new Error(`сервер не поднялся за 15 с.\n${log.slice(0, 500)}`)); }
    }, 15000);
  });
}

/* ---------- окно ---------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0b0806',
    title: 'EmberKeeper',
    icon: path.join(ROOT, 'assets', 'img', 'logo-512.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => win.show());

  // окно никогда не должно остаться тёмным: любая ошибка страницы видна в нём
  const showFailure = (text) => {
    if (!win || win.isDestroyed()) return;
    const html = `<!doctype html><meta charset="utf-8"><style>
      body{margin:0;height:100vh;display:grid;place-items:center;background:#0e0b09;color:#f3e8d6;
           font:14px/1.55 'Segoe UI',system-ui,sans-serif}
      .b{max-width:560px;padding:26px;border:1px solid #33291f;border-radius:14px;background:#191410}
      h1{margin:0 0 10px;font-size:19px;color:#f0c27b} pre{white-space:pre-wrap;color:#cbb9a2;font-size:12px;
      max-height:260px;overflow:auto;background:#14100d;padding:10px;border-radius:8px}
      button{margin-top:14px;background:#cf8a3e;color:#2a1808;border:0;border-radius:9px;padding:9px 16px;font:700 13px sans-serif;cursor:pointer}
      p{margin:6px 0;color:#cbb9a2}</style>
      <div class="b"><h1>EmberKeeper не смог открыть интерфейс</h1>
      <p>Приложение запустилось, но страница не загрузилась. Ниже — причина.</p>
      <pre>${String(text).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre>
      <p>Если ошибка повторяется, нажмите «Открыть в браузере» в меню «EmberKeeper».</p>
      <button onclick="location.reload()">Перезагрузить</button></div>`;
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  };

  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    // -3 = ERR_ABORTED, обычно навигация внутри приложения, это не сбой
    if (code === -3) return;
    showFailure(`Не удалось загрузить ${url || baseUrl}\n${desc} (код ${code})`);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    showFailure(`Окно приложения было закрыто системой: ${details.reason}.\nПопробуйте открыть программу снова.`);
  });

  // внешние ссылки — в системный браузер, не в приложении
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && !url.startsWith(baseUrl)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });

  win.webContents.on('will-navigate', (e, url) => {
    if (baseUrl && !url.startsWith(baseUrl)) { e.preventDefault(); shell.openExternal(url); }
  });

  // F11 — полный экран, Ctrl+Shift+I — инструменты разработчика
  win.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); event.preventDefault(); }
    if (input.control && input.shift && input.key.toLowerCase() === 'i') { win.webContents.toggleDevTools(); event.preventDefault(); }
  });

  win.loadURL(baseUrl + (process.platform === 'win32' ? '?licenseDesktop=1' : ''));
}

function buildMenu(playersUrl) {
  const template = [
    {
      label: 'EmberKeeper',
      submenu: [
        { label: 'Открыть экран игроков', click: () => playersUrl && shell.openExternal(playersUrl) },
        { label: 'Открыть в браузере', click: () => baseUrl && shell.openExternal(baseUrl) },
        { type: 'separator' },
        { role: 'reload', label: 'Обновить' },
        { role: 'toggleDevTools', label: 'Инструменты разработчика' },
        { type: 'separator' },
        { role: 'quit', label: 'Выход' },
      ],
    },
    {
      label: 'Вид',
      submenu: [
        { role: 'resetZoom', label: 'Обычный масштаб' },
        { role: 'zoomIn', label: 'Крупнее' },
        { role: 'zoomOut', label: 'Мельче' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Полный экран' },
      ],
    },
    {
      label: 'Помощь',
      submenu: [
        {
          label: 'О приложении',
          click: () => dialog.showMessageBox(win, {
            type: 'info',
            title: 'EmberKeeper',
            message: `EmberKeeper ${app.getVersion()}`,
            detail: 'Компаньон мастера D&D 5e. Работает офлайн: данные кампаний хранятся локально.\n\nLAN-стол и экран игроков доступны, пока приложение запущено.',
            buttons: ['Понятно'],
          }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- жизненный цикл ---------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';
    try {
      const port = await freePort(8080);
      baseUrl = await startServer(port);

      // узнаём адрес экрана игроков для меню
      let playersUrl = null;
      try {
        const info = await httpGetJson(`${baseUrl}api/info`);
        const ip = info?.ips?.[0]?.address;
        playersUrl = ip ? `http://${ip}:${port}/player.html` : null;
      } catch { }

      createWindow();
      buildMenu(playersUrl);
      if (playersUrl) win.setTitle(`EmberKeeper — игроки: ${playersUrl}`);
    } catch (err) {
      dialog.showErrorBox('EmberKeeper не запустился',
        `${err.message}\n\nУбедитесь, что установлен Node.js 18+ (nodejs.org), либо запустите index.html в браузере.`);
      app.quit();
    }
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    try { if (serverProc && !serverProc.killed) serverProc.kill(); } catch { }
  });
}
