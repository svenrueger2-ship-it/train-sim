// Windows-App: Launcher-Fenster mit Auto-Update (GitHub Releases) und Spielfenster.
const { app, BrowserWindow, ipcMain, shell, protocol, net, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch { /* Entwicklungsmodus ohne Updater */ }

const DIST = path.join(__dirname, '..', 'dist');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'launcher-settings.json');
const DEFAULTS = { fullscreen: true, quality: 'high', autoUpdate: true };

let launcher = null;
let gameWin = null;
let updateState = { state: 'idle' };

function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) }; } catch { return { ...DEFAULTS }; }
}
function saveSettings(s) {
  try { fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true }); fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(s, null, 2)); } catch { /* */ }
}

// Eigenes Protokoll app:// – damit laufen ES-Module, fetch und localStorage wie im Web.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on('second-instance', () => { const w = gameWin ?? launcher; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });

function sendUpdate(patch) {
  updateState = { ...updateState, ...patch };
  launcher?.webContents.send('update', updateState);
}

function setupUpdater() {
  if (!autoUpdater) { sendUpdate({ state: 'unavailable', message: 'Updater nicht verfügbar' }); return; }
  if (!app.isPackaged) { sendUpdate({ state: 'dev', message: 'Entwicklungsversion – Updates nur in der installierten App' }); return; }
  autoUpdater.autoDownload = loadSettings().autoUpdate;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sendUpdate({ state: 'checking' }));
  autoUpdater.on('update-available', (i) => sendUpdate({ state: autoUpdater.autoDownload ? 'downloading' : 'available', version: i.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => sendUpdate({ state: 'latest' }));
  autoUpdater.on('download-progress', (p) => sendUpdate({ state: 'downloading', percent: p.percent, speed: p.bytesPerSecond, transferred: p.transferred, total: p.total }));
  autoUpdater.on('update-downloaded', (i) => sendUpdate({ state: 'ready', version: i.version, percent: 100 }));
  autoUpdater.on('error', (e) => sendUpdate({ state: 'error', message: String(e?.message ?? e).split('\n')[0] }));
}
function checkUpdates() {
  if (autoUpdater && app.isPackaged) autoUpdater.checkForUpdates().catch((e) => sendUpdate({ state: 'error', message: String(e?.message ?? e).split('\n')[0] }));
}

function createLauncher() {
  launcher = new BrowserWindow({
    width: 1000, height: 620, resizable: false, frame: false, show: false, backgroundColor: '#0f1318',
    title: 'Railway & Logistics Tycoon', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  launcher.loadFile(path.join(__dirname, 'launcher.html'));
  launcher.once('ready-to-show', () => launcher.show());
  launcher.webContents.on('did-finish-load', () => { sendUpdate({}); checkUpdates(); });
  launcher.on('closed', () => { launcher = null; if (!gameWin) app.quit(); });
}

function createGame() {
  const s = loadSettings();
  gameWin = new BrowserWindow({
    width: 1600, height: 900, fullscreen: !!s.fullscreen, show: false, backgroundColor: '#0f1318',
    title: 'Railway & Logistics Tycoon', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  gameWin.loadURL(`app://game/index.html?quality=${encodeURIComponent(s.quality)}`);
  gameWin.once('ready-to-show', () => { gameWin.show(); launcher?.close(); });
  gameWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  gameWin.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') gameWin.setFullScreen(!gameWin.isFullScreen());
    if (input.type === 'keyDown' && input.key === 'F12' && input.control && input.shift) gameWin.webContents.toggleDevTools();
  });
  gameWin.on('closed', () => { gameWin = null; if (!launcher) app.quit(); });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let p = path.normalize(path.join(DIST, decodeURIComponent(u.pathname)));
    if (!p.startsWith(DIST)) return new Response('Forbidden', { status: 403 });
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(DIST, 'index.html');
    return net.fetch(pathToFileURL(p).toString());
  });
  setupUpdater();
  createLauncher();
});
app.on('window-all-closed', () => app.quit());

ipcMain.handle('info', () => ({ version: app.getVersion(), packaged: app.isPackaged, platform: process.platform, update: updateState }));
ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:set', (_e, s) => { const n = { ...loadSettings(), ...s }; saveSettings(n); if (autoUpdater) autoUpdater.autoDownload = n.autoUpdate; return n; });
ipcMain.on('play', () => { if (!gameWin) createGame(); });
ipcMain.on('check', () => checkUpdates());
ipcMain.on('download', () => { if (autoUpdater && app.isPackaged) autoUpdater.downloadUpdate().catch(() => {}); });
ipcMain.on('install', () => { if (autoUpdater && updateState.state === 'ready') { setImmediate(() => autoUpdater.quitAndInstall(false, true)); } });
ipcMain.on('minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
ipcMain.on('quit', () => app.quit());
ipcMain.on('to-launcher', () => { if (!launcher) createLauncher(); gameWin?.close(); });
ipcMain.on('fullscreen', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.setFullScreen(!w.isFullScreen()); });
ipcMain.on('open', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
