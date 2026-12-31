'use strict';
/*
 * V-8HD Controller - Electron main process.
 * Modes:
 *   host   - this computer is plugged into the V-8HD by USB. Controls it and
 *            shares control with other computers on the network.
 *   remote - this computer controls a host over the network.
 */
const { app, BrowserWindow, ipcMain, session, dialog, powerSaveBlocker, shell, screen, systemPreferences, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { createServer } = require('./server');
const cameras = require('./cameras');
const discovery = require('./discovery');
const { createUpdater } = require('./updater');

const UI_DIR = path.join(__dirname, '..', 'ui');
const DEFAULT_PORT = 8723;

const { handOver } = require('./handover'); // a newer one was put in its place while this one was running
let settings;
let started = false; // the first window is on its way up; until then a click on the Dock icon has nothing to bring back
let win = null;
let server = null;
let announcer = null;
let hostBrowser = null;
let hosts = [];
let sleepBlocker = null;
let quitting = false;
let tray = null;
let activePort = DEFAULT_PORT;
let hostReady = false; // the booth computer's network server is listening

// ---------- settings ----------
function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}
function loadSettings() {
  const defaults = {
    mode: null,
    hostName: 'Tech Booth',
    pin: '',
    port: DEFAULT_PORT,
    startAtLogin: true,
    labels: null,
    memLabels: null,
    stills: null,
    deviceName: '',
    demo: false,
    lastRemote: null,
    ptzOut: false,
    ptzBounds: null,
    toldTray: false,
    video: { deviceId: '', label: '', fps: 10, width: 640 },
  };
  try {
    return Object.assign(defaults, JSON.parse(fs.readFileSync(settingsFile(), 'utf8')));
  } catch (e) {
    return defaults;
  }
}
function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (e) {
    console.error('Could not save settings', e);
  }
}

// ---------- windows ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 500,
    backgroundColor: '#0e1014',
    title: 'V-8HD Controller ' + app.getVersion(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // This window runs the switcher and the shared picture, so it has to keep going while it's put away
      backgroundThrottling: false,
    },
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const u = new URL(url);
    const current = win.webContents.getURL();
    const sameOrigin = current && !current.startsWith('file:') && new URL(current).origin === u.origin;
    if (u.protocol !== 'file:' && !sameOrigin) e.preventDefault();
  });
  win.on('close', (e) => {
    if (quitting || settings.mode !== 'host') return;
    // The X puts the window away. The switcher and the other computers keep working.
    e.preventDefault();
    putAway();
  });
  win.on('closed', () => {
    win = null;
    closePtz();
  });
  // Put the PTZ window back if it was popped out last time
  win.webContents.on('did-finish-load', () => {
    if (settings.ptzOut && !ptzWin && !win.webContents.getURL().includes('setup')) setTimeout(openPtz, 300);
    notifyPanels();
  });
  return win;
}

// ---------- the X on the booth computer ----------
function putAway() {
  if (!win) return;
  if (win.isFullScreen()) {
    // a Mac can't hide a full-screen window until it has come back out
    win.once('leave-full-screen', () => win && win.hide());
    win.setFullScreen(false);
  } else win.hide();
  if (tray && !settings.toldTray) {
    settings.toldTray = true;
    saveSettings();
    tray.displayBalloon({ title: 'V-8HD Controller is still running', content: 'Click its icon by the clock to bring it back.', iconType: 'info' });
  }
}
function bringBack() {
  if (!win) return false;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return true;
}
function quitForReal() {
  const o = {
    type: 'question',
    buttons: ['Keep it running', 'Quit'],
    defaultId: 0,
    cancelId: 0,
    title: 'Quit V-8HD Controller?',
    message: 'Quit V-8HD Controller?',
    detail: 'Other computers and phones can’t control the switcher until it’s opened again.',
  };
  if (dialog.showMessageBoxSync(o) === 1) app.quit();
}
// Windows gets an icon by the clock. A Mac already has the Dock.
function makeTray() {
  if (tray || process.platform === 'darwin') return;
  const img = nativeImage.createFromPath(path.join(__dirname, 'tray-16.png'));
  img.addRepresentation({ scaleFactor: 2, buffer: nativeImage.createFromPath(path.join(__dirname, 'tray.png')).resize({ width: 32, height: 32, quality: 'best' }).toPNG() });
  tray = new Tray(img);
  tray.setToolTip('V-8HD Controller');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open V-8HD Controller', click: bringBack }, { type: 'separator' }, { label: 'Quit', click: quitForReal }]));
  tray.on('click', bringBack);
}

function showSetup(extra) {
  if (!win) createWindow();
  const q = extra ? { query: extra } : undefined;
  win.loadFile(path.join(UI_DIR, 'setup.html'), q);
}

// ---------- PTZ panel in its own window ----------
let ptzWin = null;
function panelOrigin() {
  if (settings.mode === 'host') return 'http://127.0.0.1:' + activePort;
  if (settings.lastRemote) return 'http://' + settings.lastRemote.address + ':' + settings.lastRemote.port;
  return null;
}
function notifyPanels() {
  if (win && !win.isDestroyed()) win.webContents.send('panel:list', ptzWin ? ['ptz'] : []);
}
function openPtz() {
  // The booth computer's window waits until its network server is up
  if (settings.mode === 'host' && !hostReady) return setTimeout(openPtz, 500);
  const origin = panelOrigin();
  if (!origin) return;
  if (ptzWin && !ptzWin.isDestroyed()) {
    if (ptzWin.isMinimized()) ptzWin.restore();
    ptzWin.focus();
    return;
  }
  const b = settings.ptzBounds || {};
  const opts = { width: b.width > 300 ? b.width : 560, height: b.height > 300 ? b.height : 820 };
  if (typeof b.x === 'number' && typeof b.y === 'number') {
    const onScreen = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x + 80 > a.x && b.x < a.x + a.width - 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 60;
    });
    if (onScreen) Object.assign(opts, { x: b.x, y: b.y });
  }
  ptzWin = new BrowserWindow(
    Object.assign(opts, {
      minWidth: 340,
      minHeight: 400,
      backgroundColor: '#0e1014',
      title: 'PTZ cameras · V-8HD Controller',
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
  );
  const pw = ptzWin;
  pw.on('page-title-updated', (e) => e.preventDefault());
  pw.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  pw.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin + '/')) e.preventDefault();
  });
  let t = null;
  const remember = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (pw.isDestroyed()) return;
      const r = pw.getNormalBounds ? pw.getNormalBounds() : pw.getBounds();
      settings.ptzBounds = { x: r.x, y: r.y, width: r.width, height: r.height };
      saveSettings();
    }, 400);
  };
  pw.on('move', remember);
  pw.on('resize', remember);
  pw.on('closed', () => {
    if (ptzWin === pw) ptzWin = null;
    // Closed by hand: dock it back. Closed because the app is quitting: keep it popped out for next time.
    if (!quitting) {
      settings.ptzOut = false;
      saveSettings();
    }
    notifyPanels();
  });
  // On the booth computer, hand the window the PIN after # (stays on this computer, never sent over the network)
  pw.loadURL(origin + '/?panel=ptz' + (settings.mode === 'host' && settings.pin ? '#pin=' + encodeURIComponent(settings.pin) : ''));
  settings.ptzOut = true;
  saveSettings();
  notifyPanels();
}
function closePtz() {
  if (ptzWin && !ptzWin.isDestroyed()) ptzWin.close();
}
const fromPanelScreen = (e) => {
  const u = (e.senderFrame && e.senderFrame.url) || '';
  const o = panelOrigin();
  return u.startsWith('file:') || !!(o && u.startsWith(o + '/'));
};
ipcMain.on('panel:open', (e, id) => fromPanelScreen(e) && id === 'ptz' && openPtz());
ipcMain.on('panel:dock', (e, id) => fromPanelScreen(e) && id === 'ptz' && closePtz());
ipcMain.handle('panel:list', (e) => (fromPanelScreen(e) && ptzWin ? ['ptz'] : []));

// ---------- updates ----------
let updater = null;
function sendUpdate(st) {
  if (win && !win.isDestroyed()) win.webContents.send('update:state', st);
}
// The booth screen (file://) and a remote computer's screen (loaded from the booth computer) may ask
const fromAppScreen = (e) => {
  const u = (e.senderFrame && e.senderFrame.url) || '';
  if (u.startsWith('file:')) return true;
  if (u.startsWith('http://127.0.0.1:' + activePort + '/')) return true;
  const r = settings && settings.lastRemote;
  return !!(r && u.startsWith('http://' + r.address + ':' + r.port + '/'));
};
ipcMain.handle('update:get', (e) => (fromAppScreen(e) && updater ? updater.get() : null));
ipcMain.handle('update:check', (e) => (fromAppScreen(e) && updater ? updater.check() : null));
ipcMain.handle('update:install', (e) => (fromAppScreen(e) && updater ? updater.install() : { ok: false }));

// ---------- PTZ cameras (VISCA over IP), sent from the booth computer ----------
function cameraCommand(cmd) {
  if (!cmd) return { ok: false };
  if (cmd.type === 'visca') {
    const err = cameras.sendVisca(String(cmd.ip || ''), cmd.port, cmd.proto === 'tcp' ? 'tcp' : 'udp', cmd.bytes);
    return err ? { ok: false, error: err } : { ok: true };
  }
  if (cmd.type === 'camhttp') return cameras.cameraHttp(String(cmd.ip || ''), String(cmd.path || ''));
  return { ok: false };
}

// ---------- host mode ----------
async function startHost() {
  createWindow();
  win.loadFile(path.join(UI_DIR, 'index.html'));

  server = createServer({
    uiDir: UI_DIR,
    version: app.getVersion(),
    getName: () => settings.hostName,
    getPin: () => settings.pin,
    onCommand: (cmd, ip) => {
      if (win && !win.isDestroyed()) win.webContents.send('host:cmd', cmd, ip);
    },
    onCamera: cameraCommand,
    onViewers: (count) => {
      if (win && !win.isDestroyed()) win.webContents.send('host:viewers', count);
    },
  });
  for (let i = 0; i < 6; i++) {
    try {
      activePort = await server.listen((settings.port || DEFAULT_PORT) + i);
      hostReady = true;
      break;
    } catch (e) {
      if (i === 5) {
        dialog.showErrorBox('Network sharing is off', 'Could not open a network port, so remote computers cannot connect. ' + e.message);
      }
    }
  }
  try {
    announcer = await discovery.startAnnouncer(() => ({
      name: settings.hostName,
      port: activePort,
      version: app.getVersion(),
    }));
  } catch (e) {
    console.error('Discovery announcer failed', e);
  }
  // Keep the computer from sleeping while it is the host (screen may still turn off)
  sleepBlocker = powerSaveBlocker.start('prevent-app-suspension');
  applyLoginItem();
}

function applyLoginItem() {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  try {
    app.setLoginItemSettings({ openAtLogin: settings.mode === 'host' && !!settings.startAtLogin });
  } catch (e) {}
}

// ---------- remote mode ----------
function probe(address, port) {
  return new Promise((resolve) => {
    const req = http.get({ host: address, port, path: '/api/info', timeout: 2500 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          const info = JSON.parse(body);
          resolve(info && info.app === 'v8hd-controller' ? info : null);
        } catch (e) {
          resolve(null);
        }
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

async function startRemote() {
  createWindow();
  try {
    hostBrowser = await discovery.startBrowser((list) => {
      hosts = list;
      if (win && !win.isDestroyed()) win.webContents.send('app:hosts', hosts);
    });
  } catch (e) {
    console.error('Discovery failed', e);
  }
  const last = settings.lastRemote;
  if (last && (await probe(last.address, last.port))) return openRemote(last.address, last.port);
  showSetup(last ? { error: 'Could not reach ' + (last.name || last.address) + '. Pick the booth computer below.' } : undefined);
}

function openRemote(address, port) {
  const url = 'http://' + address + ':' + port + '/';
  const onFail = (e, code, desc, failedUrl, isMainFrame) => {
    if (!isMainFrame) return;
    showSetup({ error: 'Could not reach the booth computer at ' + address + ':' + port + '. Is it on, with the app running?' });
  };
  win.webContents.once('did-fail-load', onFail);
  win.webContents.once('did-finish-load', () => win && win.webContents.removeListener('did-fail-load', onFail));
  win.loadURL(url);
}

// ---------- IPC ----------
function fromFile(e) {
  return e.senderFrame && e.senderFrame.url.startsWith('file:');
}

ipcMain.handle('app:getSetup', (e) => {
  if (!fromFile(e)) return null;
  return {
    version: app.getVersion(),
    platform: process.platform,
    settings: {
      mode: settings.mode,
      hostName: settings.hostName,
      pin: settings.pin,
      port: settings.port,
      startAtLogin: settings.startAtLogin,
      lastRemote: settings.lastRemote,
    },
    hosts,
    addresses: discovery.localAddresses(),
    activePort,
  };
});

ipcMain.handle('app:saveSetup', (e, s) => {
  if (!fromFile(e) || !s) return false;
  settings.mode = s.mode === 'remote' ? 'remote' : 'host';
  if (typeof s.hostName === 'string') settings.hostName = s.hostName.trim().slice(0, 40) || 'Tech Booth';
  if (typeof s.pin === 'string') settings.pin = s.pin.replace(/\D/g, '').slice(0, 8);
  if (s.port) settings.port = Math.min(65000, Math.max(1024, Number(s.port) || DEFAULT_PORT));
  settings.startAtLogin = !!s.startAtLogin;
  if (s.lastRemote && /^[a-zA-Z0-9.\-:]+$/.test(String(s.lastRemote.address || ''))) {
    settings.lastRemote = { address: String(s.lastRemote.address), port: Number(s.lastRemote.port) || DEFAULT_PORT };
  }
  saveSettings();
  quitting = true;
  app.relaunch();
  app.exit(0);
  return true;
});

ipcMain.handle('app:connectRemote', async (e, target) => {
  if (!fromFile(e) || !target) return { ok: false };
  const address = String(target.address || '').trim();
  const port = Number(target.port) || DEFAULT_PORT;
  if (!/^[a-zA-Z0-9.\-:]+$/.test(address)) return { ok: false, error: 'That address does not look right.' };
  const info = await probe(address, port);
  if (!info) return { ok: false, error: 'No V-8HD Controller host answered at ' + address + ':' + port + '.' };
  settings.lastRemote = { address, port, name: info.name };
  saveSettings();
  openRemote(address, port);
  return { ok: true };
});

ipcMain.on('app:openSetup', () => showSetup());
ipcMain.on('app:backToPanel', () => {
  if (!win) return;
  if (settings.mode === 'host') win.loadFile(path.join(UI_DIR, 'index.html'));
  else if (settings.lastRemote) openRemote(settings.lastRemote.address, settings.lastRemote.port);
});

ipcMain.handle('host:info', (e) => {
  if (!fromFile(e) || settings.mode !== 'host') return null;
  return {
    version: app.getVersion(),
    name: settings.hostName,
    labels: settings.labels,
    memLabels: settings.memLabels,
    cams: settings.cams,
    camPresets: settings.camPresets,
    stills: settings.stills,
    fixStillInput: !settings.stillInputFixed,
    deviceName: settings.deviceName,
    demo: settings.demo,
    port: activePort,
    addresses: discovery.localAddresses(),
    pinSet: !!settings.pin,
    video: settings.video,
    viewers: server ? server.viewerCount() : 0,
  };
});

ipcMain.handle('host:camera', (e, cmd) => (fromFile(e) ? cameraCommand(cmd) : { ok: false }));

ipcMain.on('host:frame', (e, data) => {
  if (!fromFile(e) || !server || !data) return;
  server.pushFrame(Buffer.from(data));
});

ipcMain.on('host:stillInputFixed', (e) => {
  if (!fromFile(e)) return;
  settings.stillInputFixed = true;
  saveSettings();
});

ipcMain.on('host:videoOff', (e) => {
  if (!fromFile(e) || !server) return;
  server.clearFrame();
});

ipcMain.on('host:videoPrefs', (e, v) => {
  if (!fromFile(e) || !v) return;
  settings.video = {
    deviceId: String(v.deviceId || '').slice(0, 200),
    label: String(v.label || '').slice(0, 200),
    fps: [5, 10, 15].includes(Number(v.fps)) ? Number(v.fps) : 10,
    width: [640, 960, 1280].includes(Number(v.width)) ? Number(v.width) : 640,
  };
  saveSettings();
});

ipcMain.on('host:state', (e, state) => {
  if (!fromFile(e) || !server || !state) return;
  server.broadcastState(state);
  let dirty = false;
  if (Array.isArray(state.labels) && JSON.stringify(state.labels) !== JSON.stringify(settings.labels)) {
    settings.labels = state.labels.slice(0, 8).map((s) => String(s).slice(0, 24));
    dirty = true;
  }
  if (Array.isArray(state.memLabels) && JSON.stringify(state.memLabels) !== JSON.stringify(settings.memLabels)) {
    settings.memLabels = state.memLabels.slice(0, 8).map((s) => String(s).slice(0, 16));
    dirty = true;
  }
  if (Array.isArray(state.cams) && JSON.stringify(state.cams) !== JSON.stringify(settings.cams)) {
    settings.cams = state.cams.slice(0, 12);
    dirty = true;
  }
  if (state.camPresets && typeof state.camPresets === 'object' && JSON.stringify(state.camPresets) !== JSON.stringify(settings.camPresets)) {
    settings.camPresets = state.camPresets;
    dirty = true;
  }
  if (state.stills) {
    const keep = {
      channel: Number(state.stills.channel) || 8,
      mode: ['cut', 'knob'].includes(state.stills.mode) ? state.stills.mode : 'auto',
      labels: (state.stills.labels || []).slice(0, 8).map((x) => String(x).slice(0, 16)),
      returnTo: Number(state.stills.returnTo) || 1,
    };
    if (JSON.stringify(keep) !== JSON.stringify(settings.stills)) {
      settings.stills = keep;
      dirty = true;
    }
  }
  if (typeof state.demo === 'boolean' && state.demo !== settings.demo) {
    settings.demo = state.demo;
    dirty = true;
  }
  if (dirty) saveSettings();
});

ipcMain.on('host:log', (e, entry) => {
  if (!fromFile(e) || !server || !entry) return;
  server.broadcastLog(entry);
});

ipcMain.on('host:device', (e, name) => {
  if (!fromFile(e)) return;
  settings.deviceName = String(name || '').slice(0, 100);
  saveSettings();
});

// ---------- app lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    bringBack();
  });

  app.whenReady().then(async () => {
    settings = loadSettings();
    updater = createUpdater({ onState: sendUpdate, beforeInstall: () => { quitting = true; } });
    updater.start();

    const isLocalFile = (url) => typeof url === 'string' && url.startsWith('file:');
    session.defaultSession.setPermissionRequestHandler(async (wc, permission, cb, details) => {
      const local = isLocalFile(details.requestingUrl || wc.getURL());
      if (permission === 'midi' || permission === 'midiSysex') return cb(local);
      if (permission === 'media') {
        // Video capture only (no microphone), only for the host's own page
        const types = details.mediaTypes || [];
        if (!local || types.includes('audio')) return cb(false);
        if (process.platform === 'darwin') {
          try {
            return cb(await systemPreferences.askForMediaAccess('camera'));
          } catch (e) {
            return cb(false);
          }
        }
        return cb(true);
      }
      cb(false);
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => {
      if (permission !== 'midi' && permission !== 'midiSysex' && permission !== 'media') return false;
      const url = (details && details.requestingUrl) || (wc && wc.getURL()) || origin || '';
      return isLocalFile(url) || origin === 'file://';
    });

    if (settings.mode === 'host') {
      makeTray();
      await startHost();
    } else if (settings.mode === 'remote') await startRemote();
    else showSetup({ first: '1' });
    started = true;
  });

  app.on('before-quit', () => {
    quitting = true;
    if (tray) tray.destroy();
    tray = null;
    if (updater) updater.stop();
    if (announcer) announcer.stop();
    if (hostBrowser) hostBrowser.stop();
    if (server) server.close();
    cameras.closeAll();
    if (sleepBlocker !== null && powerSaveBlocker.isStarted(sleepBlocker)) powerSaveBlocker.stop(sleepBlocker);
  });

  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => {
    // A Mac says this while it's still starting too, if something opens it and brings it to the front right away
    if (!started || handOver(app)) return;
    if (!bringBack()) {
      if (settings.mode === 'host') {
        createWindow();
        win.loadFile(path.join(UI_DIR, 'index.html'));
      } else if (settings.mode === 'remote' && settings.lastRemote) {
        createWindow();
        openRemote(settings.lastRemote.address, settings.lastRemote.port);
      } else showSetup();
    }
  });
}
