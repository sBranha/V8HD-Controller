'use strict';
/*
 * Pure helpers for update checks (no Electron here, so tests can run them).
 * Every release on GitHub carries the Windows, Mac and Android files with one version number,
 * so one release updates everything.
 */

const REPO = 'sBranha/V8HD-Controller';
const LATEST_URL = 'https://api.github.com/repos/' + REPO + '/releases/latest';

/** "v1.4.10" -> [1,4,10]; anything odd -> null */
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || '').trim());
  return m ? [+m[1], +m[2], +m[3]] : null;
}

/** 1 if a is newer than b, -1 if older, 0 if the same (or unreadable) */
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

const PATTERNS = {
  win32: /^V8HD-Controller-Setup-.*\.exe$/i,
  darwin: /^V8HD-Controller-.*\.dmg$/i,
  android: /^V8HD-Controller-Android-.*\.apk$/i,
};

/** The finished (fully uploaded) file for one platform in a GitHub release, or null. */
function pickAsset(release, platform) {
  const re = PATTERNS[platform];
  if (!re || !release || !Array.isArray(release.assets)) return null;
  const a = release.assets.find((x) => x && re.test(x.name) && (!x.state || x.state === 'uploaded'));
  return a ? { name: a.name, url: a.browser_download_url, size: a.size || 0 } : null;
}

/**
 * Work out what to tell the user. Returns null when there is nothing newer
 * (or the newer release's file for this computer is still being built).
 */
function evaluate(release, current, platform) {
  if (!release || release.draft || release.prerelease) return null;
  const latest = String(release.tag_name || '').replace(/^v/, '');
  if (compareVersions(latest, current) <= 0) return null;
  const asset = pickAsset(release, platform);
  if (!asset) return null;
  return {
    version: latest,
    asset,
    notes: String(release.body || '').slice(0, 4000),
    page: release.html_url || 'https://github.com/' + REPO + '/releases/latest',
  };
}

module.exports = { REPO, LATEST_URL, parseVersion, compareVersions, pickAsset, evaluate };
