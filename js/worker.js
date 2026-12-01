// Web Worker hosting the Giac CAS (WebAssembly). Classic worker that loads the ES module dynamically.
let evalFn = null;
const queue = [];

function handle(msg) {
  const { id, cmds } = msg;
  const results = [];
  for (const c of cmds) {
    let r;
    try { r = evalFn(c); } catch (e) { r = 'Error: ' + (e && e.message ? e.message : e); }
    results.push(r);
  }
  self.postMessage({ id, results });
}

self.onmessage = (ev) => {
  if (!evalFn) queue.push(ev.data); else handle(ev.data);
};

(async () => {
  try {
    self.window = self;
    if (!self.innerWidth) self.innerWidth = 1080;
    const mod = await import('../lib/giac/giac.js');
    const M = mod.default;
    await new Promise((resolve) => {
      if (M.calledRun) resolve();
      else {
        const prev = M.onRuntimeInitialized;
        M.onRuntimeInitialized = () => { if (prev) prev(); resolve(); };
      }
    });
    evalFn = M.cwrap('caseval', 'string', ['string']);
    self.postMessage({ ready: true });
    while (queue.length) handle(queue.shift());
  } catch (e) {
    self.postMessage({ fatal: String(e && e.message ? e.message : e) });
  }
})();
