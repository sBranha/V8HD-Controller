/*
 * Engine: talks to the V-8HD over Web MIDI (host computer only).
 * Keeps the shared state, sends commands, polls the switcher for changes.
 */
(function () {
  'use strict';
  const P = window.V8Protocol;
  const POLL_MS = 2000;
  const DEVICE_MATCH = /V-?8\s*HD/i;

  const PROTOS = ['ptzo_udp', 'ptzo_tcp', 'sony'];
  function cleanCams(list) {
    return list.slice(0, 12).filter((c) => c && /^\d{1,3}(\.\d{1,3}){3}$/.test(String(c.ip))).map((c, i) => ({
      id: Number(c.id) || i + 1,
      name: String(c.name || 'Camera ' + (i + 1)).slice(0, 20),
      ip: String(c.ip),
      proto: PROTOS.includes(c.proto) ? c.proto : 'ptzo_udp',
      track: !!c.track,
      trackCmd: c.trackCmd === 'http' ? 'http' : 'preset',
      tracking: !!c.tracking,
      focus: c.focus === 'manual' ? 'manual' : 'auto',
    }));
  }
  function cleanPresets(p) {
    const out = {};
    Object.keys(p).slice(0, 12).forEach((id) => {
      const marks = {};
      Object.keys(p[id] || {}).forEach((n) => {
        if (+n >= 1 && +n <= 8 && p[id][n]) marks[+n] = true;
      });
      out[Number(id) || 0] = marks;
    });
    return out;
  }

  class Engine {
    constructor(opts) {
      this.onState = opts.onState || function () {};
      this.onLog = opts.onLog || function () {};
      this.state = P.initialState();
      if (opts.labels && opts.labels.length === 8) this.state.labels = opts.labels.slice();
      if (opts.memLabels && opts.memLabels.length === 8) this.state.memLabels = opts.memLabels.slice();
      if (Array.isArray(opts.cams)) this.state.cams = cleanCams(opts.cams);
      if (opts.camPresets && typeof opts.camPresets === 'object') this.state.camPresets = cleanPresets(opts.camPresets);
      // Stills always go out over everything now (no input is taken over)
      if (opts.stills) Object.assign(this.state.stills, opts.stills, { assigned: 0, showing: 0, mode: 'knob' });
      this.access = null;
      this.output = null;
      this.input = null;
      this.preferredName = opts.deviceName || '';
      // One-time fix: version 1.2.0 assigned stills to an input; put that input back to HDMI
      this.fixStillInput = opts.fixStillInput ? (opts.stills && opts.stills.channel) || 8 : 0;
      this.onStillInputFixed = opts.onStillInputFixed || function () {};
      this.devices = [];
      this.waitingForReply = null;
      this.pollTimer = null;
      this.queue = Promise.resolve();
    }

    log(dir, text, source) {
      this.onLog({ t: Date.now(), dir, text, source: source || 'local' });
    }

    emit() {
      this.onState(JSON.parse(JSON.stringify(this.state)));
    }

    async init() {
      if (!navigator.requestMIDIAccess) {
        this.log('error', 'This computer does not support Web MIDI. Turn on Demo mode to try the app.');
        this.emit();
        return;
      }
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: true });
      } catch (e) {
        this.log('error', 'MIDI access was blocked: ' + (e && e.message ? e.message : e));
        this.emit();
        return;
      }
      this.access.onstatechange = () => this.scan();
      this.scan();
      this.pollTimer = setInterval(() => this.poll(), POLL_MS);
    }

    listDevices() {
      if (!this.access) return [];
      const names = [];
      this.access.outputs.forEach((o) => names.push(o.name));
      return names;
    }

    selectDevice(name) {
      this.preferredName = name || '';
      this.scan(true);
    }

    scan(force) {
      if (!this.access) return;
      const outputs = [];
      this.access.outputs.forEach((o) => outputs.push(o));
      const inputs = [];
      this.access.inputs.forEach((i) => inputs.push(i));
      this.devices = outputs.map((o) => o.name);

      const pick = (list) =>
        list.find((p) => this.preferredName && p.name === this.preferredName && p.state !== 'disconnected') ||
        list.find((p) => DEVICE_MATCH.test(p.name) && p.state !== 'disconnected') ||
        null;
      const out = pick(outputs);
      const inp = out ? inputs.find((i) => i.name === out.name) || pick(inputs) : null;

      if (!force && out === this.output && inp === this.input) {
        this.emit();
        return;
      }
      if (this.input) this.input.onmidimessage = null;
      this.output = out;
      this.input = inp;
      if (this.input) this.input.onmidimessage = (e) => this.onMessage(e.data);

      const was = this.state.switcher.connected;
      this.state.switcher.connected = !!out;
      this.state.switcher.device = out ? out.name : '';
      if (out && !was) {
        this.log('info', 'Connected to ' + out.name);
        this.poll();
      } else if (!out && was) {
        this.log('error', 'V-8HD disconnected. Check the USB cable and that the switcher is on.');
      }
      this.emit();
    }

    setDemo(on) {
      this.state.demo = !!on;
      this.log('info', on ? 'Demo mode on: commands are shown here but not sent.' : 'Demo mode off.');
      this.emit();
    }

    send(bytes) {
      if (!this.output) return false;
      try {
        this.output.send(bytes);
        return true;
      } catch (e) {
        this.log('error', 'Send failed: ' + e.message);
        return false;
      }
    }

    /** Run an app command from this computer or a remote. */
    /** Switcher MENU: read a section's values, or change one setting. */
    menu(cmd, source) {
      const M = window.V8Menu;
      if (!M) return;
      if (!this.state.menu) this.state.menu = {};
      if (cmd.type === 'menuRead') {
        const sec = M.sections.find((x) => x.id === cmd.section);
        if (!sec || !this.output || this.state.demo) return;
        const items = [];
        sec.groups.forEach((g) => g.items.forEach((it) => items.push(it)));
        this.queue = this.queue.then(async () => {
          for (const it of items) {
            await wait(20);
            this.send(P.rq1(it.addr, it.size));
          }
        });
        return;
      }
      const it = M.byId[cmd.id];
      const raw = Number(cmd.value);
      if (!M.valid(it, raw)) {
        this.log('error', 'Ignored an invalid menu setting', source);
        return;
      }
      this.state.menu[it.id] = raw;
      const sec = M.sections.find((x) => x.groups.some((g) => g.items.indexOf(it) >= 0));
      this.log('out', 'Menu: ' + (sec ? sec.name + ' › ' : '') + it.name + ' → ' + M.display(it, raw), source);
      this.emit();
      if (this.state.demo || !this.output) return;
      const bytes = P.dt1(it.addr, M.encode(it, raw));
      this.queue = this.queue.then(async () => {
        await wait(20);
        this.send(bytes);
        await wait(300);
        this.send(P.rq1(it.addr, it.size)); // read back what the switcher actually took
      });
    }

    execute(cmd, source) {
      // PTZ camera list and saved presets: shared with every connected screen (the cameras themselves are driven by the booth computer)
      if (cmd && cmd.type === 'cams') {
        if (Array.isArray(cmd.cams)) this.state.cams = cleanCams(cmd.cams);
        if (cmd.presets && typeof cmd.presets === 'object') this.state.camPresets = cleanPresets(cmd.presets);
        if (cmd.note) this.log('info', String(cmd.note).slice(0, 80), source);
        this.emit();
        return;
      }
      if (cmd && (cmd.type === 'menuRead' || cmd.type === 'menuSet')) return this.menu(cmd, source);
      if (cmd && cmd.type === 'pinpOn') cmd = Object.assign({}, cmd, { current: this.state.pinp[(cmd.n === 2 ? 2 : 1) - 1].on });
      if (cmd && cmd.type === 'dskOn') cmd = Object.assign({}, cmd, { current: this.state.dsk.on });
      if (cmd && cmd.type === 'ftb') {
        const st = this.state.stills;
        const stillShowing = !!(st && st.mode === 'knob' && this.state.fade > 0 && st.knobStill > 0);
        cmd = Object.assign({}, cmd, { from: this.state.fade, stillShowing, restore: st ? st.knobRestore : 1 });
      }
      if (cmd && (cmd.type === 'still' || cmd.type === 'stillBack')) {
        const st = this.state.stills;
        const showing = st.mode === 'knob' && this.state.fade > 0 && st.knobStill > 0;
        cmd = Object.assign({}, cmd, { channel: st.channel, mode: st.mode, returnTo: st.returnTo, restore: st.knobRestore, showing });
        if (cmd.type === 'stillBack' && st.mode !== 'knob' && cmd.returnTo === st.channel) {
          this.log('error', 'No camera to go back to yet.', source);
          return;
        }
      }
      const msgs = P.buildCommand(cmd);
      if (msgs === null) {
        this.log('error', 'Ignored unknown command', source);
        return;
      }
      const text = P.describe(cmd, this.state);
      P.applyCommand(this.state, cmd);
      if (cmd.type === 'label' || cmd.type === 'memLabel' || cmd.type === 'stillSettings') {
        this.log('info', text, source);
        this.emit();
        return;
      }
      if (this.state.demo) {
        this.log('out', text + '  [demo: ' + msgs.map((m) => P.hex(m.bytes)).join(' | ') + ']', source);
        this.emit();
        return;
      }
      if (!this.output) {
        this.log('error', text + ' not sent: V-8HD is not connected.', source);
        this.emit();
        return;
      }
      this.log('out', text, source);
      this.emit();
      // Keep messages in order, with small gaps the switcher needs
      this.queue = this.queue.then(async () => {
        for (const m of msgs) {
          await wait(Math.max(m.delay || 0, 20));
          this.send(m.bytes);
        }
      });
    }

    poll() {
      if (!this.output || this.state.demo) return;
      this.queue = this.queue.then(async () => {
        for (const req of P.pollRequests(this.state)) {
          await wait(25);
          this.send(req);
        }
      });
    }

    /** Ask the switcher for its state and report whether it answers. */
    testConnection() {
      if (this.state.demo) {
        this.log('info', 'Demo mode is on. Turn it off to test the real switcher.');
        return;
      }
      if (!this.output) {
        this.log('error', 'No V-8HD found. Check the USB cable, that the switcher is on, and the device list.');
        return;
      }
      this.log('info', 'Testing connection to ' + this.output.name + '…');
      clearTimeout(this.waitingForReply);
      this.waitingForReply = setTimeout(() => {
        this.waitingForReply = null;
        this.log('error', 'No reply from the V-8HD. Commands may still work. Check that MIDI/USB control is enabled in the switcher’s menu.');
      }, 2000);
      this.send(P.rq1(P.ADDR.PGM, 2));
    }

    onMessage(data) {
      if (data[0] !== 0xf0) return; // only SysEx replies are used for state
      const parsed = P.parseDT1(data);
      if (!parsed) return;
      if (this.waitingForReply) {
        clearTimeout(this.waitingForReply);
        this.waitingForReply = null;
        this.log('in', '✓ V-8HD responded');
      }
      const ch = this.fixStillInput;
      if (ch && parsed.addr[0] === 0x00 && parsed.addr[1] === ch - 1 && parsed.addr[2] === 0x00) {
        this.fixStillInput = 0;
        const v = parsed.data[0];
        if (v >= 1 && v <= 8 && !this.state.demo) {
          this.send(P.dt1([0x00, ch - 1, 0x00], [0]));
          this.log('info', 'Input ' + ch + ' was showing still ' + v + '. Set it back to its HDMI input.');
        }
        this.onStillInputFixed();
      }
      let changed = P.applyDT1(this.state, parsed.addr, parsed.data);
      if (window.V8Menu) {
        if (!this.state.menu) this.state.menu = {};
        if (window.V8Menu.readReply(this.state.menu, parsed.addr, parsed.data)) changed = true;
      }
      if (changed) this.emit();
    }
  }

  function wait(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  window.V8Engine = Engine;
})();
