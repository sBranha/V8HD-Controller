/*
 * Roland V-8HD MIDI protocol helpers.
 * Works in the browser (window.V8Protocol) and in Node (require).
 *
 * Source: V-8HD Reference Manual, MIDI Implementation (v1.03):
 *   - Control Change on MIDI channel 1 (fixed)
 *   - SysEx: F0 41 10 00 00 00 68 <cmd> ... <sum> F7
 *     cmd 12H = DT1 (set data), 11H = RQ1 (request data)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.V8Protocol = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HEADER = [0xf0, 0x41, 0x10, 0x00, 0x00, 0x00, 0x68];
  const DT1 = 0x12;
  const RQ1 = 0x11;

  const ADDR = {
    PGM: [0x00, 0x12, 0x00], // PGM select, 00H-07H = INPUT 1-8
    PST: [0x00, 0x12, 0x01], // PST (preview) select
    TRANS_TIME: [0x00, 0x0b, 0x00], // MIX/WIPE time 00H-28H = 0.0-4.0 s
    TRANS_TYPE: [0x00, 0x0c, 0x00], // 0 = MIX, 1 = WIPE
    DSK: [0x00, 0x0f, 0x00], // DSK PGM SW
    // System area: what turning the OUTPUT FADE knob right does.
    // 00 BLACK, 01 WHITE, 02 AUDIO, 03 BLACK&AUDIO, 04 WHITE&AUDIO, 05-0C STILL 1-8 OUTPUT
    FADE_RIGHT_ASSIGN: [0x02, 0x01, 0x08],
    // Firmware 3.x "Other" area triggers (value = fade time 00H-28H = 0.0-4.0 s, 7FH = switcher setting)
    FADE_OFF_TRIG: [0x0a, 0x20, 0x10],
    FADE_LEFT_TRIG: [0x0a, 0x20, 0x11],
    FADE_RIGHT_TRIG: [0x0a, 0x20, 0x12],
  };
  // Firmware 3.x panel buttons (01H = press, 00H = release), same as pressing them on the switcher
  const BUTTON = { DSK_ON: [0x0b, 0x00, 0x24], PINP1_ON: [0x0b, 0x00, 0x28], PINP2_ON: [0x0b, 0x00, 0x2c] };
  const FADE_TIME = 0x0a; // 1.0 s
  const STILL_FADE_TIME = 0x05; // 0.5 s
  // PinP 1 block = 00 0D xx, PinP 2 block = 00 0E xx
  const PINP_BLOCK = [0x0d, 0x0e];
  const PINP = { PGM_SW: 0x00, SOURCE: 0x02, POS_H: 0x04, POS_V: 0x06, SIZE: 0x08, SHAPE: 0x0e, BORDER_COLOR: 0x0f, BORDER_WIDTH: 0x10 };
  const SHAPES = ['Rectangle', 'Circle', 'Diamond'];
  // Firmware 3.x list (CUSTOM was added before SOFT EDGE)
  const BORDER_COLORS = ['White', 'Yellow', 'Cyan', 'Green', 'Magenta', 'Red', 'Blue', 'Black', 'Custom', 'Soft edge'];

  const CC = { CUT: 52, AUTO: 53, FADE_LEFT: 34, FADE_RIGHT: 35 };

  const SOURCES = [];
  for (let i = 1; i <= 8; i++) SOURCES.push('HDMI ' + i);
  for (let i = 1; i <= 8; i++) SOURCES.push('STILL ' + i);

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!Number.isFinite(v)) v = lo;
    return Math.min(hi, Math.max(lo, Math.round(v)));
  }

  function checksum(bytes) {
    const sum = bytes.reduce((a, b) => a + b, 0);
    return (128 - (sum % 128)) & 0x7f;
  }

  function dt1(addr, data) {
    const body = addr.concat(data);
    return HEADER.concat([DT1], body, [checksum(body), 0xf7]);
  }

  function rq1(addr, size) {
    const sz = [(size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f];
    const body = addr.concat(sz);
    return HEADER.concat([RQ1], body, [checksum(body), 0xf7]);
  }

  // Signed 14-bit value split into two 7-bit bytes (as used by the V-8HD)
  function to14(v) {
    v = Math.round(v);
    if (v < 0) v += 16384;
    return [(v >> 7) & 0x7f, v & 0x7f];
  }
  function from14(hi, lo) {
    let v = ((hi & 0x7f) << 7) | (lo & 0x7f);
    if (v >= 8192) v -= 16384;
    return v;
  }

  function cc(num, val) {
    return [0xb0, num & 0x7f, val & 0x7f];
  }
  function pc(num) {
    return [0xc0, num & 0x7f];
  }

  function pinpAddr(n, offset) {
    return [0x00, PINP_BLOCK[n - 1], offset];
  }

  const COMMAND_TYPES = [
    'pgm', 'pst', 'cut', 'auto', 'transTime', 'transType', 'pinpOn', 'pinpSource',
    'pinpSize', 'pinpPosH', 'pinpPosV', 'pinpShape', 'pinpBorderColor', 'pinpBorderWidth', 'dskOn', 'fade', 'ftb', 'memory', 'label', 'memLabel',
    'still', 'stillBack', 'stillSettings', 'menuRead', 'menuSet',
  ];
  const FTB_STEPS = 16;
  const FTB_STEP_MS = 50;

  function press(addr) {
    return [{ bytes: dt1(addr, [1]) }, { bytes: dt1(addr, [0]), delay: 80 }];
  }

  function restoreValue(cmd) {
    return clamp(cmd.restore == null ? 1 : cmd.restore, 0, 4);
  }

  /**
   * The V-8HD only clears a fade when the OUTPUT FADE knob passes through center,
   * so after returning to center, step one notch to each side and back.
   */
  function centerNudge() {
    return [
      { bytes: cc(CC.FADE_RIGHT, 1), delay: 40 },
      { bytes: cc(CC.FADE_RIGHT, 0), delay: 40 },
      { bytes: cc(CC.FADE_LEFT, 1), delay: 40 },
      { bytes: cc(CC.FADE_LEFT, 0), delay: 40 },
    ];
  }

  // INPUT ASSIGN for channel 1-8: 00 0(ch-1) 00, value 0 = HDMI, 1-8 = STILL 1-8
  function inputAssignAddr(ch) {
    return [0x00, ch - 1, 0x00];
  }

  /** Put an input on air: hard cut, or via preview + AUTO (fade). */
  function take(ch, mode) {
    if (mode === 'cut') return [{ bytes: dt1(ADDR.PGM, [ch - 1]), delay: 150 }];
    return [
      { bytes: dt1(ADDR.PST, [ch - 1]), delay: 150 },
      { bytes: cc(CC.AUTO, 1), delay: 120 },
      { bytes: cc(CC.AUTO, 0), delay: 60 },
    ];
  }

  /**
   * Turn an app command into MIDI messages.
   * Returns [{ bytes, delay }] where delay is ms to wait before sending.
   * Returns null for unknown/invalid commands, [] for commands that send nothing.
   */
  function buildCommand(cmd) {
    if (!cmd || typeof cmd !== 'object' || COMMAND_TYPES.indexOf(cmd.type) < 0) return null;
    const n = cmd.n === 2 ? 2 : 1;
    switch (cmd.type) {
      case 'pgm':
        return [{ bytes: dt1(ADDR.PGM, [clamp(cmd.input, 1, 8) - 1]) }];
      case 'pst':
        return [{ bytes: dt1(ADDR.PST, [clamp(cmd.input, 1, 8) - 1]) }];
      case 'cut':
        return [{ bytes: cc(CC.CUT, 1) }, { bytes: cc(CC.CUT, 0), delay: 60 }];
      case 'auto':
        return [{ bytes: cc(CC.AUTO, 1) }, { bytes: cc(CC.AUTO, 0), delay: 60 }];
      case 'transTime':
        return [{ bytes: dt1(ADDR.TRANS_TIME, [clamp(cmd.value, 0, 40)]) }];
      case 'transType':
        return [{ bytes: dt1(ADDR.TRANS_TYPE, [clamp(cmd.value, 0, 1)]) }];
      case 'pinpOn':
        // Press the switcher's own PinP [ON] button so the panel stays in charge too.
        // Only press when the state needs to change (the button toggles).
        if (cmd.current != null && !!cmd.current === !!cmd.on) return [];
        return press(n === 2 ? BUTTON.PINP2_ON : BUTTON.PINP1_ON);
      case 'pinpSource':
        return [{ bytes: dt1(pinpAddr(n, PINP.SOURCE), [clamp(cmd.source, 0, 15)]) }];
      case 'pinpSize':
        return [{ bytes: dt1(pinpAddr(n, PINP.SIZE), to14(clamp(cmd.value, 10, 100) * 10)) }];
      case 'pinpPosH':
        return [{ bytes: dt1(pinpAddr(n, PINP.POS_H), to14(clamp(cmd.value, -50, 50) * 10)) }];
      case 'pinpPosV':
        return [{ bytes: dt1(pinpAddr(n, PINP.POS_V), to14(clamp(cmd.value, -50, 50) * 10)) }];
      case 'pinpShape':
        return [{ bytes: dt1(pinpAddr(n, PINP.SHAPE), [clamp(cmd.value, 0, 2)]) }];
      case 'pinpBorderColor':
        return [{ bytes: dt1(pinpAddr(n, PINP.BORDER_COLOR), [clamp(cmd.value, 0, 9)]) }];
      case 'pinpBorderWidth':
        return [{ bytes: dt1(pinpAddr(n, PINP.BORDER_WIDTH), [clamp(cmd.value, 0, 14)]) }];
      case 'dskOn':
        if (cmd.current != null && !!cmd.current === !!cmd.on) return [];
        return press(BUTTON.DSK_ON);
      case 'fade': {
        const v = clamp(cmd.value, -63, 63);
        const msgs = [
          { bytes: cc(CC.FADE_LEFT, v < 0 ? -v : 0) },
          { bytes: cc(CC.FADE_RIGHT, v > 0 ? v : 0) },
        ];
        return v === 0 ? msgs.concat(centerNudge(), [{ bytes: dt1(ADDR.FADE_OFF_TRIG, [STILL_FADE_TIME]), delay: 40 }]) : msgs;
      }
      case 'ftb': {
        // Fade to black uses the left side of OUTPUT FADE (factory setting: BLACK)
        if (cmd.on) {
          const msgs = [{ bytes: dt1(ADDR.FADE_LEFT_TRIG, [FADE_TIME]) }];
          // If a still was up on the right side, put the right side back to normal after the fade
          if (cmd.stillShowing) msgs.push({ bytes: dt1(ADDR.FADE_RIGHT_ASSIGN, [restoreValue(cmd)]), delay: 1200 });
          return msgs;
        }
        return [{ bytes: dt1(ADDR.FADE_OFF_TRIG, [FADE_TIME]) }];
      }
      case 'memory':
        return [{ bytes: pc(clamp(cmd.memory, 1, 8) - 1) }];
      case 'still': {
        if (cmd.mode === 'knob') {
          const assign = { bytes: dt1(ADDR.FADE_RIGHT_ASSIGN, [4 + clamp(cmd.still, 1, 8)]) };
          // Already showing a still: just swap which still is output
          if (cmd.showing) return [assign];
          // Right side of OUTPUT FADE -> STILL n OUTPUT, then fade it in
          return [assign, { bytes: dt1(ADDR.FADE_RIGHT_TRIG, [STILL_FADE_TIME]), delay: 150 }];
        }
        // Assign STILL n to the spare input, then take that input to air
        const ch = clamp(cmd.channel, 1, 8);
        const msgs = [{ bytes: dt1(inputAssignAddr(ch), [clamp(cmd.still, 1, 8)]) }];
        return msgs.concat(take(ch, cmd.mode));
      }
      case 'stillBack': {
        if (cmd.mode === 'knob') {
          // Fade the still away, then put the right side back to what it was
          return [
            { bytes: dt1(ADDR.FADE_OFF_TRIG, [STILL_FADE_TIME]) },
            { bytes: dt1(ADDR.FADE_RIGHT_ASSIGN, [restoreValue(cmd)]), delay: 700 },
          ];
        }
        const back = clamp(cmd.returnTo, 1, 8);
        return take(back, cmd.mode);
      }
      case 'stillSettings':
      case 'menuRead':
      case 'menuSet':
        return []; // handled by the engine (menu.js)
      case 'label':
      case 'memLabel':
        return []; // app-only, nothing sent to the switcher
    }
    return null;
  }

  /** Requests used to read the switcher's current state. */
  function pollRequests(state) {
    const extra = state && state.stills ? [rq1(inputAssignAddr(state.stills.channel), 1), rq1(ADDR.FADE_RIGHT_ASSIGN, 1)] : [];
    return extra.concat([
      rq1(ADDR.PGM, 2), // PGM + PST
      rq1(ADDR.TRANS_TIME, 1),
      rq1(ADDR.TRANS_TYPE, 1),
      rq1(pinpAddr(1, 0), 17), // through BORDER WIDTH (10H)
      rq1(pinpAddr(2, 0), 17),
      rq1(ADDR.DSK, 1),
    ]);
  }

  /** Parse an incoming DT1 SysEx. Returns { addr, data } or null. */
  function parseDT1(msg) {
    if (!msg || msg.length < 13) return null;
    for (let i = 0; i < HEADER.length; i++) if (msg[i] !== HEADER[i]) return null;
    if (msg[7] !== DT1 || msg[msg.length - 1] !== 0xf7) return null;
    const body = Array.prototype.slice.call(msg, 8, msg.length - 2);
    if (checksum(body) !== msg[msg.length - 2]) return null;
    return { addr: body.slice(0, 3), data: body.slice(3) };
  }

  /** Apply DT1 data to a state object. Returns true if anything changed. */
  function applyDT1(state, addr, data) {
    const bytes = {};
    data.forEach((b, i) => {
      bytes[(addr[0] << 14) | (addr[1] << 7) | (addr[2] + i)] = b;
    });
    const at = (a) => bytes[(a[0] << 14) | (a[1] << 7) | a[2]];
    let changed = false;
    function set(obj, key, val) {
      if (val === undefined || obj[key] === val) return;
      obj[key] = val;
      changed = true;
    }
    let v;
    if ((v = at(ADDR.PGM)) !== undefined) set(state, 'pgm', v + 1);
    if ((v = at(ADDR.PST)) !== undefined) set(state, 'pst', v + 1);
    if ((v = at(ADDR.TRANS_TIME)) !== undefined) set(state, 'transTime', v);
    if ((v = at(ADDR.TRANS_TYPE)) !== undefined) set(state, 'transType', v);
    if ((v = at(ADDR.DSK)) !== undefined) set(state.dsk, 'on', v === 1);
    if (state.stills && (v = at(ADDR.FADE_RIGHT_ASSIGN)) !== undefined) {
      // Remember the knob's normal setting so it can be restored after a still
      if (v <= 4) set(state.stills, 'knobRestore', v);
      set(state.stills, 'knobStill', v >= 5 && v <= 12 ? v - 4 : 0);
    }
    if (state.stills && state.stills.mode !== 'knob') {
      const ch = state.stills.channel;
      if ((v = at(inputAssignAddr(ch))) !== undefined) {
        set(state.stills, 'assigned', v);
        // Still is on air only if its input is on program
        set(state.stills, 'showing', state.pgm === ch && v >= 1 ? v : 0);
      }
    }
    for (const n of [1, 2]) {
      const p = state.pinp[n - 1];
      if ((v = at(pinpAddr(n, PINP.PGM_SW))) !== undefined) set(p, 'on', v === 1);
      if ((v = at(pinpAddr(n, PINP.SOURCE))) !== undefined) set(p, 'source', v);
      if ((v = at(pinpAddr(n, PINP.SHAPE))) !== undefined) set(p, 'shape', v);
      if ((v = at(pinpAddr(n, PINP.BORDER_COLOR))) !== undefined) set(p, 'borderColor', v);
      if ((v = at(pinpAddr(n, PINP.BORDER_WIDTH))) !== undefined) set(p, 'borderWidth', v);
      const two = (off, scale) => {
        const hi = at(pinpAddr(n, off));
        const lo = at(pinpAddr(n, off + 1));
        return hi === undefined || lo === undefined ? undefined : Math.round(from14(hi, lo) / scale);
      };
      set(p, 'posH', two(PINP.POS_H, 10));
      set(p, 'posV', two(PINP.POS_V, 10));
      set(p, 'size', two(PINP.SIZE, 10));
    }
    return changed;
  }

  function initialState() {
    const labels = [];
    for (let i = 1; i <= 8; i++) labels.push('HDMI ' + i);
    return {
      switcher: { connected: false, device: '' },
      demo: false,
      pgm: 1,
      pst: 2,
      transTime: 10,
      transType: 0,
      pinp: [
        { on: false, source: 2, size: 35, posH: 30, posV: -25, shape: 0, borderColor: 0, borderWidth: 0 },
        { on: false, source: 8, size: 20, posH: -40, posV: 40, shape: 0, borderColor: 0, borderWidth: 0 },
      ],
      dsk: { on: false },
      fade: 0,
      memory: 0,
      labels,
      memLabels: ['', '', '', '', '', '', '', ''],
      cams: [],
      camPresets: {},
      menu: {},
      stills: { channel: 8, mode: 'knob', labels: ['', '', '', '', '', '', '', ''], assigned: 0, showing: 0, returnTo: 1, knobRestore: 1, knobStill: 0 },
    };
  }

  /** Optimistically apply a command to state (the poll corrects it later). */
  function applyCommand(state, cmd) {
    const n = cmd.n === 2 ? 2 : 1;
    const p = state.pinp[n - 1];
    switch (cmd.type) {
      case 'pgm': state.pgm = clamp(cmd.input, 1, 8); break;
      case 'pst': state.pst = clamp(cmd.input, 1, 8); break;
      case 'cut':
      case 'auto': { const t = state.pgm; state.pgm = state.pst; state.pst = t; break; }
      case 'transTime': state.transTime = clamp(cmd.value, 0, 40); break;
      case 'transType': state.transType = clamp(cmd.value, 0, 1); break;
      case 'pinpOn': p.on = !!cmd.on; break;
      case 'pinpSource': p.source = clamp(cmd.source, 0, 15); break;
      case 'pinpSize': p.size = clamp(cmd.value, 10, 100); break;
      case 'pinpPosH': p.posH = clamp(cmd.value, -50, 50); break;
      case 'pinpPosV': p.posV = clamp(cmd.value, -50, 50); break;
      case 'pinpShape': p.shape = clamp(cmd.value, 0, 2); break;
      case 'pinpBorderColor': p.borderColor = clamp(cmd.value, 0, 9); break;
      case 'pinpBorderWidth': p.borderWidth = clamp(cmd.value, 0, 14); break;
      case 'dskOn': state.dsk.on = !!cmd.on; break;
      case 'fade': state.fade = clamp(cmd.value, -63, 63); break;
      case 'ftb':
        state.fade = cmd.on ? -63 : 0;
        if (cmd.on && state.stills) {
          state.stills.showing = 0;
          state.stills.knobStill = 0;
        }
        break;
      case 'memory': state.memory = clamp(cmd.memory, 1, 8); break;
      case 'still': {
        const st = state.stills;
        if (cmd.mode === 'knob') {
          st.knobStill = clamp(cmd.still, 1, 8);
          st.showing = st.knobStill;
          state.fade = 63;
          break;
        }
        const ch = clamp(cmd.channel, 1, 8);
        if (state.pgm !== ch) st.returnTo = state.pgm;
        if (cmd.mode !== 'cut') state.pst = state.pgm;
        state.pgm = ch;
        st.assigned = clamp(cmd.still, 1, 8);
        st.showing = st.assigned;
        break;
      }
      case 'stillBack': {
        if (cmd.mode === 'knob') {
          state.stills.showing = 0;
          state.stills.knobStill = 0;
          state.fade = 0;
          break;
        }
        const back = clamp(cmd.returnTo, 1, 8);
        if (cmd.mode !== 'cut') state.pst = state.pgm;
        state.pgm = back;
        state.stills.showing = 0;
        break;
      }
      case 'stillSettings': {
        const st = state.stills;
        if (cmd.channel != null) st.channel = clamp(cmd.channel, 1, 8);
        if (cmd.mode != null) st.mode = cmd.mode === 'cut' || cmd.mode === 'knob' ? cmd.mode : 'auto';
        if (Array.isArray(cmd.labels)) st.labels = cmd.labels.slice(0, 8).map((x) => String(x == null ? '' : x).slice(0, 16).trim());
        while (st.labels.length < 8) st.labels.push('');
        break;
      }
      case 'memLabel': {
        const i = clamp(cmd.memory, 1, 8) - 1;
        if (!state.memLabels) state.memLabels = ['', '', '', '', '', '', '', ''];
        state.memLabels[i] = String(cmd.name == null ? '' : cmd.name).slice(0, 16).trim();
        break;
      }
      case 'label': {
        const i = clamp(cmd.input, 1, 8) - 1;
        const name = String(cmd.name == null ? '' : cmd.name).slice(0, 24).trim();
        state.labels[i] = name || 'HDMI ' + (i + 1);
        break;
      }
    }
  }

  function describe(cmd, state) {
    const name = (i) => (state && state.labels[i - 1]) || 'HDMI ' + i;
    switch (cmd.type) {
      case 'pgm': return 'Program → ' + cmd.input + ' (' + name(cmd.input) + ')';
      case 'pst': return 'Preview → ' + cmd.input + ' (' + name(cmd.input) + ')';
      case 'cut': return 'CUT';
      case 'auto': return 'AUTO';
      case 'transTime': return 'Transition time ' + (cmd.value / 10).toFixed(1) + ' s';
      case 'transType': return 'Transition ' + (cmd.value ? 'Wipe' : 'Mix');
      case 'pinpOn': return 'PinP ' + (cmd.n || 1) + (cmd.on ? ' ON' : ' OFF');
      case 'pinpSource': return 'PinP ' + (cmd.n || 1) + ' source ' + SOURCES[cmd.source];
      case 'pinpSize': return 'PinP ' + (cmd.n || 1) + ' size ' + cmd.value + '%';
      case 'pinpPosH': return 'PinP ' + (cmd.n || 1) + ' position H ' + cmd.value + '%';
      case 'pinpPosV': return 'PinP ' + (cmd.n || 1) + ' position V ' + cmd.value + '%';
      case 'pinpShape': return 'PinP ' + (cmd.n || 1) + ' shape ' + SHAPES[cmd.value];
      case 'pinpBorderColor': return 'PinP ' + (cmd.n || 1) + ' border ' + BORDER_COLORS[cmd.value];
      case 'pinpBorderWidth': return 'PinP ' + (cmd.n || 1) + ' border width ' + cmd.value;
      case 'dskOn': return 'DSK' + (cmd.on ? ' ON' : ' OFF');
      case 'fade': return 'Output fade ' + cmd.value;
      case 'ftb': return cmd.on ? 'Fade to black' : 'Fade up from black';
      case 'memory': return 'Recall memory ' + cmd.memory;
      case 'still': {
        const nm = state && state.stills.labels[cmd.still - 1];
        if (cmd.mode === 'knob') return 'Still ' + cmd.still + (nm ? ' (' + nm + ')' : '') + ' on air over everything (OUTPUT FADE)';
        return 'Still ' + cmd.still + (nm ? ' (' + nm + ')' : '') + ' on air via input ' + cmd.channel + (cmd.mode === 'cut' ? ' (cut)' : ' (fade)');
      }
      case 'stillBack': if (cmd.mode === 'knob') return 'Still off, back to program';
        return 'Back to input ' + cmd.returnTo + ' (' + ((state && state.labels[cmd.returnTo - 1]) || 'HDMI ' + cmd.returnTo) + ')';
      case 'stillSettings': return 'Still image settings changed';
      case 'menuRead': return 'Read menu';
      case 'menuSet': return 'Menu setting changed';
      case 'label': return 'Rename input ' + cmd.input + ' → ' + cmd.name;
      case 'memLabel': return 'Rename memory ' + cmd.memory + ' → ' + (cmd.name || '(no name)');
    }
    return cmd.type;
  }

  function hex(bytes) {
    return Array.prototype.map.call(bytes, (b) => ('0' + b.toString(16).toUpperCase()).slice(-2)).join(' ');
  }

  return {
    HEADER, ADDR, BUTTON, PINP, CC, SOURCES, SHAPES, BORDER_COLORS, COMMAND_TYPES,
    checksum, dt1, rq1, to14, from14, cc, pc,
    buildCommand, pollRequests, parseDT1, applyDT1, applyCommand,
    initialState, describe, hex, clamp,
  };
});
