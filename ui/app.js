/*
 * Control panel UI. Runs in three places:
 *  - host window (Electron, file://): drives the V-8HD through the local Engine
 *  - remote window (Electron, loaded from the host over http)
 *  - any phone/tablet/computer browser pointed at the host (http)
 */
(function () {
  'use strict';
  const P = window.V8Protocol;
  const $ = (id) => document.getElementById(id);
  const app = window.v8app || null;
  const isLocal = location.protocol === 'file:';

  let state = P.initialState();
  let transport = null;
  let mode = isLocal ? 'host' : 'remote';
  // The PTZ cameras popped out into their own window (desktop app)
  const PANEL = new URLSearchParams(location.search).get('panel') === 'ptz';
  if (PANEL) {
    document.documentElement.classList.add('panel-ptz');
    document.title = 'PTZ cameras';
  }
  let dragging = null; // id of slider being dragged (don't overwrite it from state)

  // ---------- build static UI ----------
  function buildBus(rowId, type) {
    const row = $(rowId);
    for (let i = 1; i <= 8; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'src';
      b.dataset.input = i;
      b.innerHTML = '<span>' + i + '</span><small></small>';
      b.addEventListener('click', () => send({ type, input: i }));
      row.appendChild(b);
    }
  }
  buildBus('pgmRow', 'pgm');
  buildBus('pstRow', 'pst');

  function options(list) {
    return list.map((s, i) => '<option value="' + i + '">' + s + '</option>').join('');
  }

  function sourceOptions() {
    return P.SOURCES.map((s, i) => '<option value="' + i + '">' + s + '</option>').join('');
  }

  [1, 2].forEach((n) => {
    const card = document.createElement('div');
    card.className = 'card pinp';
    card.innerHTML =
      '<div class="card-head"><h2>PinP ' + n + '</h2><button class="btn toggle" type="button" id="pinpOn' + n + '" aria-pressed="false">OFF</button></div>' +
      '<label class="field">Source<select id="pinpSrc' + n + '">' + sourceOptions() + '</select></label>' +
      '<label class="field"><span>Size · <b id="pinpSizeL' + n + '"></b></span><input type="range" min="10" max="100" id="pinpSize' + n + '"></label>' +
      '<label class="field"><span>Position H · <b id="pinpPosHL' + n + '"></b></span><input type="range" min="-50" max="50" id="pinpPosH' + n + '"></label>' +
      '<label class="field"><span>Position V · <b id="pinpPosVL' + n + '"></b></span><input type="range" min="-50" max="50" id="pinpPosV' + n + '"></label>' +
      '<div class="form-row">' +
      '<label class="field">Shape<select id="pinpShape' + n + '">' + options(P.SHAPES) + '</select></label>' +
      '<label class="field">Border<select id="pinpBorder' + n + '">' + options(P.BORDER_COLORS) + '</select></label>' +
      '</div>' +
      '<label class="field"><span>Border width · <b id="pinpBWL' + n + '"></b></span><input type="range" min="0" max="14" id="pinpBW' + n + '"></label>';
    $('pinpWrap').appendChild(card);
    $('pinpOn' + n).addEventListener('click', () => send({ type: 'pinpOn', n, on: !state.pinp[n - 1].on }));
    $('pinpSrc' + n).addEventListener('change', (e) => send({ type: 'pinpSource', n, source: Number(e.target.value) }));
    $('pinpShape' + n).addEventListener('change', (e) => send({ type: 'pinpShape', n, value: Number(e.target.value) }));
    $('pinpBorder' + n).addEventListener('change', (e) => send({ type: 'pinpBorderColor', n, value: Number(e.target.value) }));
    slider('pinpBW' + n, (v) => send({ type: 'pinpBorderWidth', n, value: v }), (v) => ($('pinpBWL' + n).textContent = v === 0 ? 'None' : v));
    slider('pinpSize' + n, (v) => send({ type: 'pinpSize', n, value: v }), (v) => ($('pinpSizeL' + n).textContent = v + '%'));
    slider('pinpPosH' + n, (v) => send({ type: 'pinpPosH', n, value: v }), (v) => ($('pinpPosHL' + n).textContent = signed(v) + '%'));
    slider('pinpPosV' + n, (v) => send({ type: 'pinpPosV', n, value: v }), (v) => ($('pinpPosVL' + n).textContent = signed(v) + '%'));
  });

  for (let m = 1; m <= 8; m++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn mem';
    b.innerHTML = '<span>' + m + '</span><small></small>';
    b.dataset.memory = m;
    b.addEventListener('click', () => send({ type: 'memory', memory: m }));
    $('memGrid').appendChild(b);
  }

  for (let n = 1; n <= 8; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn mem';
    b.innerHTML = '<span>' + n + '</span><small></small>';
    b.dataset.still = n;
    b.addEventListener('click', () => send({ type: 'still', still: n }));
    $('stillGrid').appendChild(b);
  }
  $('stillBackBtn').addEventListener('click', () => send({ type: 'stillBack' }));
  $('stillSetBtn').addEventListener('click', () => {
    const st = state.stills;
    const grid = $('stillNames');
    grid.innerHTML = '';
    for (let i = 0; i < 8; i++) {
      const l = document.createElement('label');
      l.textContent = 'Still ' + (i + 1);
      const input = document.createElement('input');
      input.maxLength = 16;
      input.value = st.labels[i] || '';
      l.appendChild(input);
      grid.appendChild(l);
    }
    $('stillDialog').hidden = false;
    grid.querySelector('input').focus();
  });
  $('stillCancel').addEventListener('click', () => ($('stillDialog').hidden = true));
  $('stillForm').addEventListener('submit', (e) => {
    e.preventDefault();
    send({
      type: 'stillSettings',
      labels: Array.from($('stillNames').querySelectorAll('input')).map((i) => i.value),
    });
    $('stillDialog').hidden = true;
  });

  function signed(v) {
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
  }

  /** Range input that sends while dragging (throttled) and on release. */
  function slider(id, onSend, onLabel) {
    const el = $(id);
    let timer = null;
    let pending = null;
    const flush = () => {
      timer = null;
      if (pending !== null) {
        onSend(pending);
        pending = null;
      }
    };
    el.addEventListener('pointerdown', () => (dragging = id));
    el.addEventListener('input', () => {
      const v = Number(el.value);
      if (onLabel) onLabel(v);
      pending = v;
      if (!timer) timer = setTimeout(flush, 80);
    });
    el.addEventListener('change', () => {
      dragging = null;
      clearTimeout(timer);
      pending = Number(el.value);
      flush();
    });
    el.addEventListener('blur', () => (dragging = dragging === id ? null : dragging));
  }

  $('cutBtn').addEventListener('click', () => send({ type: 'cut' }));
  $('autoBtn').addEventListener('click', () => send({ type: 'auto' }));
  $('transType').addEventListener('change', (e) => send({ type: 'transType', value: Number(e.target.value) }));
  slider('transTime', (v) => send({ type: 'transTime', value: v }), (v) => ($('transTimeLabel').textContent = (v / 10).toFixed(1) + ' s'));
  $('dskBtn').addEventListener('click', () => send({ type: 'dskOn', on: !state.dsk.on }));
  slider('fade', (v) => send({ type: 'fade', value: v }), fadeLabel);
  $('fadeReset').addEventListener('click', () => send({ type: 'fade', value: 0 }));
  const isBlack = () => state.fade <= -60;
  $('ftbBtn').addEventListener('click', () => send({ type: 'ftb', on: !isBlack() }));
  $('clearLog').addEventListener('click', () => ($('log').innerHTML = ''));
  $('videoFull').addEventListener('click', () => {
    const box = $('videoBox');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => {});
    else if (box.webkitRequestFullscreen) box.webkitRequestFullscreen();
  });

  function fadeLabel(v) {
    $('fadeLabel').textContent = v === 0 ? 'Normal' : (v < 0 ? 'Left ' : 'Right ') + Math.round((Math.abs(v) / 63) * 100) + '%';
  }

  // Rename dialog (inputs and memories share it)
  let renameKind = 'label';
  function openRename(kind) {
    renameKind = kind;
    const isMem = kind === 'memLabel';
    $('renameTitle').textContent = isMem ? 'Rename memories' : 'Rename inputs';
    $('renameDesc').textContent = isMem
      ? 'Names show under the memory numbers on every connected computer. Leave a box empty for no name.'
      : 'Names show on every computer connected to this switcher.';
    const grid = $('renameGrid');
    grid.innerHTML = '';
    const names = isMem ? state.memLabels || [] : state.labels;
    for (let i = 0; i < 8; i++) {
      const l = document.createElement('label');
      l.textContent = (isMem ? 'Memory ' : 'Input ') + (i + 1);
      const input = document.createElement('input');
      input.maxLength = isMem ? 16 : 24;
      input.value = names[i] || '';
      input.dataset.n = i + 1;
      l.appendChild(input);
      grid.appendChild(l);
    }
    $('renameDialog').hidden = false;
    grid.querySelector('input').focus();
  }
  $('renameBtn').addEventListener('click', () => openRename('label'));
  $('renameMemBtn').addEventListener('click', () => openRename('memLabel'));
  $('renameCancel').addEventListener('click', () => ($('renameDialog').hidden = true));
  $('renameForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const isMem = renameKind === 'memLabel';
    const names = isMem ? state.memLabels || [] : state.labels;
    $('renameGrid').querySelectorAll('input').forEach((input) => {
      const i = Number(input.dataset.n);
      if (input.value.trim() === (names[i - 1] || '')) return;
      if (isMem) send({ type: 'memLabel', memory: i, name: input.value });
      else send({ type: 'label', input: i, name: input.value });
    });
    $('renameDialog').hidden = true;
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (!$('pinDialog').hidden || !$('renameDialog').hidden || !$('stillDialog').hidden || !$('menuPanel').hidden || !$('camDialog').hidden) return;
    if (e.metaKey || e.ctrlKey || e.altKey || PANEL) return;
    const m = /^Digit([1-8])$/.exec(e.code);
    if (m) {
      e.preventDefault();
      send({ type: e.shiftKey ? 'pgm' : 'pst', input: Number(m[1]) });
    } else if (e.code === 'KeyB') {
      e.preventDefault();
      send({ type: 'ftb', on: !isBlack() });
    } else if (e.code === 'Space') {
      e.preventDefault();
      send({ type: 'cut' });
    } else if (e.code === 'Enter' && t.tagName !== 'BUTTON') {
      e.preventDefault();
      send({ type: 'auto' });
    }
  });

  if (app && (app.isElectron || typeof app.openSetup === 'function')) {
    $('settingsBtn').hidden = false;
    $('settingsBtn').addEventListener('click', () => app.openSetup());
  }


  // ---------- switcher MENU ----------
  const M = window.V8Menu;
  let menuSection = null;
  const menuCtl = {}; // item id -> { item, input, val }
  let menuDrag = null;

  function openMenu() {
    $('menuPanel').hidden = false;
    const nav = $('menuNav');
    if (!nav.children.length) {
      M.sections.forEach((sec) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = sec.name;
        b.dataset.section = sec.id;
        b.addEventListener('click', () => showMenuSection(sec.id));
        nav.appendChild(b);
      });
    }
    showMenuSection(menuSection || 'sys');
    send({ type: 'menuRead', section: 'sys' }); // also gets the firmware version
  }

  function closeMenu() {
    $('menuPanel').hidden = true;
  }

  function showMenuSection(id) {
    menuSection = id;
    const sec = M.sections.find((x) => x.id === id);
    document.querySelectorAll('#menuNav button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.section === id)));
    const box = $('menuContent');
    box.innerHTML = '';
    for (const k in menuCtl) delete menuCtl[k];
    const h = document.createElement('h3');
    h.textContent = sec.name;
    h.style.margin = '6px 0';
    box.appendChild(h);
    const note = document.createElement('p');
    note.className = 'note';
    note.textContent = (sec.note ? sec.note + ' ' : '') + 'Values are read from the switcher; changes are sent right away.';
    box.appendChild(note);
    sec.groups.forEach((g, gi) => {
      let parent = box;
      if (g.name) {
        const d = document.createElement('details');
        d.className = 'menu-group';
        d.open = gi <= 1 || sec.groups.length <= 3;
        const sum = document.createElement('summary');
        sum.textContent = g.name;
        d.appendChild(sum);
        box.appendChild(d);
        parent = d;
      } else if (g.items.length) {
        const d = document.createElement('div');
        d.className = 'menu-group';
        box.appendChild(d);
        parent = d;
      }
      g.items.forEach((it) => parent.appendChild(menuRow(it)));
    });
    send({ type: 'menuRead', section: id });
    renderMenu();
  }

  function menuRow(it) {
    const row = document.createElement('div');
    row.className = 'menu-row';
    const label = document.createElement('label');
    label.textContent = it.name;
    const inputId = 'm_' + it.id;
    label.htmlFor = inputId;
    const ctl = document.createElement('div');
    ctl.className = 'ctl';
    const val = document.createElement('span');
    val.className = 'val';
    let input = null;
    if (it.kind === 'enum') {
      input = document.createElement('select');
      it.options.forEach((o, i) => {
        const opt = document.createElement('option');
        opt.value = i;
        opt.textContent = o;
        input.appendChild(opt);
      });
      input.addEventListener('change', () => setMenu(it, Number(input.value)));
      ctl.appendChild(input);
    } else if (it.kind === 'range') {
      input = document.createElement('input');
      input.type = 'range';
      input.min = it.inf ? it.min - 1 : it.min;
      input.max = it.max;
      input.step = 1;
      let timer = null;
      input.addEventListener('pointerdown', () => (menuDrag = it.id));
      input.addEventListener('input', () => {
        val.textContent = M.display(it, Number(input.value));
        clearTimeout(timer);
        timer = setTimeout(() => setMenu(it, Number(input.value)), 150);
      });
      input.addEventListener('change', () => {
        menuDrag = null;
        clearTimeout(timer);
        setMenu(it, Number(input.value));
      });
      ctl.appendChild(input);
      ctl.appendChild(val);
    } else {
      ctl.appendChild(val);
    }
    if (input) {
      input.id = inputId;
      input.disabled = true;
    }
    row.appendChild(label);
    row.appendChild(ctl);
    menuCtl[it.id] = { item: it, input, val };
    return row;
  }

  function setMenu(it, raw) {
    const cur = state.menu ? state.menu[it.id] : undefined;
    if (cur === raw) return;
    if (it.confirm && !window.confirm(it.confirm)) {
      renderMenu();
      return;
    }
    send({ type: 'menuSet', id: it.id, value: raw });
  }

  function renderMenu() {
    if ($('menuPanel').hidden) return;
    const values = state.menu || {};
    const fw = values['020000'];
    $('menuFw').textContent = fw ? 'Switcher firmware ' + fw : '';
    for (const id in menuCtl) {
      const c = menuCtl[id];
      const raw = values[id];
      if (c.input) {
        c.input.disabled = raw == null;
        if (raw != null && document.activeElement !== c.input && menuDrag !== id) c.input.value = String(raw);
      }
      if (c.val && menuDrag !== id) c.val.textContent = M.display(c.item, raw);
    }
  }

  $('menuBtn').addEventListener('click', openMenu);
  $('menuClose').addEventListener('click', closeMenu);
  $('menuRefresh').addEventListener('click', () => menuSection && send({ type: 'menuRead', section: menuSection }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('menuPanel').hidden) closeMenu();
  });

  // ---------- render ----------
  function render() {
    const s = state;
    ptz.render(s);
    document.querySelectorAll('#pgmRow .src').forEach((b) => {
      const i = Number(b.dataset.input);
      b.classList.toggle('pgm', s.pgm === i);
      b.querySelector('small').textContent = s.labels[i - 1];
      b.setAttribute('aria-label', 'Program ' + i + ' ' + s.labels[i - 1] + (s.pgm === i ? ', on air' : ''));
    });
    document.querySelectorAll('#pstRow .src').forEach((b) => {
      const i = Number(b.dataset.input);
      b.classList.toggle('pst', s.pst === i);
      b.querySelector('small').textContent = s.labels[i - 1];
      b.setAttribute('aria-label', 'Preview ' + i + ' ' + s.labels[i - 1] + (s.pst === i ? ', selected' : ''));
    });
    $('transType').value = String(s.transType);
    setSlider('transTime', s.transTime, (v) => ($('transTimeLabel').textContent = (v / 10).toFixed(1) + ' s'));
    [1, 2].forEach((n) => {
      const p = s.pinp[n - 1];
      const btn = $('pinpOn' + n);
      btn.textContent = p.on ? 'ON' : 'OFF';
      btn.classList.toggle('on', p.on);
      btn.setAttribute('aria-pressed', String(p.on));
      if (document.activeElement !== $('pinpSrc' + n)) $('pinpSrc' + n).value = String(p.source);
      if (document.activeElement !== $('pinpShape' + n) && p.shape != null) $('pinpShape' + n).value = String(p.shape);
      if (document.activeElement !== $('pinpBorder' + n) && p.borderColor != null) $('pinpBorder' + n).value = String(p.borderColor);
      if (p.borderWidth != null) setSlider('pinpBW' + n, p.borderWidth, (v) => ($('pinpBWL' + n).textContent = v === 0 ? 'None' : v));
      setSlider('pinpSize' + n, p.size, (v) => ($('pinpSizeL' + n).textContent = v + '%'));
      setSlider('pinpPosH' + n, p.posH, (v) => ($('pinpPosHL' + n).textContent = signed(v) + '%'));
      setSlider('pinpPosV' + n, p.posV, (v) => ($('pinpPosVL' + n).textContent = signed(v) + '%'));
    });
    $('dskBtn').textContent = 'DSK: ' + (s.dsk.on ? 'On' : 'Off');
    $('dskBtn').classList.toggle('on', s.dsk.on);
    $('dskBtn').setAttribute('aria-pressed', String(s.dsk.on));
    setSlider('fade', s.fade, fadeLabel);
    const black = s.fade <= -60;
    $('ftbBtn').textContent = black ? 'Black · tap to fade up' : 'Fade to black';
    $('ftbBtn').setAttribute('aria-pressed', String(black));
    const st = s.stills;
    if (st) {
      const knob = st.mode === 'knob';
      const onAir = knob ? (s.fade > 0 && st.knobStill ? st.knobStill : 0) : s.pgm === st.channel && st.assigned >= 1 ? st.assigned : 0;
      document.querySelectorAll('#stillGrid .btn').forEach((b) => {
        const n = Number(b.dataset.still);
        const name = st.labels[n - 1] || '';
        b.classList.toggle('onair', n === onAir);
        b.querySelector('small').textContent = n === onAir ? 'ON AIR' : name;
        b.querySelector('small').hidden = !(name || n === onAir);
        b.setAttribute('aria-label', 'Put still ' + n + (name ? ' ' + name : '') + ' on air' + (n === onAir ? ', currently on air' : ''));
        b.title = name ? 'Still ' + n + ': ' + name : 'Still ' + n;
      });
      if (knob) {
        $('stillBackBtn').disabled = !onAir;
        $('stillBackBtn').textContent = 'Back to program';
        $('stillNote').textContent = onAir ? 'Tap another still to switch, or Back to program' : 'Tap a still to fade it out over everything';
      } else {
        $('stillBackBtn').disabled = s.pgm !== st.channel;
        $('stillBackBtn').textContent = 'Back to ' + (st.returnTo && st.returnTo !== st.channel ? s.labels[st.returnTo - 1] : 'cameras');
        $('stillNote').textContent = 'Uses input ' + st.channel + ' (' + s.labels[st.channel - 1] + ') · ' + (st.mode === 'cut' ? 'cut' : 'fade');
      }
    }
    document.querySelectorAll('#memGrid .btn').forEach((b) => {
      const m = Number(b.dataset.memory);
      const name = (s.memLabels && s.memLabels[m - 1]) || '';
      b.classList.toggle('last', m === s.memory);
      b.querySelector('small').textContent = name;
      b.querySelector('small').hidden = !name;
      b.setAttribute('aria-label', 'Recall memory ' + m + (name ? ', ' + name : ''));
      b.title = name ? 'Memory ' + m + ': ' + name : 'Memory ' + m;
    });

    const pill = $('statusPill');
    pill.classList.remove('ok', 'warn', 'bad');
    if (s.demo) {
      pill.classList.add('warn');
      $('statusText').textContent = 'Demo mode';
    } else if (s.switcher.connected) {
      pill.classList.add('ok');
      $('statusText').textContent = 'V-8HD connected';
    } else {
      pill.classList.add('bad');
      $('statusText').textContent = 'V-8HD not found';
    }
    $('demoBtn').textContent = 'Demo mode: ' + (s.demo ? 'On' : 'Off');
    $('demoBtn').setAttribute('aria-pressed', String(s.demo));
    renderMenu();
  }

  function setSlider(id, value, label) {
    if (dragging === id) return;
    $(id).value = String(value);
    label(value);
  }

  function addLog(e) {
    const div = document.createElement('div');
    div.className = e.dir || '';
    const time = new Date(e.t || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const arrow = e.dir === 'out' ? '→ ' : '';
    const who = e.source && e.source !== 'local' ? '  (from ' + e.source + ')' : '';
    const ts = document.createElement('span');
    ts.className = 'time';
    ts.textContent = time;
    div.appendChild(ts);
    div.appendChild(document.createTextNode(arrow + e.text + who));
    const log = $('log');
    log.appendChild(div);
    while (log.children.length > 200) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }

  function banner(text) {
    $('banner').hidden = !text;
    $('banner').textContent = text || '';
  }

  function send(cmd) {
    // On the booth computer, camera commands go straight to the cameras (no switcher involved)
    if (mode === 'host' && cmd && (cmd.type === 'visca' || cmd.type === 'camhttp')) {
      if (app && app.camera) app.camera(cmd);
      return;
    }
    if (transport) transport.send(cmd);
  }

  const ptz = window.V8Ptz.create({
    card: $('ptzCard'),
    dialog: $('camDialog'),
    send: (cmd) => send(cmd),
    inPanel: PANEL,
    canPop: !PANEL && !!(app && app.openPanel),
    popOut: () => app.openPanel('ptz'),
    dock: app && app.dockPanel ? () => app.dockPanel('ptz') : PANEL ? () => window.close() : null,
    blocked: () => !$('pinDialog').hidden || !$('renameDialog').hidden || !$('stillDialog').hidden || !$('menuPanel').hidden,
  });

  // ---------- host: talk to the switcher directly ----------
  async function startHost() {
    const info = app && app.getHostInfo ? await app.getHostInfo() : null;
    document.querySelectorAll('.host-only').forEach((el) => (el.hidden = false));
    let engineState = null;
    let videoStatus = { available: false };
    const publish = () => {
      if (!engineState) return;
      state = Object.assign({}, engineState, { video: { available: videoStatus.available, fps: videoStatus.fps } });
      render();
      if (app && app.pushState) app.pushState(state);
    };
    const engine = new window.V8Engine({
      labels: info && info.labels,
      memLabels: info && info.memLabels,
      cams: info && info.cams,
      camPresets: info && info.camPresets,
      stills: info && info.stills,
      fixStillInput: !!(info && info.fixStillInput),
      onStillInputFixed: () => app && app.stillInputFixed && app.stillInputFixed(),
      deviceName: info && info.deviceName,
      onState: (s) => {
        engineState = s;
        publish();
      },
      onLog: (e) => {
        addLog(e);
        if (app && app.pushLog) app.pushLog(e);
      },
    });
    transport = { send: (cmd) => engine.execute(cmd, 'local') };
    if (app && app.onRemoteCmd) app.onRemoteCmd((cmd, ip) => engine.execute(cmd, ip || 'remote'));

    $('sub').textContent = (info ? 'v' + info.version + ' · ' : '') + 'Host: ' + (info ? info.name : 'this computer');
    if (info) {
      const where = info.addresses.length ? info.addresses.map((a) => a + ':' + info.port).join(' or ') : 'port ' + info.port;
      $('netInfo').textContent = 'Other computers connect to ' + where + (info.pinSet ? ' (PIN required)' : '');
    }

    $('demoBtn').addEventListener('click', () => engine.setDemo(!engine.state.demo));
    $('testBtn').addEventListener('click', () => engine.testConnection());
    $('devicePick').addEventListener('change', (e) => {
      engine.selectDevice(e.target.value);
      if (app && app.saveDevice) app.saveDevice(e.target.value);
    });

    // ---- optional live view from an HDMI capture device ----
    const capture = new window.V8Video({
      videoEl: $('videoLocal'),
      prefs: info && info.video,
      pushFrame: (bytes) => app && app.pushFrame && app.pushFrame(bytes),
      onVideoOff: () => app && app.videoOff && app.videoOff(),
      onStatus: (v) => {
        videoStatus = v;
        $('videoBox').hidden = !v.available;
        $('videoLocal').hidden = !v.available;
        $('videoOptional').hidden = v.available;
        $('videoInfo').textContent = v.available
          ? v.label + (v.viewers ? ' · ' + v.viewers + ' watching remotely' : '')
          : v.error || '';
        if (v.available) $('videoCard').open = true;
        publish();
      },
    });
    $('videoCard').hidden = false;
    $('videoTools').hidden = false;
    $('videoHelp').hidden = false;
    if (info && info.video) $('videoQuality').value = info.video.fps + ',' + info.video.width;
    if ($('videoQuality').selectedIndex < 0) $('videoQuality').value = '10,640';
    const fillSources = async () => {
      const list = await capture.listDevices();
      const current = capture.prefs.deviceId;
      $('videoSource').innerHTML =
        '<option value="">Off</option>' +
        list.map((d) => '<option value="' + escapeHtml(d.deviceId) + '"' + (d.deviceId === current && capture.stream ? ' selected' : '') + '>' + escapeHtml(d.label) + '</option>').join('');
      if (capture.error) $('videoInfo').textContent = capture.error;
    };
    $('videoSource').innerHTML = '<option value="">Off</option>';
    $('videoCard').addEventListener('toggle', () => {
      if ($('videoCard').open) fillSources();
    });
    $('videoSource').addEventListener('change', async (e) => {
      await capture.start(e.target.value);
      if (app && app.saveVideoPrefs) app.saveVideoPrefs(capture.prefs);
    });
    $('videoQuality').addEventListener('change', (e) => {
      const [fps, width] = e.target.value.split(',').map(Number);
      capture.setQuality(fps, width);
      if (app && app.saveVideoPrefs) app.saveVideoPrefs(capture.prefs);
    });
    if (app && app.onViewers) app.onViewers((n) => capture.setViewers(n));
    capture.setViewers((info && info.viewers) || 0);
    capture.autoStart().then(() => {
      if (capture.stream) fillSources();
    });

    await engine.init();
    if (info && info.demo) engine.setDemo(true);
    const refreshDevices = () => {
      const list = engine.listDevices();
      const sel = $('devicePick');
      const current = engine.state.switcher.device;
      const html = list.length
        ? list.map((n) => '<option' + (n === current ? ' selected' : '') + '>' + escapeHtml(n) + '</option>').join('')
        : '<option value="">No MIDI devices</option>';
      if (sel.innerHTML !== html) sel.innerHTML = html;
    };
    refreshDevices();
    setInterval(refreshDevices, 2000);
  }

  // ---------- remote: talk to the host over the network ----------
  function startRemote() {
    $('hostPill').hidden = false;
    let pin = '';
    try {
      pin = localStorage.getItem('v8hd-pin') || '';
    } catch (e) {}
    const hashPin = /^#pin=(\d{1,8})$/.exec(location.hash);
    if (hashPin) {
      pin = hashPin[1];
      history.replaceState(null, '', location.pathname + location.search);
    }
    let source = null;
    let loadedVersion = '';

    const hostPill = (ok, text) => {
      const el = $('hostPill');
      el.className = 'pill ' + (ok ? 'ok' : 'bad');
      el.innerHTML = '<span class="dot"></span>';
      el.appendChild(document.createTextNode(text));
    };

    transport = {
      send(cmd) {
        fetch('/api/cmd', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PIN': pin },
          body: JSON.stringify(cmd),
        })
          .then((r) => {
            if (r.status === 401) askPin(true);
            else if (!r.ok) addLog({ dir: 'error', text: 'The booth computer rejected the command.' });
          })
          .catch(() => addLog({ dir: 'error', text: 'Could not reach the booth computer.' }));
      },
    };

    async function connect() {
      let info;
      try {
        info = await (await fetch('/api/info', { cache: 'no-store' })).json();
      } catch (e) {
        hostPill(false, 'Booth computer offline');
        banner('Can’t reach the booth computer. Make sure it’s on and the V-8HD Controller app is running. Retrying…');
        setTimeout(connect, 3000);
        return;
      }
      // The booth computer was updated since this page loaded: load the new version
      if (loadedVersion && info.version && info.version !== loadedVersion) {
        location.reload();
        return;
      }
      loadedVersion = info.version;
      $('sub').textContent = 'v' + info.version + ' · Remote control';
      if (info.pinRequired) {
        const ok = pin && (await fetch('/api/check', { headers: { 'X-PIN': pin } }).then((r) => r.ok, () => false));
        if (!ok) return askPin(!!pin);
      }
      openStream(info);
    }

    function openStream(info) {
      if (source) source.close();
      source = new EventSource('/api/events' + (pin ? '?pin=' + encodeURIComponent(pin) : ''));
      source.addEventListener('open', () => {
        hostPill(true, info.name);
        banner('');
        if (videoOn) restartImg();
        // After a reconnect, check whether the booth computer now runs a newer version
        fetch('/api/info', { cache: 'no-store' })
          .then((r) => r.json())
          .then((i) => {
            if (i.version && loadedVersion && i.version !== loadedVersion) location.reload();
          }, () => {});
      });
      source.addEventListener('state', (e) => {
        state = JSON.parse(e.data);
        render();
        remoteVideo(state.video && state.video.available);
        if (!state.switcher.connected && !state.demo) banner('The booth computer is running, but the V-8HD isn’t connected to it. Check the USB cable and that the switcher is on.');
        else banner('');
      });
      source.addEventListener('log', (e) => addLog(JSON.parse(e.data)));
      source.addEventListener('error', () => {
        hostPill(false, info.name + ' (reconnecting)');
        banner('Lost connection to the booth computer. Reconnecting…');
      });
    }

    // ---- live view (only when the booth computer has a capture device running) ----
    let videoOn = false;
    let firstVideo = true;
    const img = $('videoRemote');
    const restartImg = () => {
      img.src = '/api/video?' + (pin ? 'pin=' + encodeURIComponent(pin) + '&' : '') + 't=' + Date.now();
    };
    function remoteVideo(available) {
      $('videoCard').hidden = !available;
      if (available && firstVideo) {
        $('videoCard').open = true;
        firstVideo = false;
      }
      const want = available && $('videoCard').open;
      $('videoBox').hidden = !want;
      img.hidden = !want;
      $('videoOptional').hidden = true;
      $('videoInfo').textContent = available && state.video.fps ? state.video.fps + ' fps' : '';
      if (want && !videoOn) restartImg();
      if (!want && videoOn) img.removeAttribute('src');
      videoOn = want;
    }
    $('videoCard').addEventListener('toggle', () => remoteVideo(!!(state.video && state.video.available)));
    img.addEventListener('error', () => {
      if (videoOn) setTimeout(() => videoOn && restartImg(), 3000);
    });

    function askPin(wrong) {
      $('pinError').textContent = 'That PIN didn’t work.';
      $('pinError').hidden = !wrong;
      $('pinDialog').hidden = false;
      $('pinInput').value = '';
      $('pinInput').focus();
    }
    $('pinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const tryPin = $('pinInput').value.trim();
      const no = await fetch('/api/check', { headers: { 'X-PIN': tryPin } }).then((r) => (r.ok ? null : r.json().catch(() => ({}))), () => ({ lost: true }));
      if (no) {
        $('pinError').textContent = no.lost ? 'Can’t reach the booth computer. Try again.' : no.wait ? 'Too many wrong tries. Wait ' + no.wait + ' seconds, then type it again.' : 'That PIN didn’t work.';
        $('pinError').hidden = false;
        return;
      }
      pin = tryPin;
      try {
        localStorage.setItem('v8hd-pin', pin);
      } catch (err) {}
      $('pinDialog').hidden = true;
      connect();
    });

    connect();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  if (!PANEL && app && app.getPanels) {
    app.getPanels().then((l) => ptz.setOut((l || []).includes('ptz')));
    app.onPanels((l) => ptz.setOut((l || []).includes('ptz')));
  }

  // ---------- updates (desktop app): a bar under the top bar when a new version is ready ----------
  if (app && app.onUpdate && !PANEL) {
    let upd = {};
    let later = '';
    const text = (u) =>
      ({
        checking: 'Checking for updates…',
        none: 'You have the newest version.',
        downloading: 'Downloading ' + u.version + '… ' + (u.percent || 0) + '%',
        ready: 'Version ' + u.version + ' is ready to install.',
        error: 'Could not check for updates (' + (u.error || 'no internet?') + ').',
      }[u.state] || '');
    const drawUpd = () => {
      const bar = $('updbar');
      const u = upd;
      const show = (u.state === 'ready' && later !== u.version) || u.state === 'downloading';
      bar.hidden = !show;
      bar.className = 'updbar' + (u.state === 'ready' ? ' ready' : '');
      if (show && u.state === 'ready') {
        bar.innerHTML =
          '<span class="grow"><b>Update ready:</b> V-8HD Controller ' + escapeHtml(u.version) + ' (you have ' + escapeHtml(u.current || '') + '). It takes about a minute and the app opens again by itself.</span>' +
          '<button class="btn go" type="button" id="updGo">Restart and update</button><button class="btn" type="button" id="updLater">Later</button>';
        $('updGo').addEventListener('click', () => {
          bar.innerHTML =
            '<span class="grow">Closing and installing the update… the app will open again by itself.' +
            (u.platform === 'win32' ? ' If Windows asks <b>“Do you want to allow this app to make changes?”</b>, click <b>Yes</b>, then click through the installer (<b>Next</b>, <b>Install</b>, <b>Finish</b>).' : '') +
            '</span>';
          app.installUpdate();
        });
        $('updLater').addEventListener('click', () => {
          later = u.version;
          drawUpd();
        });
      } else if (show) {
        bar.innerHTML = '<span class="grow">Downloading V-8HD Controller ' + escapeHtml(u.version) + ' in the background…</span><span class="bar"><i></i></span><span>' + (u.percent || 0) + '%</span>';
        bar.querySelector('.bar i').style.width = (u.percent || 0) + '%';
      }
      $('updFoot').hidden = false;
      $('updText').textContent = (u.current ? 'v' + u.current + ' · ' : '') + text(u);
      $('updCheck').disabled = u.state === 'checking' || u.state === 'downloading';
    };
    const setUpd = (st) => {
      if (!st) return;
      upd = st;
      drawUpd();
    };
    app.onUpdate(setUpd);
    app.getUpdate().then(setUpd);
    $('updCheck').addEventListener('click', () => {
      setUpd(Object.assign({}, upd, { state: 'checking' }));
      app.checkUpdate().then(setUpd);
    });
  }

  render();
  if (mode === 'host') startHost();
  else startRemote();
})();
