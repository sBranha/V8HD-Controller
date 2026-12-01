(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const bridge = window.v8app;

  window.showError = function (text) {
    $('error').hidden = !text;
    $('error').textContent = text || '';
    document.querySelectorAll('.host-item').forEach((b) => (b.disabled = false));
    $('connect').disabled = false;
    $('connect').textContent = 'Connect';
  };

  function connect(address, port, button) {
    window.showError('');
    if (button) button.disabled = true;
    $('connect').disabled = true;
    $('connect').textContent = 'Connecting…';
    bridge.connect(address, port);
  }

  window.onHosts = function (list) {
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
      small.textContent = '  ' + h.address + ':' + h.port;
      left.appendChild(name);
      left.appendChild(small);
      const go = document.createElement('span');
      go.textContent = 'Connect →';
      b.appendChild(left);
      b.appendChild(go);
      b.addEventListener('click', () => connect(h.address, h.port, b));
      box.appendChild(b);
    });
  };

  $('connect').addEventListener('click', () => {
    const a = $('addr').value.trim();
    if (!a) return window.showError('Type the booth computer’s IP address first.');
    connect(a, Number($('port').value) || 8723);
  });

  if (!bridge) {
    window.showError('This page only works inside the Android app.');
    return;
  }
  const s = JSON.parse(bridge.getState());
  $('version').textContent = 'Version ' + s.version;
  if (s.address) {
    $('addr').value = s.address;
    $('port').value = s.port;
  }
  window.onHosts(s.hosts || []);
  if (s.error) window.showError(s.error);
})();
