'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { compareVersions, evaluate } = require('../src/update-check');

const release = (tag, names) => ({
  tag_name: tag,
  body: 'notes',
  assets: names.map((n) => ({ name: n, browser_download_url: 'https://x/' + n, size: 10, state: 'uploaded' })),
});

test('version compare', () => {
  assert.strictEqual(compareVersions('1.5.1', '1.5.0'), 1);
  assert.strictEqual(compareVersions('v1.10.0', '1.9.9'), 1);
  assert.strictEqual(compareVersions('1.5.0', '1.5.0'), 0);
  assert.strictEqual(compareVersions('1.4.3', '1.5.0'), -1);
});

test('finds the V-8HD file for each computer', () => {
  const r = release('v1.6.0', ['V8HD-Controller-Setup-1.6.0.exe', 'V8HD-Controller-1.6.0.dmg', 'V8HD-Controller-Android-1.6.0.apk']);
  assert.match(evaluate(r, '1.5.0', 'win32').asset.name, /Setup-1\.6\.0\.exe$/);
  assert.match(evaluate(r, '1.5.0', 'darwin').asset.name, /1\.6\.0\.dmg$/);
  assert.match(evaluate(r, '1.5.0', 'android').asset.name, /\.apk$/);
  assert.strictEqual(evaluate(r, '1.6.0', 'win32'), null);
  // Never picks up the GoStream Remote app's files
  assert.strictEqual(evaluate(release('v9.0.0', ['GoStream-Remote-Setup-9.0.0.exe']), '1.5.0', 'win32'), null);
});
