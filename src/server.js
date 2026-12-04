'use strict';
/*
 * Host-side network server.
 *  - Serves the control panel to remote computers and phone browsers
 *  - GET  /api/info    -> { app, name, version, pinRequired }
 *  - GET  /api/events  -> Server-Sent Events stream of "state" and "log"
 *  - POST /api/cmd     -> run a command on the switcher
 * Plain Node (no dependencies) so it can be tested without Electron.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

function createServer(opts) {
  const uiDir = path.resolve(opts.uiDir);
  const clients = new Set();
  const videoClients = new Set();
  let lastFrame = null;
  let lastState = null;
  const recentLog = [];
  const failedPins = new Map(); // ip -> { count, until }

  function pinOk(req, url) {
    const pin = opts.getPin ? String(opts.getPin() || '') : '';
    if (!pin) return true;
    const ip = req.socket.remoteAddress || '';
    const f = failedPins.get(ip);
    if (f && f.until > Date.now()) return false;
    const given = String(req.headers['x-pin'] || url.searchParams.get('pin') || '');
    if (given === pin) {
      failedPins.delete(ip);
      return true;
    }
    const count = (f ? f.count : 0) + 1;
    failedPins.set(ip, { count, until: count >= 5 ? Date.now() + 30000 : 0 });
    return false;
  }

  function send(res, status, body, type) {
    res.writeHead(status, {
      'Content-Type': type || 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }

  function serveFile(res, rel) {
    const file = path.resolve(uiDir, '.' + path.sep + rel);
    if (!file.startsWith(uiDir + path.sep)) return send(res, 404, { error: 'not found' });
    const type = TYPES[path.extname(file).toLowerCase()];
    if (!type) return send(res, 404, { error: 'not found' });
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, { error: 'not found' });
      send(res, 200, data, type);
    });
  }

  const server = http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch (e) {
      return send(res, 400, { error: 'bad request' });
    }
    const p = url.pathname;

    if (req.method === 'GET' && p === '/api/info') {
      return send(res, 200, {
        app: 'v8hd-controller',
        name: opts.getName ? opts.getName() : 'V-8HD',
        version: opts.version || '',
        pinRequired: !!(opts.getPin && opts.getPin()),
      });
    }

    if (req.method === 'GET' && p === '/api/check') {
      return pinOk(req, url) ? send(res, 200, { ok: true }) : send(res, 401, { error: 'wrong PIN' });
    }

    if (req.method === 'GET' && p === '/api/video') {
      if (!pinOk(req, url)) return send(res, 401, { error: 'wrong PIN' });
      res.writeHead(200, {
        'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
        Connection: 'close',
      });
      res.flushHeaders();
      videoClients.add(res);
      if (lastFrame) writeFrame(res, lastFrame);
      viewersChanged();
      req.on('close', () => {
        videoClients.delete(res);
        viewersChanged();
      });
      return;
    }

    if (req.method === 'GET' && p === '/api/events') {
      if (!pinOk(req, url)) return send(res, 401, { error: 'wrong PIN' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      res.write('retry: 2000\n\n');
      if (lastState) res.write('event: state\ndata: ' + JSON.stringify(lastState) + '\n\n');
      recentLog.forEach((e) => res.write('event: log\ndata: ' + JSON.stringify(e) + '\n\n'));
      clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 15000);
      req.on('close', () => {
        clearInterval(ping);
        clients.delete(res);
      });
      return;
    }

    if (req.method === 'POST' && p === '/api/cmd') {
      if (!pinOk(req, url)) return send(res, 401, { error: 'wrong PIN' });
      let body = '';
      let tooBig = false;
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 10000) {
          tooBig = true;
          req.destroy();
        }
      });
      req.on('end', () => {
        if (tooBig) return;
        let cmd;
        try {
          cmd = JSON.parse(body);
        } catch (e) {
          return send(res, 400, { error: 'bad json' });
        }
        if (!cmd || typeof cmd.type !== 'string') return send(res, 400, { error: 'bad command' });
        const ip = (req.socket.remoteAddress || '').replace('::ffff:', '');
        if ((cmd.type === 'visca' || cmd.type === 'camhttp') && opts.onCamera) {
          return Promise.resolve(opts.onCamera(cmd)).then(
            (r) => send(res, 200, r || { ok: true }),
            () => send(res, 200, { ok: false })
          );
        }
        opts.onCommand(cmd, ip);
        send(res, 200, { ok: true });
      });
      return;
    }

    if (req.method === 'GET') {
      if (p === '/' || p === '/index.html') return serveFile(res, 'index.html');
      const name = p.replace(/^\/+/, '');
      if (/^[a-z0-9_-]+\.(js|css|svg|png|ico)$/i.test(name)) return serveFile(res, name);
    }
    send(res, 404, { error: 'not found' });
  });

  function writeFrame(res, buf) {
    // Skip frames for slow viewers instead of letting memory build up
    if (res.writableLength > 1024 * 1024) return;
    res.write('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + buf.length + '\r\n\r\n');
    res.write(buf);
    res.write('\r\n');
  }

  function viewersChanged() {
    if (opts.onViewers) opts.onViewers(videoClients.size);
  }

  function broadcast(event, data) {
    const msg = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
    clients.forEach((res) => res.write(msg));
  }

  return {
    listen(port, host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host || '0.0.0.0', () => {
          server.removeListener('error', reject);
          resolve(server.address().port);
        });
      });
    },
    broadcastState(state) {
      lastState = state;
      broadcast('state', state);
    },
    broadcastLog(entry) {
      recentLog.push(entry);
      if (recentLog.length > 30) recentLog.shift();
      broadcast('log', entry);
    },
    clientCount() {
      return clients.size;
    },
    pushFrame(buf) {
      lastFrame = buf;
      videoClients.forEach((res) => writeFrame(res, buf));
    },
    clearFrame() {
      lastFrame = null;
    },
    viewerCount() {
      return videoClients.size;
    },
    close() {
      clients.forEach((res) => res.end());
      clients.clear();
      videoClients.forEach((res) => res.end());
      videoClients.clear();
      return new Promise((r) => server.close(() => r()));
    },
  };
}

module.exports = { createServer };
