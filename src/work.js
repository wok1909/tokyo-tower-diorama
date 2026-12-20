// Run a self-contained function on a worker thread (it must not touch anything outside its own body), so the
// big distance fields are built while the rest of the scene loads. Falls back to the main thread wherever
// workers are not allowed. The function must return a typed array.
export function offload(fn, args) {
  return new Promise((resolve) => {
    let done = false, w = null, url = null;
    const finish = (v) => { if (done) return; done = true; if (w) w.terminate(); if (url) URL.revokeObjectURL(url); resolve(v); };
    const fallback = () => { if (!done) finish(fn(...args)); };
    try {
      url = URL.createObjectURL(new Blob([`onmessage=function(e){var r=(${fn.toString()}).apply(null,e.data);postMessage(r,[r.buffer]);}`], { type: 'text/javascript' }));
      w = new Worker(url);
      w.onmessage = (e) => finish(e.data);
      w.onerror = () => { console.log('field worker failed, building on the main thread'); fallback(); };
      w.postMessage(args);
      setTimeout(fallback, 25000);
    } catch (e) { fallback(); }
  });
}
