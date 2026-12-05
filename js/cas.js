// Promise-based client for the Giac worker
import { GIAC_PRELUDE } from './translate.js';

let worker = null;
let nextId = 1;
const pending = new Map();
let readyResolve;
let onStatusFn;
export const ready = new Promise((r) => (readyResolve = r));
export let fatalError = null;

export function startCas(onStatus) {
  onStatusFn = onStatus;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const d = ev.data;
    if (d.ready) {
      readyResolve();
      onStatus && onStatus('ready');
      return;
    }
    if (d.fatal) { fatalError = d.fatal; onStatus && onStatus('fatal', d.fatal); return; }
    const p = pending.get(d.id);
    if (p) { pending.delete(d.id); p.resolve(d.results); }
  };
  worker.onerror = (e) => { fatalError = e.message || 'Worker-Fehler'; onStatus && onStatus('fatal', fatalError); };
  // configure once loaded
  run(['Digits:=12', 'complex_mode:=0', 'angle_radian:=0', 'cpans:=0', ...GIAC_PRELUDE]);
}

export function run(cmds) {
  return new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, { resolve, n: cmds.length });
    worker.postMessage({ id, cmds });
  });
}

/** stop a calculation that takes too long: new engine, all waiting calls fail */
export function abort() {
  worker.terminate();
  const open = [...pending.values()];
  pending.clear();
  startCas(onStatusFn);
  open.forEach((p) => p.resolve(Array(p.n).fill('GIAC_ABORTED')));
}
