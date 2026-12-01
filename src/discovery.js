'use strict';
/*
 * Finds the booth computer on the local network with UDP broadcasts.
 *  - The host announces itself every 2 s and answers "who's there?" queries.
 *  - Remotes listen for announcements and send a query when they start.
 * No dependencies; works on Windows and macOS.
 */
const dgram = require('dgram');
const os = require('os');

const DISCOVERY_PORT = 47823;
const QUERY = 'V8HD_DISCOVER';
const APP_ID = 'v8hd-controller';

function broadcastAddresses() {
  const out = new Set(['255.255.255.255']);
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach((name) => {
    (ifaces[name] || []).forEach((a) => {
      if (a.family !== 'IPv4' && a.family !== 4) return;
      if (a.internal) return;
      const ip = a.address.split('.').map(Number);
      const mask = a.netmask.split('.').map(Number);
      out.add(ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join('.'));
    });
  });
  return Array.from(out);
}

function localAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach((name) => {
    (ifaces[name] || []).forEach((a) => {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
    });
  });
  return out;
}

function openSocket(onMessage) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('error', () => {}); // never crash the app over discovery
  sock.on('message', onMessage);
  return new Promise((resolve) => {
    sock.bind(DISCOVERY_PORT, () => {
      try {
        sock.setBroadcast(true);
      } catch (e) {}
      resolve(sock);
    });
  });
}

/** Host side: announce { name, port, version }. */
async function startAnnouncer(getInfo, intervalMs) {
  const payload = () => Buffer.from(JSON.stringify(Object.assign({ app: APP_ID }, getInfo())));
  const sock = await openSocket((msg, rinfo) => {
    if (msg.toString() === QUERY) sock.send(payload(), rinfo.port, rinfo.address, () => {});
  });
  const announce = () => {
    const buf = payload();
    broadcastAddresses().forEach((addr) => sock.send(buf, DISCOVERY_PORT, addr, () => {}));
  };
  announce();
  const timer = setInterval(announce, intervalMs || 2000);
  return {
    stop() {
      clearInterval(timer);
      try {
        sock.close();
      } catch (e) {}
    },
  };
}

/** Remote side: call onChange(list) with [{ name, address, port, version, lastSeen }]. */
async function startBrowser(onChange) {
  const hosts = new Map();
  const changed = () => onChange(Array.from(hosts.values()).sort((a, b) => a.name.localeCompare(b.name)));
  const sock = await openSocket((msg, rinfo) => {
    let info;
    try {
      info = JSON.parse(msg.toString());
    } catch (e) {
      return;
    }
    if (!info || info.app !== APP_ID || !info.port) return;
    const key = rinfo.address + ':' + info.port;
    const isNew = !hosts.has(key);
    hosts.set(key, {
      name: String(info.name || 'V-8HD').slice(0, 40),
      address: rinfo.address,
      port: Number(info.port),
      version: String(info.version || ''),
      lastSeen: Date.now(),
    });
    if (isNew) changed();
  });
  const query = () => {
    const buf = Buffer.from(QUERY);
    broadcastAddresses().forEach((addr) => sock.send(buf, DISCOVERY_PORT, addr, () => {}));
  };
  query();
  const queryTimer = setInterval(query, 5000);
  const pruneTimer = setInterval(() => {
    let removed = false;
    hosts.forEach((h, k) => {
      if (Date.now() - h.lastSeen > 10000) {
        hosts.delete(k);
        removed = true;
      }
    });
    if (removed) changed();
  }, 3000);
  return {
    list: () => Array.from(hosts.values()),
    stop() {
      clearInterval(queryTimer);
      clearInterval(pruneTimer);
      try {
        sock.close();
      } catch (e) {}
    },
  };
}

module.exports = { startAnnouncer, startBrowser, localAddresses, DISCOVERY_PORT };
