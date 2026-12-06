/* Exercise the real Live viewport restore block and recenter helper. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert');
const source = fs.readFileSync(path.join(__dirname, '../../public/live.js'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '../../public/app.js'), 'utf8');
const parser = app.slice(app.indexOf('function parseViewportHash('), app.indexOf("if (typeof window !== 'undefined') { window.parseViewportHash"));
const begin = source.indexOf('    // Save/restore map view.');
const end = source.indexOf('    // === VCR event listeners ===', begin);
const block = source.slice(begin, end);
const recenterBegin = source.indexOf('    function recenterMapToRegion(');
const recenterEnd = source.indexOf('    // Populates allNodeCoords', recenterBegin);
const recenter = source.slice(recenterBegin, recenterEnd);
assert(begin > 0 && end > begin && recenterBegin > 0 && recenterEnd > recenterBegin);
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
function harness(hash, selected, opts) {
  opts = opts || {};
  const calls = [], region = deferred(), coords = deferred(), ready = [];
  const storage = { 'live-map-view': '{"lat":40,"lng":-70,"zoom":11}', theme: 'dark' };
  const context = vm.createContext({ URLSearchParams, Promise,
    window: { RegionFilter: {}, LiveEmbed: { markReady() { ready.push('ready'); } } },
    embedFramed: false, cullMarkers: opts.cullMarkers || (async () => true), embedMode: !!opts.embed, nodesLoaded: opts.nodesLoaded !== false, initEmbedRefit() { ready.push('refit'); },
    location: { hash }, gen: 1, pageGen: 1,
    RegionFilter: { getSelected: () => selected }, regionFilterReady: region.promise, allNodeCoordsReady: coords.promise,
    map: { setView(center, zoom) { calls.push(['view', Array.from(center), zoom]); }, fitBounds(bounds, options) { calls.push(['bounds', JSON.parse(JSON.stringify(bounds)), options]); }, on() {} },
    TEXAS_BOUNDS: [[25.6, -106.8], [36.6, -93.4]], allNodeCoords: {}, REGION_CENTROIDS: { AUS: [30.2672, -97.7431] },
    MIN_REGION_HALF_SPAN_DEG: 0.35, L: { latLngBounds: (a,b) => [a,b] },
    localStorage: { getItem: key => storage[key], setItem: (key,value) => { storage[key] = value; } } });
  vm.runInContext(parser + '\n' + recenter + '\n' + block, context);
  return { calls, region, coords, context, storage, ready };
}
(async () => {
  let h = harness('#/live?region=all', null);
  assert.deepStrictEqual(h.calls, [], 'do not restore the old regional viewport');
  h.coords.resolve(); await flush();
  assert.deepStrictEqual(h.calls, [], 'wait for region configuration too');
  h.region.resolve(); await flush();
  assert.deepStrictEqual(h.calls[0].slice(0, 2), ['bounds', [[25.6, -106.8], [36.6, -93.4]]]);
  assert.strictEqual(h.storage.theme, 'dark');

  h = harness('#/live?region=all', null);
  h.region.resolve(); await flush();
  assert.deepStrictEqual(h.calls, [], 'wait for initial coordinates too');
  h.coords.resolve(); await flush();
  assert.strictEqual(h.calls.length, 1, 'already-All visits still frame Texas');

  h = harness('#/live?region=all', null);
  h.context.pageGen = 2; h.coords.resolve(); h.region.resolve(); await flush();
  assert.deepStrictEqual(h.calls, [], 'stale navigation must not move a replacement map');

  h = harness('#/live?region=all&lat=1&lon=2&zoom=8', null);
  // Simulate the URL-selection init notification: the final explicit
  // viewport must win, without disabling subsequent user filter changes.
  h.calls.push(['bounds', 'init notification']);
  h.coords.resolve(); h.region.resolve(); await flush();
  assert.deepStrictEqual(h.calls.at(-1), ['view', [1, 2], 8]);

  h = harness('#/live?region=AUS', ['AUS']);
  h.region.resolve(); h.coords.resolve(); await flush();
  assert.strictEqual(h.calls[0][0], 'bounds', 'regional links continue to frame their own region');
  assert(Math.abs(h.calls[0][1][0][0] - (30.2672 - 0.35)) < 0.00001);
  assert(Math.abs(h.calls[0][1][1][0] - (30.2672 + 0.35)) < 0.00001);

  h = harness('#/live?region=', ['SFO']);
  assert.deepStrictEqual(h.calls, [['view', [40, -70], 11]], 'empty region retains the remembered view');
  h = harness('#/live', ['SFO']);
  assert.deepStrictEqual(h.calls, [['view', [40, -70], 11]], 'ordinary visits retain the remembered view');
  // Live Map embed: always frames its region (All = Texas) even without a
  // region param, then reports ready; never the remembered view.
  h = harness('#/live?embed=1', null, { embed: true });
  assert.deepStrictEqual(h.calls, [], 'embed waits for region and coordinates');
  h.region.resolve(); h.coords.resolve(); await flush();
  assert.deepStrictEqual(h.calls[0].slice(0, 2), ['bounds', [[25.6, -106.8], [36.6, -93.4]]]);
  assert.deepStrictEqual(h.ready, ['refit', 'ready']);

  h = harness('#/live?embed=1&region=all', null, { embed: true, nodesLoaded: false });
  h.region.resolve(); h.coords.resolve(); await flush();
  assert.strictEqual(h.calls[0][0], 'bounds');
  assert.deepStrictEqual(h.ready, [], 'not ready without node positions');

  h = harness('#/live?region=all', null);
  h.region.resolve(); h.coords.resolve(); await flush();
  assert.deepStrictEqual(h.ready, [], 'the full Live Map never reports embed readiness');

  const attachment = deferred();
  h = harness('#/live?region=all', null, {embed:true, cullMarkers: () => attachment.promise});
  h.region.resolve(); h.coords.resolve(); await flush();
  assert.deepStrictEqual(h.ready, [], 'do not announce ready while markers are attaching');
  attachment.resolve(true); await flush();
  assert.deepStrictEqual(h.ready, ['refit','ready']);

  const abandoned = deferred();
  h = harness('#/live?region=all', null, {embed:true, cullMarkers: () => abandoned.promise});
  h.region.resolve(); h.coords.resolve(); await flush();
  h.context.pageGen++;
  abandoned.resolve(false); await flush();
  assert.deepStrictEqual(h.ready, [], 'navigation during rendering never reports stale readiness');

  console.log('Live explicit-All bounds, initialization races, stale navigation and viewport precedence passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
