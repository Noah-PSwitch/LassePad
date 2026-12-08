import { parse, stripParen, CP_FUNCS } from './parser.js';
import { toGiac, isList, isFraction, TranslateError } from './translate.js';
import { parseGiac, render as renderAst, solveResultAst, astToPieces } from './render.js';
import { startCas, run, ready, abort } from './cas.js';
import * as graph from './graph.js';
import { MENUS, KEYBOARDS, BOTTOM_ROW, ABC_ROWS, GREEK_ROWS, SYMBOL_ROWS, CATALOG } from './data.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ======================= state ======================= */
const S = {
  entries: [{ pieces: [], out: null }],
  cur: 0,
  pos: 0,
  path: [], // cursor path inside 2D templates
  lineMode: false, // Line key: linear input instead of 2D templates
  decimal: true,
  deg: true,
  complex: false,
  kbVisible: true,
  kbTab: 'Math1',
  tabPage: 0,
  abcTab: 'abc',
  caps: false,
  shiftOnce: false,
  shift: false,
  userFuncs: new Set(),
  defs: {}, // name -> CAS command that restores the variable or function
  stored: new Set(),
  busy: false,
  field: null, // focused dialog field {el, value}
  clipboard: [], // pieces
  range: null, // marked input {e: entry, path, a, b}
  catIndex: 0,
  app: 'main', // or 'graph'
  docs: {}, // input lines of the other windows: main, g0 ... g4 (sheets of the function editor)
};

const docKey = () => (S.app === 'main' ? 'main' : 'g' + graph.G.sheet);
/** switch to the input lines of another window */
function useDoc(app, sheet = graph.G.sheet) {
  S.docs[docKey()] = { entries: S.entries, cur: S.cur };
  S.app = app; graph.G.sheet = sheet;
  const d = S.docs[docKey()] || { entries: graphRows(), cur: 0 };
  S.entries = d.entries;
  S.undoSnap = S.range = S.sel = null;
  gotoEntry(d.cur);
}
const graphRows = () => Array.from({ length: graph.ROWS }, () => ({ pieces: [], out: null }));

function save() {
  try {
    const docs = { ...S.docs, [docKey()]: { entries: S.entries, cur: S.cur } };
    const { main } = docs;
    delete docs.main;
    localStorage.setItem('cpweb', JSON.stringify({
      entries: main.entries.map((e) => ({ pieces: e.pieces, out: e.out, dec: e.dec, res: e.res })), docs, app: S.app, graph: graph.G,
      cur: main.cur, decimal: S.decimal, deg: S.deg, complex: S.complex, kbVisible: S.kbVisible, lineMode: S.lineMode,
      userFuncs: [...S.userFuncs], stored: [...S.stored], defs: S.defs,
    }));
  } catch (e) { /* storage unavailable */ }
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem('cpweb') || 'null');
    if (!d) return;
    S.entries = d.entries && d.entries.length ? d.entries : S.entries;
    S.cur = Math.min(d.cur ?? 0, S.entries.length - 1);
    S.pos = S.entries[S.cur].pieces.length;
    S.decimal = d.decimal ?? true; S.deg = d.deg ?? true; S.complex = !!d.complex;
    S.kbVisible = d.kbVisible ?? true;
    S.lineMode = !!d.lineMode;
    S.userFuncs = new Set(d.userFuncs || []); S.stored = new Set(d.stored || []); S.defs = d.defs || {}; S.old = !d.defs;
    S.docs = d.docs || {};
    Object.assign(graph.G, d.graph);
    if (d.app === 'graph') useDoc('graph');
  } catch (e) { /* ignore */ }
}

/* ======================= scaling ======================= */
const device = $('#device'), wrap = $('#deviceWrap'), stage = $('#stage');
function fit() {
  const W = 473, H = 1085;
  const availW = window.innerWidth - 8;
  const availH = stage.clientHeight - 14;
  const s = Math.max(0.2, Math.min(availW / W, availH / H));
  device.style.transform = `scale(${s})`;
  wrap.style.width = W * s + 'px';
  wrap.style.height = H * s + 'px';
}
window.addEventListener('resize', fit);

/* ======================= hardware keys ======================= */
const KEY_X = [45.5, 111.75, 178, 244.25, 310.5, 376.75];
const ROW_Y = [807.5, 858.5, 910, 960, 1011];
const DIG_X = [111, 199.5, 288];
/*
 * sh = Shift function of the key, as in the ClassPad II defaults (System > Shift Keys):
 * an action name, a template {tpl}, or pieces to insert. 7, 8, 9, ×, −, + have none.
 */
const HW = [
  [{ l: '=', ins: '=', sh: 'copy' }, { l: 'x', ins: 'x', cls: 'var', sh: 'cut' }, { l: 'y', ins: 'y', cls: 'var', sh: 'paste' }, { l: 'z', ins: 'z', cls: 'var', sh: 'undo' }, { l: '<svg viewBox="0 0 18 12" width="17" height="11"><path d="M1.5 10.5 9 2.5l7.5 8" stroke="#fff" stroke-width="2.6" fill="none"/></svg>', ins: '^', sh: { tpl: 'sqrt' } }, { l: '÷', ins: '÷', sh: { tpl: 'frac' } }],
  [{ l: '(', ins: '(', sh: ['t'] }, '7', '8', '9', { l: '×', ins: '×' }],
  [{ l: ')', ins: ')', sh: ['θ'] }, '4', '5', '6', { l: '−', ins: '−' }],
  [{ l: ',', ins: ',', sh: ['|'] }, '1', '2', '3', { l: '+', ins: '+' }],
  [{ l: '(−)', ins: '−', cls: 'small', sh: ['⇒'] }, '0', { l: '•', ins: '.', white: true, sh: ['i'] }, { l: 'EXP', ins: 'ᴇ', white: true, cls: 'small', sh: ['∞'] }, { l: 'EXE', act: 'exe', cls: 'exe', sh: ['Ans'] }],
];
const DIGIT_SH = { 0: ['π'], 1: ['sin('], 2: ['cos('], 3: ['tan('], 4: { tpl: 'exp' }, 5: ['ln('], 6: { tpl: 'logb' } };
const SH_TITLE = { copy: 'Kopieren', cut: 'Ausschneiden', paste: 'Einfügen', undo: 'Rückgängig' };
const TPL_TITLE = { sqrt: '√', frac: 'Bruch', exp: 'e^', logb: 'log_b' };
function buildKeys() {
  const host = $('#keys');
  HW.forEach((row, r) => {
    if (r === 0) {
      row.forEach((k, c) => addKey(host, k, KEY_X[c], ROW_Y[r], 52));
    } else {
      row.forEach((k, c) => {
        if (c === 0) addKey(host, k, KEY_X[0], ROW_Y[r], 52);
        else if (c === row.length - 1) addKey(host, k, KEY_X[5], ROW_Y[r], 52);
        else addKey(host, typeof k === 'string' ? { l: k, ins: k, white: true, sh: DIGIT_SH[k] } : k, DIG_X[c - 1], ROW_Y[r], 75);
      });
    }
  });
}
function addKey(host, k, x, y, w) {
  const b = document.createElement('button');
  b.className = 'key ' + (k.white ? 'white ' : (k.cls === 'exe' ? '' : 'dark ')) + (k.cls || '');
  b.style.left = x + 'px'; b.style.top = y + 'px'; b.style.width = w + 'px';
  b.innerHTML = k.l;
  if (k.sh) b.title = 'Shift: ' + (typeof k.sh === 'string' ? SH_TITLE[k.sh] : k.sh.tpl ? TPL_TITLE[k.sh.tpl] : k.sh.join(''));
  press(b, () => hwKey(k));
  host.appendChild(b);
}

function hwKey(k) {
  const sh = S.shift;
  if (sh && k.sh) {
    setShift(false);
    if (typeof k.sh === 'string') return menuAction(k.sh); // copy, cut, paste, undo
    if (k.sh.tpl) return tplKey(k.sh.tpl);
    return insert([...k.sh]);
  }
  if (k.act) return doAct(k.act);
  setShift(false);
  if (k.ins === '^') return tplKey('pow');
  insert([k.cls === 'var' ? VAR + k.ins : k.ins]);
}

/** pointer handling with auto-repeat */
function press(el, fn, repeat = false) {
  let t1 = null, t2 = null;
  const stop = () => { clearTimeout(t1); clearInterval(t2); el.classList.remove('pressed'); };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    el.classList.add('pressed');
    if (wakeIfOff()) return;
    fn(e);
    if (repeat) t1 = setTimeout(() => { t2 = setInterval(() => fn(e), 70); }, 450);
  });
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointerleave', stop);
  el.addEventListener('pointercancel', stop);
}

/* ======================= nav keys ======================= */
function buildNav() {
  document.querySelectorAll('[data-k]').forEach((b) => {
    const k = b.dataset.k;
    const rep = ['bs', 'left', 'right', 'up', 'down'].includes(k);
    press(b, () => doAct(k), rep);
  });
}

function doAct(a) {
  const shift = S.shift; if (a !== 'shift') setShift(false);
  if (dialogOpen() && handleDialogKey(a)) return;
  if (!dialogOpen() && graph.key(a)) return;
  switch (a) {
    case 'exe': return exe();
    case 'bs': return backspace();
    case 'del': return delForward();
    case 'left': return moveH(-1);
    case 'right': return moveH(1);
    case 'up': return moveV(-1);
    case 'down': return moveV(1);
    case 'clear':
      if (shift) { $('#screenOff').hidden = false; return; }
      closeMenus(); snap();
      cur().pieces = []; S.pos = 0; S.path = []; S.sel = null; return renderWork();
    case 'keyboard': return toggleKb();
    case 'shift': return setShift(!S.shift);
    case 'copy':
      S.clipboard = selPieces() || clone(cur().pieces);
      try { navigator.clipboard && navigator.clipboard.writeText(toPlain(toText(S.clipboard))).catch(() => {}); } catch (e) {}
      return;
    case 'paste': if (S.clipboard.length) insert(clone(S.clipboard)); return;
    case 'sys': return sysKey();
    case 'line': S.lineMode = !S.lineMode; renderKb(); save(); return;
    case 'mat12': return matKey('12');
    case 'mat21': return matKey('21');
    case 'mat22': return matKey('22');
    case 'varcaps': S.varCaps = !S.varCaps; renderKb(); return;
    case 'noop': return;
  }
}
function setShift(v) { S.shift = v; $('#kShift').classList.toggle('on', v); }
function wakeIfOff() { const o = $('#screenOff'); if (!o.hidden) { o.hidden = true; return true; } return false; }
const toPlain = (s) => s.replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/ℯ/g, 'e').replace(/ᴇ/g, 'E');

/* ======================= editing ======================= */
const cur = () => S.entries[S.cur];
// one-step undo/redo like Rückgängig/Wdh.: the snapshot is swapped with the current state
const stateJson = () => JSON.stringify({ entries: S.entries, cur: S.cur, pos: S.pos, path: S.path });
function snap() { S.undoSnap = stateJson(); }
function undoRedo() {
  if (!S.undoSnap) return;
  const now = stateJson();
  const d = JSON.parse(S.undoSnap);
  S.entries = d.entries; S.cur = d.cur; S.pos = d.pos; S.path = d.path || []; S.sel = null; S.range = null;
  S.undoSnap = now;
  renderWork();
}

/*
 * Cursor model for 2D input: S.path lists the templates the cursor is inside,
 * as steps {k: index of the template in its array, s: slot number}; S.pos is the
 * position inside the innermost array. An empty path means the top-level line.
 */
const TPL = new Set(['sys', 'mat', 'frac', 'sqrt', 'pow', 'root', 'logb']);
const isTpl = (p) => p && typeof p === 'object' && TPL.has(p.t);
const VAR = '\u0001'; // marker for bold-italic variable letters (x/y/z keys, Var tab)
const isVarPiece = (p) => typeof p === 'string' && p[0] === VAR;
const plain = (p) => (isVarPiece(p) ? p.slice(1) : p);
function slotsOf(t) {
  switch (t.t) {
    case 'mat': return t.cells.flat();
    case 'sys': return [...t.rows, t.vars];
    case 'frac': return [t.num, t.den];
    case 'sqrt': return [t.a];
    case 'pow': return [t.e];
    case 'root': return [t.n, t.a];
    case 'logb': return [t.b, t.a];
  }
  return [];
}
function arrAt(path, pieces = cur().pieces) {
  let arr = pieces;
  for (const st of path) arr = slotsOf(arr[st.k])[st.s];
  return arr;
}
const curArr = () => arrAt(S.path);
const parentTpl = () => (S.path.length ? arrAt(S.path.slice(0, -1))[S.path[S.path.length - 1].k] : null);
const lastStep = () => S.path[S.path.length - 1];
function enterTpl(k, first) {
  const sl = slotsOf(curArr()[k]);
  const s = first ? 0 : sl.length - 1;
  S.path.push({ k, s });
  S.pos = first ? 0 : sl[s].length;
}
function exitTpl(after) { const st = S.path.pop(); S.pos = after ? st.k + 1 : st.k; }
const gotoEntry = (n, atEnd = true) => { S.cur = n; S.path = []; S.pos = atEnd ? cur().pieces.length : 0; };
const tplEmpty = (t) => slotsOf(t).every((a) => a.length === 0);

/* ---- marked input ---- */
const clone = (x) => JSON.parse(JSON.stringify(x));
const resPieces = (e) => (typeof e.res === 'string' ? [...e.res] : clone(e.res || []));
/** copy of what is marked (part of an input line or a whole result), or null */
function selPieces() {
  const r = S.range;
  if (r) return clone(arrAt(r.path, S.entries[r.e].pieces).slice(r.a, r.b));
  const e = S.sel != null && S.entries[S.sel];
  const p = e ? resPieces(e) : [];
  return p.length ? p : null;
}
/** delete the marked input; the cursor ends up in its place */
function removeRange() {
  const r = S.range;
  if (!r) return false;
  S.range = null;
  S.cur = r.e; S.path = r.path; S.pos = r.a;
  curArr().splice(r.a, r.b - r.a);
  return true;
}

/** pieces -> ClassPad text */
export function toText(pieces) {
  return pieces.map((p) => {
    if (!isTpl(p)) return plain(p);
    switch (p.t) {
      case 'mat': return '[' + p.cells.map((r) => '[' + r.map(toText).join(',') + ']').join('') + ']';
      case 'frac': return '((' + toText(p.num) + ')/(' + toText(p.den) + '))';
      case 'sqrt': return '√(' + toText(p.a) + ')';
      case 'pow': return '^(' + toText(p.e) + ')';
      case 'root': return 'root(' + toText(p.a) + ',' + toText(p.n) + ')';
      case 'logb': return 'log(' + toText(p.b) + ',' + toText(p.a) + ')';
      case 'sys': {
        const rows = p.rows.map(toText).filter((r) => r.trim());
        const vars = toText(p.vars).trim();
        return 'solve({' + rows.join(',') + '}' + (vars ? ',{' + vars + '}' : '') + ')';
      }
    }
    return '';
  }).join('');
}

function insert(pieces, after = []) {
  if (S.field) { fieldInsert(toText([...pieces, ...after])); return; }
  if (graph.typed(toText(pieces))) return;
  closeMenus();
  snap(); S.sel = null; removeRange();
  const arr = curArr();
  arr.splice(S.pos, 0, ...pieces, ...after);
  S.pos += pieces.length;
  renderWork();
}
/** insert a template; enter = slot to put the cursor in, or -1 to stay behind it */
function insertTpl(t, enter = 0) {
  if (graph.winFocus() !== 'ed') return;
  closeMenus();
  snap(); S.sel = null; removeRange();
  const arr = curArr();
  arr.splice(S.pos, 0, t);
  if (enter < 0) S.pos += 1;
  else { S.path.push({ k: S.pos, s: enter }); S.pos = 0; }
  renderWork();
}
// linear equivalents used in Line mode and in dialog fields
const TPL_LINEAR = { frac: ['/'], sqrt: ['√('], pow: ['^('], pow2: ['²'], powm1: ['⁻¹'], exp: ['ℯ', '^('], root: ['root('], logb: ['log('] };
function tplKey(kind) {
  if (S.field || S.lineMode) return insert(TPL_LINEAR[kind]);
  switch (kind) {
    case 'frac': return insertTpl({ t: 'frac', num: [], den: [] });
    case 'sqrt': return insertTpl({ t: 'sqrt', a: [] });
    case 'pow': return insertTpl({ t: 'pow', e: [] });
    case 'pow2': return insertTpl({ t: 'pow', e: ['2'] }, -1);
    case 'powm1': return insertTpl({ t: 'pow', e: ['−', '1'] }, -1);
    case 'exp': { if (graph.winFocus() !== 'ed') return; snap(); removeRange(); curArr().splice(S.pos, 0, 'ℯ'); S.pos++; return insertTpl({ t: 'pow', e: [] }); }
    case 'root': return insertTpl({ t: 'root', n: [], a: [] });
    case 'logb': return insertTpl({ t: 'logb', b: [], a: [] });
  }
}
function sysKey() {
  if (S.field) return;
  const t = parentTpl();
  if (t && t.t === 'sys') {
    // another tap adds a row below the current one
    closeMenus(); snap();
    const st = lastStep();
    const at = Math.min(st.s + 1, t.rows.length);
    t.rows.splice(at, 0, []);
    st.s = at; S.pos = 0;
    return renderWork();
  }
  insertTpl({ t: 'sys', rows: [[], []], vars: [] });
}
function matKey(kind) {
  if (S.field) return;
  const t = parentTpl();
  if (t && t.t === 'mat') {
    closeMenus(); snap();
    const st = lastStep();
    const cols = t.cells[0].length;
    const r = Math.floor(st.s / cols), c = st.s % cols;
    let nr = r, nc = c;
    if (kind === '12' || kind === '22') { t.cells.forEach((row) => row.splice(c + 1, 0, [])); nc = c + 1; }
    if (kind === '21' || kind === '22') { t.cells.splice(r + 1, 0, t.cells[0].map(() => [])); nr = r + 1; }
    st.s = nr * t.cells[0].length + nc; S.pos = 0;
    return renderWork();
  }
  const [R, C] = kind === '12' ? [1, 2] : kind === '21' ? [2, 1] : [2, 2];
  insertTpl({ t: 'mat', cells: Array.from({ length: R }, () => Array.from({ length: C }, () => [])) });
}
function insertText(t) {
  if (!t) return;
  const map = { '*': '×', '/': '÷', '-': '−' };
  insert([...t].map((ch) => map[ch] || ch));
}
function backspace() {
  if (S.field) return fieldBackspace();
  snap(); S.sel = null;
  if (removeRange()) return renderWork();
  const arr = curArr();
  if (S.pos > 0) {
    const p = arr[S.pos - 1];
    if (isTpl(p)) {
      if (tplEmpty(p)) { arr.splice(S.pos - 1, 1); S.pos--; }
      else enterTpl(S.pos - 1, false);
    } else { arr.splice(S.pos - 1, 1); S.pos--; }
    return renderWork();
  }
  if (!S.path.length) return;
  const t = parentTpl(), st = lastStep();
  if (tplEmpty(t)) { exitTpl(false); curArr().splice(S.pos, 1); return renderWork(); }
  if (t.t === 'sys' && st.s < t.rows.length && arr.length === 0 && t.rows.length > 2) t.rows.splice(st.s, 1);
  if (st.s > 0) { st.s--; S.pos = slotsOf(t)[st.s].length; } else exitTpl(false);
  renderWork();
}
function delForward() {
  snap();
  if (removeRange()) return renderWork();
  const arr = curArr();
  if (S.pos < arr.length && !isTpl(arr[S.pos])) { arr.splice(S.pos, 1); renderWork(); }
}
function moveH(d) {
  if (S.field) return;
  if (S.range) { S.pos = d > 0 ? S.range.b : S.range.a; S.range = null; return renderWork(); }
  const arr = curArr();
  if (d > 0) {
    if (S.pos < arr.length) { if (isTpl(arr[S.pos])) enterTpl(S.pos, true); else S.pos++; }
    else if (S.path.length) {
      const st = lastStep(), n = slotsOf(parentTpl()).length;
      if (st.s < n - 1) { st.s++; S.pos = 0; } else exitTpl(true);
    } else if (S.cur < S.entries.length - 1) gotoEntry(S.cur + 1, false);
  } else {
    if (S.pos > 0) { if (isTpl(arr[S.pos - 1])) enterTpl(S.pos - 1, false); else S.pos--; }
    else if (S.path.length) {
      const st = lastStep();
      if (st.s > 0) { st.s--; S.pos = slotsOf(parentTpl())[st.s].length; } else exitTpl(false);
    } else if (S.cur > 0) gotoEntry(S.cur - 1);
  }
  renderWork();
}
function moveV(d) {
  if (S.field) return;
  // nearest enclosing template that has an up/down direction
  for (let lvl = S.path.length - 1; lvl >= 0; lvl--) {
    const t = arrAt(S.path.slice(0, lvl))[S.path[lvl].k], st = S.path[lvl];
    let ns = null;
    if (t.t === 'frac') { if (d > 0 && st.s === 0) ns = 1; if (d < 0 && st.s === 1) ns = 0; }
    else if (t.t === 'mat') { const c = t.cells[0].length, q = st.s + d * c; if (q >= 0 && q < t.cells.length * c) ns = q; }
    else if (t.t === 'sys') {
      if (st.s === t.rows.length) { if (d < 0) ns = t.rows.length - 1; }
      else { const q = st.s + d; if (q >= 0 && q < t.rows.length) ns = q; }
    }
    if (ns !== null) {
      const inner = lvl === S.path.length - 1;
      S.path = S.path.slice(0, lvl + 1);
      S.path[lvl].s = ns;
      const len = curArr().length;
      S.pos = inner ? Math.min(S.pos, len) : len;
      return renderWork();
    }
  }
  const n = S.cur + d;
  if (n < 0 || n >= S.entries.length) return;
  gotoEntry(n); renderWork();
}

/* ======================= rendering the work area ======================= */
const work = $('#work');

function pieceHtml(p) {
  if (isVarPiece(p)) return `<span class="vx">${esc(p.slice(1))}</span>`;
  if (p === 'x' || p === 'y' || p === 'z') return `<span class="vx">${p}</span>`;
  if (p === 'ℯ') return '<span class="vx">e</span>';
  if (p === 'ʳ') return '<sup>r</sup>';
  if (p === '⁻¹') return '<sup>−1</sup>';
  if (p === 'Ans') return 'ans';
  if (p === 'ᴇ') return '<span style="font-size:.8em">ᴇ</span>';
  return esc(p);
}

const CURSOR = '<span class="cursor"></span>';
const encPath = (path) => path.map((st) => st.k + '.' + st.s).join('/');
const decPath = (str) => (str ? str.split('/').map((x) => { const [k, s] = x.split('.'); return { k: +k, s: +s }; }) : []);
const samePath = (a, b) => a.length === b.length && a.every((st, i) => st.k === b[i].k && st.s === b[i].s);

/** render a piece array at `path`; draws the cursor if this is where it is */
function renderArr(arr, path, active, slotMode) {
  const here = active && !S.range && samePath(path, S.path);
  const pAttr = path.length ? ` data-p="${encPath(path)}"` : '';
  let h = '';
  const letter = (q) => typeof q === 'string' && /^[A-Za-z]$/.test(q);
  arr.forEach((p, i) => {
    if (here && S.pos === i) h += CURSOR;
    if (isTpl(p)) { h += renderTpl(p, i, path, active).replace('<span ', `<span data-t="${i}"${pAttr} `); return; }
    const inWord = (p === 'x' || p === 'y' || p === 'z') && (letter(arr[i - 1]) || letter(arr[i + 1]));
    h += `<span class="pc" data-i="${i}"${pAttr}>${inWord ? p : pieceHtml(p)}</span>`;
  });
  if (here && S.pos >= arr.length) h += CURSOR;
  if (slotMode && arr.length === 0) h += '<span class="ph"></span>';
  return h;
}
function renderTpl(t, k, path, active) {
  const slot = (arr, s, cls = '') => {
    const np = [...path, { k, s }];
    return `<span class="slot${cls}" data-p="${encPath(np)}">${renderArr(arr, np, active, true)}</span>`;
  };
  switch (t.t) {
    case 'frac': return `<span class="tfrac">${slot(t.num, 0, ' tf-n')}${slot(t.den, 1, ' tf-d')}</span>`;
    case 'sqrt': return `<span class="tsqrt"><span class="ts-r">√</span>${slot(t.a, 0, ' ts-a')}</span>`;
    case 'pow': return `<span class="tpow">${slot(t.e, 0)}</span>`;
    case 'root': return `<span class="troot">${slot(t.n, 0, ' tr-n')}<span class="tsqrt"><span class="ts-r">√</span>${slot(t.a, 1, ' ts-a')}</span></span>`;
    case 'logb': return `<span class="tlog">log${slot(t.b, 0, ' tl-b')}<span class="tl-p">(</span>${slot(t.a, 1)}<span class="tl-p">)</span></span>`;
    case 'sys': {
      const rows = t.rows.map((r, s) => `<span class="sys-row">${slot(r, s)}</span>`).join('');
      return `<span class="sys"><span class="sys-br"></span><span class="sys-rows">${rows}</span><span class="sys-vars">${slot(t.vars, t.rows.length)}</span></span>`;
    }
    case 'mat': {
      const cols = t.cells[0].length;
      const rows = t.cells.map((row, r) => '<tr>' + row.map((cell, c) => `<td>${slot(cell, r * cols + c)}</td>`).join('') + '</tr>').join('');
      return `<span class="mmat tmat"><table>${rows}</table></span>`;
    }
  }
  return '';
}

let shown = []; // HTML of the lines on screen, so only changed lines are built again
function renderWork() {
  const rg = S.range; // any cursor move or edit drops the marking
  if (rg && (rg.e !== S.cur || (S.pos !== rg.b && S.pos !== rg.a) || !samePath(rg.path, S.path) || curArr().length < rg.b)) S.range = null;
  const lines = [];
  const gr = S.app === 'graph';
  S.entries.forEach((e, idx) => {
    const active = idx === S.cur && graph.winFocus() === 'ed';
    let inp = renderArr(e.pieces, [], active, false);
    if (e.pieces.length === 0) inp += '<span class="ph"></span>';
    if (gr) {
      const on = e.on && e.pieces.length;
      lines[idx] = `<div class="entry row${active ? ' active' : ''}" data-e="${idx}" style="--c:${graph.ROW_COLORS[idx % 5]}"><button class="g-chk${on ? ' on' : ''}">${on ? '✓' : ''}</button><span class="g-y">y${idx + 1}${e.def && e.pieces.length ? '=' : ':'}</span><div class="inp">${inp}</div>${on ? '<span class="g-line"></span>' : ''}</div>`;
      return;
    }
    let h = `<div class="entry${active ? ' active' : ''}" data-e="${idx}"><div class="inp">${inp || '&nbsp;'}</div>`;
    if (e.out) h += `<div class="out-row${S.sel === idx ? ' sel' : ''}" data-o="${idx}"><div class="out"><span class="out-inner">${e.out}</span></div><button class="out-more">▶</button></div>`;
    lines[idx] = h + '</div>';
  });
  if (work.childElementCount !== shown.length) { work.innerHTML = ''; shown = []; }
  while (shown.length > lines.length) { work.lastElementChild.remove(); shown.pop(); }
  const fresh = [];
  lines.forEach((l, i) => {
    if (l === shown[i]) return;
    if (i < shown.length) work.children[i].outerHTML = l; else work.insertAdjacentHTML('beforeend', l);
    fresh.push(work.children[i]);
  });
  shown = lines;
  showRange(S.range);
  fresh.forEach((l) => {
    const r = l.querySelector('.out-row'), o = r && r.firstElementChild;
    if (!r) return;
    if (o.scrollWidth > o.clientWidth + 1) r.classList.add('ovf');
  });
  const a = work.querySelector('.entry.active .cursor');
  if (a) a.scrollIntoView({ block: 'nearest' });
  updateScroll();
  save();
}

/** place the cursor at a tapped piece or slot */
function placeCursor(target, clientX) {
  const pc = target.closest('.pc');
  const slot = target.closest('.slot');
  if (pc) {
    const r = pc.getBoundingClientRect();
    S.path = decPath(pc.dataset.p);
    S.pos = +pc.dataset.i + (clientX > r.left + r.width / 2 ? 1 : 0);
  } else if (slot) {
    S.path = decPath(slot.dataset.p);
    S.pos = curArr().length;
  } else { S.path = []; S.pos = cur().pieces.length; }
}

work.addEventListener('pointerdown', (ev) => {
  if (wakeIfOff()) return;
  const more = ev.target.closest('.out-more');
  if (more) { ev.preventDefault(); const o = more.previousElementSibling; o.scrollLeft += 80; if (o.scrollLeft + o.clientWidth >= o.scrollWidth - 1) o.scrollLeft = 0; return; }
  closeMenus();
  S.field = null;
  if (S.app === 'graph') {
    const row = ev.target.closest('.entry');
    if (!row) return;
    const idx = +row.dataset.e, e = S.entries[idx], chk = ev.target.closest('.g-chk');
    const pt = document.elementFromPoint(ev.clientX, ev.clientY);
    if (graph.G.focus !== 'ed') {
      S.cur = idx; S.path = []; S.pos = e.pieces.length;
      if (chk && e.pieces.length) e.on = !e.on;
      return graph.focus('ed');
    }
    if (chk) { if (e.pieces.length) { e.on = !e.on; e.def = true; } return renderWork(); }
    if (!pt?.closest('.inp')) { S.sel = null; S.range = null; gotoEntry(idx); return renderWork(); }
  } else graph.focusWork();
  const outRow = ev.target.closest('.out-row');
  if (outRow) {
    const idx = +outRow.dataset.o;
    return startDrag(ev, resPieces(S.entries[idx]), () => { S.sel = S.sel === idx ? null : idx; S.range = null; renderWork(); });
  }
  const ent = ev.target.closest('.entry');
  if (!ent) { S.sel = null; S.range = null; gotoEntry(S.entries.length - 1); renderWork(); return; }
  const idx = +ent.dataset.e, target = ev.target;
  const tap = () => { S.sel = null; S.range = null; S.cur = idx; placeCursor(target, ev.clientX); renderWork(); };
  if (S.range && target.closest('.hl')) startDrag(ev, selPieces(), tap);
  else startMarking(ev, idx, tap);
});

/** follow one pointer until it is released; done(event, cancelled) */
function track(ev, move, done) {
  const mv = (m) => { if (m.pointerId === ev.pointerId) move(m); };
  const end = (u) => {
    if (u.pointerId !== ev.pointerId) return;
    window.removeEventListener('pointermove', mv);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    done(u, u.type === 'pointercancel');
  };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** cursor position {path, pos} in input line idx that is closest to a screen point */
function hitPos(x, y, idx) {
  let best = null, bd = Infinity;
  work.querySelectorAll(`.entry[data-e="${idx}"] .inp .pc, .entry[data-e="${idx}"] .inp .slot > .ph`).forEach((el) => {
    const r = el.getBoundingClientRect();
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), 3 * Math.max(r.top - y, 0, y - r.bottom));
    if (d < bd) { bd = d; best = el; }
  });
  if (!best) return { path: [], pos: 0 };
  if (best.className === 'ph') return { path: decPath(best.parentElement.dataset.p), pos: 0 };
  const r = best.getBoundingClientRect();
  return { path: decPath(best.dataset.p), pos: +best.dataset.i + (x > r.left + r.width / 2 ? 1 : 0) };
}
/** marking between two positions; templates that are only partly covered count as a whole */
function rangeOf(p, q) {
  let n = 0;
  while (n < p.path.length && n < q.path.length && samePath([p.path[n]], [q.path[n]])) n++;
  const ends = [p, q].flatMap((c) => (c.path.length > n ? [c.path[n].k, c.path[n].k + 1] : [c.pos]));
  return { path: p.path.slice(0, n), a: Math.min(...ends), b: Math.max(...ends) };
}
function showRange(r) {
  work.querySelectorAll('.hl, .has-hl').forEach((el) => el.classList.remove('hl', 'has-hl'));
  if (!r) return;
  const inp = work.querySelector(`.entry[data-e="${r.e}"] .inp`);
  const path = encPath(r.path);
  inp.classList.add('has-hl');
  inp.querySelectorAll('.pc, [data-t]').forEach((el) => {
    const k = +(el.dataset.t ?? el.dataset.i);
    if ((el.dataset.p || '') === path && k >= r.a && k < r.b) el.classList.add('hl');
  });
}

const overGraph = (m) => document.elementFromPoint(m.clientX, m.clientY)?.id === 'gCanvas';
function makeGhost(pieces) {
  const g = document.createElement('div');
  g.className = 'inp drag-ghost';
  g.innerHTML = renderArr(pieces, [], false, false);
  document.body.appendChild(g);
  return g;
}
const moveGhost = (g, m) => { g.style.left = m.clientX + 'px'; g.style.top = m.clientY + 'px'; };

/** drag across an input line to mark part of it */
function startMarking(ev, idx, tap) {
  const x0 = ev.clientX, y0 = ev.clientY;
  const from = hitPos(x0, y0, idx);
  let r = null, ghost = null;
  const pieces = S.entries[idx].pieces;
  track(ev, (m) => {
    // dragged on into the graph window: the whole line comes along
    if (!ghost && pieces.length && overGraph(m)) { r = null; showRange(null); ghost = makeGhost(pieces); }
    if (ghost) return moveGhost(ghost, m);
    if (!r && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return;
    r = { e: idx, ...rangeOf(from, hitPos(m.clientX, m.clientY, idx)) };
    showRange(r);
  }, (u, cancelled) => {
    if (ghost) { ghost.remove(); if (!cancelled && overGraph(u)) graph.drop(clone(pieces), idx); return showRange(S.range); }
    if (cancelled) return showRange(S.range);
    if (!r || r.a === r.b) return tap();
    S.sel = null; S.range = r;
    S.cur = idx; S.path = clone(r.path); S.pos = r.b;
    renderWork();
  });
}

/** drag marked input or a result; dropping it inserts a copy there */
function startDrag(ev, pieces, tap) {
  ev.preventDefault();
  const x0 = ev.clientX, y0 = ev.clientY;
  let ghost = null;
  track(ev, (m) => {
    if (!ghost && pieces.length && Math.hypot(m.clientX - x0, m.clientY - y0) > 8) ghost = makeGhost(pieces);
    if (ghost) moveGhost(ghost, m);
  }, (u, cancelled) => {
    if (ghost) ghost.remove();
    if (cancelled) return;
    if (!ghost) return tap();
    if (overGraph(u)) return graph.drop(pieces, S.cur);
    const target = document.elementFromPoint(u.clientX, u.clientY);
    if (!target || !work.contains(target) || target.closest('.hl')) return;
    const ent = !target.closest('.out-row') && target.closest('.entry');
    const n = ent ? +ent.dataset.e : S.entries.length - 1;
    const at = ent ? hitPos(u.clientX, u.clientY, n) : { path: [], pos: S.entries[n].pieces.length };
    S.range = null; S.sel = null;
    S.cur = n; S.path = at.path; S.pos = at.pos;
    insert(pieces);
  });
}

/* custom scrollbar */
const vThumb = $('#vsThumb');
function updateScroll() {
  const track = vThumb.parentElement;
  const ratio = work.clientHeight / Math.max(work.scrollHeight, 1);
  const th = Math.max(16, track.clientHeight * Math.min(1, ratio));
  vThumb.style.height = th + 'px';
  const maxScroll = work.scrollHeight - work.clientHeight;
  vThumb.style.top = (maxScroll > 0 ? (work.scrollTop / maxScroll) * (track.clientHeight - th) : 0) + 'px';
}
work.addEventListener('scroll', updateScroll);
document.querySelectorAll('[data-vs]').forEach((b) => press(b, () => { work.scrollTop += b.dataset.vs === 'up' ? -22 : 22; }, true));

/* ======================= evaluation ======================= */
let lastAst = null;
const render = (ast, o = {}) => { lastAst = o.listMode && ast.t === 'vec' ? { ...ast, t: 'list' } : ast; return renderAst(ast, o); };
const isFunc = (n) => CP_FUNCS.has(n) || n === '∫' || n === 'Σ' || n === 'Π' || S.userFuncs.has(n);
const isName = (n) => S.userFuncs.has(n) || S.stored.has(n);

class CPError extends Error {}

function compile(text, decimal) {
  const ctx = { deg: S.deg, complex: S.complex, decimal, userFuncs: S.userFuncs, stored: S.stored };
  let m = text.match(/^\s*Define\s+([A-Za-zα-ω]\w*)\s*\(([^)]*)\)\s*=(.+)$/);
  if (m) {
    const name = m[1];
    const params = m[2].split(',').map((s) => s.trim()).filter(Boolean);
    if (!params.length) throw new CPError('Syntaxfehler');
    S.userFuncs.add(name);
    const body = parse(m[3], { isName, isFunc });
    const giac = `${name}(${params.join(',')}):=${toGiac(body, ctx)}`;
    return { cmds: [giac], def: () => [name, giac], post: () => '<span class="mt">done</span>' };
  }
  if (/^\s*Define\b/.test(text)) throw new CPError('Syntaxfehler');
  if (/^\s*Clear_a_z\s*$/.test(text)) {
    const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');
    letters.forEach((l) => { S.userFuncs.delete(l); S.stored.delete(l); delete S.defs[l]; });
    return { cmds: letters.map((l) => `purge(${l})`), post: () => '<span class="mt">done</span>' };
  }

  const ast = parse(text, { isName, isFunc });
  let top = stripParen(ast);
  const raw = top.t === 'call' && RAW.includes(top.f);
  const wrapEval = (g) => (decimal ? `string(cpans:=evalf(${isFraction(top) ? 'cpfrac' : 'regroup'}(${g})))` : `string(cpans:=${raw ? '' : isFraction(top) ? 'cpfrac' : 'cpsimp'}(${g}))`);
  const show = (r, o) => {
    if (!S.complex && hasI(r) && !hasI(ast)) throw new CPError('Nicht reell im reellen Modus');
    return render(r, o);
  };

  // solve(…)|0≤x≤2π
  let cond = null;
  if (top.t === 'bin' && top.op === '|' && stripParen(top.a).t === 'call' && stripParen(top.a).f === 'solve') {
    cond = top.b; top = stripParen(top.a);
  }
  if (top.t === 'call' && top.f === 'solve') {
    let vars = ['x'];
    let call = top;
    const v = top.args[1] && stripParen(top.args[1]);
    const first = top.args[0] && stripParen(top.args[0]);
    if (v) {
      if (v.t === 'id') vars = [v.v];
      else if (v.t === 'list' || v.t === 'vec') vars = v.items.map((x) => stripParen(x).v || 'x');
    } else if (first && first.t === 'list') {
      // system without variables: use the letters that appear, alphabetically
      const found = new Set();
      const walk = (n) => {
        if (!n || typeof n !== 'object') return;
        if (n.t === 'id' && /^[a-zA-Zα-ω]$/.test(n.v) && !['e', 'i'].includes(n.v) && !S.stored.has(n.v)) found.add(n.v);
        ['a', 'b'].forEach((k) => walk(n[k]));
        (n.args || []).forEach(walk); (n.items || []).forEach(walk);
      };
      walk(first);
      vars = [...found].sort();
      if (!vars.length) vars = ['x'];
      call = { ...top, args: [first, { t: 'list', items: vars.map((x) => ({ t: 'id', v: x })) }] };
    }
    const trig = /\b(sin|cos|tan)\(/.test(text);
    let g = toGiac(call, { ...ctx, exact: trig });
    if (cond) g = `(${g}|(${toGiac(cond, ctx)}))`;
    if (first && first.t === 'list') g = 'cpsys(' + g + ')';
    else if (trig) g = 'expand(' + g + ')';
    const free = vars.filter((n) => !S.stored.has(n)); // Giac may keep the condition as an assumption
    return {
      cmds: [`all_trig_solutions:=${trig && !cond ? 1 : 0}`, wrapEval(g), 'all_trig_solutions:=0', ...free.map((n) => `purge(${n})`)],
      at: 1,
      post: (res) => {
        const r = parseGiac(res);
        if ((r.t === 'vec' || r.t === 'list') && r.items.length === 0) return '<span class="mt">No Solution</span>';
        return show(solveResultAst(r, vars));
      },
    };
  }
  if (top.t === 'call' && (top.f === 'fMin' || top.f === 'fMax')) {
    const v = top.args[1] ? stripParen(top.args[1]).v || 'x' : 'x';
    const g = toGiac(top, ctx);
    return {
      cmds: [wrapEval(g)],
      post: (res) => {
        const r = parseGiac(res);
        if (r.t !== 'vec' || r.items.length !== 2) return render(r);
        const lab = top.f === 'fMin' ? 'MinValue' : 'MaxValue';
        return render({ t: 'list', items: [
          { t: 'bin', op: '=', a: { t: 'id', v: lab }, b: r.items[0] },
          { t: 'bin', op: '=', a: { t: 'id', v }, b: r.items[1] },
        ] });
      },
    };
  }
  if (top.t === 'call' && top.f === 'toDMS') {
    return {
      cmds: [`string(${toGiac(top, ctx)})`],
      post: (res) => {
        if (!isFinite(res)) return show(parseGiac(res));
        const sec = Math.round(Math.abs(res) * 3600e6) / 1e6, v = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, +(sec % 60).toFixed(6)];
        const r = { t: 'call', f: 'dms', args: v.map((x) => ({ t: 'num', v: String(x) })) };
        return show(res < 0 ? { t: 'neg', a: r } : r);
      },
    };
  }
  const listish = isList(top.op === '⇒' ? top.a : top) || (top.t === 'call' && ['seq', 'sortA', 'sortD', 'invNormCDf'].includes(top.f));
  const g = toGiac(ast, ctx);
  const name = top.t === 'bin' && top.op === '⇒' && stripParen(top.b).v;
  const free = /\|/.test(text) ? ['x', 'y', 'z', 't'].filter((n) => !S.stored.has(n)) : [];
  return {
    cmds: [wrapEval(g), ...free.map((n) => `purge(${n})`)], at: 0,
    def: name && ((res) => [toGiac({ t: 'id', v: name }, ctx), `${toGiac({ t: 'id', v: name }, ctx)}:=${res}`]),
    post: (res) => show(parseGiac(res), { listMode: listish }),
  };
}
const RAW = ['propFrac', 'factor', 'tExpand', 'trigToExp'];
const hasI = (n) => !!n && typeof n === 'object' && ((n.t === 'id' && n.v === 'i') || Object.values(n).some(hasI));

function giacError(res) {
  if (res == null) return 'Fehler';
  if (res === 'GIAC_ABORTED') return 'Abgebrochen';
  const s = res.replace(/^"|"$/g, '');
  if (/syntax error|parse error/i.test(s)) return 'Syntaxfehler';
  if (/bad argument type|argument type/i.test(s)) return 'Falscher Argumenttyp';
  if (/invalid dimension|dimension/i.test(s)) return 'Ungültige Dimension';
  if (/division by 0|division by zero/i.test(s)) return 'Division durch 0';
  if (/radian mode/i.test(s)) return 'Nur im Bogenmaß (Rad) möglich';
  if (/bad argument value/i.test(s)) return 'Falscher Argumentwert';
  if (/^error|error:/i.test(s) || /^Warning/i.test(s) && false) return 'Rechenfehler';
  return null;
}

const ANGLES = /sin|cos|tan|[°ʳ]|angle|constn|Ans|y\d/;
const usesAngles = (text) => ANGLES.test(text) || Object.entries(S.defs).some(([n, c]) => text.includes(n) && ANGLES.test(c));
async function evaluateEntry(idx, decimalOverride) {
  const e = S.entries[idx];
  const text = toText(e.pieces);
  if (!text.trim()) return false;
  const decimal = decimalOverride ?? S.decimal;
  let comp;
  try {
    comp = compile(text, decimal);
  } catch (err) {
    showError(err instanceof TranslateError || err instanceof CPError ? err.message : 'Syntaxfehler');
    return false;
  }
  setBusy(true);
  await ready;
  // Giac needs radian mode for limits, so use it whenever angles do not matter
  const rad = S.deg && !usesAngles(text);
  const results = await run([`angle_radian:=${S.deg && !rad ? 0 : 1}`, ...comp.cmds, `angle_radian:=${S.deg ? 0 : 1}`]);
  let res = results[1 + (comp.at ?? comp.cmds.length - 1)];
  if (/rootof|LambertW/.test(res)) [res] = await run(['string(cpans:=evalf(cpans))']); // no simple exact form
  setBusy(false);
  const errMsg = giacError(res);
  if (!errMsg && /^".*"$/s.test(res)) res = res.slice(1, -1).replace(/""/g, '"');
  if (errMsg) { showError(errMsg); return false; }
  if (comp.def) { const [n, cmd] = comp.def(res); S.defs[n] = cmd; }
  lastAst = null;
  try {
    e.out = comp.post(res);
    e.res = lastAst ? astToPieces(lastAst) : [];
  } catch (err) {
    if (err instanceof CPError) { showError(err.message); return false; }
    e.out = `<span class="mt">${esc(res)}</span>`;
    e.res = [];
  }
  return true;
}

async function exe() {
  if (S.busy) return;
  closeMenus();
  S.range = null;
  const idx = S.cur;
  const e = cur();
  if (!e.pieces.length) return;
  snap();
  delete e.dec;
  const ok = await evaluateEntry(idx);
  if (!ok) { renderWork(); return; }
  if (idx === S.entries.length - 1) S.entries.push({ pieces: [], out: null });
  S.cur = idx + 1; S.path = []; S.pos = cur().pieces.length;
  renderWork();
}

let busyTimer = 0;
function setBusy(v) {
  if (S.busy && !v && dlgLayer.querySelector('[data-stop]')) closeDialog();
  S.busy = v; $('#sbBusy').classList.toggle('on', v);
  clearTimeout(busyTimer);
  if (v) busyTimer = setTimeout(() => { ready.then(() => S.busy && !dialogOpen() && showBusy()); }, 4000);
}
function showBusy() {
  const stop = () => { abort(); restoreCas(); };
  openDialog(`<div class="dlg" style="top:120px;left:30px;right:30px"><div class="dlg-title"><span>Rechnet …</span></div>
    <div class="dlg-msg">Diese Rechnung dauert länger.</div>
    <div class="dlg-btns" style="justify-content:center;padding-bottom:8px"><button class="dlg-btn" data-stop>Abbrechen</button></div></div>`,
  (a) => { if (a === 'esc' || a === 'clear') stop(); return true; });
  press(dlgLayer.querySelector('[data-stop]'), stop);
}

/* ======================= dialogs ======================= */
const dlgLayer = $('#dialogLayer');
let dialogKeyHandler = null;
const dialogOpen = () => dlgLayer.classList.contains('on');

function openDialog(html, onKey) {
  dlgLayer.innerHTML = html;
  dlgLayer.classList.add('on');
  dialogKeyHandler = onKey;
}
function closeDialog() {
  dlgLayer.innerHTML = ''; dlgLayer.classList.remove('on');
  dialogKeyHandler = null; S.field = null;
  renderWork();
}
function handleDialogKey(a) {
  if (dialogKeyHandler) return dialogKeyHandler(a);
  return false;
}

function showError(msg) {
  openDialog(`<div class="dlg" style="top:120px;left:30px;right:30px">
    <div class="dlg-title"><span>Fehler</span><button data-x>✕</button></div>
    <div class="dlg-msg">${esc(msg)}</div>
    <div class="dlg-btns" style="justify-content:center;padding-bottom:8px"><button class="dlg-btn" data-x>OK</button></div></div>`,
  (a) => { if (a === 'exe' || a === 'esc' || a === 'clear') closeDialog(); return true; });
  dlgLayer.querySelectorAll('[data-x]').forEach((b) => press(b, closeDialog));
}

function fieldInsert(t) {
  const f = S.field; if (!f) return;
  f.value = (f.fresh ? '' : f.value) + t; unselect(f); f.el.textContent = toDisplay(f.value);
}
function fieldBackspace() {
  const f = S.field; if (!f) return;
  f.value = f.fresh ? '' : [...f.value].slice(0, -1).join(''); unselect(f); f.el.textContent = toDisplay(f.value);
}
const unselect = (f) => { f.fresh = false; f.el.classList.remove('fresh'); };
const toDisplay = (s) => s.replace(/ℯ/g, 'e').replace(/Ans/g, 'ans');

/**
 * Dialog with input fields. rows: {l: label, v: value}; use(values) returns false to keep it open.
 * o: text, narrow, more: [label, fn], append: first field keeps its text when typing, first: focused field, top
 */
function formDialog(title, rows, use, o = {}) {
  const btn = (attr, l) => `<button class="dlg-btn" ${attr}>${esc(l)}</button>`;
  openDialog(`<div class="dlg" style="top:${o.top || 0}px">
    <div class="dlg-title"><span>${esc(title)}</span><button data-cancel>✕</button></div>
    <div class="dlg-body">
      ${o.text ? `<div class="dlg-msg">${esc(o.text)}</div>` : ''}
      ${rows.map((r) => `<div class="dlg-row"><label>${esc(r.l)}:</label><div class="dlg-field${o.narrow ? '' : ' wide'}" data-f></div></div>`).join('')}
      <div class="dlg-btns">${btn('data-ok', 'OK')}${btn('data-cancel', 'Abbrechen')}${o.more ? btn('data-more', o.more[0]) : ''}</div>
    </div></div>`, (a) => {
    if (a === 'exe') { ok(); return true; }
    if ((a === 'up' || a === 'down') && fields.length) { const i = fields.indexOf(S.field); focus(fields[(i + (a === 'down' ? 1 : fields.length - 1)) % fields.length]); return true; }
    if (a === 'clear') { if (S.field) set(S.field, ''); return true; }
    return !S.field;
  });
  const fields = [...dlgLayer.querySelectorAll('[data-f]')].map((el) => ({ el }));
  const set = (f, v) => { f.value = v; f.el.textContent = toDisplay(v); unselect(f); };
  const focus = (f, keep) => {
    fields.forEach((x) => { x.el.classList.remove('focus'); unselect(x); });
    S.field = f; f.el.classList.add('focus');
    if (f.value && !keep) { f.fresh = true; f.el.classList.add('fresh'); } // typing replaces the old value
  };
  const fill = (vals) => vals.forEach((v, i) => set(fields[i], v));
  fill(rows.map((r) => r.v || ''));
  fields.forEach((f) => press(f.el, () => focus(f)));
  if (fields.length) focus(fields[o.first || 0], o.append);
  const ok = () => {
    const vals = fields.map((f) => f.value.trim());
    if (vals.some((v) => !v)) return;
    const layer = dialogKeyHandler;
    if (use(vals) !== false && dialogKeyHandler === layer) closeDialog();
  };
  dlgLayer.querySelectorAll('[data-ok]').forEach((b) => press(b, ok));
  dlgLayer.querySelectorAll('[data-cancel]').forEach((b) => press(b, closeDialog));
  if (o.more) press(dlgLayer.querySelector('[data-more]'), o.more[1]);
  return { fill };
}

function openDefine() {
  formDialog('Define', [{ l: 'Fkt.-name', v: '' }, { l: 'Variable/n', v: 'x' }, { l: 'Ausdruck', v: '' }], ([n, v, x]) => {
    closeDialog();
    S.path = [];
    cur().pieces = ['Define ', ...n, '(', ...v, ')', '=', ...x];
    S.pos = cur().pieces.length;
    exe();
  }, { narrow: true });
}

const CMD_DIALOGS = {
  'norm(': ['Vektor'], 'unitV(': ['Vektor'], 'dim(': ['Vektor'],
  'dotP(': ['Vektor', 'Anderer'], 'crossP(': ['Vektor', 'Anderer'], 'angle(': ['Vektor', 'Anderer'], 'augment(': ['Vektor', 'Anderer'],
  'lim(': ['Ausdruck', 'Variable=x', 'Punkt'], 'Σ(': ['Ausdruck', 'Variable=x', 'Unterer', 'Oberer'], 'Π(': ['Ausdruck', 'Variable=x', 'Unterer', 'Oberer'],
  'tanLine(': ['Ausdruck', 'Variable=x', 'Punkt'], 'normal(': ['Ausdruck', 'Variable=x', 'Punkt'], 'arcLen(': ['Ausdruck', 'Variable=x', 'Unterer', 'Oberer'],
  'seq(': ['Ausdruck', 'Variable=x', 'Unterer', 'Oberer'], 'swap(': ['Matrix', 'Zeile 1', 'Zeile 2'],
  'gcd(': ['Ausdruck', 'Anderer'], 'lcm(': ['Ausdruck', 'Anderer'], 'mod(': ['Ausdruck', 'Teiler'], 'nPr(': ['n', 'r'], 'nCr(': ['n', 'r'],
  'normPDf(': ['x', 'σ=1', 'μ=0'], 'normCDf(': ['Unterer', 'Oberer', 'σ=1', 'μ=0'], 'invNormCDf(': ['Wahrsch.', 'σ=1', 'μ=0'],
  'binomialPDf(': ['x', 'Versuche n', 'p'], 'binomialCDf(': ['Unterer', 'Oberer', 'Versuche n', 'p'], 'invBinomialCDf(': ['Wahrsch.', 'Versuche n', 'p'],
  'poissonPDf(': ['x', 'λ'], 'poissonCDf(': ['Unterer', 'Oberer', 'λ'], 'geoPDf(': ['x', 'p'], 'geoCDf(': ['Unterer', 'Oberer', 'p'],
};
function openCmdDialog(fn, labels) {
  const e = cur();
  if (!selPieces() && e.pieces.length && !e.out) S.range = { e: S.cur, path: [], a: 0, b: e.pieces.length }; // line that was just typed
  const marked = selPieces();
  formDialog(fn.slice(0, -1), labels.map((l, i) => { const [n, v = ''] = l.split('='); return { l: n, v: marked && !i ? toText(marked) : v }; }), (vals) => {
    closeDialog();
    const pieces = [fn];
    vals.forEach((v, i) => { if (i) pieces.push(','); pieces.push(...v); });
    pieces.push(')');
    gotoResultLine();
    cur().pieces = pieces;
    S.pos = pieces.length;
    exe();
  }, { first: !marked ? 0 : Math.max(0, labels.findIndex((l, i) => i && !l.includes('='))) });
}

function openBasicFormat() {
  openDialog(`<div class="dlg">
    <div class="dlg-title"><span>Grundformat</span><button data-cancel>✕</button></div>
    <div class="dlg-body">
      <label class="dlg-check"><input type="checkbox" id="bfDec" ${S.decimal ? 'checked' : ''}> Dezimalrechnung</label>
      <label class="dlg-check"><input type="checkbox" id="bfCplx" ${S.complex ? 'checked' : ''}> Komplexes Format</label>
      <div class="dlg-row" style="margin-top:6px"><label>Winkel</label>
        <select class="dlg-select" id="bfAng"><option value="rad" ${!S.deg ? 'selected' : ''}>Bogenmaß</option><option value="deg" ${S.deg ? 'selected' : ''}>Altgrad</option></select></div>
      <div class="dlg-btns"><button class="dlg-btn" data-ok>Einst.</button><button class="dlg-btn" data-cancel>Abbrechen</button></div>
    </div></div>`, (a) => { if (a === 'exe') { apply(); return true; } return false; });
  const apply = () => {
    setMode({ decimal: $('#bfDec').checked, complex: $('#bfCplx').checked, deg: $('#bfAng').value === 'deg' });
    closeDialog();
  };
  dlgLayer.querySelectorAll('[data-ok]').forEach((b) => b.addEventListener('click', apply));
  dlgLayer.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', closeDialog));
}

/* ======================= modes / status bar ======================= */
function setMode(m) {
  if (m.decimal !== undefined) S.decimal = m.decimal;
  if (m.deg !== undefined && m.deg !== S.deg) { S.deg = m.deg; run([`angle_radian:=${S.deg ? 0 : 1}`]); }
  if (m.complex !== undefined && m.complex !== S.complex) { S.complex = m.complex; run([`complex_mode:=${S.complex ? 1 : 0}`]); }
  renderStatus(); save();
  if (m.deg !== undefined) graph.refresh();
}
function renderStatus() {
  $('#sbDec').textContent = S.decimal ? 'Dezimal' : 'Standard';
  $('#sbCplx').textContent = S.complex ? 'Kplx' : 'Reell';
  $('#sbAng').textContent = S.deg ? '360°' : '2π';
}
document.querySelectorAll('[data-sb]').forEach((b) => press(b, () => {
  const k = b.dataset.sb;
  if (k === 'dec') setMode({ decimal: !S.decimal });
  if (k === 'cplx') setMode({ complex: !S.complex });
  if (k === 'ang') setMode({ deg: !S.deg });
}));

/* ======================= toolbar ======================= */
document.querySelectorAll('[data-tb]').forEach((b) => press(b, async () => {
  const k = b.dataset.tb;
  if (k === 'graph') return graph.command('draw');
  if (k === 'fracdec') {
    let idx = S.cur;
    if (!S.entries[idx].out && idx > 0) idx--;
    const e = S.entries[idx];
    if (!e.out) return;
    const nd = !(e.dec ?? S.decimal);
    if (await evaluateEntry(idx, nd)) { e.dec = nd; renderWork(); }
  }
}));

/* ======================= menus ======================= */
const menuLayer = $('#menuLayer');
const screenEl = $('#screen');
let openMenuKey = null;

function closeMenus() {
  menuLayer.innerHTML = ''; menuLayer.classList.remove('on');
  document.querySelectorAll('.mb-item.open').forEach((x) => x.classList.remove('open'));
  openMenuKey = null;
}
function screenRect(el) {
  const s = screenEl.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const k = s.width / screenEl.offsetWidth;
  return { left: (r.left - s.left) / k, top: (r.top - s.top) / k, right: (r.right - s.left) / k, bottom: (r.bottom - s.top) / k };
}
function openMenu(key, anchor) {
  closeMenus();
  openMenuKey = key;
  anchor.classList.add('open');
  menuLayer.classList.add('on');
  const r = screenRect(anchor);
  showDropdown(MENUS[key], r.left, r.bottom, 0, key);
}
function showDropdown(items, x, y, level, key) {
  // remove deeper levels
  menuLayer.querySelectorAll('.dd').forEach((d) => { if (+d.dataset.level >= level) d.remove(); });
  const dd = document.createElement('div');
  dd.className = 'dd'; dd.dataset.level = level;
  items.forEach((it) => {
    if (it.sep) { const s = document.createElement('div'); s.className = 'dd-sep'; dd.appendChild(s); return; }
    const d = document.createElement('div');
    d.className = 'dd-it' + (it.disabled ? ' dis' : '');
    d.innerHTML = `<span>${esc(it.label)}</span>${it.sub ? '<span class="ar">▶</span>' : ''}`;
    if (!it.disabled) press(d, () => menuPick(it, d, level, key));
    dd.appendChild(d);
  });
  menuLayer.appendChild(dd);
  const W = screenEl.offsetWidth, H = screenEl.offsetHeight - 27;
  let left = x, top = y;
  if (left + dd.offsetWidth > W) {
    const parent = screenEl.classList.contains('gtools') && menuLayer.querySelector(`.dd[data-level="${level - 1}"]`);
    left = parent && parent.offsetLeft >= dd.offsetWidth ? parent.offsetLeft - dd.offsetWidth : Math.max(0, W - dd.offsetWidth);
  }
  if (top + dd.offsetHeight > H) top = Math.max(0, H - dd.offsetHeight);
  dd.style.left = left + 'px'; dd.style.top = top + 'px';
}
function menuPick(it, el, level, key) {
  if (it.sub) {
    el.parentElement.querySelectorAll('.dd-it.hl').forEach((x) => x.classList.remove('hl'));
    el.classList.add('hl');
    const r = { left: el.offsetLeft + el.parentElement.offsetLeft, top: el.offsetTop + el.parentElement.offsetTop, width: el.parentElement.offsetWidth };
    showDropdown(it.sub, r.left + r.width - 2, r.top, level + 1, key);
    return;
  }
  closeMenus();
  if (it.graph) return graph.command(it.graph);
  if (it.action) return menuAction(it.action);
  if (it.ins !== undefined) {
    if (key === 'interactive' && CMD_DIALOGS[it.ins]) return openCmdDialog(it.ins, CMD_DIALOGS[it.ins]);
    if (key === 'interactive' && (cur().pieces.length || selPieces()) && it.ins.endsWith('(')) return interactiveApply(it.ins);
    const ins = it.ins;
    insert([ins]);
  }
}
/** line for an Interaktiv command: the marked line if it is marked completely and not calculated yet, else a new one at the end */
function gotoResultLine() {
  const r = S.range;
  const whole = r && !r.path.length && !cur().out && r.b - r.a === cur().pieces.length;
  S.range = null; S.sel = null;
  if (whole) { S.path = []; return; }
  if (S.entries[S.entries.length - 1].pieces.length) S.entries.push({ pieces: [], out: null });
  gotoEntry(S.entries.length - 1);
}
function interactiveApply(fn) {
  // apply the command to the marked expression, or else to the current line
  const src = selPieces();
  if (src) gotoResultLine();
  const e = cur();
  const needsVar = ['solve(', 'diff(', '∫(', 'fMin(', 'fMax(', 'tanLine(', 'normal('].includes(fn);
  S.path = [];
  e.pieces = [fn, ...(src || e.pieces), ...(needsVar ? [',', 'x'] : []), ')'];
  S.pos = e.pieces.length;
  renderWork();
  exe();
}
function menuAction(a) {
  switch (a) {
    case 'define': return openDefine();
    case 'basicFormat': return openBasicFormat();
    case 'defaults': setMode({ decimal: true, deg: true, complex: false }); return;
    case 'undo': return undoRedo();
    case 'selectAll':
      if (!cur().pieces.length) return;
      S.sel = null; S.path = []; S.pos = cur().pieces.length;
      S.range = { e: S.cur, path: [], a: 0, b: S.pos };
      return renderWork();
    case 'cut':
      doAct('copy');
      if (S.sel != null) return; // results can only be copied
      snap();
      if (removeRange()) return renderWork();
      cur().pieces = []; S.pos = 0; S.path = []; return renderWork();
    case 'deleteLine': {
      snap();
      const idx = S.sel != null ? S.sel : S.cur;
      S.sel = null; S.path = [];
      if (idx === S.entries.length - 1) { S.entries[idx] = { pieces: [], out: null }; S.pos = 0; return renderWork(); }
      S.entries.splice(idx, 1);
      S.cur = Math.min(idx, S.entries.length - 1); S.pos = cur().pieces.length;
      return renderWork();
    }
    case 'clearVars': {
      const names = new Set([...S.userFuncs, ...S.stored, ...'abcdefghjklmnopqrstuvwxyz'.split(''), 'theta', 'cpans']);
      run([...names].map((n) => `purge(${n})`)).then(() => run(['cpans:=0']));
      S.userFuncs.clear(); S.stored.clear(); S.defs = {}; save();
      return;
    }
    case 'copy': return doAct('copy');
    case 'paste': return doAct('paste');
    case 'clearAll':
      snap(); S.sel = null;
      S.entries = [{ pieces: [], out: null }]; S.cur = 0; S.pos = 0; S.path = []; return renderWork();
  }
}
const menuButton = (b) => press(b, () => (openMenuKey === b.dataset.menu ? closeMenus() : openMenu(b.dataset.menu, b)));
menuButton($('.mb-gear'));
press($('.mb-close'), () => { graph.closeWindow(); });
function menubar(items) {
  const bar = $('#mbItems');
  closeMenus();
  bar.innerHTML = items.map(([k, l]) => `<button class="mb-item" data-menu="${k}">${l}</button>`).join('');
  [...bar.children].forEach(menuButton);
}
menuLayer.addEventListener('pointerdown', (e) => { if (e.target === menuLayer) closeMenus(); });

/* ======================= soft keyboard ======================= */
const kb = $('#softkb');
const TAB_PAGES = [['Math1', 'Math2', 'Math3', 'Trig', 'Var', 'abc'], ['Katalog', 'Erweit.', 'Ziffern']];

function renderKb() {
  kb.hidden = !S.kbVisible;
  if (!S.kbVisible) { setTimeout(() => { updateScroll(); }, 0); return; }
  kb.innerHTML = '';
  if (S.kbTab === 'abc') return renderAbc();
  const tabs = document.createElement('div'); tabs.className = 'sk-tabs';
  TAB_PAGES[S.tabPage].forEach((t) => {
    const b = document.createElement('button');
    const dis = t === 'Erweit.' || t === 'Ziffern';
    b.className = 'sk-tab' + (t === S.kbTab ? ' on' : '') + (dis ? ' dis' : '');
    b.textContent = t;
    if (!dis) press(b, () => { S.kbTab = t; renderKb(); });
    tabs.appendChild(b);
  });
  const nav = document.createElement('div'); nav.className = 'sk-tabnav';
  nav.innerHTML = `<button ${S.tabPage === 0 ? 'disabled' : ''}>▲</button><button ${S.tabPage === 1 ? 'disabled' : ''}>▼</button>`;
  const [up, dn] = nav.children;
  press(up, () => { if (S.tabPage > 0) { S.tabPage = 0; renderKb(); } });
  press(dn, () => { if (S.tabPage < 1) { S.tabPage = 1; renderKb(); } });
  tabs.appendChild(nav);
  kb.appendChild(tabs);
  if (S.kbTab === 'Katalog') return renderCatalog();

  const main = document.createElement('div'); main.className = 'sk-main';
  const grid = document.createElement('div'); grid.className = 'sk-grid';
  const rows = KEYBOARDS[S.kbTab];
  grid.style.gridTemplateColumns = `repeat(${rows[0].length}, 1fr)`;
  rows.flat().forEach((k) => grid.appendChild(softKey(k)));
  const bottom = document.createElement('div'); bottom.className = 'sk-bottom';
  BOTTOM_ROW.forEach((k) => bottom.appendChild(softKey(k)));
  main.append(grid, bottom);
  kb.appendChild(main);
  setTimeout(() => { const a = work.querySelector('.entry.active .cursor'); a && a.scrollIntoView({ block: 'nearest' }); updateScroll(); }, 0);
}
function softKey(k) {
  const b = document.createElement('button');
  b.className = 'sk';
  if (k.v) {
    // Var tab letter: bold italic variable, CAPS switches case
    const ch = S.varCaps ? k.v.toUpperCase() : k.v;
    b.innerHTML = `<b><i>${ch}</i></b>`;
    press(b, () => insert([VAR + ch]));
    return b;
  }
  b.innerHTML = k.l;
  if ((k.act === 'varcaps' && S.varCaps) || (k.act === 'line' && S.lineMode)) b.classList.add('on');
  press(b, () => (k.tpl ? tplKey(k.tpl) : k.act ? doAct(k.act) : insert(k.ins, k.after || [])), k.act === 'bs');
  return b;
}

function renderAbc() {
  const box = document.createElement('div'); box.className = 'sk-abc';
  const tabs = document.createElement('div'); tabs.className = 'abc-tabs';
  [['abc', 'abc'], ['greek', 'αβγ'], ['math', 'Math'], ['sym', 'Symbol']].forEach(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'abc-tab' + (S.abcTab === id ? ' on' : '');
    b.textContent = label;
    press(b, () => { if (id === 'math') { S.kbTab = 'Math1'; S.tabPage = 0; } else S.abcTab = id; renderKb(); });
    tabs.appendChild(b);
  });
  const rows = S.abcTab === 'greek' ? GREEK_ROWS : S.abcTab === 'sym' ? SYMBOL_ROWS : ABC_ROWS;
  const grid = document.createElement('div'); grid.className = 'abc-grid';
  rows.flat().forEach((ch) => {
    const b = document.createElement('button');
    b.className = 'sk';
    if (ch === '⇧') {
      b.innerHTML = '<svg viewBox="0 0 12 14" width="11" height="13"><path d="M6 0l6 7H8.5v7h-5V7H0z"/></svg>';
      if (S.shiftOnce) b.classList.add('on');
      press(b, () => { S.shiftOnce = !S.shiftOnce; renderKb(); });
    } else if (ch === 'CAPS') {
      b.classList.add('kc'); b.textContent = 'CAPS';
      if (S.caps) b.classList.add('on');
      press(b, () => { S.caps = !S.caps; renderKb(); });
    } else if (ch === '') {
      b.disabled = true;
    } else {
      const up = (S.caps !== S.shiftOnce) && /[a-zα-ω]/.test(ch);
      const c = up ? ch.toUpperCase() : ch;
      b.textContent = c;
      press(b, () => {
        insert([c]);
        if (S.shiftOnce) { S.shiftOnce = false; renderKb(); }
      });
    }
    grid.appendChild(b);
  });
  const bottom = document.createElement('div'); bottom.className = 'abc-bottom';
  const mk = (html, fn, cls = '') => { const b = document.createElement('button'); b.className = 'sk ' + cls; b.innerHTML = html; if (fn) press(b, fn, html.includes('🡐')); return b; };
  bottom.append(
    mk('<svg viewBox="0 0 22 14" width="20" height="13"><path d="M7 1 1 6l6 5V8h14V4H7z"/><path d="M1 13h20" stroke="#000" stroke-width="2"/></svg>', () => { S.kbTab = 'Math1'; S.tabPage = 0; renderKb(); }),
    mk('', null, 'gap'),
    mk('<span class="kbs">🡐</span>', () => doAct('bs')),
    mk('<span class="kcond">Leerz.</span>', () => insert([' '])),
    mk('<span class="kcond">EXE</span>', () => doAct('exe')),
  );
  box.append(tabs, grid, bottom);
  kb.appendChild(box);
}

function renderCatalog() {
  const box = document.createElement('div'); box.className = 'cat';
  const letters = [...new Set(CATALOG.map((c) => c[0].toUpperCase()))].sort();
  const bar = document.createElement('div'); bar.className = 'cat-letters';
  let start = 0;
  const list = document.createElement('div'); list.className = 'cat-list';
  const drawBar = () => {
    bar.innerHTML = '';
    const prev = document.createElement('button'); prev.textContent = '◀';
    press(prev, () => { start = Math.max(0, start - 6); drawBar(); });
    bar.appendChild(prev);
    letters.slice(start, start + 6).forEach((L) => {
      const b = document.createElement('button'); b.textContent = L;
      press(b, () => {
        const i = CATALOG.findIndex((c) => c[0].toUpperCase() === L);
        if (i >= 0) { S.catIndex = i; drawList(); }
      });
      bar.appendChild(b);
    });
    const nx = document.createElement('button'); nx.textContent = '▶';
    press(nx, () => { start = Math.min(Math.max(0, letters.length - 6), start + 6); drawBar(); });
    bar.appendChild(nx);
  };
  const drawList = () => {
    list.innerHTML = CATALOG.map((c, i) => `<div data-i="${i}" class="${i === S.catIndex ? 'on' : ''}">${esc(c)}</div>`).join('');
    const on = list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  };
  let lastTap = 0;
  list.addEventListener('pointerdown', (e) => {
    const d = e.target.closest('[data-i]'); if (!d) return;
    const i = +d.dataset.i;
    const now = Date.now();
    if (i === S.catIndex && now - lastTap < 400) insert([CATALOG[i]]);
    lastTap = now; S.catIndex = i;
    list.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); d.classList.add('on');
  });
  drawBar(); drawList();
  const body = document.createElement('div'); body.className = 'cat-body';
  const side = document.createElement('div'); side.className = 'cat-side';
  side.innerHTML = '<div class="lbl">Form</div><div class="sel">Alles <span style="font-size:10px">▼</span></div><div style="flex:1"></div>';
  const inp = document.createElement('button'); inp.className = 'btn'; inp.textContent = 'Eingabe';
  press(inp, () => insert([CATALOG[S.catIndex]]));
  const ex = document.createElement('button'); ex.className = 'btn'; ex.textContent = 'EXE';
  press(ex, () => doAct('exe'));
  side.append(inp, ex);
  body.append(list, side);
  box.append(bar, body);
  kb.appendChild(box);
}

/* ======================= apps ======================= */
function openApp(app) {
  closeMenus(); launcher.hidden = true;
  if (dialogOpen()) closeDialog();
  if (S.app === app) return;
  useDoc(app);
  S.kbVisible = app === 'main' && graph.G.main.wins.length < 2; renderKb();
  graph.refresh();
  graph.show();
}
function toggleKb(v = !S.kbVisible) {
  S.kbVisible = v; renderKb(); save();
  graph.show();
}

/* ======================= icon bar ======================= */
const launcher = $('#launcher');
const APPS = [
  ['Main', '#d6332f', '√<i>α</i>', false], ['Statistik', '#2b9a4e', '▥', true], ['Grafik &amp;<br>Tabelle', '#4d48c9', '⌗', false],
  ['Bildplot', '#3aa35a', '⛰', true], ['Num.<br>Lösung', '#ef8a00', 'ax=b', true], ['System', '#2c7f9c', '⚙', true],
  ['eActivity', '#e26db0', '✎', true], ['Tabellen-<br>kalkulat.', '#7ab26a', '▦', true], ['3D-Grafik', '#7b6fd6', '⬚', true],
  ['Geometrie', '#d78ab0', '△', true], ['Interaktive<br>Diff-Rechn', '#8aa8c8', '∂', true],
];
function buildLauncher() {
  launcher.innerHTML = `<div class="ln-head">Menü <svg viewBox="0 0 20 20" width="13" height="13"><path fill="#333" d="M8.6 1h2.8l.4 2.3 1.4.6 1.9-1.4 2 2-1.4 1.9.6 1.4 2.3.4v2.8l-2.3.4-.6 1.4 1.4 1.9-2 2-1.9-1.4-1.4.6-.4 2.3H8.6l-.4-2.3-1.4-.6-1.9 1.4-2-2 1.4-1.9-.6-1.4L1 11.4V8.6l2.3-.4.6-1.4-1.4-1.9 2-2 1.9 1.4 1.4-.6zM10 6.6a3.4 3.4 0 100 6.8 3.4 3.4 0 000-6.8z"/></svg></div>
    <div class="ln-grid">${APPS.map(([n, col, ic, dis], i) => `<button class="ln-app${i === 0 ? ' wide' : ''}${dis ? ' dis' : ''}" data-app="${i}"><span class="ic" style="background:${col}">${ic}</span>${n}</button>`).join('')}</div>
    <div class="ln-foot"><i></i><i></i></div>`;
  press(launcher.querySelector('[data-app="0"]'), () => openApp('main'));
  press(launcher.querySelector('[data-app="2"]'), () => openApp('graph'));
}
document.querySelectorAll('[data-ib]').forEach((b) => press(b, () => {
  const k = b.dataset.ib;
  if (k === 'menu') { closeMenus(); launcher.hidden = !launcher.hidden; }
  if (k === 'main') openApp('main');
  if (k === 'settings') { launcher.hidden = true; openMenu('settings', $('.mb-gear')); }
  if (k === 'esc') { if (dialogOpen()) closeDialog(); else if (openMenuKey) closeMenus(); else if (!launcher.hidden) launcher.hidden = true; else if (graph.winFocus() !== 'ed') graph.key('clear'); }
  if (k === 'resize') { if ($('#screen').classList.contains('split') && !S.kbVisible) graph.resize(); else toggleKb(); }
  if (k === 'swap' && !S.kbVisible) graph.swap();
}));

/* ======================= physical keyboard ======================= */
/** Shift+arrow / Shift+Pos1/Ende: mark from the cursor, inside the current line part */
function extendSel(d, toEnd) {
  if (S.field || graph.winFocus() !== 'ed') return;
  const r = S.range;
  let anchor, head;
  if (r && r.e === S.cur && samePath(r.path, S.path)) {
    if (S.anchor === r.a || S.anchor === r.b) { anchor = S.anchor; head = anchor === r.a ? r.b : r.a; }
    else { anchor = d > 0 ? r.a : r.b; head = d > 0 ? r.b : r.a; }
  } else { S.range = null; anchor = head = S.pos; }
  const len = curArr().length;
  head = toEnd ? (d > 0 ? len : 0) : Math.max(0, Math.min(len, head + d));
  S.sel = null; S.anchor = anchor; S.pos = head;
  S.range = anchor === head ? null : { e: S.cur, path: clone(S.path), a: Math.min(anchor, head), b: Math.max(anchor, head) };
  renderWork();
}
function lineEdge(end) {
  if (S.field || graph.winFocus() !== 'ed') return;
  S.range = null; S.sel = null;
  S.pos = end ? curArr().length : 0;
  renderWork();
}
/** remove what was just cut: the marked part, else the whole line (results can only be copied) */
function cutRemove() {
  if (S.sel != null) return;
  snap();
  if (removeRange()) return renderWork();
  cur().pieces = []; S.pos = 0; S.path = []; renderWork();
}
const editKeys = () => $('#sheet').hidden && !dialogOpen() && graph.winFocus() === 'ed';
/** what Strg+C / Strg+X takes: the marking, else the current line */
function clipPieces() {
  const p = selPieces() || clone(cur().pieces);
  return p.length ? p : null;
}
document.addEventListener('keydown', (e) => {
  if (!$('#sheet').hidden) { if (e.key === 'Escape') $('#sheet').hidden = true; return; }
  if (e.target.closest && e.target.closest('select,input,textarea')) return;
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
  if (mod) {
    const k = e.key.toLowerCase();
    // c, x, v go through the browser's copy/cut/paste events below
    if (!editKeys()) return;
    if (k === 'z' || k === 'y') { e.preventDefault(); wakeIfOff(); return undoRedo(); }
    if (k === 'a') { e.preventDefault(); wakeIfOff(); return menuAction('selectAll'); }
    if (e.key === 'Insert') { e.preventDefault(); return doAct('copy'); }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); gotoEntry(e.key === 'Home' ? 0 : S.entries.length - 1); S.range = S.sel = null; return renderWork(); }
    return;
  }
  // AltGr (Strg+Alt) types [ ] { } \ on German keyboards
  if (e.metaKey || (e.altKey && !(e.ctrlKey && e.key.length === 1))) return;
  if (e.shiftKey && editKeys()) {
    const sh = { ArrowLeft: () => extendSel(-1), ArrowRight: () => extendSel(1), Home: () => extendSel(-1, true), End: () => extendSel(1, true),
      Delete: () => { const p = clipPieces(); if (p) { doAct('copy'); cutRemove(); } },
      Insert: () => { const t = navigator.clipboard && navigator.clipboard.readText; (t ? navigator.clipboard.readText() : Promise.reject()).then(pasteText, () => doAct('paste')); } };
    if (sh[e.key]) { e.preventDefault(); wakeIfOff(); return sh[e.key](); }
  }
  if ((e.key === 'Home' || e.key === 'End') && editKeys()) { e.preventDefault(); wakeIfOff(); return lineEdge(e.key === 'End'); }
  const map = { Enter: 'exe', Backspace: 'bs', Delete: 'del', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  if (e.key === 'Escape') { e.preventDefault(); if (dialogOpen()) closeDialog(); else closeMenus(); return; }
  if (map[e.key]) { e.preventDefault(); wakeIfOff(); doAct(map[e.key]); return; }
  if (e.key.length === 1) {
    e.preventDefault();
    wakeIfOff();
    if (dialogOpen() && !S.field) return;
    insertText(e.key === '^' ? '^' : e.key);
  }
});
/** text from the system clipboard; if it is what LassePad copied last, paste that with its templates */
function pasteText(t) {
  if (!t) return;
  if (S.clipboard.length && t === toPlain(toText(S.clipboard))) return insert(clone(S.clipboard));
  insertText(t.replace(/\s+/g, ' '));
}
document.addEventListener('paste', (e) => {
  if (!$('#sheet').hidden) return;
  const t = e.clipboardData && e.clipboardData.getData('text');
  if (t) { e.preventDefault(); wakeIfOff(); pasteText(t); }
});
for (const type of ['copy', 'cut']) {
  document.addEventListener(type, (e) => {
    if (!editKeys() || !e.clipboardData) return;
    if (window.getSelection && String(window.getSelection())) return; // text marked on the page itself
    const p = clipPieces();
    if (!p) return;
    e.preventDefault();
    S.clipboard = p;
    e.clipboardData.setData('text/plain', toPlain(toText(p)));
    if (type === 'cut') cutRemove();
  });
}

/* ======================= app bar ======================= */
function sheet(html) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="sheet-card">${html}<button class="close">Schließen</button></div>`;
  sh.hidden = false;
  sh.querySelector('.close').addEventListener('click', () => (sh.hidden = true));
  sh.addEventListener('click', (e) => { if (e.target === sh) sh.hidden = true; }, { once: true });
}
$('#abInfo').addEventListener('click', () => sheet(`<h2>LassePad</h2>
  <p>Freier CAS-Rechner im Browser, zum Üben fürs Mathe-Abi. Eigenständiges Projekt, nicht mit CASIO verbunden. Im Abitur selbst sind nur die zugelassenen Rechner erlaubt.</p>
  <p>Rechenkern: <b>Giac/Xcas</b> von Bernard Parisse (GPLv3), als WebAssembly über das Basthon-Projekt.</p>`));
$('#abMenu').addEventListener('click', () => sheet(`<h2>Bedienung</h2>
  <ul>
    <li>Tippen auf Tasten wie am Rechner, am PC geht auch die Tastatur (Enter = EXE).</li>
    <li>Tastenkürzel am PC: <b>Strg+C</b> kopieren, <b>Strg+X</b> ausschneiden, <b>Strg+V</b> einfügen, <b>Strg+Z</b> / <b>Strg+Y</b> rückgängig / wiederholen, <b>Strg+A</b> Zeile markieren, <b>Shift+←/→</b> markieren, <b>Pos1</b> / <b>Ende</b> an Zeilenanfang / -ende (mit Shift markieren), <b>Strg+Pos1</b> / <b>Strg+Ende</b> erste / letzte Zeile, <b>Shift+Entf</b>, <b>Strg+Einfg</b>, <b>Shift+Einfg</b>. Am Mac Cmd statt Strg.</li>
    <li>Shift-Funktionen der Rechnertasten (wie beim ClassPad II): Shift dann <b>=</b> Kopieren, <b>x</b> Ausschneiden, <b>y</b> Einfügen, <b>z</b> Rückgängig, <b>^</b> √, <b>÷</b> Bruch, <b>(</b> <i>t</i>, <b>)</b> θ, <b>,</b> |, <b>(−)</b> ⇒, <b>0</b> π, <b>1</b>/<b>2</b>/<b>3</b> sin/cos/tan, <b>4</b> <i>e</i>^, <b>5</b> ln, <b>6</b> log<sub>b</sub>, <b>•</b> <i>i</i>, <b>EXP</b> ∞, <b>EXE</b> Ans.</li>
    <li>Statuszeile antippen: <b>Dezimal/Standard</b>, <b>Reell/Kplx</b>, <b>360°/Rad</b> umschalten.</li>
    <li>Vektoren: <code>[1,2,3]</code>, Matrizen: <code>[[1,2][3,4]]</code>.</li>
    <li>Beispiele: <code>solve(x^2=2,x)</code>, <code>diff(x^3,x)</code>, <code>∫(x^2,x,0,3)</code>, <code>dotP([1,2,3],[4,5,6])</code>, <code>binomialCDf(0,3,10,0.5)</code></li>
    <li><b>Grafik &amp; Tabelle</b> (Taste Menu): Funktion eintippen, EXE, dann auf das Grafik-Symbol links oben. Nullstellen, Schnittpunkte und mehr unter <b>Analyse</b>, weitere Lösungen mit den Pfeilen links/rechts. Oder in Main auf das Grafik-Symbol tippen und einen Term ins Grafikfenster ziehen.</li>
    <li>Ausgegraute Menüpunkte gibt es in dieser Version noch nicht.</li>
  </ul>
  <p><button id="resetAll" style="color:#c00;font-weight:600">Alles zurücksetzen</button></p>`));
/* Wish box: posts to a Google Form (no account needed). Fill in once the form exists. */
const WISH_FORM = {
  id: '1FAIpQLSe5L-3XLo2KiFgzB20NlM8SNqf0cBmx_afzrHdei99jnu3dyQ',
  wish: 'entry.1881174108',     // "Wunsch"
  example: 'entry.50632636',    // "Beispiel"
};
$('#abWish').addEventListener('click', () => {
  sheet(`<div class="wish"><h2>Funktion wünschen</h2>
  <p>Was fehlt dir in LassePad? Sinnvolle Wünsche fürs Mathe-Abi werden nach und nach eingebaut.</p>
  <label for="wishText">Dein Wunsch</label>
  <textarea id="wishText" rows="3" maxlength="1000" placeholder="z. B. Ableitung als Vorlage mit Bruchstrich"></textarea>
  <label for="wishEx">Beispiel <span>(optional)</span></label>
  <textarea id="wishEx" rows="2" maxlength="1000" placeholder="z. B. eine Aufgabe, bei der du es brauchst"></textarea>
  <p class="hint">Kein Konto nötig. Bitte keine Namen oder persönlichen Daten eintragen, die Wünsche sind öffentlich einsehbar.</p>
  <p class="msg" id="wishMsg" hidden></p>
  <button class="send" id="wishSend">Senden</button></div>`);
  const txt = $('#wishText'), ex = $('#wishEx'), btn = $('#wishSend'), msg = $('#wishMsg');
  const show = (t, err) => { msg.textContent = t; msg.className = 'msg' + (err ? ' err' : ''); msg.hidden = false; };
  txt.focus();
  btn.addEventListener('click', async () => {
    const w = txt.value.trim();
    if (w.length < 3) { show('Schreib bitte kurz, was du dir wünschst.', true); return; }
    if (!WISH_FORM.id) { show('Das Wunschfeld ist noch nicht eingerichtet.', true); return; }
    btn.disabled = true;
    const body = new URLSearchParams({ [WISH_FORM.wish]: w, [WISH_FORM.example]: ex.value.trim() });
    try {
      // Google Forms sends no CORS headers, so the response is opaque; a network error still throws.
      await fetch(`https://docs.google.com/forms/d/e/${WISH_FORM.id}/formResponse`, { method: 'POST', mode: 'no-cors', body });
      txt.value = ''; ex.value = '';
      show('Danke! Dein Wunsch ist angekommen.');
    } catch (err) {
      show('Senden hat nicht geklappt. Bist du online?', true);
    }
    btn.disabled = false;
  });
});
document.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'resetAll') { try { localStorage.removeItem('cpweb'); } catch (x) {} location.reload(); }
});

/* ======================= boot ======================= */
graph.init({
  S, run: async (c) => { await ready; return run(c); }, toText, isName: (n) => isName(n), isFunc: (n) => isFunc(n), esc, press, save, renderWork, menubar, closeMenus, showError, formDialog, wakeIfOff,
  openApp, rows: () => (S.app === 'graph' ? S.entries : (S.docs['g' + graph.G.sheet] || { entries: [] }).entries),
  hideKb: () => { if (S.kbVisible) { S.kbVisible = false; renderKb(); } },
  gotoRow: (n) => { gotoEntry(n); renderWork(); },
  gotoSheet: (n) => useDoc('graph', n),
  clearRows: (all) => {
    if (all) Object.keys(S.docs).forEach((k) => { if (k !== 'main') delete S.docs[k]; });
    S.entries = graphRows(); gotoEntry(0); renderWork();
  },
  copy: (t) => { S.clipboard = [...t.replace(/·/g, '×')]; try { navigator.clipboard.writeText(toPlain(t)).catch(() => {}); } catch (e) { /* not allowed */ } },
});
load();
buildKeys();
buildNav();
buildLauncher();
renderStatus();
renderKb();
graph.show();
fit();
requestAnimationFrame(fit);
startCas((st, msg) => {
  if (st === 'fatal') showError('Rechenkern konnte nicht geladen werden: ' + msg);
});
/** modes + stored variables and functions */
function restoreCas() {
  return run([`angle_radian:=${S.deg ? 0 : 1}`, `complex_mode:=${S.complex ? 1 : 0}`, ...Object.values(S.defs)]).then(() => graph.refresh());
}
(async () => {
  await ready;
  const old = S.old; // saved by an older version: take them from the history
  await restoreCas();
  if (!old) return;
  const hist = S.app === 'main' ? S.entries : S.docs.main.entries;
  for (let i = 0; i < hist.length; i++) {
    const t = toText(hist[i].pieces);
    if (/^\s*Define\b|⇒|:=/.test(t)) {
      try { const c = compile(t, S.decimal); const r = await run(c.cmds); const [n, cmd] = c.def(r[c.at ?? 0].replace(/^"|"$/g, '')); S.defs[n] = cmd; } catch (e) { /* ignore */ }
    }
  }
  graph.refresh();
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // reload once when a new version takes over, so updates show up without closing the app
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((reg) => reg.update()).catch(() => {});
}
