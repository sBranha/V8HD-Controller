'use strict';
/*
 * Updating on a Mac, in two parts. The slow part (copying the new app out of the .dmg, minutes on an old Mac) happens
 * while the app is still running. Then "Restart and update" only has to swap the two, so there's no gap for somebody
 * to open the old one in.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { installed } = require('./handover');

const COPY = [
  'DMG="$1"; TO="$2"; NAME="$3"; MNT="$(mktemp -d)"; rm -rf "$TO"; mkdir -p "$TO" || exit 1; R=1',
  'if hdiutil attach -nobrowse -noautoopen -readonly -quiet -mountpoint "$MNT" "$DMG"; then',
  '  SRC="$(ls -d "$MNT"/*.app | head -1)"',
  '  [ -n "$SRC" ] && ditto "$SRC" "$TO/$NAME" && R=0',
  '  hdiutil detach "$MNT" -quiet || hdiutil detach "$MNT" -force -quiet',
  'fi',
  '[ $R = 0 ] && xattr -dr com.apple.quarantine "$TO/$NAME" 2>/dev/null',
  '[ $R = 0 ] && touch "$TO/ok" || rm -rf "$TO"',
  'exit $R',
].join('\n');

const SWAP = [
  'PID="$1"; NEW="$2"; APP="$3"; NAME="$(basename "$APP")"',
  'for i in $(seq 1 120); do kill -0 "$PID" 2>/dev/null || break; sleep 0.25; done',
  'kill -0 "$PID" 2>/dev/null && { kill "$PID"; sleep 2; kill -9 "$PID" 2>/dev/null; }',
  'if mv "$APP" "$NEW/old.app"; then mv "$NEW/$NAME" "$APP" || mv "$NEW/old.app" "$APP"; fi',
  'open "$APP"',
  'rm -rf "$NEW"',
].join('\n');

const folder = (appPath) => path.join(path.dirname(appPath), '.' + path.basename(appPath, '.app') + ' update');
const exeIn = (app) => path.join(app, 'Contents', 'MacOS', 'x');

/** true when that version is copied and waiting next to the app */
function isStaged(appPath, version) {
  const f = folder(appPath);
  return fs.existsSync(path.join(f, 'ok')) && installed(exeIn(path.join(f, path.basename(appPath)))) === version;
}
/** Copy the new app out of the .dmg, next to the one that's running. Never throws: false means do it the slow way. */
function stage(dmg, appPath, version) {
  if (isStaged(appPath, version)) return Promise.resolve(true);
  return new Promise((done) => {
    const p = spawn('/usr/bin/nice', ['-n', '10', '/bin/bash', '-c', COPY, 'copy', dmg, folder(appPath), path.basename(appPath)], { stdio: 'ignore' });
    p.once('error', () => done(false));
    p.once('exit', (c) => done(c === 0 && isStaged(appPath, version)));
  });
}
/** Swap them once this program has closed, and open the new one. */
function swap(appPath, pid) {
  spawn('/bin/bash', ['-c', SWAP, 'swap', String(pid), folder(appPath), appPath], { detached: true, stdio: 'ignore' }).unref();
}
module.exports = { stage, swap, isStaged, folder };
