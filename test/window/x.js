// The X on the booth computer, in the real program: node test/window/x.js   (needs playwright-core)
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
let bad = 0; const ok = (n, v, x) => { if (!v) bad++; console.log((v ? 'PASS ' : 'FAIL ') + n + (v || x === undefined ? '' : ' -> ' + JSON.stringify(x))); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => { for (const e = Date.now() + ms; Date.now() < e; await wait(150)) if (await f().catch(() => 0)) return true; return false; };
const PORT = 8791, up = () => new Promise((r) => http.get({ host: '127.0.0.1', port: PORT, path: '/' }, (s) => { s.resume(); r(s.statusCode < 500); }).on('error', () => r(false)));
(async () => {
  const exe = process.argv[2] ? path.resolve(process.argv[2]) : require('electron'), app = process.argv[2] ? [] : [path.join(__dirname, '..', '..')], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v8-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ mode: 'host', hostName: 'Test', port: PORT, demo: true, startAtLogin: false }));
  const args = [...app, '--user-data-dir=' + dir, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], e = await _electron.launch({ executablePath: exe, args }), p = await e.firstWindow(); let gone = false; e.process().on('exit', () => (gone = true));
  ok('shares the switcher', await until(up)); await p.waitForLoadState(); const shown = () => e.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()).join());
  const speed = () => p.evaluate(() => new Promise((r) => { let c = 0; const t = setInterval(() => c++, 50); setTimeout(() => { clearInterval(t); r(c); }, 3000); }));
  ok('window is up', await until(async () => (await shown()) === 'true')); const base = await speed(); await e.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); ok('the X puts it away', await until(async () => (await shown()) === 'false')); await wait(1500);
  ok('still running, still shared', !gone && (await up())); const n = await speed(); ok('at full speed while it’s put away', n > 15 && n > base * 0.6 && !(await p.evaluate(() => document.hidden)), [base, n]);
  const two = spawn(exe, args, { stdio: 'ignore' }); ok('opening it again brings it back', await until(async () => (await shown()) === 'true')); two.kill();
  await e.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await until(async () => (await shown()) === 'false'); if (process.platform === 'darwin') { await e.evaluate(({ app }) => app.emit('activate')); ok('so does the Dock', await until(async () => (await shown()) === 'true')); }
  e.evaluate(({ app }) => app.quit()).catch(() => {}); ok('Quit really quits', await until(async () => gone)); ok('and stops sharing', !(await up()));
  // one that only controls another computer closes like it always did
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ mode: null })); const r = await _electron.launch({ executablePath: exe, args }); let done = false; r.process().on('exit', () => (done = true)); await r.firstWindow(); await wait(1500); r.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {}); ok('not the booth computer: the X closes it', await until(async () => done));
  console.log(bad ? bad + ' failed' : 'all good'); process.exit(bad ? 1 : 0);
})().catch((x) => { console.log('FAIL ' + x.stack); process.exit(1); });
