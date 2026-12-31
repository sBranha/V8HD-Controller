'use strict';
// Real .dmg, real swap. Only on a Mac.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { execSync, spawn } = require('child_process');
const { stage, swap, isStaged, folder } = require('../src/mac-install');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('copies first, swaps after it closes, and opens the new one', { skip: process.platform !== 'darwin' }, async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-')), mark = d + '/opened', A = d + '/Apps/Test Thing.app';
  const make = (to, v) => { fs.mkdirSync(to + '/Contents/MacOS', { recursive: true }); fs.writeFileSync(to + '/Contents/Info.plist', `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>go</string><key>CFBundleIdentifier</key><string>com.test.thing${process.pid}</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>${v}</string></dict></plist>`); fs.writeFileSync(to + '/Contents/MacOS/go', `#!/bin/sh\necho ${v} >> "${mark}"\n`, { mode: 0o755 }); };
  const ver = () => /ShortVersionString<\/key><string>([^<]+)/.exec(fs.readFileSync(A + '/Contents/Info.plist', 'utf8'))[1];
  make(A, '1.0.0'); make(d + '/img/Test Thing.app', '1.0.1'); execSync(`hdiutil create -quiet -volname T -srcfolder "${d}/img" -format UDZO "${d}/new.dmg"`);
  assert.equal(await stage(d + '/nothing.dmg', A, '1.0.1'), false); assert.equal(fs.existsSync(folder(A)), false); assert.equal(ver(), '1.0.0');
  assert.equal(await stage(d + '/new.dmg', A, '1.0.1'), true); assert.equal(ver(), '1.0.0'); assert.equal(isStaged(A, '1.0.1'), true); assert.equal(isStaged(A, '1.0.2'), false);
  const app = spawn('/bin/sleep', ['60']); swap(A, app.pid); await wait(1500); assert.equal(ver(), '1.0.0', 'waits for it to close'); const t = Date.now(); app.kill(); for (let i = 0; i < 80 && !fs.existsSync(mark); i++) await wait(250);
  assert.equal(ver(), '1.0.1'); assert.equal(fs.readFileSync(mark, 'utf8').trim(), '1.0.1'); await wait(800); assert.equal(fs.existsSync(folder(A)), false, 'nothing left behind'); console.log('swapped and open in ' + (Date.now() - t) + ' ms');
});
