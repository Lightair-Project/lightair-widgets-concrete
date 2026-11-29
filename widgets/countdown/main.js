// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Concrete's theme, icons and text helpers, shared by every widget in the pack.
var CN = (function () {
  var root = document.documentElement;
  function rgb(hex) {
    var h = String(hex || '#FF4D00').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var loud = f.loud || '#FF4D00';
    var c = rgb(loud);
    var op = (f.plateOpacity == null ? 100 : +f.plateOpacity) / 100;
    var so = (f.shadow == null ? 8 : +f.shadow);
    var grid = f.grid !== false
      ? 'linear-gradient(rgba(14,14,14,.1) 1px,transparent 1px),linear-gradient(90deg,rgba(14,14,14,.1) 1px,transparent 1px)'
      : 'none';
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--loud', loud);
    set('--loud-ink', lum(c) > 0.18 ? '#0E0E0E' : '#F2EFE6');
    set('--plate', 'rgba(242,239,230,' + op + ')');
    set('--ink-plate', 'rgba(14,14,14,' + op + ')');
    set('--so', so + 'px');
    set('--caps', f.allCaps === false ? 'none' : 'uppercase');
    set('--grid', grid);
    set('--fs', String((+f.textSize || 100) / 100));
  }
  Kit.onFields(theme);

  var paths = {
    follow: '<circle cx="10" cy="8" r="4"/><path d="M3 20c0-4 3-6 7-6s7 2 7 6M19 6v6M16 9h6"/>',
    sub: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    paid: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.8c0-1 1-1.6 2.5-1.6s2.5.6 2.5 1.6-1 1.5-2.5 1.9-2.5.9-2.5 2 1 1.8 2.5 1.8 2.5-.7 2.5-1.8"/>',
    cheer: '<path d="M12 3l8 6-8 12L4 9zM4 9h16"/>',
    raid: '<path d="M5 21V4M5 5h13l-2.5 4 2.5 4H5"/>',
    redeem: '<path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4zM14 6v3M14 11v2M14 15v3"/>',
    mod: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    host: '<circle cx="12" cy="12" r="2.5"/><path d="M7.5 7.5a6 6 0 0 0 0 9M16.5 7.5a6 6 0 0 1 0 9"/>',
    vip: '<path d="M12 3l8 6-8 12L4 9zM4 9h16"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  }

  var palette = ['#6FE0D2', '#FFD400', '#F2EFE6', '#FF8FB0', '#A8E063'];
  function nameColour(n, role) {
    if (role === 'host' || role === 'mod') return 'var(--loud)';
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  function line(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'followed';
      case 'sub': return a ? 'subscribed, ' + a : 'subscribed';
      case 'paid': return 'donated ' + a;
      case 'cheer': return 'cheered ' + a;
      case 'raid': return 'raided with ' + (e.kind.viewers || 0);
      case 'redeem': return 'redeemed ' + (e.headline || e.text || 'a reward');
      default: return '';
    }
  }

  return { icon: icon, nameColour: nameColour, line: line };
})();

// Concrete countdown: inverted header bar, stepped tabular numerals and un-eased progress block.
function left() {
  var f = Kit.fields(), total = Math.max(1, +f.minutes || 10) * 60000;
  if (f.mode === 'until') {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(f.until || '').trim()), now = new Date();
    if (!m) return { ms: 0, total: 1 };
    var t = new Date(now); t.setHours(+m[1], +m[2], 0, 0);
    if (t < now && now - t > 12 * 3600000) t.setDate(t.getDate() + 1);
    return { ms: Math.max(0, t - now), total: Math.max(t - now, 1) };
  }
  var running = Kit.get('running', false), end = Kit.get('endAt', null), rem = Kit.get('remaining', null);
  var ms = running && end ? end - Date.now() : rem != null ? rem : total;
  return { ms: Math.max(0, ms), total: total };
}
function pad(n) { return n < 10 ? '0' + n : String(n); }
function draw() {
  var f = Kit.fields(), l = left(), el = document.getElementById('time'), unit = document.getElementById('unit');
  document.getElementById('title').textContent = f.title || 'Starting in';
  if (l.ms <= 0 && (f.mode === 'until' || Kit.get('running', false) || Kit.get('remaining', null) === 0)) {
    el.textContent = f.doneText || 'Starting now';
    el.className = 'dp time done';
    unit.textContent = '00 : 00';
  } else {
    var secs = Math.ceil(l.ms / 1000);
    var h = Math.floor(secs / 3600), m = Math.floor(secs % 3600 / 60), s = secs % 60;
    if (h > 0) {
      el.textContent = h + ':' + pad(m) + ':' + pad(s);
      el.className = 'dp time hours';
      unit.textContent = 'hr : min : sec';
    } else {
      el.textContent = pad(m) + ':' + pad(s);
      el.className = 'dp time';
      unit.textContent = 'min : sec';
    }
  }
  document.getElementById('fill').style.width = Math.max(0, Math.min(100, l.ms / l.total * 100)) + '%';
}
lightair.on('button', function (name) {
  var l = left(), running = Kit.get('running', false);
  if (name === 'start' && !running) { Kit.put('running', true); Kit.put('endAt', Date.now() + (l.ms || l.total)); }
  if (name === 'pause' && running) { Kit.put('running', false); Kit.put('remaining', l.ms); }
  if (name === 'reset') { Kit.put('running', false); Kit.put('remaining', null); Kit.put('endAt', null); }
  draw();
});
lightair.on('storage', draw);
Kit.onFields(draw);
setInterval(draw, 250);
