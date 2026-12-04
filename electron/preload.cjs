const { contextBridge, ipcRenderer } = require('electron');

// Launcher-API
contextBridge.exposeInMainWorld('launcher', {
  info: () => ipcRenderer.invoke('info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
  play: () => ipcRenderer.send('play'),
  check: () => ipcRenderer.send('check'),
  download: () => ipcRenderer.send('download'),
  install: () => ipcRenderer.send('install'),
  minimize: () => ipcRenderer.send('minimize'),
  quit: () => ipcRenderer.send('quit'),
  open: (url) => ipcRenderer.send('open', url),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, s) => cb(s)),
});

// Spiel-API (siehe src/platform/Platform.ts)
contextBridge.exposeInMainWorld('rltNative', {
  isElectron: true,
  quitToLauncher: () => ipcRenderer.send('to-launcher'),
  quit: () => ipcRenderer.send('quit'),
  toggleFullscreen: () => ipcRenderer.send('fullscreen'),
});
