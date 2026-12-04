'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const isLocal = location.protocol === 'file:';

const api = {
  isElectron: true,
  openSetup: () => ipcRenderer.send('app:openSetup'),
  // PTZ cameras in their own window
  openPanel: (id) => ipcRenderer.send('panel:open', id),
  dockPanel: (id) => ipcRenderer.send('panel:dock', id),
  getPanels: () => ipcRenderer.invoke('panel:list'),
  onPanels: (cb) => ipcRenderer.on('panel:list', (e, list) => cb(list)),
  // updates: { state: idle|checking|none|downloading|ready|error, version, percent, current }
  getUpdate: () => ipcRenderer.invoke('update:get'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => ipcRenderer.on('update:state', (e, st) => cb(st)),
};

if (isLocal) {
  Object.assign(api, {
    // setup screen
    getSetup: () => ipcRenderer.invoke('app:getSetup'),
    saveSetup: (s) => ipcRenderer.invoke('app:saveSetup', s),
    connectRemote: (t) => ipcRenderer.invoke('app:connectRemote', t),
    backToPanel: () => ipcRenderer.send('app:backToPanel'),
    onHosts: (cb) => ipcRenderer.on('app:hosts', (e, list) => cb(list)),
    // host control panel
    getHostInfo: () => ipcRenderer.invoke('host:info'),
    pushState: (state) => ipcRenderer.send('host:state', state),
    pushLog: (entry) => ipcRenderer.send('host:log', entry),
    saveDevice: (name) => ipcRenderer.send('host:device', name),
    onRemoteCmd: (cb) => ipcRenderer.on('host:cmd', (e, cmd, ip) => cb(cmd, ip)),
    pushFrame: (bytes) => ipcRenderer.send('host:frame', bytes),
    videoOff: () => ipcRenderer.send('host:videoOff'),
    saveVideoPrefs: (v) => ipcRenderer.send('host:videoPrefs', v),
    stillInputFixed: () => ipcRenderer.send('host:stillInputFixed'),
    onViewers: (cb) => ipcRenderer.on('host:viewers', (e, n) => cb(n)),
    camera: (cmd) => ipcRenderer.invoke('host:camera', cmd),
  });
}

contextBridge.exposeInMainWorld('v8app', api);
