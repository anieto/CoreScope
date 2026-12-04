/* embed-session.js — decides once, at page load, whether this page is the
 * Live Map embed (#/live?embed=1, docs/live-map-embed.md), and if so keeps
 * the embed from touching the visitor's saved Analyzer settings.
 *
 * Loaded first in <head>, before any script that reads or writes storage.
 * In an embed session localStorage and sessionStorage are replaced for this
 * page with empty in-memory stores: every read gets the defaults and every
 * write is dropped when the iframe goes away. That covers every key the
 * Live Map, region filter, theme and customizer use, and any added later,
 * without each call site having to know about the embed.
 *
 * The decision is made from the URL the page was loaded with. A normal tab
 * that later navigates to #/live?embed=1 is not an embed session, so it
 * cannot half-enter embed mode while still using real storage.
 *
 * Exposes window.CSEmbedSession = { active, isolated, isLiveEmbedHash,
 * createMemoryStorage }.
 */
(function (root) {
  'use strict';

  /** True when a location.hash is the Live Map with embed=1. */
  function isLiveEmbedHash(hash) {
    if (typeof hash !== 'string' || !hash) return false;
    var h = hash.charAt(0) === '#' ? hash.slice(1) : hash;
    var q = h.indexOf('?');
    var path = (q < 0 ? h : h.slice(0, q)).replace(/^\/+/, '').replace(/\/+$/, '');
    if (path !== 'live') return false;
    try {
      return new URLSearchParams(q < 0 ? '' : h.slice(q + 1)).get('embed') === '1';
    } catch (_) { return false; }
  }

  /** A Storage-like object that keeps everything in memory. */
  function createMemoryStorage() {
    var data = Object.create(null);
    var store = {
      getItem: function (k) {
        k = String(k);
        return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
      },
      setItem: function (k, v) { data[String(k)] = String(v); },
      removeItem: function (k) { delete data[String(k)]; },
      clear: function () { data = Object.create(null); },
      key: function (i) { var ks = Object.keys(data); return i >= 0 && i < ks.length ? ks[i] : null; }
    };
    Object.defineProperty(store, 'length', { get: function () { return Object.keys(data).length; } });
    return store;
  }

  function replaceStorage(name, store) {
    try {
      Object.defineProperty(root, name, { configurable: true, enumerable: true, get: function () { return store; } });
    } catch (_) { /* checked below */ }
    try { return root[name] === store; } catch (_) { return false; }
  }

  var hash = '';
  try { hash = (root.location && root.location.hash) || ''; } catch (_) {}
  var wanted = isLiveEmbedHash(hash);
  var isolated = false;
  if (wanted) {
    var okLocal = replaceStorage('localStorage', createMemoryStorage());
    var okSession = replaceStorage('sessionStorage', createMemoryStorage());
    isolated = okLocal && okSession;
    if (isolated && typeof root.addEventListener === 'function') {
      // Another tab of this analyzer changing its saved settings fires
      // 'storage' here too; the embed must not follow it. Registered first,
      // so it runs before any other listener on window.
      root.addEventListener('storage', function (ev) { ev.stopImmediatePropagation(); }, true);
    }
  }

  root.CSEmbedSession = {
    // Embed mode runs only with storage isolated: if the browser would not
    // let the stores be replaced, the page behaves as a normal Live Map
    // (embed=1 ignored) rather than write the visitor's settings.
    active: wanted && isolated,
    isolated: isolated,
    isLiveEmbedHash: isLiveEmbedHash,
    createMemoryStorage: createMemoryStorage
  };
})(typeof window !== 'undefined' ? window : this);
