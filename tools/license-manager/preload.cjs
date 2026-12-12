const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('revocationPublisher', {
  installCli: () => ipcRenderer.invoke('revocations:install-cli'),
  login: () => ipcRenderer.invoke('revocations:login'),
  read: () => ipcRenderer.invoke('revocations:read'),
  publish: (text, sha) => ipcRenderer.invoke('revocations:publish', { text, sha }),
});
