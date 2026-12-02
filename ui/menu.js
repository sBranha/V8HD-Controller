/*
 * The V-8HD's MENU settings (firmware 3.x parameter address map), as data.
 * Each item: { id, name, addr: [a, b, c], size, kind: 'enum' | 'range' | 'version',
 *              options | min/max/scale/unit/signed/inf, confirm? }
 * Raw values are the switcher's numbers (e.g. 0.1 % units); `scale` turns them into display units.
 * Works in the browser (window.V8Menu) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.V8Menu = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ONOFF = ['Off', 'On'];
  const STILLS = [];
  for (let i = 1; i <= 8; i++) STILLS.push('Still ' + i);
  const SRC16 = [];
  for (let i = 1; i <= 8; i++) SRC16.push('HDMI ' + i);
  const SRC = SRC16.concat(STILLS);
  const COLORS9 = ['White', 'Yellow', 'Cyan', 'Green', 'Magenta', 'Red', 'Blue', 'Black', 'Custom'];
  const COLORS10 = COLORS9.concat(['Soft edge']);
  const RATIOS = ['1.00:1', '1.12:1', '1.25:1', '1.40:1', '1.60:1', '1.80:1', '2.00:1', '2.50:1', '3.20:1', '4.00:1', '5.60:1', '8.00:1', '16.0:1', 'INF:1'];
  const MEMORIES = [];
  for (let i = 1; i <= 24; i++) MEMORIES.push('Memory ' + i);

  const sections = [];
  let group = null;
  let section = null;

  function hex(n) {
    return ('0' + n.toString(16)).slice(-2);
  }
  function sec(id, name, note) {
    section = { id, name, note: note || '', groups: [] };
    sections.push(section);
    grp('');
  }
  function grp(name) {
    group = { name, items: [] };
    section.groups.push(group);
  }
  function add(item) {
    item.id = item.addr.map(hex).join('');
    item.size = item.size || 1;
    group.items.push(item);
  }
  function E(name, addr, options, extra) {
    add(Object.assign({ name, addr, kind: 'enum', options }, extra || {}));
  }
  function R(name, addr, min, max, extra) {
    add(Object.assign({ name, addr, kind: 'range', min, max, scale: 1, unit: '' }, extra || {}));
  }
  const S1 = (min, max, unit) => ({ signed: true, size: 1, unit: unit || '' }); // 7-bit signed
  const PCT = { size: 2, signed: true, scale: 0.1, unit: '%' };
  const PCTU = { size: 2, scale: 0.1, unit: '%' };
  const DB2 = { size: 2, signed: true, scale: 0.1, unit: ' dB' };
  const LEVEL = { size: 3, signed: true, scale: 0.1, unit: ' dB', inf: true };
  const SEC = { scale: 0.1, unit: ' s' };

  // ---------------- VIDEO INPUT ----------------
  sec('vin', 'Video input');
  for (let ch = 1; ch <= 8; ch++) {
    const x = ch - 1;
    grp('Input ' + ch + (ch >= 7 ? ' (scaler)' : ''));
    E('Input assign', [0x00, x, 0x00], ['HDMI'].concat(STILLS));
    if (ch <= 6) {
      E('Flip H', [0x00, x, 0x01], ONOFF);
      E('Flip V', [0x00, x, 0x02], ONOFF);
      R('Brightness', [0x00, x, 0x03], -32, 31, S1());
      R('Contrast', [0x00, x, 0x04], -32, 31, S1());
      R('Saturation', [0x00, x, 0x05], -32, 31, S1());
    } else {
      E('Flicker filter', [0x00, x, 0x01], ONOFF);
      E('Flip H', [0x00, x, 0x02], ONOFF);
      E('Flip V', [0x00, x, 0x03], ONOFF);
      R('Zoom', [0x00, x, 0x05], 100, 10000, PCTU);
      E('Scaling type', [0x00, x, 0x07], ['Full', 'Letterbox', 'Crop', 'Dot by dot', 'Manual']);
      R('Brightness', [0x00, x, 0x10], -32, 31, S1());
      R('Contrast', [0x00, x, 0x11], -32, 31, S1());
      R('Saturation', [0x00, x, 0x12], -32, 31, S1());
      R('Red', [0x00, x, 0x13], -64, 63, S1());
      R('Green', [0x00, x, 0x14], -64, 63, S1());
      R('Blue', [0x00, x, 0x15], -64, 63, S1());
    }
  }

  // ---------------- VIDEO OUTPUT ----------------
  sec('vout', 'Video output');
  for (let o = 1; o <= 3; o++) {
    const x = 0x07 + o;
    grp('Output ' + o);
    E('Output assign', [0x00, x, 0x00], ['Program', 'Preview', 'AUX', 'Multi-view']);
    E('Color space', [0x00, x, 0x01], ['YPbPr 4:4:4', 'RGB 0–255', 'RGB 16–235', 'YPbPr 4:2:2']);
    E('Signal', [0x00, x, 0x02], ['HDMI', 'DVI-D']);
    ['Brightness', 'Contrast', 'Saturation', 'Red', 'Green', 'Blue'].forEach((n, i) => R(n, [0x00, x, 0x03 + i], -64, 63, S1()));
    E('REC control', [0x00, x, 0x09], ONOFF);
  }

  // ---------------- TRANSITION ----------------
  sec('trans', 'Transition');
  grp('Transition time');
  R('Mix/Wipe time', [0x00, 0x0b, 0x00], 0, 40, SEC);
  R('PinP 1 time', [0x00, 0x0b, 0x01], 0, 40, SEC);
  R('PinP 2 time', [0x00, 0x0b, 0x02], 0, 40, SEC);
  R('DSK time', [0x00, 0x0b, 0x03], 0, 40, SEC);
  grp('Mix / Wipe');
  E('Transition type', [0x00, 0x0c, 0x00], ['Mix', 'Wipe']);
  E('Mix type', [0x00, 0x0c, 0x01], ['Mix', 'FAM', 'NAM']);
  E('Wipe type', [0x00, 0x0c, 0x02], ['Pattern 1', 'Pattern 2', 'Pattern 3', 'Pattern 4', 'Pattern 5', 'Pattern 6', 'Pattern 7', 'Pattern 8']);
  E('Wipe direction', [0x00, 0x0c, 0x03], ['Normal', 'Reverse', 'Round trip']);
  E('Wipe border color', [0x00, 0x0c, 0x04], COLORS10);
  R('Wipe border width', [0x00, 0x0c, 0x05], 0, 14);

  // ---------------- PinP ----------------
  [1, 2].forEach((n) => {
    const x = 0x0c + n;
    sec('pinp' + n, 'PinP ' + n);
    grp('');
    E('Type', [0x00, x, 0x03], ['PinP', 'Luminance key (white)', 'Luminance key (black)', 'Chroma key']);
    E('Source', [0x00, x, 0x02], SRC);
    R('Position H', [0x00, x, 0x04], -1000, 1000, PCT);
    R('Position V', [0x00, x, 0x06], -1000, 1000, PCT);
    R('Size', [0x00, x, 0x08], 0, 1000, PCTU);
    R('Cropping H', [0x00, x, 0x0a], 0, 1000, PCTU);
    R('Cropping V', [0x00, x, 0x0c], 0, 1000, PCTU);
    E('Shape', [0x00, x, 0x0e], ['Rectangle', 'Circle', 'Diamond']);
    E('Border color', [0x00, x, 0x0f], COLORS10);
    R('Border width', [0x00, x, 0x10], 0, 14);
    grp('View');
    R('View position H', [0x00, x, 0x11], -500, 500, PCT);
    R('View position V', [0x00, x, 0x13], -500, 500, PCT);
    R('View zoom', [0x00, x, 0x15], 100, 400, { size: 2, unit: '%' });
    grp('Key');
    R('Key level', [0x00, x, 0x17], 0, 255, { size: 2 });
    R('Key gain', [0x00, x, 0x19], 0, 255, { size: 2 });
    R('Mix level', [0x00, x, 0x1b], 0, 255, { size: 2 });
    E('Chroma color', [0x00, x, 0x1d], ['Green', 'Blue']);
    E('Fill type', [0x00, x, 0x25], ['Bus', 'Matte']);
    E('Matte color', [0x00, x, 0x26], COLORS9);
    E('Edge type', [0x00, x, 0x27], ['Off', 'Border', 'Drop', 'Shadow', 'Outline']);
    E('Edge color', [0x00, x, 0x28], COLORS9);
    R('Edge width', [0x00, x, 0x29], 0, 14);
    E('Despill', [0x00, x, 0x2e], ONOFF);
  });

  // ---------------- DSK ----------------
  sec('dsk', 'DSK');
  E('Source', [0x00, 0x0f, 0x02], SRC);
  E('Type', [0x00, 0x0f, 0x03], ['Luminance key (white)', 'Luminance key (black)', 'Chroma key']);
  E('Mode', [0x00, 0x0f, 0x17], ['Self key', 'Alpha key', 'External key']);
  E('Key source', [0x00, 0x0f, 0x18], SRC);
  R('Key level', [0x00, 0x0f, 0x04], 0, 255, { size: 2 });
  R('Key gain', [0x00, 0x0f, 0x06], 0, 255, { size: 2 });
  R('Mix level', [0x00, 0x0f, 0x08], 0, 255, { size: 2 });
  E('Chroma color', [0x00, 0x0f, 0x0a], ['Green', 'Blue']);
  E('Fill type', [0x00, 0x0f, 0x12], ['Bus', 'Matte']);
  E('Matte color', [0x00, 0x0f, 0x13], COLORS9);
  E('Edge type', [0x00, 0x0f, 0x14], ['Off', 'Border', 'Drop', 'Shadow', 'Outline']);
  E('Edge color', [0x00, 0x0f, 0x15], COLORS9);
  R('Edge width', [0x00, 0x0f, 0x16], 0, 14);
  E('Despill', [0x00, 0x0f, 0x1e], ONOFF);

  // ---------------- AUDIO INPUT ----------------
  sec('ain', 'Audio input');
  const AIN = SRC16.concat(['Audio in']);
  AIN.forEach((label, x) => {
    grp(label === 'Audio in' ? 'AUDIO IN' : 'HDMI IN ' + (x + 1));
    R('Level', [0x01, x, 0x00], -800, 100, LEVEL);
    E('Mute', [0x01, x, 0x03], ONOFF);
    E('Solo', [0x01, x, 0x04], ONOFF);
    E('Effect preset', [0x01, x, 0x05], ['Default', 'Meeting', 'Interview', 'Ambient mic', 'Windy field', 'De-ess/pops soft', 'De-ess/pops hard']);
    R('Delay', [0x01, x, 0x06], 0, 5000, { size: 2, scale: 0.1, unit: ' ms' });
    E('High-pass filter 75 Hz', [0x01, x, 0x08], ONOFF);
    E('Noise gate', [0x01, x, 0x09], ONOFF);
    R('Noise gate threshold', [0x01, x, 0x0a], -800, 0, DB2);
    E('Compressor', [0x01, x, 0x0d], ONOFF);
    R('Compressor threshold', [0x01, x, 0x0e], -600, 0, DB2);
    E('Compressor ratio', [0x01, x, 0x10], RATIOS);
    E('Compressor auto gain', [0x01, x, 0x13], ONOFF);
    R('Compressor makeup gain', [0x01, x, 0x14], -400, 400, DB2);
    E('Equalizer', [0x01, x, 0x16], ONOFF);
    R('EQ high gain', [0x01, x, 0x17], -150, 150, DB2);
    R('EQ mid gain', [0x01, x, 0x1a], -150, 150, DB2);
    R('EQ low gain', [0x01, x, 0x1e], -150, 150, DB2);
    E('Mono', [0x01, x, 0x21], ['Off', 'L only', 'R only', 'LR mix']);
  });

  // ---------------- AUDIO OUTPUT ----------------
  sec('aout', 'Audio output');
  grp('Master output');
  R('Level', [0x01, 0x11, 0x00], -800, 100, LEVEL);
  E('Mute', [0x01, 0x11, 0x03], ONOFF);
  E('Limiter', [0x01, 0x11, 0x04], ONOFF);
  R('Limiter threshold', [0x01, 0x11, 0x05], -400, 0, DB2);
  E('Equalizer', [0x01, 0x11, 0x07], ONOFF);
  R('EQ high gain', [0x01, 0x11, 0x08], -150, 150, DB2);
  R('EQ mid gain', [0x01, 0x11, 0x0b], -150, 150, DB2);
  R('EQ low gain', [0x01, 0x11, 0x0f], -150, 150, DB2);
  E('Multi-band compressor', [0x01, 0x11, 0x12], ONOFF);
  grp('AUX output');
  R('Level', [0x01, 0x12, 0x00], -800, 100, LEVEL);
  E('Mute', [0x01, 0x12, 0x03], ONOFF);
  E('Limiter', [0x01, 0x12, 0x04], ONOFF);
  R('Limiter threshold', [0x01, 0x12, 0x05], -400, 0, DB2);
  E('AUX send video', [0x01, 0x12, 0x07], ['Auto', 'Manual']);
  R('AUX delay', [0x01, 0x12, 0x12], 0, 5000, { size: 2, scale: 0.1, unit: ' ms' });
  grp('Output assign');
  E('AUDIO OUT', [0x01, 0x10, 0x00], ['Master output', 'AUX']);
  E('PHONES OUT', [0x01, 0x10, 0x01], ['Master output', 'AUX']);
  for (let o = 1; o <= 3; o++) E('HDMI OUTPUT ' + o, [0x01, 0x10, 0x01 + o], ['Auto', 'Master output', 'AUX']);
  grp('Audio follow');
  for (let i = 1; i <= 8; i++) E('Input ' + i, [0x01, 0x20, i - 1], ONOFF);
  E('Audio in', [0x01, 0x20, 0x08], ['Off'].concat(SRC16.map((s) => s.replace('HDMI', 'Input'))));
  E('PinP 1 follow', [0x01, 0x20, 0x09], ONOFF);
  E('PinP 2 follow', [0x01, 0x20, 0x0a], ONOFF);
  E('DSK follow', [0x01, 0x20, 0x0b], ONOFF);

  // ---------------- SYSTEM ----------------
  sec('sys', 'System');
  add({ name: 'Firmware version', addr: [0x02, 0x00, 0x00], size: 3, kind: 'version', readOnly: true });
  grp('Video');
  E('HDCP', [0x02, 0x01, 0x00], ONOFF, { confirm: 'Changing HDCP can stop some outputs from showing a picture. Continue?' });
  E('Frame rate', [0x02, 0x01, 0x01], ['60 Hz', '59.94 Hz', '50 Hz', '30 Hz', '29.97 Hz', '25 Hz', '24 Hz', '23.98 Hz'], {
    confirm: 'Changing the frame rate restarts the video on every output. Continue?',
  });
  E('System format', [0x02, 0x01, 0x02], ['1080p', '1080i', '720p'], {
    confirm: 'Changing the system format changes the video on every output. Continue?',
  });
  E('Auto input detect', [0x02, 0x01, 0x19], ONOFF);
  E('Test pattern', [0x02, 0x01, 0x1b], ['Off', '75% color bar', '100% color bar', 'Ramp', 'Step', 'Hatch']);
  E('Test pattern motion', [0x02, 0x01, 0x25], ['Off', 'Slow', 'Fast']);
  grp('Operation');
  E('Panel operation', [0x02, 0x01, 0x05], ['A/B', 'PGM/PST', 'Dissolve']);
  E('AUX linked PGM', [0x02, 0x01, 0x06], ['Off', 'Auto', 'Manual']);
  E('AUX SW mode', [0x02, 0x01, 0x1d], ONOFF);
  E('Effects transition sync', [0x02, 0x01, 0x24], ONOFF);
  const FADE = ['Black', 'White', 'Audio', 'Black & audio', 'White & audio'].concat(STILLS.map((s) => s + ' output'));
  E('OUTPUT FADE turn left', [0x02, 0x01, 0x07], FADE);
  E('OUTPUT FADE turn right', [0x02, 0x01, 0x08], FADE);
  E('Auto off', [0x02, 0x01, 0x1a], ONOFF);
  grp('Display');
  R('LED dimmer', [0x02, 0x01, 0x0b], 1, 8);
  R('LCD dimmer', [0x02, 0x01, 0x0c], 1, 8);
  E('On-screen menu position', [0x02, 0x01, 0x0d], ['Upper left', 'Upper right', 'Lower left', 'Lower right']);
  E('Tally frame', [0x02, 0x01, 0x0e], ONOFF);
  E('AUX/PinP mark', [0x02, 0x01, 0x0f], ONOFF);
  E('REC mark', [0x02, 0x01, 0x10], ONOFF);
  E('Audio level meter', [0x02, 0x01, 0x11], ONOFF);
  E('Audio level meter (audio in)', [0x02, 0x01, 0x12], ['Off', 'Lower', 'Upper']);
  E('Multi-view label', [0x02, 0x01, 0x13], ONOFF);
  E('Multi-view label auto hide', [0x02, 0x01, 0x14], ONOFF);
  E('Multi-view layout', [0x02, 0x01, 0x15], ['PVW . PGM', 'PGM . PVW', 'Black . PGM', 'PGM . Black']);
  E('Label size', [0x02, 0x01, 0x1e], ['Small', 'Normal']);
  E('Output 3: on-screen menu', [0x02, 0x01, 0x16], ONOFF);
  E('Output 3: tally frame', [0x02, 0x01, 0x17], ONOFF);
  E('Output 3: label / meter / mark', [0x02, 0x01, 0x18], ONOFF);
  grp('Test tone');
  E('Test tone level', [0x02, 0x01, 0x1c], ['Off', '-20 dB', '-10 dB', '0 dB']);
  E('Test tone frequency L', [0x02, 0x01, 0x1f], ['400 Hz', '1 kHz', '2 kHz']);
  E('Test tone frequency R', [0x02, 0x01, 0x20], ['400 Hz', '1 kHz', '2 kHz']);
  grp('Still image');
  E('Save to internal storage', [0x02, 0x08, 0x00], ['Disable', 'Enable']);

  // ---------------- PANEL LOCK ----------------
  sec('lock', 'Panel lock', 'On = that button or knob is locked on the switcher.');
  const LOCKS = [];
  for (let i = 1; i <= 8; i++) LOCKS.push('A/PGM ' + i + ' button');
  for (let i = 1; i <= 8; i++) LOCKS.push('B/PST ' + i + ' button');
  LOCKS.push('CUT', 'AUTO', 'AUX buttons', 'PinP 1 source buttons', 'PinP 2 source buttons', 'MEMORY buttons', 'MODE', 'TRANSITION', 'Video fader',
    'VFX/SPLIT A', 'VFX/SPLIT B', 'PinP 1 (knobs, PVW, ON)', 'PinP 2 (knobs, PVW, ON)', 'DSK (knobs, PVW, ON)', 'USER 1', 'USER 2', 'CAPTURE IMAGE', 'OUTPUT FADE knob', 'MACRO');
  LOCKS.forEach((n, i) => E(n, [0x02, 0x02, i], ONOFF));

  // ---------------- PRESET MEMORY ----------------
  sec('mem', 'Preset memory');
  E('Start up', [0x02, 0x03, 0x00], ['Last memory'].concat(MEMORIES));
  E('Memory protect', [0x02, 0x03, 0x01], ONOFF);
  R('PinP fade time', [0x02, 0x03, 0x02], 0, 10, SEC);
  E('Number of memory buttons', [0x02, 0x03, 0x0f], ['8', '24']);
  grp('Load parameters');
  ['Video input', 'Video output', 'Transition time', 'Mix/Wipe', 'PinP', 'DSK', 'VFX/Split', 'Audio input', 'Audio output', 'Audio follow', 'A/PGM, B/PST'].forEach((n, i) =>
    E(n, [0x02, 0x03, 0x03 + i], ONOFF));
  E('Video fader', [0x02, 0x03, 0x0e], ['Initialize', 'On']);
  E('AUX source', [0x02, 0x03, 0x14], ONOFF);
  grp('Load fade');
  ['Mix/Wipe', 'PinP 1', 'PinP 2', 'DSK'].forEach((n, i) => E(n, [0x02, 0x03, 0x10 + i], ONOFF));

  // ---------------- FREEZE ----------------
  sec('freeze', 'Freeze');
  E('Freeze type', [0x02, 0x04, 0x00], ['All', 'Select']);
  for (let i = 1; i <= 8; i++) E('Freeze HDMI IN ' + i, [0x02, 0x04, i], ['Disable', 'Enable']);

  // ---------------- AUTO SWITCHING ----------------
  sec('auto', 'Auto switching');
  E('Auto switching', [0x02, 0x05, 0x00], ONOFF);
  E('Type', [0x02, 0x05, 0x01], ['Input scan', 'Preset memory scan', 'BPM sync']);
  grp('Input scan');
  E('Sequence', [0x02, 0x05, 0x02], ['Normal', 'Reverse', 'Random']);
  R('Transition time', [0x02, 0x05, 0x03], 0, 40, SEC);
  E('Scan target', [0x02, 0x05, 0x19], ['A/B', 'PinP 1', 'PinP 2']);
  for (let i = 1; i <= 8; i++) R('Time: input ' + i, [0x02, 0x05, 0x03 + i], 0, 120, { unit: ' s' });
  grp('Memory scan');
  E('Sequence', [0x02, 0x05, 0x0c], ['Normal', 'Reverse', 'Random']);
  for (let i = 1; i <= 24; i++) R('Time: memory ' + i, [0x02, 0x05, 0x19 + i], 0, 120, { unit: ' s' });
  grp('BPM sync');
  R('BPM', [0x02, 0x05, 0x15], 20, 250, { size: 2 });
  E('Mode', [0x02, 0x05, 0x17], ['Transition', 'Cut']);
  E('Speed', [0x02, 0x05, 0x18], ['x1/4', 'x1/2', 'x1', 'x2']);

  // ---------------- helpers ----------------
  const byId = {};
  sections.forEach((s) => s.groups.forEach((g) => g.items.forEach((it) => (byId[it.id] = it))));

  const INF_RAW = -32768; // 7E 00 00

  function encode(item, raw) {
    const n = item.size;
    let v = Math.round(raw);
    if (item.kind === 'range' && item.inf && v < item.min) v = INF_RAW;
    if (v < 0) v += 1 << (7 * n);
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push((v >> (7 * i)) & 0x7f);
    return out;
  }

  function decode(item, bytes) {
    if (item.kind === 'version') return bytes.join('.');
    let v = 0;
    bytes.forEach((b) => (v = (v << 7) | (b & 0x7f)));
    if (item.signed) {
      const bits = 7 * item.size;
      if (v >= 1 << (bits - 1)) v -= 1 << bits;
    }
    if (item.inf && v === INF_RAW) return item.min - 1;
    return v;
  }

  function valid(item, raw) {
    if (!item || item.readOnly || typeof raw !== 'number' || !isFinite(raw)) return false;
    if (item.kind === 'enum') return raw >= 0 && raw < item.options.length && raw === Math.round(raw);
    const lo = item.inf ? item.min - 1 : item.min;
    return raw >= lo && raw <= item.max;
  }

  function display(item, raw) {
    if (raw == null) return '…';
    if (item.kind === 'version') return raw;
    if (item.kind === 'enum') return item.options[raw] != null ? item.options[raw] : '?' + raw;
    if (item.inf && raw < item.min) return '-INF' + item.unit;
    const v = raw * item.scale;
    const txt = item.scale < 1 ? v.toFixed(1) : String(v);
    return (item.signed && raw > 0 ? '+' : '') + txt + item.unit;
  }

  /** Read a DT1 reply into { itemId: raw } for every menu item it fully covers. */
  function readReply(values, addr, data) {
    const base = (addr[0] << 14) | (addr[1] << 7) | addr[2];
    let changed = false;
    for (const id in byId) {
      const it = byId[id];
      const start = (it.addr[0] << 14) | (it.addr[1] << 7) | it.addr[2];
      const off = start - base;
      if (off < 0 || off + it.size > data.length) continue;
      const v = decode(it, data.slice(off, off + it.size));
      if (values[id] !== v) {
        values[id] = v;
        changed = true;
      }
    }
    return changed;
  }

  return { sections, byId, encode, decode, valid, display, readReply, INF_RAW };
});
