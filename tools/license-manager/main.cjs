const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const repo = 'repos/S0AR1NDragon/EmberKeeper';
const branch = 'arena/31ed79ae-emberkeeper';
const filename = 'license-revocations.json';
function ghExecutable() {
  const windows = process.platform === 'win32' && process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'GitHub CLI', 'gh.exe');
  return windows && fs.existsSync(windows) ? windows : 'gh';
}
function gh(args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(ghExecutable(), args, { timeout: 30000, maxBuffer: 2 * 1024 * 1024, windowsHide: true, env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' } }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 'ENOENT') return reject(new Error('Не найден GitHub CLI. Установите GitHub CLI и войдите в GitHub на этом компьютере.'));
        const error = new Error('GitHub не ответил или нет доступа на запись. Проверьте интернет и вход в GitHub CLI.');
        error.http404 = /HTTP 404/.test(stderr || '');
        return reject(error);
      }
      resolve(stdout);
    });
    child.stdin.on('error', () => {});
    if (input) child.stdin.end(input); else child.stdin.end();
  });
}
async function readRemote() {
  const details = JSON.parse(await gh(['api', repo]));
  if (!details.permissions?.push) throw new Error('У этой учётной записи нет права записи в репозиторий EmberKeeper.');
  try {
    const response = JSON.parse(await gh(['api', '-X', 'GET', `${repo}/contents/${filename}`, '-f', `ref=${branch}`]));
    if (!/^[a-f0-9]{40}$/i.test(response.sha || '') || response.encoding !== 'base64' || typeof response.content !== 'string' || response.size > 512000) throw new Error('Неверный файл списка на GitHub.');
    return { sha: response.sha, text: Buffer.from(response.content.replace(/\s/g, ''), 'base64').toString('utf8') };
  } catch (error) {
    if (error.http404) return { sha: null, text: null };
    throw error;
  }
}
function assertSender(event) {
  if (event.senderFrame?.url !== require('node:url').pathToFileURL(path.join(__dirname, 'index.html')).href) throw new Error('Запрос не из окна программы.');
}
ipcMain.handle('revocations:install-cli', async (event) => { assertSender(event); await shell.openExternal('https://cli.github.com/'); });
ipcMain.handle('revocations:login', async (event) => {
  assertSender(event);
  if (process.platform !== 'win32') throw new Error('Вход из программы доступен только в Windows.');
  await gh(['--version']);
  // Одноразовый вход через официальное окно GitHub CLI и браузер.
  const executable = ghExecutable();
  const child = spawn('cmd.exe', ['/d', '/c', 'start', '""', '"' + executable + '"', 'auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'], { detached: true, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: true });
  child.on('error', () => {}); child.unref();
});
ipcMain.handle('revocations:read', async (event) => { assertSender(event); return readRemote(); });
ipcMain.handle('revocations:publish', async (event, payload) => {
  assertSender(event);
  if (!payload || typeof payload.text !== 'string' || Buffer.byteLength(payload.text) > 512000 || (payload.sha !== null && !/^[a-f0-9]{40}$/i.test(payload.sha || ''))) throw new Error('Неверный список для публикации.');
  const data = { message: 'Update signed license revocations', branch, content: Buffer.from(payload.text).toString('base64'), ...(payload.sha ? { sha: payload.sha } : {}) };
  await gh(['api', '-X', 'PUT', `${repo}/contents/${filename}`, '--input', '-'], JSON.stringify(data));
  return true;
});
app.setName('EmberKeeper Licenses');
app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 1200, height: 810, minWidth: 840, minHeight: 650, backgroundColor: '#15110f', title: 'EmberKeeper · Лицензии', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', e => e.preventDefault());
  window.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
