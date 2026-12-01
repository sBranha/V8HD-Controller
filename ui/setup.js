(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const app = window.v8app;
  const params = new URLSearchParams(location.search);
  let setup = null;
  let chosen = null;

  function showError(text) {
    $('error').hidden = !text;
    $('error').textContent = text || '';
  }

  function choose(mode, saveImmediately) {
    chosen = mode;
    $('chooseHost').setAttribute('aria-pressed', String(mode === 'host'));
    $('chooseRemote').setAttribute('aria-pressed', String(mode === 'remote'));
    $('hostSection').hidden = mode !== 'host';
    $('remoteSection').hidden = mode !== 'remote';
    // Switching an existing host to remote (or back) needs a restart; do that on save/connect
    if (saveImmediately) save();
  }

  function renderHosts(list) {
    const box = $('hostList');
    box.innerHTML = '';
    $('searching').hidden = list.length > 0;
    list.forEach((h) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'host-item';
      const left = document.createElement('div');
      const name = document.createElement('b');
      name.textContent = h.name;
      const small = document.createElement('small');
      small.textContent = '  ' + h.address + ':' + h.port + (h.version ? ' · v' + h.version : '');
      left.appendChild(name);
      left.appendChild(small);
      const go = document.createElement('span');
      go.textContent = 'Connect →';
      b.appendChild(left);
      b.appendChild(go);
      b.addEventListener('click', () => connect(h.address, h.port));
      box.appendChild(b);
    });
  }

  async function connect(address, port) {
    showError('');
    if (setup.settings.mode !== 'remote') {
      // Becoming a remote: save the mode first (the app restarts), remember the target
      await app.saveSetup({ mode: 'remote', startAtLogin: false, lastRemote: { address, port } });
      return;
    }
    const r = await app.connectRemote({ address, port });
    if (!r.ok) showError(r.error || 'Could not connect.');
  }

  function save() {
    app.saveSetup({
      mode: chosen,
      hostName: $('hostName').value,
      pin: $('pin').value,
      startAtLogin: $('startAtLogin').checked,
    });
  }

  $('chooseHost').addEventListener('click', () => choose('host'));
  $('chooseRemote').addEventListener('click', () => {
    choose('remote');
    if (setup.settings.mode !== 'remote' && !$('searching').querySelector('button')) {
      $('lead').textContent = 'Type the booth computer’s address and click Connect, or click “Search the network”. The app restarts in remote mode.';
      $('searching').textContent = '';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = 'Search the network';
      b.addEventListener('click', () => app.saveSetup({ mode: 'remote', startAtLogin: false }));
      $('searching').appendChild(b);
    }
  });
  $('saveHost').addEventListener('click', save);
  $('connectManual').addEventListener('click', () => {
    const addr = $('manualAddr').value.trim();
    if (!addr) return showError('Type the booth computer’s IP address first.');
    connect(addr, Number($('manualPort').value) || 8723);
  });
  $('backBtn').addEventListener('click', () => app.backToPanel());

  if (!app || !app.getSetup) {
    showError('Setup only works inside the V-8HD Controller app.');
    return;
  }

  app.getSetup().then((s) => {
    setup = s;
    $('version').textContent = 'Version ' + s.version;
    $('hostName').value = s.settings.hostName || 'Tech Booth';
    $('pin').value = s.settings.pin || '';
    $('startAtLogin').checked = s.settings.startAtLogin !== false;
    const addrs = s.addresses.length ? s.addresses.join(', ') : 'unknown';
    $('hostNote').textContent =
      'This computer’s address: ' + addrs + '. While the app runs as host it keeps the computer from going to sleep. ' +
      'Turn off automatic sleep in the computer’s power settings too, so it stays reachable during the week.';
    if (s.settings.lastRemote) {
      $('manualAddr').value = s.settings.lastRemote.address;
      $('manualPort').value = s.settings.lastRemote.port;
    }
    renderHosts(s.hosts || []);
    app.onHosts(renderHosts);
    if (s.settings.mode) {
      choose(s.settings.mode);
      $('backBtn').hidden = !(s.settings.mode === 'host' || s.settings.lastRemote);
      $('lead').textContent = s.settings.mode === 'host' ? 'This computer is the host. Change settings below.' : 'Pick the booth computer to control.';
    }
    if (params.get('error')) showError(params.get('error'));
  });
})();
