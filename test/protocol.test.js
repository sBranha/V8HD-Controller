'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../ui/protocol.js');

const hex = (b) => P.hex(b);

test('checksum matches Roland formula', () => {
  // Roland manual example: 01 10 0C 00 01 -> sum 30 -> checksum 98 (62H)
  assert.strictEqual(P.checksum([0x01, 0x10, 0x0c, 0x00, 0x01]), 0x62);
  assert.strictEqual(P.checksum([0x00, 0x00, 0x00]), 0x00);
});

test('program select builds V-8HD DT1', () => {
  const [m] = P.buildCommand({ type: 'pgm', input: 3 });
  // F0 41 10 00 00 00 68 12 | 00 12 00 | 02 | sum F7 ; sum = 128 - (0x12+2)=0x6C
  assert.strictEqual(hex(m.bytes), 'F0 41 10 00 00 00 68 12 00 12 00 02 6C F7');
});

test('preview select uses address 00 12 01', () => {
  const [m] = P.buildCommand({ type: 'pst', input: 1 });
  assert.strictEqual(hex(m.bytes.slice(8, 12)), '00 12 01 00');
});

test('inputs are clamped to 1-8', () => {
  assert.strictEqual(P.buildCommand({ type: 'pgm', input: 99 })[0].bytes[11], 7);
  assert.strictEqual(P.buildCommand({ type: 'pgm', input: -4 })[0].bytes[11], 0);
});

test('cut and auto press then release the button CC', () => {
  const cut = P.buildCommand({ type: 'cut' });
  assert.deepStrictEqual(cut.map((m) => hex(m.bytes)), ['B0 34 01', 'B0 34 00']);
  const auto = P.buildCommand({ type: 'auto' });
  assert.deepStrictEqual(auto.map((m) => hex(m.bytes)), ['B0 35 01', 'B0 35 00']);
});

test('14-bit signed values round trip', () => {
  assert.deepStrictEqual(P.to14(-500), [0x7c, 0x0c]); // -50.0% as in the manual
  assert.deepStrictEqual(P.to14(500), [0x03, 0x74]); //  50.0%
  assert.deepStrictEqual(P.to14(1000), [0x07, 0x68]); // 100.0%
  for (const v of [-500, -1, 0, 1, 350, 1000]) {
    const [hi, lo] = P.to14(v);
    assert.strictEqual(P.from14(hi, lo), v);
  }
});

test('PinP 2 size goes to 00 0E 08 with two bytes', () => {
  const [m] = P.buildCommand({ type: 'pinpSize', n: 2, value: 35 });
  assert.strictEqual(hex(m.bytes.slice(8, 13)), '00 0E 08 02 5E'); // 350 = 02 5E
});

test('memory recall is a program change', () => {
  assert.strictEqual(hex(P.buildCommand({ type: 'memory', memory: 4 })[0].bytes), 'C0 03');
});

test('fade sends left/right knob CCs', () => {
  assert.deepStrictEqual(P.buildCommand({ type: 'fade', value: -63 }).map((m) => hex(m.bytes)), ['B0 22 3F', 'B0 23 00']);
  assert.deepStrictEqual(P.buildCommand({ type: 'fade', value: 0 }).map((m) => hex(m.bytes)).slice(0, 6), ['B0 22 00', 'B0 23 00', 'B0 23 01', 'B0 23 00', 'B0 22 01', 'B0 22 00']);
});

test('unknown commands are rejected', () => {
  assert.strictEqual(P.buildCommand({ type: 'format-disk' }), null);
  assert.strictEqual(P.buildCommand(null), null);
});

test('RQ1 for PGM/PST', () => {
  const req = P.pollRequests()[0];
  assert.strictEqual(hex(req), 'F0 41 10 00 00 00 68 11 00 12 00 00 00 02 6C F7');
});

test('incoming DT1 updates state', () => {
  const s = P.initialState();
  const reply = P.dt1([0x00, 0x12, 0x00], [0x04, 0x06]); // PGM 5, PST 7
  const parsed = P.parseDT1(reply);
  assert.ok(parsed);
  assert.strictEqual(P.applyDT1(s, parsed.addr, parsed.data), true);
  assert.strictEqual(s.pgm, 5);
  assert.strictEqual(s.pst, 7);

  const pinp = P.dt1([0x00, 0x0d, 0x00], [1, 0, 3, 0].concat(P.to14(-250), P.to14(100), P.to14(500)));
  const pp = P.parseDT1(pinp);
  P.applyDT1(s, pp.addr, pp.data);
  const { on, source, size, posH, posV } = s.pinp[0];
  assert.deepStrictEqual({ on, source, size, posH, posV }, { on: true, source: 3, size: 50, posH: -25, posV: 10 });
});

test('DT1 with a bad checksum is ignored', () => {
  const reply = P.dt1([0x00, 0x12, 0x00], [0x01]);
  reply[reply.length - 2] ^= 1;
  assert.strictEqual(P.parseDT1(reply), null);
});

test('labels are app-only and trimmed', () => {
  const s = P.initialState();
  assert.deepStrictEqual(P.buildCommand({ type: 'label', input: 2, name: 'Auditorium' }), []);
  P.applyCommand(s, { type: 'label', input: 2, name: '  Auditorium  ' });
  assert.strictEqual(s.labels[1], 'Auditorium');
  P.applyCommand(s, { type: 'label', input: 2, name: '' });
  assert.strictEqual(s.labels[1], 'HDMI 2');
});


test('PinP shape and border use addresses 0E, 0F, 10', () => {
  assert.strictEqual(P.hex(P.buildCommand({ type: 'pinpShape', n: 1, value: 1 })[0].bytes.slice(8, 12)), '00 0D 0E 01');
  assert.strictEqual(P.hex(P.buildCommand({ type: 'pinpBorderColor', n: 2, value: 9 })[0].bytes.slice(8, 12)), '00 0E 0F 09');
  assert.strictEqual(P.BORDER_COLORS[9], 'Soft edge');
  assert.strictEqual(P.hex(P.buildCommand({ type: 'pinpBorderWidth', n: 1, value: 20 })[0].bytes.slice(8, 12)), '00 0D 10 0E');
  const s = P.initialState();
  const data = new Array(17).fill(0);
  data[0x0e] = 2; data[0x0f] = 8; data[0x10] = 5;
  const m = P.parseDT1(P.dt1([0x00, 0x0d, 0x00], data));
  P.applyDT1(s, m.addr, m.data);
  assert.strictEqual(s.pinp[0].shape, 2);
  assert.strictEqual(s.pinp[0].borderColor, 8);
  assert.strictEqual(s.pinp[0].borderWidth, 5);
});

test('memory names are app-only', () => {
  const s = P.initialState();
  assert.deepStrictEqual(P.buildCommand({ type: 'memLabel', memory: 3, name: 'Sermon' }), []);
  P.applyCommand(s, { type: 'memLabel', memory: 3, name: ' Sermon ' });
  assert.strictEqual(s.memLabels[2], 'Sermon');
  P.applyCommand(s, { type: 'memLabel', memory: 3, name: '' });
  assert.strictEqual(s.memLabels[2], '');
});

test('still image: assign to spare input then fade it to air', () => {
  const msgs = P.buildCommand({ type: 'still', still: 3, channel: 8, mode: 'auto' });
  assert.deepStrictEqual(msgs.map((m) => P.hex(m.bytes)), [
    P.hex(P.dt1([0x00, 0x07, 0x00], [3])),
    P.hex(P.dt1([0x00, 0x12, 0x01], [7])),
    'B0 35 01',
    'B0 35 00',
  ]);
  const cut = P.buildCommand({ type: 'still', still: 1, channel: 6, mode: 'cut' });
  assert.strictEqual(P.hex(cut[1].bytes), P.hex(P.dt1([0x00, 0x12, 0x00], [5])));
  const s = P.initialState();
  s.pgm = 2;
  P.applyCommand(s, { type: 'still', still: 3, channel: 8, mode: 'auto' });
  assert.strictEqual(s.pgm, 8);
  assert.strictEqual(s.stills.returnTo, 2);
  P.applyCommand(s, { type: 'stillBack', returnTo: 2, mode: 'auto' });
  assert.strictEqual(s.pgm, 2);
});

test('still settings are app-only and polled assign is read', () => {
  const s = P.initialState();
  assert.deepStrictEqual(P.buildCommand({ type: 'stillSettings', channel: 6 }), []);
  P.applyCommand(s, { type: 'stillSettings', channel: 6, mode: 'cut', labels: ['Welcome', 'Offering'] });
  assert.strictEqual(s.stills.channel, 6);
  assert.strictEqual(s.stills.labels[1], 'Offering');
  assert.strictEqual(s.stills.labels.length, 8);
  const reqs = P.pollRequests(s).map(P.hex);
  assert.ok(reqs[0].includes('00 05 00 00 00 01'));
  const m = P.parseDT1(P.dt1([0x00, 0x05, 0x00], [4]));
  P.applyDT1(s, m.addr, m.data);
  assert.strictEqual(s.stills.assigned, 4);
});


test('switching stills while one is showing only swaps the image', () => {
  const m = P.buildCommand({ type: 'still', still: 5, mode: 'knob', showing: true });
  assert.strictEqual(m.length, 1);
  assert.strictEqual(P.hex(m[0].bytes), P.hex(P.dt1([0x02, 0x01, 0x08], [9])));
  assert.strictEqual(P.initialState().stills.mode, 'knob');
});


test('fade to black uses the 3.x fade triggers', () => {
  assert.deepStrictEqual(P.buildCommand({ type: 'ftb', on: true }).map((m) => P.hex(m.bytes)), [P.hex(P.dt1([0x0a, 0x20, 0x11], [0x0a]))]);
  assert.deepStrictEqual(P.buildCommand({ type: 'ftb', on: false }).map((m) => P.hex(m.bytes)), [P.hex(P.dt1([0x0a, 0x20, 0x10], [0x0a]))]);
  const withStill = P.buildCommand({ type: 'ftb', on: true, stillShowing: true, restore: 1 });
  assert.strictEqual(P.hex(withStill[1].bytes), P.hex(P.dt1([0x02, 0x01, 0x08], [1])));
  const s = P.initialState();
  s.stills.knobStill = 2;
  P.applyCommand(s, { type: 'ftb', on: true });
  assert.strictEqual(s.fade, -63);
  assert.strictEqual(s.stills.knobStill, 0);
});

test('still over everything: assign STILL n to the right side, then right fade trigger; back = off trigger + restore', () => {
  const on = P.buildCommand({ type: 'still', still: 2, mode: 'knob' });
  assert.deepStrictEqual(on.map((m) => P.hex(m.bytes)), [P.hex(P.dt1([0x02, 0x01, 0x08], [6])), P.hex(P.dt1([0x0a, 0x20, 0x12], [5]))]);
  const off = P.buildCommand({ type: 'stillBack', mode: 'knob', restore: 1 });
  assert.deepStrictEqual(off.map((m) => P.hex(m.bytes)), [P.hex(P.dt1([0x0a, 0x20, 0x10], [5])), P.hex(P.dt1([0x02, 0x01, 0x08], [1]))]);
  const s = P.initialState();
  P.applyCommand(s, { type: 'stillSettings', mode: 'knob' });
  const r = P.parseDT1(P.dt1([0x02, 0x01, 0x08], [4]));
  P.applyDT1(s, r.addr, r.data);
  assert.strictEqual(s.stills.knobRestore, 4);
  const r2 = P.parseDT1(P.dt1([0x02, 0x01, 0x08], [7]));
  P.applyDT1(s, r2.addr, r2.data);
  assert.strictEqual(s.stills.knobRestore, 4);
  assert.strictEqual(s.stills.knobStill, 3);
});

test('PinP and DSK on/off press the switcher panel buttons, only when needed', () => {
  assert.deepStrictEqual(P.buildCommand({ type: 'pinpOn', n: 1, on: false, current: true }).map((m) => P.hex(m.bytes)), [
    P.hex(P.dt1([0x0b, 0x00, 0x28], [1])),
    P.hex(P.dt1([0x0b, 0x00, 0x28], [0])),
  ]);
  assert.strictEqual(P.hex(P.buildCommand({ type: 'pinpOn', n: 2, on: true, current: false })[0].bytes), P.hex(P.dt1([0x0b, 0x00, 0x2c], [1])));
  assert.deepStrictEqual(P.buildCommand({ type: 'pinpOn', n: 1, on: true, current: true }), []);
  assert.strictEqual(P.hex(P.buildCommand({ type: 'dskOn', on: true, current: false })[0].bytes), P.hex(P.dt1([0x0b, 0x00, 0x24], [1])));
});

const M = require('../ui/menu.js');

test('menu: every item has a unique address and sane range', () => {
  const seen = new Set();
  M.sections.forEach((s) => s.groups.forEach((g) => g.items.forEach((it) => {
    assert.ok(!seen.has(it.id), 'duplicate ' + it.id);
    seen.add(it.id);
    assert.ok(it.addr.every((b) => b >= 0 && b <= 0x7f));
    if (it.kind === 'enum') assert.ok(it.options.length >= 2, it.name);
    if (it.kind === 'range') assert.ok(it.min < it.max, it.name);
  })));
  assert.ok(seen.size > 400);
});

test('menu: encodings match the V-8HD manual examples', () => {
  const level = M.byId['011100'];
  assert.deepStrictEqual(M.encode(level, -800), [0x7f, 0x79, 0x60]); // -80.0 dB
  assert.deepStrictEqual(M.encode(level, 100), [0x00, 0x00, 0x64]); // +10.0 dB
  assert.deepStrictEqual(M.encode(level, -801), [0x7e, 0x00, 0x00]); // -INF
  assert.strictEqual(M.display(level, M.decode(level, [0x7e, 0, 0])), '-INF dB');
  const bright = M.byId['000003'];
  assert.deepStrictEqual(M.encode(bright, -32), [0x60]);
  assert.deepStrictEqual(M.encode(M.byId['000d04'], -1000), [0x78, 0x18]); // PinP pos -100.0%
  assert.strictEqual(M.display(M.byId['02011a'], 0), 'Off'); // Auto off
});

test('menu: replies fill in values; invalid values are rejected', () => {
  const values = {};
  M.readReply(values, [0x02, 0x00, 0x00], [3, 1, 1]);
  assert.strictEqual(values['020000'], '3.1.1');
  M.readReply(values, [0x02, 0x01, 0x1a], [1]);
  assert.strictEqual(values['02011a'], 1);
  assert.strictEqual(M.valid(M.byId['02011a'], 2), false);
  assert.strictEqual(M.valid(M.byId['020000'], 1), false); // read-only
  assert.strictEqual(M.valid(M.byId['011100'], -801), true); // -INF allowed
});
