'use strict';
// There's no paid Apple account, so the finished Mac app signs itself. Without a whole signature, a Mac calls the download "damaged".
const { execFileSync } = require('child_process');
const path = require('path');
exports.default = async (c) => {
  if (c.electronPlatformName !== 'darwin' || /-temp$/.test(c.appOutDir)) return; // the two halves of a universal app are signed once they're joined
  const app = path.join(c.appOutDir, c.packager.appInfo.productFilename + '.app');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' }); // stops the build if it isn't whole
};
