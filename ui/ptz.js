/*
 * PTZ cameras: pan, tilt, zoom, focus, presets and auto-tracking for PTZOptics (and Sony-style VISCA over IP) cameras.
 * The camera list and saved presets are shared by every connected screen (they live in the switcher state);
 * the booth computer sends the commands to the cameras.
 * Move/zoom/focus speeds and the arrow-key switch are kept per computer.
 */
(function () {
  'use strict';

  const PROTOS = {
    ptzo_udp: { label: 'PTZOptics VISCA, UDP 1259', port: 1259, t: 'udp' },
    ptzo_tcp: { label: 'PTZOptics VISCA, TCP 5678', port: 5678, t: 'tcp' },
    sony: { label: 'Sony VISCA over IP, UDP 52381', port: 52381, t: 'udp', hdr: true },
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v === null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {}
    },
  };
  const ARROW = {
    up: 'M6 15l6-6 6 6',
    down: 'M6 9l6 6 6-6',
    left: 'M15 6l-6 6 6 6',
    right: 'M9 6l6 6-6 6',
  };

  function create(ctx) {
    const card = ctx.card;
    const dialog = ctx.dialog;
    let state = { cams: [], camPresets: {} };
    let sel = store.get('v8hd-camsel', 0);
    const speed = Object.assign({ pan: 12, zoom: 4, focus: 3 }, store.get('v8hd-camspeed', {}));
    let keysOn = store.get('v8hd-camkeys', false);
    let seq = 0;
    let lastKey = '';
    let editing = null;
    let out = false; // popped out into its own window (this is the main window)

    const cams = () => state.cams || [];
    const cur = () => cams().find((c) => c.id === sel) || cams()[0];

    const V = {
      move: (d) => {
        const ps = speed.pan;
        const ts = Math.min(20, speed.pan);
        const m = { up: [3, 1], down: [3, 2], left: [1, 3], right: [2, 3], upleft: [1, 1], upright: [2, 1], downleft: [1, 2], downright: [2, 2], stop: [3, 3] }[d] || [3, 3];
        return [0x81, 1, 6, 1, ps, ts, ...m, 0xff];
      },
      home: () => [0x81, 1, 6, 4, 0xff],
      zoom: (d) => [0x81, 1, 4, 7, d === 'in' ? 0x20 | speed.zoom : d === 'out' ? 0x30 | speed.zoom : 0, 0xff],
      af: () => [0x81, 1, 4, 0x38, 2, 0xff],
      mf: () => [0x81, 1, 4, 0x38, 3, 0xff],
      focus: (d) => [0x81, 1, 4, 8, d === 'far' ? 0x20 | speed.focus : d === 'near' ? 0x30 | speed.focus : 0, 0xff],
      onepush: () => [0x81, 1, 4, 0x18, 1, 0xff],
      subject: (p) => [0x81, 0x0a, 0x11, 0xa3, p, 0xff],
      recall: (n) => [0x81, 1, 4, 0x3f, 2, n, 0xff],
      store: (n) => [0x81, 1, 4, 0x3f, 1, n, 0xff],
    };

    function visca(bytes, c) {
      c = c || cur();
      if (!c) return;
      const p = PROTOS[c.proto] || PROTOS.ptzo_udp;
      let out = bytes;
      if (p.hdr) {
        seq = (seq + 1) >>> 0;
        const n = bytes.length;
        out = [1, 0, (n >> 8) & 255, n & 255, (seq >>> 24) & 255, (seq >> 16) & 255, (seq >> 8) & 255, seq & 255, ...bytes];
      }
      ctx.send({ type: 'visca', ip: c.ip, port: p.port, proto: p.t, bytes: out });
    }

    function saveCams(list, presets, note) {
      ctx.send({ type: 'cams', cams: list, presets: presets || state.camPresets || {}, note });
    }

    function setTracking(c, on) {
      if (c.trackCmd === 'http') ctx.send({ type: 'camhttp', ip: c.ip, path: '/cgi-bin/ptzctrl.cgi?post_image_value&autotrack&' + (on ? 2 : 3) });
      else visca(V.recall(on ? 150 : 151), c);
      saveCams(cams().map((x) => (x.id === c.id ? Object.assign({}, x, { tracking: on }) : x)), null, c.name + ': following ' + (on ? 'on' : 'off'));
    }

    // Touching the camera by hand stops auto-tracking, so the camera doesn't fight the operator
    function manualTouch() {
      const c = cur();
      if (c && c.track && c.tracking) setTracking(c, false);
    }

    // ---------- hold-to-move buttons ----------
    function startHold(what) {
      manualTouch();
      const [kind, dir] = what.split(' ');
      if (kind === 'zoom') visca(V.zoom(dir));
      else if (kind === 'focus') visca(V.focus(dir));
      else visca(V.move(kind));
    }
    function stopHold(what) {
      const kind = what.split(' ')[0];
      if (kind === 'zoom') visca(V.zoom('stop'));
      else if (kind === 'focus') visca(V.focus('stop'));
      else visca(V.move('stop'));
    }

    // ---------- keyboard: hold arrow keys to move, Page Up / Page Down to zoom ----------
    const held = new Set();
    let keyDir = 'stop';
    let zoomKey = '';
    function keysApply() {
      const u = held.has('ArrowUp') && !held.has('ArrowDown');
      const d = held.has('ArrowDown') && !held.has('ArrowUp');
      const l = held.has('ArrowLeft') && !held.has('ArrowRight');
      const r = held.has('ArrowRight') && !held.has('ArrowLeft');
      const dir = (u ? 'up' : d ? 'down' : '') + (l ? 'left' : r ? 'right' : '') || 'stop';
      if (dir !== keyDir) {
        if (dir !== 'stop') manualTouch();
        keyDir = dir;
        visca(V.move(dir));
      }
    }
    function keysStop() {
      if (keyDir !== 'stop') {
        held.clear();
        keysApply();
      }
      if (zoomKey) {
        zoomKey = '';
        visca(V.zoom('stop'));
      }
      held.clear();
    }
    const typing = (e) => {
      const t = e.target;
      return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    };
    document.addEventListener('keydown', (e) => {
      if (!keysOn || out || !cur() || e.ctrlKey || e.metaKey || e.altKey || typing(e) || !dialog.hidden || (ctx.blocked && ctx.blocked())) return;
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        if (!held.has(e.key)) {
          held.add(e.key);
          keysApply();
        }
      } else if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        const z = e.key === 'PageUp' ? 'in' : 'out';
        if (zoomKey !== z) {
          zoomKey = z;
          manualTouch();
          visca(V.zoom(z));
        }
      }
    });
    document.addEventListener('keyup', (e) => {
      if (e.key.startsWith('Arrow') && held.has(e.key)) {
        held.delete(e.key);
        keysApply();
      } else if ((e.key === 'PageUp' || e.key === 'PageDown') && zoomKey) {
        zoomKey = '';
        visca(V.zoom('stop'));
      }
    });
    window.addEventListener('blur', keysStop);
    document.addEventListener('visibilitychange', () => document.hidden && keysStop());

    // ---------- drawing ----------
    function headButtons() {
      if (ctx.inPanel && ctx.dock) return '<button class="btn small" type="button" data-ptz="dock">Dock</button>';
      if (ctx.canPop) return '<button class="btn small" type="button" data-ptz="popout">Pop out</button>';
      return '';
    }
    function draw() {
      if (out) {
        card.innerHTML =
          '<div class="card-head"><h2>PTZ cameras</h2><button class="btn small" type="button" data-ptz="dock">Bring back here</button></div>' +
          '<p class="hint">The camera controls are open in their own window. Drag it to another monitor and size it as you like.</p>';
        return;
      }
      const list = cams();
      if (!list.length) {
        card.innerHTML =
          '<div class="card-head"><h2>PTZ cameras</h2>' + headButtons() + '</div>' +
          '<p class="hint">No cameras yet. Add each PTZOptics camera by its IP address. The booth computer sends the commands to the cameras, so phones and other computers can move them too.</p>' +
          '<button class="btn primary" type="button" data-ptz="edit">Add a camera</button>';
        return;
      }
      const c = cur();
      if (sel !== c.id) sel = c.id;
      const pr = (state.camPresets || {})[c.id] || {};
      const mf = c.focus === 'manual';
      const tr = c.track && c.tracking;
      const arrow = (d) =>
        '<button class="btn pad-btn" type="button" data-hold="' + d + '" aria-label="' + d + '"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="' + ARROW[d] + '"/></svg></button>';
      let h =
        '<div class="card-head"><h2>PTZ cameras</h2><div class="head-btns"><button class="link-btn" type="button" data-ptz="edit">Edit cameras…</button>' + headButtons() + '</div></div>' +
        '<div class="cam-row">' +
        list.map((x) => '<button class="btn" type="button" data-cam="' + x.id + '" aria-pressed="' + (x.id === c.id) + '">' + esc(x.name) + (x.track && x.tracking ? ' · following' : '') + '</button>').join('') +
        '</div><span class="hint">' + esc((PROTOS[c.proto] || PROTOS.ptzo_udp).label) + '</span>'; // camera address only in Edit cameras (1.5.7)
      if (c.track) {
        h +=
          '<div class="track-box' + (tr ? ' on' : '') + '">' +
          '<button class="btn track-btn' + (tr ? ' on' : '') + '" type="button" data-ptz="track" aria-pressed="' + !!tr + '">' + (tr ? '● Following · tap to stop' : 'Follow the speaker') + '</button>' +
          '<div class="three"><button class="btn" type="button" data-subj="2">◀ Person left</button><button class="btn" type="button" data-subj="4">Lock on</button><button class="btn" type="button" data-subj="3">Person right ▶</button></div>' +
          '<span class="hint">' + (tr ? 'The camera moves on its own. Touching the arrows, zoom or a preset stops following.' : 'Pick who to follow with the left/right buttons, then Lock on.') + '</span></div>';
      }
      h +=
        '<button class="btn keys-btn' + (keysOn ? ' on' : '') + '" type="button" data-ptz="keys" aria-pressed="' + keysOn + '">⌨ Arrow keys: ' + (keysOn ? 'On' : 'Off') + '</button>' +
        (keysOn ? '<span class="hint">Hold an arrow key to move ' + esc(c.name) + ' (two keys for diagonal), let go to stop. Page Up / Page Down zoom.</span>' : '') +
        '<div class="ptz-main"><div class="pad"><span></span>' + arrow('up') + '<span></span>' + arrow('left') + '<button class="btn pad-btn home" type="button" data-ptz="home">Home</button>' + arrow('right') + '<span></span>' + arrow('down') + '<span></span></div>' +
        '<div class="zoom-col"><button class="btn" type="button" data-hold="zoom in">Zoom +</button><button class="btn" type="button" data-hold="zoom out">Zoom −</button></div>' +
        '<div class="presets"><span class="hint">Presets: tap to go, hold 1 s to save</span><div class="mem-grid">' +
        Array.from({ length: 8 }, (_, i) => '<button class="btn mem' + (pr[i + 1] ? ' saved' : '') + '" type="button" data-preset="' + (i + 1) + '"><span>' + (pr[i + 1] ? '★ ' : '') + (i + 1) + '</span></button>').join('') +
        '</div></div></div>' +
        '<div class="focus-box"><div class="card-head"><b>Focus</b><div class="seg"><button class="btn" type="button" data-focus="auto" aria-pressed="' + !mf + '">Auto</button><button class="btn" type="button" data-focus="manual" aria-pressed="' + mf + '">Manual</button></div></div>' +
        '<div class="three"><button class="btn" type="button" data-hold="focus near"' + (mf ? '' : ' disabled') + '>Near</button><button class="btn" type="button" data-hold="focus far"' + (mf ? '' : ' disabled') + '>Far</button><button class="btn" type="button" data-ptz="onepush">Focus once</button></div>' +
        '<span class="hint">' + (mf ? 'Manual: hold Near or Far until it looks sharp. Focus stays put when people walk in front.' : 'Auto: the camera keeps refocusing on its own. Switch to Manual to lock it.') + '</span></div>' +
        '<div class="form-row"><label class="field"><span>Move speed</span><input type="range" min="1" max="24" data-speed="pan" value="' + speed.pan + '"></label>' +
        '<label class="field"><span>Zoom speed</span><input type="range" min="0" max="7" data-speed="zoom" value="' + speed.zoom + '"></label>' +
        '<label class="field"><span>Focus speed</span><input type="range" min="0" max="7" data-speed="focus" value="' + speed.focus + '"></label></div>';
      card.innerHTML = h;
    }

    // ---------- clicks and holds ----------
    let holding = null;
    let presetTimer = null;
    let presetSaved = false;
    card.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.hold) {
        e.preventDefault();
        holding = b.dataset.hold;
        try {
          b.setPointerCapture(e.pointerId);
        } catch (x) {}
        startHold(holding);
      } else if (b.dataset.preset) {
        presetSaved = false;
        const n = +b.dataset.preset;
        presetTimer = setTimeout(() => {
          presetTimer = null;
          presetSaved = true;
          const c = cur();
          visca(V.store(n));
          const all = JSON.parse(JSON.stringify(state.camPresets || {}));
          all[c.id] = Object.assign({}, all[c.id], { [n]: true });
          saveCams(cams(), all, c.name + ': saved preset ' + n);
          b.classList.add('flash');
        }, 1000);
      }
    });
    const endHold = () => {
      if (holding) {
        stopHold(holding);
        holding = null;
      }
    };
    card.addEventListener('pointerup', endHold);
    card.addEventListener('pointercancel', endHold);
    card.addEventListener('lostpointercapture', endHold);
    card.addEventListener('pointerup', (e) => {
      const b = e.target.closest('[data-preset]');
      if (!b || !presetTimer) return;
      clearTimeout(presetTimer);
      presetTimer = null;
      if (!presetSaved) {
        manualTouch();
        visca(V.recall(+b.dataset.preset));
      }
    });
    card.addEventListener('pointerleave', () => {
      if (presetTimer) {
        clearTimeout(presetTimer);
        presetTimer = null;
      }
    });
    card.addEventListener('contextmenu', (e) => e.target.closest('[data-preset],[data-hold]') && e.preventDefault());

    card.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const c = cur();
      if (b.dataset.cam) {
        keysStop();
        sel = +b.dataset.cam;
        store.set('v8hd-camsel', sel);
        lastKey = '';
        refresh();
      } else if (b.dataset.subj) {
        visca(V.subject(+b.dataset.subj));
      } else if (b.dataset.focus) {
        const manual = b.dataset.focus === 'manual';
        visca(manual ? V.mf() : V.af());
        saveCams(cams().map((x) => (x.id === c.id ? Object.assign({}, x, { focus: manual ? 'manual' : 'auto' }) : x)));
      } else if (b.dataset.ptz === 'home') {
        manualTouch();
        visca(V.home());
      } else if (b.dataset.ptz === 'onepush') {
        visca(V.onepush());
      } else if (b.dataset.ptz === 'track') {
        setTracking(c, !c.tracking);
      } else if (b.dataset.ptz === 'keys') {
        keysStop();
        keysOn = !keysOn;
        store.set('v8hd-camkeys', keysOn);
        lastKey = '';
        refresh();
      } else if (b.dataset.ptz === 'edit') {
        openEditor();
      } else if (b.dataset.ptz === 'popout') {
        keysStop();
        ctx.popOut();
      } else if (b.dataset.ptz === 'dock') {
        if (ctx.dock) ctx.dock();
      }
    });
    card.addEventListener('change', (e) => {
      const k = e.target.dataset.speed;
      if (!k) return;
      speed[k] = +e.target.value;
      store.set('v8hd-camspeed', speed);
    });

    // ---------- edit cameras ----------
    function openEditor() {
      editing = JSON.parse(JSON.stringify(cams()));
      if (!editing.length) editing.push(blank());
      drawEditor();
      dialog.hidden = false;
    }
    function blank() {
      const id = Math.max(0, ...cams().map((c) => c.id), ...(editing || []).map((c) => c.id)) + 1;
      return { id, name: 'Camera ' + id, ip: '192.168.1.' + (59 + id), proto: 'ptzo_udp', track: false, trackCmd: 'preset' };
    }
    function drawEditor() {
      const list = dialog.querySelector('[data-camlist]');
      list.innerHTML = editing
        .map(
          (c, i) =>
            '<div class="cam-edit" data-i="' + i + '">' +
            '<div class="form-row"><label class="field">Name<input type="text" maxlength="20" data-f="name" value="' + esc(c.name) + '"></label>' +
            '<label class="field">IP address<input type="text" inputmode="decimal" data-f="ip" value="' + esc(c.ip) + '"></label></div>' +
            '<label class="field">Control protocol<select data-f="proto">' +
            Object.entries(PROTOS).map(([k, p]) => '<option value="' + k + '"' + (c.proto === k ? ' selected' : '') + '>' + esc(p.label) + '</option>').join('') +
            '</select></label>' +
            '<label class="check"><input type="checkbox" data-f="track"' + (c.track ? ' checked' : '') + '> Auto-tracking camera (PTZOptics Move SE / Move)</label>' +
            (c.track
              ? '<label class="field">Tracking on/off command<select data-f="trackCmd"><option value="preset"' + (c.trackCmd !== 'http' ? ' selected' : '') + '>Presets 150 / 151 (newer firmware)</option><option value="http"' + (c.trackCmd === 'http' ? ' selected' : '') + '>Web command (older firmware)</option></select></label>'
              : '') +
            '<button class="link-btn danger" type="button" data-remove="' + i + '">Remove ' + esc(c.name) + '</button></div>'
        )
        .join('');
      dialog.querySelector('[data-err]').hidden = true;
    }
    dialog.addEventListener('input', (e) => {
      const row = e.target.closest('.cam-edit');
      if (!row || !e.target.dataset.f) return;
      const c = editing[+row.dataset.i];
      const f = e.target.dataset.f;
      c[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim();
      if (f === 'track') {
        if (!c.track) c.tracking = false;
        drawEditor();
      }
    });
    dialog.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.remove !== undefined) {
        editing.splice(+b.dataset.remove, 1);
        drawEditor();
      } else if (b.dataset.add !== undefined) {
        editing.push(blank());
        drawEditor();
      } else if (b.dataset.cancel !== undefined) {
        dialog.hidden = true;
      }
    });
    dialog.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = editing.find((c) => !/^\d{1,3}(\.\d{1,3}){3}$/.test(c.ip));
      if (bad) {
        const err = dialog.querySelector('[data-err]');
        err.textContent = '“' + bad.ip + '” isn’t an IP address like 192.168.1.60.';
        err.hidden = false;
        return;
      }
      editing.forEach((c, i) => (c.name = String(c.name || '').trim() || 'Camera ' + (i + 1)));
      saveCams(editing, null, 'Cameras saved');
      dialog.hidden = true;
    });

    function refresh() {
      const key = JSON.stringify([state.cams, state.camPresets, sel, keysOn, out]);
      if (key === lastKey || holding) return; // don't redraw under a finger that's holding a button
      lastKey = key;
      draw();
    }

    return {
      render(s) {
        state = s || state;
        refresh();
      },
      isEditing: () => !dialog.hidden,
      setOut(v) {
        if (v) keysStop();
        out = !!v;
        refresh();
      },
    };
  }

  window.V8Ptz = { create, PROTOS };
})();
