/*
 * SignalBox for LG (webOS) and Samsung (Tizen) TVs.
 *
 * This start page is the whole app. It finds your SignalBox server (or lets you type its address), then shows the
 * server's TV page (/tv/) full screen in a frame. Everything you see after that comes from your server, so the app
 * rarely needs updating. The TV page asks this page to exit or to change server through postMessage.
 *
 * Plain ES5 on purpose: it has to at least start on older TVs.
 */
(function () {
  'use strict';
  var PORT = 1111;
  var KEY = 'sb.server';
  var isLG = !!(window.PalmServiceBridge || window.PalmSystem) || /Web0S|webOS/i.test(navigator.userAgent);
  var isSamsung = !!window.tizen;
  var platform = isLG ? 'lg' : isSamsung ? 'samsung' : '';

  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage'), setup = $('setup'), wait = $('wait'), frame = $('tv');
  var found = $('found'), status = $('status'), msg = $('msg'), addr = $('addr'), go = $('go');
  var current = null, seen = {}, scanId = 0, model = '';

  function fit() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = 'translate(' + (window.innerWidth - 1920 * s) / 2 + 'px,' + (window.innerHeight - 1080 * s) / 2 + 'px) scale(' + s + ')';
  }
  window.addEventListener('resize', fit);
  fit();

  /* ---------- What the TV can do ---------- */

  // LG: Luna services through the bridge every webOS app has
  var bridges = [];
  function luna(uri, params, done) {
    if (!window.PalmServiceBridge) { done(null); return; }
    try {
      var b = new window.PalmServiceBridge();
      bridges.push(b); // keep it alive until it answers
      b.onservicecallback = function (text) {
        bridges.splice(bridges.indexOf(b), 1);
        var r = null;
        try { r = JSON.parse(text); } catch (e) { /* ignore */ }
        done(r);
      };
      b.call(uri, JSON.stringify(params || {}));
    } catch (e) { done(null); }
  }

  function localIp(done) {
    if (isLG) {
      luna('luna://com.webos.service.connectionmanager/getStatus', {}, function (r) {
        var ip = r && ((r.wired && r.wired.state === 'connected' && r.wired.ipAddress) || (r.wifi && r.wifi.state === 'connected' && r.wifi.ipAddress));
        done(ip || '');
      });
      return;
    }
    if (isSamsung && window.tizen.systeminfo) {
      var kinds = ['ETHERNET_NETWORK', 'WIFI_NETWORK'], i = 0;
      var next = function () {
        if (i >= kinds.length) { done(''); return; }
        var kind = kinds[i++];
        try {
          window.tizen.systeminfo.getPropertyValue(kind, function (n) {
            if (n && n.ipAddress && n.ipAddress !== '0.0.0.0') done(n.ipAddress); else next();
          }, next);
        } catch (e) { next(); }
      };
      next();
      return;
    }
    done('');
  }

  function readModel() {
    if (isLG) {
      luna('luna://com.webos.service.tv.systemproperty/getSystemInfo', { keys: ['modelName'] }, function (r) {
        if (r && r.modelName) model = 'LG ' + r.modelName;
      });
    } else if (isSamsung && window.tizen.systeminfo) {
      try { window.tizen.systeminfo.getPropertyValue('BUILD', function (b) { if (b && b.model) model = 'Samsung ' + b.model; }); } catch (e) { /* ignore */ }
    }
  }

  function exitApp() {
    try {
      if (isSamsung) { window.tizen.application.getCurrentApplication().exit(); return; }
      if (window.PalmSystem && window.PalmSystem.platformBack) { window.PalmSystem.platformBack(); return; }
    } catch (e) { /* fall through */ }
    window.close();
  }

  // Samsung only sends the media keys to apps that ask for them
  if (isSamsung && window.tizen.tvinputdevice) {
    ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaFastForward', 'MediaRewind', 'MediaStop'].forEach(function (k) {
      try { window.tizen.tvinputdevice.registerKey(k); } catch (e) { /* not on this model */ }
    });
  }

  /* ---------- Talking to a server ---------- */

  function clean(text) {
    var s = String(text || '').trim().replace(/\/+$/, '').replace(/\/tv$/, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    var m = /^(https?:\/\/)([^\/:?#]+)(:\d+)?(\/[^?#]*)?$/i.exec(s);
    if (!m) return '';
    var port = m[3] || (/^http:/i.test(m[1]) && /^[\d.]+$/.test(m[2]) ? ':' + PORT : '');
    return m[1].toLowerCase() + m[2] + port + (m[4] || '');
  }

  function get(url, ms, done) {
    var x = new XMLHttpRequest(), over = false;
    var end = function (r) { if (!over) { over = true; done(r); } };
    try {
      x.open('GET', url, true);
      x.timeout = ms;
      x.onload = function () {
        var r = null;
        try { r = JSON.parse(x.responseText); } catch (e) { /* not ours */ }
        end(x.status === 200 ? r : null);
      };
      x.onerror = x.ontimeout = x.onabort = function () { end(null); };
      x.send();
    } catch (e) { end(null); }
    setTimeout(function () { try { x.abort(); } catch (e) { /* ignore */ } end(null); }, ms + 500);
  }
  var ours = function (r) { return !!r && (r.app === 'signalbox' || (r.ok === true && /^\d+\.\d+\.\d+/.test(String(r.version || '')))); };

  /* ---------- Showing the TV page ---------- */

  function open(base) {
    scanId++;
    show('wait');
    $('waitText').textContent = 'Connecting to ' + base.replace(/^https?:\/\//, '') + '…';
    get(base + '/healthz', 6000, function (r) {
      if (!ours(r)) {
        showSetup('Couldn\'t reach SignalBox at ' + base.replace(/^https?:\/\//, '') + '. Is the server on? Pick it again or type another address.');
        addr.value = base.replace(/^http:\/\//, '');
        return;
      }
      try { localStorage.setItem(KEY, base); localStorage.setItem(KEY + '.last', base); } catch (e) { /* ignore */ }
      var q = 'app=' + (platform || 'lg') + '&name=' + encodeURIComponent(isSamsung ? 'Samsung TV' : 'LG TV') + (model ? '&model=' + encodeURIComponent(model) : '');
      // The name stays up on top of the frame until the TV page has drawn the same one
      var shown = false;
      var up = function () { if (shown || frame.hidden) return; shown = true; stage.hidden = true; };
      frame.onload = function () { up(); if (!frame.hidden) try { frame.contentWindow.focus(); } catch (e) { /* ignore */ } };
      frame.src = base + '/tv/?' + q;
      show('tv');
      setTimeout(up, 8000);
      try { frame.focus(); frame.contentWindow.focus(); } catch (e) { /* ignore */ }
    });
  }

  window.addEventListener('message', function (e) {
    if (!frame.contentWindow || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.sb === 'exit') exitApp();
    else if (e.data.sb === 'changeServer') {
      try { localStorage.removeItem(KEY); } catch (err) { /* ignore */ }
      frame.src = 'about:blank';
      showSetup('');
    }
  });

  function show(which) {
    setup.hidden = which !== 'setup';
    wait.hidden = which !== 'wait';
    stage.hidden = false;
    stage.className = which === 'setup' ? '' : 'waiting';
    frame.hidden = which !== 'tv';
  }

  /* ---------- Setup: find the server ---------- */

  function items() { return Array.prototype.slice.call(setup.querySelectorAll('.f')); }
  function focus(el) {
    if (!el) return;
    if (current) current.className = current.className.replace(/\s*\bon\b/, '');
    current = el;
    el.className += ' on';
    if (el.tagName === 'INPUT') el.focus(); else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function add(base, version) {
    if (seen[base]) return;
    seen[base] = true;
    var b = document.createElement('button');
    b.className = 'f';
    b.type = 'button';
    b.textContent = 'Use ' + base.replace(/^https?:\/\//, '') + (version ? '  ·  SignalBox ' + version : '');
    b.addEventListener('click', function () { open(base); });
    found.appendChild(b);
    if (!current || (current === addr && !addr.value)) focus(b);
  }

  function scan() {
    var id = ++scanId;
    found.innerHTML = '';
    seen = {};
    status.innerHTML = '<span class="spin"></span>Looking on your network…';
    var last = '';
    try { last = localStorage.getItem(KEY + '.last') || ''; } catch (e) { /* ignore */ }
    if (last) get(last + '/healthz', 2500, function (r) { if (id === scanId && ours(r)) add(last, r.version); });
    localIp(function (ip) {
      if (id !== scanId) return;
      var m = /^(\d+\.\d+\.\d+)\.\d+$/.exec(ip || '');
      if (!m) { status.textContent = 'This TV didn\'t say which network it\'s on, so type the address below.'; return; }
      var net = m[1], next = 1, running = 0, any = false;
      var pump = function () {
        if (id !== scanId) return;
        while (running < 32 && next < 255) {
          (function (host) {
            running++;
            var base = 'http://' + host + ':' + PORT;
            get(base + '/healthz', 2500, function (r) {
              running--;
              if (id !== scanId) return;
              if (ours(r)) { any = true; add(base, r.version); }
              if (next >= 255 && running === 0) {
                status.textContent = any ? 'Pick your server.' : 'Didn\'t find SignalBox on ' + net + '.x (port ' + PORT + '). Type its address below.';
              } else pump();
            });
          })(net + '.' + next++);
        }
      };
      pump();
    });
  }

  function showSetup(text) {
    show('setup');
    msg.textContent = text || '';
    current = null;
    scan();
    focus(found.firstChild || addr);
  }

  go.addEventListener('click', function () {
    var base = clean(addr.value);
    if (!base) { msg.textContent = 'That doesn\'t look like an address. Try something like 192.168.1.20:1111.'; return; }
    try { localStorage.setItem(KEY + '.last', base); } catch (e) { /* ignore */ }
    open(base);
  });

  document.addEventListener('keydown', function (e) {
    if (setup.hidden && wait.hidden) return; // the TV page has the keys
    var k = e.keyCode;
    if (k === 461 || k === 10009 || (k === 27 && !e.repeat)) { e.preventDefault(); exitApp(); return; }
    if (setup.hidden) return;
    var list = items(), i = list.indexOf(current);
    if (k === 38 || k === 40) {
      e.preventDefault();
      if (current === go && k === 38) { focus(list[list.indexOf(addr) - 1] || addr); return; }
      focus(list[Math.max(0, Math.min(list.length - 1, i + (k === 40 ? 1 : -1)))] || list[0]);
    } else if (k === 39 && current === addr && addr.selectionEnd >= addr.value.length) { e.preventDefault(); focus(go); }
    else if (k === 37 && current === go) { e.preventDefault(); focus(addr); }
    else if (k === 13) {
      e.preventDefault();
      if (current === addr) go.click(); else if (current) current.click();
    }
  });

  /* ---------- Start ---------- */

  readModel();
  var saved = '';
  try { saved = localStorage.getItem(KEY) || ''; } catch (e) { /* ignore */ }
  if (saved) {
    try { localStorage.setItem(KEY + '.last', saved); } catch (e) { /* ignore */ }
    open(saved);
  } else showSetup('');
})();
