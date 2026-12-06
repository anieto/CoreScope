'use strict';
const assert = require('node:assert/strict');
const { run } = require('../../public/live-render-batch.js');
(async () => {
  const nodes = Array.from({ length: 10000 }, (_, i) => i);
  let visited = 0, task = 0, longest = 0, yields = 0, time = 0;
  assert.equal(await run(nodes, value => {
    assert.equal(value, visited++);
    task++; time += 0.5;
  }, {
    clock: () => time,
    yieldTask: async () => { longest = Math.max(longest, task); task = 0; yields++; }
  }), true);
  longest = Math.max(longest, task);
  assert.equal(visited, 10000);
  assert.ok(longest <= 12, '6ms time budget splits realistic expensive marker work');
  assert.ok(yields > 800, 'large node lists yield repeatedly');
  let batch = 0;
  await run(nodes, () => batch++, {clock: () => 0, yieldTask: async () => { assert.ok(batch <= 32); batch = 0; }});
  let active = true, cancelled = 0;
  assert.equal(await run(nodes, () => cancelled++, {clock: () => 0, valid: () => active, yieldTask: async () => { active = false; }}), false);
  assert.equal(cancelled, 32, 'navigation/new viewport cancels queued work');
  assert.equal(await run([], () => assert.fail('empty list')), true);
  await assert.rejects(run([1], () => { throw new Error('render failed'); }), /render failed/);
  const fs = require('node:fs');
  const vm = require('node:vm');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../../public/live.js'), 'utf8');
  const begin = source.indexOf('  function addNodeMarker(n) {');
  const end = source.indexOf('  // #1293 — divIcon helpers.', begin);
  let attached = 0;
  const context = vm.createContext({
    nodeMarkers: {}, ROLE_COLORS: { unknown: '#aaa' }, matrixMode: false,
    window: {}, embedMode: true, embedFramed: false,
    evenSize: n => n % 2 ? n + 1 : n, escapeHtml: s => s,
    showNodeDetail: () => {}, nodesLayer: {},
    map: { getZoom: () => 6, getBounds: () => ({pad: () => ({contains: () => true})}) },
    L: { divIcon: x => x, marker: () => ({
      addTo: () => { attached++; }, getLatLng: () => ({}),
      bindTooltip: () => {}, on: () => {}
    }) }
  });
  vm.runInContext(source.slice(begin, end), context);
  vm.runInContext('addNodeMarker({public_key:"before", lat:30, lon:-98})', context);
  assert.equal(attached, 0, 'embed creates no marker DOM before Texas framing');
  context.embedFramed = true;
  vm.runInContext('addNodeMarker({public_key:"after", lat:30, lon:-98})', context);
  assert.equal(attached, 1, 'framed embed still attaches new live nodes');
  context.embedMode = false; context.embedFramed = false;
  vm.runInContext('addNodeMarker({public_key:"normal", lat:30, lon:-98})', context);
  assert.equal(attached, 2, 'normal map keeps its immediate marker path');
  const html = fs.readFileSync(path.join(__dirname, '../../public/index.html'), 'utf8');
  assert.ok(html.indexOf('src="live-render-batch.js?') < html.indexOf('src="live.js?'));
  console.log('Embed rendering: 10K nodes preserve order, bounded work per task, cancellation and errors passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
