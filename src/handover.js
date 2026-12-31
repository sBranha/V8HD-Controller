'use strict';
/*
 * On a Mac an app can be put in place of one that's still running. Opening it then only brings the old one back.
 * So when this one is brought back, it looks at what's installed now. If that's a different version, it closes and
 * the new one opens. (On Windows the installer closes the old one.)
 */
const fs = require('fs');
const path = require('path');

/** The version of the app that's in the Applications folder right now, or '' */
function installed(exe) {
  try {
    const t = fs.readFileSync(path.join(path.dirname(exe), '..', 'Info.plist'), 'utf8');
    return (/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(t) || [])[1] || '';
  } catch (e) {
    return '';
  }
}

/** true if it's closing to let the newly installed one open */
function handOver(app, exe = process.execPath, os = process.platform) {
  if (os !== 'darwin' || !app.isPackaged) return false;
  const v = installed(exe);
  if (!v || v === app.getVersion()) return false;
  app.relaunch();
  app.quit();
  return true;
}
module.exports = { installed, handOver };
