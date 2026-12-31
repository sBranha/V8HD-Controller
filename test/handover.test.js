'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { handOver } = require('../src/handover');
const make = (v) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ho-')); fs.mkdirSync(d + '/MacOS'); if (v) fs.writeFileSync(d + '/Info.plist', '<dict><key>CFBundleShortVersionString</key>\n\t<string>' + v + '</string></dict>'); return d + '/MacOS/App'; };
const app = (v, packed = true) => ({ isPackaged: packed, did: [], getVersion: () => v, relaunch() { this.did.push('relaunch'); }, quit() { this.did.push('quit'); } });
test('a different version was put in its place: closes and opens that one', () => { const a = app('1.0.0'); assert.equal(handOver(a, make('1.0.1'), 'darwin'), true); assert.deepEqual(a.did, ['relaunch', 'quit']); });
test('nothing changed, can’t tell, or not a Mac: stays', () => { for (const [v, o, p] of [['1.0.0', 'darwin', true], ['', 'darwin', true], ['1.0.1', 'win32', true], ['1.0.1', 'darwin', false]]) { const a = app('1.0.0', p); assert.equal(handOver(a, make(v), o), false); assert.deepEqual(a.did, []); } });
