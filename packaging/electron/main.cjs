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

const ROOT = path.join(__dirname, '..');           // каталог с server.mjs
let serverProc = null;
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
    serverProc = spawn(process.env.EMBERKEEPER_NODE || 'node', [serverJs, '--port', String(port), '--quiet'], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let settled = false;
    let log = '';
    serverProc.stdout.on('data', (d) => {
      log += d.toString();
      if (!settled && log.includes('"ready":true')) { settled = true; resolve(`http://localhost:${port}/`); }
    });
    serverProc.stderr.on('data', (d) => { log += d.toString(); });
    serverProc.on('exit', (code) => {
      if (!settled) { settled = true; reject(new Error(`сервер завершился (код ${code}).\n${log.slice(0, 500)}`)); }
    });
    setTimeout(() => {
      if (settled) return;
      // на случай, если stdout не поймали — проверяем HTTP напрямую
      http.get(`http://localhost:${port}/api/info`, (res) => {
        if (res.statusCode === 200 && !settled) { settled = true; resolve(`http://localhost:${port}/`); }
      }).on('error', () => {});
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

  win.loadURL(baseUrl);
}

function buildMenu(playersUrl) {
  const template = [
    {
      label: 'EmberKeeper',
      submenu: [
        { label: 'Открыть экран игроков', click: () => playersUrl && shell.openExternal(playersUrl) },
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
        playersUrl = await new Promise((resolve) => {
          http.get(`${baseUrl}api/info`, (res) => {
            let body = '';
            res.on('data', (c) => { body += c; });
            res.on('end', () => {
              try {
                const info = JSON.parse(body);
                const ip = info.ips?.[0]?.address;
                resolve(ip ? `http://${ip}:${port}/player.html` : null);
              } catch { resolve(null); }
            });
          }).on('error', () => resolve(null));
        });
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
