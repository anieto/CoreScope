/* Live Map embed (#/live?embed=1): embed-session.js storage isolation and
 * live-embed.js message schema, delivery and state machine.
 * Spec: docs/live-map-embed.md.
 */
'use strict';
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..', '..');
const sessionSrc = fs.readFileSync(path.join(ROOT, 'public', 'embed-session.js'), 'utf8');
const embedSrc = fs.readFileSync(path.join(ROOT, 'public', 'live-embed.js'), 'utf8');

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✅ ' + name); }
  catch (e) { failed++; console.log('  ❌ ' + name + ': ' + e.message); }
}

// A window whose localStorage/sessionStorage are configurable own
// properties, like a browser's, backed by a record of real writes.
function fakeWindow(hash, saved) {
  const real = Object.assign({}, saved || {});
  const writes = [];
  const realStorage = {
    getItem: (k) => (k in real ? real[k] : null),
    setItem: (k, v) => { writes.push(k); real[k] = String(v); },
    removeItem: (k) => { writes.push(k); delete real[k]; },
  };
  const listeners = {};
  const win = {
    location: { hash: hash, origin: 'https://analyzer.example', pathname: '/' },
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener: () => {},
    URLSearchParams,
  };
  Object.defineProperty(win, 'localStorage', { configurable: true, enumerable: true, get: () => realStorage });
  Object.defineProperty(win, 'sessionStorage', { configurable: true, enumerable: true, get: () => realStorage });
  win.window = win;
  return { win, real, writes, realStorage, listeners };
}

function runSession(hash, saved) {
  const f = fakeWindow(hash, saved);
  const ctx = vm.createContext(f.win);
  vm.runInContext(sessionSrc, ctx, { filename: 'embed-session.js' });
  return f;
}

console.log('embed-session.js — Live Map embed storage isolation');

test('isLiveEmbedHash accepts only #/live with embed=1', () => {
  const { win } = runSession('');
  const is = win.CSEmbedSession.isLiveEmbedHash;
  assert.strictEqual(is('#/live?embed=1&region=all&theme=light'), true);
  assert.strictEqual(is('#/live?region=all&embed=1'), true);
  assert.strictEqual(is('#live?embed=1'), true);
  assert.strictEqual(is('#/live/?embed=1'), true);
  assert.strictEqual(is('#/live?embed=0'), false);
  assert.strictEqual(is('#/live'), false);
  assert.strictEqual(is('#/map?embed=1'), false);
  assert.strictEqual(is('#/channels?embed=1'), false);
  assert.strictEqual(is('#/livex?embed=1'), false);
  assert.strictEqual(is(''), false);
  assert.strictEqual(is(null), false);
});

test('embed load replaces both stores; writes never reach saved settings', () => {
  const saved = { 'meshcore-theme': 'dark', 'meshcore-region-filter': '["SAT"]', 'live-map-view': '{"lat":29.4,"lng":-98.5,"zoom":10}' };
  const f = runSession('#/live?embed=1&region=all&theme=light', saved);
  assert.strictEqual(f.win.CSEmbedSession.active, true);
  assert.strictEqual(f.win.CSEmbedSession.isolated, true);
  assert.notStrictEqual(f.win.localStorage, f.realStorage);
  assert.notStrictEqual(f.win.sessionStorage, f.realStorage);
  assert.notStrictEqual(f.win.localStorage, f.win.sessionStorage);
  // Reads start empty: the embed uses defaults, not the visitor's choices.
  assert.strictEqual(f.win.localStorage.getItem('meshcore-region-filter'), null);
  assert.strictEqual(f.win.localStorage.getItem('meshcore-theme'), null);
  // What the Live Map, region filter and theme code would write.
  f.win.localStorage.setItem('meshcore-region-filter', '[]');
  f.win.localStorage.removeItem('meshcore-region-filter');
  f.win.localStorage.setItem('live-map-view', '{"lat":31,"lng":-100,"zoom":6.5}');
  f.win.localStorage.setItem('meshcore-theme', 'light');
  f.win.sessionStorage.setItem('replay-packet', '{}');
  assert.strictEqual(f.win.localStorage.getItem('live-map-view'), '{"lat":31,"lng":-100,"zoom":6.5}');
  assert.deepStrictEqual(f.writes, []);
  assert.deepStrictEqual(f.real, saved);
});

test('memory storage behaves like Storage for the calls the UI makes', () => {
  const { win } = runSession('');
  const m = win.CSEmbedSession.createMemoryStorage();
  assert.strictEqual(m.getItem('a'), null);
  m.setItem('a', 1);
  assert.strictEqual(m.getItem('a'), '1');
  assert.strictEqual(m.length, 1);
  assert.strictEqual(m.key(0), 'a');
  assert.strictEqual(m.key(5), null);
  m.setItem('toString', 'x');
  assert.strictEqual(m.getItem('toString'), 'x');
  assert.strictEqual(m.getItem('hasOwnProperty'), null);
  m.removeItem('a');
  assert.strictEqual(m.getItem('a'), null);
  m.clear();
  assert.strictEqual(m.length, 0);
});

test('a normal page keeps real storage and is not an embed session', () => {
  for (const h of ['#/live', '#/live?region=all', '#/map?embed=1', '#/home', '']) {
    const f = runSession(h);
    assert.strictEqual(f.win.CSEmbedSession.active, false, h);
    assert.strictEqual(f.win.localStorage, f.realStorage, h);
  }
});

test('storage events from the visitor’s other tabs are stopped in the embed', () => {
  const f = runSession('#/live?embed=1');
  assert.ok(f.listeners.storage && f.listeners.storage.length === 1);
  let stopped = false;
  f.listeners.storage[0]({ stopImmediatePropagation: () => { stopped = true; } });
  assert.strictEqual(stopped, true);
  const normal = runSession('#/live');
  assert.ok(!normal.listeners.storage);
});

test('embed is not active when the stores cannot be replaced', () => {
  const f = fakeWindow('#/live?embed=1');
  Object.defineProperty(f.win, 'localStorage', { configurable: false, enumerable: true, value: f.realStorage });
  const ctx = vm.createContext(f.win);
  vm.runInContext(sessionSrc, ctx);
  assert.strictEqual(f.win.CSEmbedSession.active, false);
  assert.strictEqual(f.win.CSEmbedSession.isolated, false);
});

test('index.html loads embed-session.js before any other script', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const first = html.indexOf('<script');
  assert.ok(first >= 0);
  assert.ok(html.slice(first).startsWith('<script src="embed-session.js?v=__BUST__"></script>'),
    'the first <script> must be embed-session.js');
  const liveEmbed = html.indexOf('src="live-embed.js?v=__BUST__"');
  const live = html.indexOf('src="live.js?v=__BUST__"');
  assert.ok(liveEmbed > 0 && live > liveEmbed, 'live-embed.js loads before live.js');
});

// --- live-embed.js -------------------------------------------------------

function loadEmbed() {
  const win = { addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => ({ matches: false }) };
  win.window = win;
  const ctx = vm.createContext(Object.assign(win, { Promise, setTimeout, clearTimeout }));
  vm.runInContext(embedSrc, ctx, { filename: 'live-embed.js' });
  return win.LiveEmbed;
}
const E = loadEmbed();

console.log('\nlive-embed.js — postMessage interface');

test('Open full map explicitly selects All Regions without embed or theme state', () => {
  const children = [];
  const win = {
    addEventListener: () => {}, removeEventListener: () => {},
    CSEmbedSession: { active: true },
    location: { origin: 'https://analyzer.example', pathname: '/analyzer/', hash: '#/live?embed=1&region=all&theme=dark' },
    document: { createElement: () => ({
      setAttribute: () => {}, querySelector: () => ({ textContent: '' }),
    }) },
  };
  win.window = win;
  const ctx = vm.createContext(Object.assign(win, { Promise, setTimeout, clearTimeout }));
  vm.runInContext(embedSrc, ctx);
  try {
    win.LiveEmbed.start({ appendChild: el => children.push(el) });
    const link = children.find(el => el.className === 'live-embed-open');
    assert.ok(link);
    assert.strictEqual(link.href, 'https://analyzer.example/analyzer/#/live?region=all');
    assert.strictEqual(link.target, '_blank');
    assert.strictEqual(link.rel, 'noopener');
    assert.ok(!link.href.includes('embed='));
    assert.ok(!link.href.includes('theme='));
  } finally {
    win.LiveEmbed.stop();
  }
});

test('messages carry exactly the documented v1 fields', () => {
  assert.deepStrictEqual(Object.assign({}, E._buildMessage('ready')),
    { source: 'corescope-live-embed', version: 1, type: 'ready' });
  assert.deepStrictEqual(Object.assign({}, E._buildMessage('transport', { state: 'connected', packet: { hash: 'x' } })),
    { source: 'corescope-live-embed', version: 1, type: 'transport', state: 'connected' });
  assert.deepStrictEqual(Object.assign({}, E._buildMessage('transport', { state: 'weird' })),
    { source: 'corescope-live-embed', version: 1, type: 'transport', state: 'disconnected' });
  assert.deepStrictEqual(Object.assign({}, E._buildMessage('error', { code: 'data_unavailable', stack: 'secret' })),
    { source: 'corescope-live-embed', version: 1, type: 'error', code: 'data_unavailable', fatal: true });
  assert.strictEqual(E._buildMessage('error', { code: 'nope' }).code, 'init_failed');
  assert.strictEqual(E._buildMessage('packet', { hash: 'x' }), null);
});

test('posts once per allowed origin and never to *', () => {
  const sent = [];
  const parent = { postMessage: (m, o) => sent.push(o) };
  const self = {};
  const n = E._postToParents(parent, self, { a: 1 }, ['https://meshtexas.org', '*', '', null, 'https://new.meshtexas.org']);
  assert.strictEqual(n, 2);
  assert.deepStrictEqual(sent, ['https://meshtexas.org', 'https://new.meshtexas.org']);
  assert.ok(!sent.includes('*'));
});

test('posts nothing when not framed, with no origins, or no message', () => {
  const sent = [];
  const self = { postMessage: (m, o) => sent.push(o) };
  assert.strictEqual(E._postToParents(self, self, { a: 1 }, ['https://meshtexas.org']), 0);
  assert.strictEqual(E._postToParents({ postMessage: (m, o) => sent.push(o) }, self, { a: 1 }, []), 0);
  assert.strictEqual(E._postToParents({ postMessage: (m, o) => sent.push(o) }, self, null, ['https://meshtexas.org']), 0);
  assert.deepStrictEqual(sent, []);
});

function controller() {
  const msgs = [], shown = [];
  const c = E._createController((m) => msgs.push(Object.assign({}, m)), (s) => shown.push(Object.assign({}, s)));
  return { c, msgs, shown, last: () => shown[shown.length - 1] };
}

test('ready is sent once, followed by the current transport state', () => {
  const t = controller();
  assert.deepStrictEqual(t.msgs, []);
  assert.strictEqual(t.last().key, 'loading');
  t.c.setConnected(true); // before ready: shown, not sent
  assert.deepStrictEqual(t.msgs, []);
  t.c.markReady();
  t.c.markReady();
  assert.deepStrictEqual(t.msgs.map((m) => m.type + (m.state ? ':' + m.state : '')), ['ready', 'transport:connected']);
  assert.deepStrictEqual(t.last(), { key: 'live', text: 'Live · waiting for activity' });
});

test('transport changes are sent after ready, deduplicated', () => {
  const t = controller();
  t.c.markReady();
  t.c.setConnected(false);
  t.c.setConnected(true);
  t.c.setConnected(true);
  t.c.setConnected(false);
  assert.deepStrictEqual(t.msgs.map((m) => m.type + (m.state ? ':' + m.state : '')),
    ['ready', 'transport:disconnected', 'transport:connected', 'transport:disconnected']);
  assert.deepStrictEqual(t.last(), { key: 'reconnecting', text: 'Reconnecting…' });
});

test('status never says Live without an open connection', () => {
  const t = controller();
  t.c.markReady();
  assert.strictEqual(t.last().key, 'connecting');
  t.c.notePacket();
  assert.notStrictEqual(t.last().key, 'live');
  t.c.setConnected(true);
  assert.deepStrictEqual(t.last(), { key: 'live', text: 'Live' });
  t.c.setConnected(false);
  assert.strictEqual(t.last().key, 'reconnecting');
});

test('a fatal error is sent once and wins over ready and transport', () => {
  const t = controller();
  t.c.fail('data_unavailable');
  t.c.fail('init_failed');
  t.c.markReady();
  t.c.setConnected(true);
  assert.deepStrictEqual(t.msgs, [{ source: 'corescope-live-embed', version: 1, type: 'error', code: 'data_unavailable', fatal: true }]);
  assert.deepStrictEqual(t.last(), { key: 'error', text: 'Activity data unavailable' });
  const u = controller();
  u.c.fail('bogus');
  assert.strictEqual(u.msgs[0].code, 'init_failed');
  assert.deepStrictEqual(u.last(), { key: 'error', text: 'Live map unavailable' });
});

test('inactive outside an embed session', () => {
  assert.strictEqual(E.isActive(), false);
  assert.strictEqual(E.reducedMotion(), false);
});

test('reducedMotion follows the media query', () => {
  const mql = { matches: false };
  const win = { addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => mql, CSEmbedSession: { active: true } };
  win.window = win;
  const ctx = vm.createContext(Object.assign(win, { Promise, setTimeout, clearTimeout }));
  vm.runInContext(embedSrc, ctx);
  assert.strictEqual(win.LiveEmbed.isActive(), true);
  assert.strictEqual(win.LiveEmbed.reducedMotion(), false);
  mql.matches = true;
  assert.strictEqual(win.LiveEmbed.reducedMotion(), true);
});

console.log('\n' + '═'.repeat(40));
console.log('  live embed: ' + passed + ' passed, ' + failed + ' failed');
console.log('═'.repeat(40) + '\n');
if (failed > 0) process.exit(1);
