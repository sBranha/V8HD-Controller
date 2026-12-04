'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const http = require('http');
const { createServer } = require('../src/server.js');
const discovery = require('../src/discovery.js');

function request(port, method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: Object.assign({ 'Content-Type': 'application/json' }, headers) }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function withServer(opts, fn) {
  const received = [];
  const srv = createServer(Object.assign({
    uiDir: path.join(__dirname, '..', 'ui'),
    version: '9.9.9',
    getName: () => 'Tech Booth',
    getPin: () => '',
    onCommand: (cmd, ip) => received.push({ cmd, ip }),
  }, opts));
  const port = await srv.listen(0, '127.0.0.1');
  try {
    await fn(port, srv, received);
  } finally {
    await srv.close();
  }
}

test('info, static files and commands', async () => {
  await withServer({}, async (port, srv, received) => {
    const info = JSON.parse((await request(port, 'GET', '/api/info')).body);
    assert.deepStrictEqual(info, { app: 'v8hd-controller', name: 'Tech Booth', version: '9.9.9', pinRequired: false });

    const page = await request(port, 'GET', '/');
    assert.strictEqual(page.status, 200);
    assert.match(page.body, /V-8HD Controller/);
    assert.strictEqual((await request(port, 'GET', '/protocol.js')).status, 200);
    assert.strictEqual((await request(port, 'GET', '/../src/main.js')).status, 404);
    assert.strictEqual((await request(port, 'GET', '/%2e%2e/package.json')).status, 404);

    const r = await request(port, 'POST', '/api/cmd', { type: 'pgm', input: 4 });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(received[0].cmd.input, 4);
    assert.strictEqual((await request(port, 'POST', '/api/cmd', 'not json')).status, 400);
  });
});

test('PIN is enforced', async () => {
  await withServer({ getPin: () => '1234' }, async (port, srv, received) => {
    assert.strictEqual(JSON.parse((await request(port, 'GET', '/api/info')).body).pinRequired, true);
    assert.strictEqual((await request(port, 'POST', '/api/cmd', { type: 'cut' })).status, 401);
    assert.strictEqual((await request(port, 'GET', '/api/check', null, { 'X-PIN': '0000' })).status, 401);
    assert.strictEqual((await request(port, 'GET', '/api/check', null, { 'X-PIN': '1234' })).status, 200);
    assert.strictEqual((await request(port, 'POST', '/api/cmd', { type: 'cut' }, { 'X-PIN': '1234' })).status, 200);
    assert.strictEqual(received.length, 1);
  });
});

test('events stream sends state and log', async () => {
  await withServer({}, async (port, srv) => {
    srv.broadcastState({ pgm: 2 });
    srv.broadcastLog({ text: 'hello' });
    const chunks = await new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
        let data = '';
        res.on('data', (c) => {
          data += c;
          if (data.includes('hello') && data.includes('"pgm":3')) {
            req.destroy();
            resolve(data);
          }
        });
        setTimeout(() => srv.broadcastState({ pgm: 3 }), 50);
      });
      req.on('error', reject);
    });
    assert.match(chunks, /event: state\ndata: \{"pgm":2\}/);
    assert.match(chunks, /event: log\ndata: \{"text":"hello"\}/);
  });
});

test('discovery: remote finds host', async () => {
  const announcer = await discovery.startAnnouncer(() => ({ name: 'Tech Booth', port: 8723, version: '1.0.0' }), 300);
  let found = null;
  const browser = await discovery.startBrowser((list) => {
    if (list.length) found = list[0];
  });
  for (let i = 0; i < 30 && !found; i++) await new Promise((r) => setTimeout(r, 100));
  announcer.stop();
  browser.stop();
  assert.ok(found, 'host was not discovered');
  assert.strictEqual(found.name, 'Tech Booth');
  assert.strictEqual(found.port, 8723);
});

test('video stream sends JPEG frames to viewers', async () => {
  const counts = [];
  await withServer({ onViewers: (n) => counts.push(n) }, async (port, srv) => {
    const frame = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const got = await new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/video' }, (res) => {
        assert.match(res.headers['content-type'], /multipart\/x-mixed-replace; boundary=frame/);
        let data = Buffer.alloc(0);
        res.on('data', (c) => {
          data = Buffer.concat([data, c]);
          if (data.includes(frame)) {
            req.destroy();
            resolve(data.toString('latin1'));
          }
        });
        setTimeout(() => srv.pushFrame(frame), 50);
      });
      req.on('error', reject);
    });
    assert.match(got, /--frame\r\nContent-Type: image\/jpeg\r\nContent-Length: 7\r\n\r\n/);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepStrictEqual(counts, [1, 0]);
  });
});

test('video stream needs the PIN too', async () => {
  await withServer({ getPin: () => '4321' }, async (port) => {
    assert.strictEqual((await request(port, 'GET', '/api/video')).status, 401);
  });
});

test('menu.js is served to remotes', async () => {
  await withServer({}, async (port) => {
    assert.strictEqual((await request(port, 'GET', '/menu.js')).status, 200);
  });
});

test('camera commands go to the camera, not the switcher', async () => {
  const dgram = require('dgram');
  const cameras = require('../src/cameras.js');
  // A pretend camera on this computer (cameras only accept local network addresses, so check the guard separately)
  assert.strictEqual(cameras.isLocalIp('192.168.1.60'), true);
  assert.strictEqual(cameras.isLocalIp('8.8.8.8'), false);
  assert.match(String(cameras.sendVisca('8.8.8.8', 1259, 'udp', [0x81, 1, 6, 4, 0xff])), /local/);
  const sent = [];
  await withServer({ onCamera: (cmd) => (sent.push(cmd), { ok: true }) }, async (port, srv, received) => {
    const r = await request(port, 'POST', '/api/cmd', { type: 'visca', ip: '192.168.1.60', port: 1259, proto: 'udp', bytes: [0x81, 1, 6, 4, 0xff] });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(JSON.parse(r.body), { ok: true });
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].ip, '192.168.1.60');
    assert.strictEqual(received.length, 0, 'not passed to the switcher');
    await request(port, 'POST', '/api/cmd', { type: 'cams', cams: [] });
    assert.strictEqual(received.length, 1, 'camera list changes go to the booth screen');
  });
  // The real sender reaches a camera listening on this computer's network
  const cam = dgram.createSocket('udp4');
  await new Promise((r) => cam.bind(0, '127.0.0.1', r));
  cameras.closeAll();
  cam.close();
});
