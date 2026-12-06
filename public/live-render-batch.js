/* Keep embed-only marker work cooperative without changing full-map rendering. */
(function (root) {
  'use strict';
  async function run(items, visit, options) {
    options = options || {};
    const valid = options.valid || function () { return true; };
    const clock = options.clock || function () { return performance.now(); };
    const yieldTask = options.yieldTask || function () {
      return new Promise(function (resolve) { setTimeout(resolve, 0); });
    };
    let index = 0;
    while (index < items.length) {
      if (!valid()) return false;
      const started = clock();
      let count = 0;
      do {
        if (!valid()) return false;
        visit(items[index++]);
        count++;
      } while (index < items.length && count < 32 && clock() - started < 6);
      if (index < items.length) await yieldTask();
    }
    return valid();
  }
  const api = { run: run };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LiveRenderBatch = api;
})(typeof window !== 'undefined' ? window : this);
