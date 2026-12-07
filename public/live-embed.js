/* live-embed.js — the Live Map embed (#/live?embed=1): its status indicator
 * and the postMessage interface a parent site listens to. Specification:
 * docs/live-map-embed.md.
 *
 * Messages (schema version 1), all { source: 'corescope-live-embed',
 * version: 1, type, ... }:
 *   { type: 'ready' }
 *       Sent once. The map is drawn, framed to Texas on All Regions, and node
 *       positions have loaded, so the embed can be shown. It says nothing
 *       about live data: that is 'transport'.
 *   { type: 'transport', state: 'connected' | 'disconnected' }
 *       Sent right after 'ready' with the current state, then on every
 *       change of the live connection.
 *   { type: 'error', code: 'init_failed' | 'data_unavailable', fatal: true }
 *       The embed cannot show live activity; the parent should fall back.
 * Messages never carry packet contents, node names or other data, and go
 * only to the origins in /api/config/client embed.parentOrigins (one
 * postMessage per origin, so the browser drops all but the real parent's),
 * never to '*'.
 */
(function (root) {
  'use strict';

  var SOURCE = 'corescope-live-embed';
  var VERSION = 1;
  var ERROR_CODES = ['init_failed', 'data_unavailable'];
  // The embed must be ready within this long, or it reports init_failed.
  var READY_TIMEOUT_MS = 30000;

  /** A message of the v1 schema; only the documented fields are copied. */
  function buildMessage(type, fields) {
    var m = { source: SOURCE, version: VERSION, type: type };
    if (type === 'transport') {
      m.state = fields && fields.state === 'connected' ? 'connected' : 'disconnected';
    } else if (type === 'error') {
      m.code = fields && ERROR_CODES.indexOf(fields.code) >= 0 ? fields.code : 'init_failed';
      m.fatal = true;
    } else if (type !== 'ready') {
      return null;
    }
    return m;
  }

  /** Posts msg to target once per allowed origin; returns how many. */
  function postToParents(target, self, msg, origins) {
    if (!msg || !target || target === self || typeof target.postMessage !== 'function') return 0;
    var n = 0;
    (origins || []).forEach(function (o) {
      if (typeof o !== 'string' || !o || o === '*') return;
      try { target.postMessage(msg, o); n++; } catch (_) { /* malformed origin */ }
    });
    return n;
  }

  /** The status indicator for a controller state: { key, text }. */
  function statusFor(st) {
    if (st.error) {
      return st.error === 'data_unavailable'
        ? { key: 'error', text: 'Activity data unavailable' }
        : { key: 'error', text: 'Live map unavailable' };
    }
    if (!st.ready) return { key: 'loading', text: 'Loading…' };
    if (st.connected) {
      return st.packets > 0
        ? { key: 'live', text: 'Live' }
        : { key: 'live', text: 'Live · waiting for activity' };
    }
    return st.everConnected
      ? { key: 'reconnecting', text: 'Reconnecting…' }
      : { key: 'connecting', text: 'Connecting…' };
  }

  /**
   * The embed's state machine. post(msg) delivers a message, render(status)
   * shows the indicator. Pure apart from those two, so it is unit-tested.
   */
  function createController(post, render) {
    var st = { ready: false, connected: false, everConnected: false, packets: 0, error: null };
    var lastTransport = null;
    function show() { render(statusFor(st)); }
    function sendTransport() {
      var state = st.connected ? 'connected' : 'disconnected';
      if (state === lastTransport) return;
      lastTransport = state;
      post(buildMessage('transport', { state: state }));
    }
    var c = {
      state: st,
      markReady: function () {
        if (st.ready || st.error) return;
        st.ready = true;
        post(buildMessage('ready'));
        sendTransport();
        show();
      },
      setConnected: function (connected) {
        connected = !!connected;
        if (connected) st.everConnected = true;
        st.connected = connected;
        if (st.ready && !st.error) sendTransport();
        show();
      },
      notePacket: function () {
        if (st.packets++ === 0) show();
      },
      fail: function (code) {
        if (st.error) return;
        st.error = ERROR_CODES.indexOf(code) >= 0 ? code : 'init_failed';
        post(buildMessage('error', { code: st.error }));
        show();
      }
    };
    show();
    return c;
  }

  // --- Browser wiring -----------------------------------------------------

  var active = !!(root.CSEmbedSession && root.CSEmbedSession.active);
  var controller = null;
  var readyTimer = null;
  var reducedMQL = null;
  try {
    reducedMQL = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
  } catch (_) { reducedMQL = null; }

  // Messages wait here until the allowed origins are known.
  var pending = [];
  var origins = null;
  function post(msg) {
    if (!msg) return;
    if (origins === null) { pending.push(msg); return; }
    postToParents(root.parent, root, msg, origins);
  }
  function loadOrigins() {
    Promise.resolve(root.MeshConfigReady).catch(function () {}).then(function () {
      origins = Array.isArray(root.MC_EMBED_PARENT_ORIGINS) ? root.MC_EMBED_PARENT_ORIGINS.slice() : [];
      var q = pending; pending = [];
      q.forEach(post);
    });
  }

  function buildStatusEl(container) {
    var el = document.createElement('div');
    el.className = 'live-embed-status';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<span class="live-embed-dot" aria-hidden="true"></span><span class="live-embed-text"></span>';
    container.appendChild(el);

    var link = document.createElement('a');
    link.className = 'live-embed-open';
    link.target = '_blank';
    link.rel = 'noopener';
    link.href = location.origin + location.pathname + '#/live?region=all';
    link.textContent = 'Open full map ↗';
    container.appendChild(link);
    return el;
  }

  function onWSState(ev) {
    if (controller) controller.setConnected(!!(ev && ev.detail && ev.detail.connected));
  }

  function onPageHide() {
    // A removed or navigated-away iframe lets go of its connection now. The
    // embed goes quiet first: a page being taken down reports nothing more.
    stop();
    if (typeof root.stopWS === 'function') root.stopWS();
  }

  // Restored from the back/forward cache after onPageHide closed the
  // connection for good: start over rather than show a dead map.
  if (active && typeof root.addEventListener === 'function') {
    root.addEventListener('pageshow', function (ev) {
      if (ev && ev.persisted && root.location) root.location.reload();
    });
  }

  /** Starts the embed UI inside the live page container. */
  function start(container) {
    if (!active) return;
    stop();
    var statusEl = buildStatusEl(container);
    var textEl = statusEl.querySelector('.live-embed-text');
    controller = createController(post, function (s) {
      statusEl.setAttribute('data-state', s.key);
      textEl.textContent = s.text;
    });
    if (origins === null && !loadOrigins._started) { loadOrigins._started = true; loadOrigins(); }
    root.addEventListener('corescope:ws-state', onWSState);
    root.addEventListener('pagehide', onPageHide);
    if (typeof root.isWSOpen === 'function') controller.setConnected(root.isWSOpen());
    readyTimer = setTimeout(function () {
      readyTimer = null;
      if (controller && !controller.state.ready) controller.fail('init_failed');
    }, READY_TIMEOUT_MS);
  }

  function stop() {
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
    root.removeEventListener('corescope:ws-state', onWSState);
    root.removeEventListener('pagehide', onPageHide);
    controller = null;
  }

  root.LiveEmbed = {
    isActive: function () { return active; },
    start: start,
    stop: stop,
    markReady: function () {
      if (!controller) return;
      if (readyTimer) { clearTimeout(readyTimer); readyTimer = null; }
      controller.markReady();
    },
    fail: function (code) { if (controller) controller.fail(code); },
    notePacket: function () { if (controller) controller.notePacket(); },
    /** True when the visitor asked for reduced motion (read live). */
    reducedMotion: function () { return !!(reducedMQL && reducedMQL.matches); },
    // Exposed for tests.
    _buildMessage: buildMessage,
    _postToParents: postToParents,
    _statusFor: statusFor,
    _createController: createController,
    SOURCE: SOURCE,
    VERSION: VERSION
  };
})(typeof window !== 'undefined' ? window : this);
