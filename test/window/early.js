// Brought to the front while it's still starting: node test/window/early.js   (needs playwright-core and electron)
const path = require('path'), fs = require('fs'), os = require('os');
if (process.versions.electron) {
  const { app, BrowserWindow, dialog } = require('electron'), errs = []; process.on('uncaughtException', (e) => errs.push(e.message)); dialog.showErrorBox = (a, b) => errs.push(b);
  const on = app.whenReady.bind(app); let first = true; app.whenReady = () => { const p = on(); if (first) { first = false; p.then(() => app.emit('activate')); } return p; };
  app.setAppPath && app.setAppPath(path.join(__dirname, '..', '..')); require('../../src/main.js'); app.emit('activate'); for (const t of [0, 5, 20, 60, 150]) setTimeout(() => app.emit('activate'), t);
  setTimeout(() => { const n = BrowserWindow.getAllWindows().length; console.log((errs.length ? 'FAIL ' : 'PASS ') + 'no errors ' + errs.join(' / ')); console.log((n === 1 ? 'PASS ' : 'FAIL ') + 'just one window: ' + n); app.exit(errs.length || n !== 1 ? 1 : 0); }, 9000);
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v8e-')); fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ mode: 'host', hostName: 'Test', port: 8792, demo: true, startAtLogin: false }));
  const r = require('child_process').spawnSync(require('electron'), [__filename, '--user-data-dir=' + dir, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { stdio: 'inherit' }); process.exit(r.status === null ? 1 : r.status);
}
