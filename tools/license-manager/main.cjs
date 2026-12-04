const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');
app.setName('EmberKeeper Licenses');
app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 1200, height: 810, minWidth: 840, minHeight: 650, backgroundColor: '#15110f', title: 'EmberKeeper · Лицензии', webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', e => e.preventDefault());
  window.loadFile(path.join(__dirname, 'index.html'));
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) app.quit(); });
});
app.on('window-all-closed', () => app.quit());
