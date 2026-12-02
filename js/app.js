import { parse, stripParen, CP_FUNCS } from './parser.js';
import { toGiac, TranslateError } from './translate.js';
import { parseGiac, render as renderAst, solveResultAst, astToText } from './render.js';
import { startCas, run, ready } from './cas.js';
import { MENUS, KEYBOARDS, BOTTOM_ROW, ABC_ROWS, GREEK_ROWS, SYMBOL_ROWS, CATALOG } from './data.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ======================= state ======================= */
const S = {
  entries: [{ pieces: [], out: null }],
  cur: 0,
  pos: 0,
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
  stored: new Set(),
  busy: false,
  field: null, // focused dialog field {el, value}
  clipboard: '',
  catIndex: 0,
};

function save() {
  try {
    localStorage.setItem('cpweb', JSON.stringify({
      entries: S.entries.map((e) => ({ pieces: e.pieces, out: e.out, dec: e.dec, res: e.res })),
      cur: S.cur, decimal: S.decimal, deg: S.deg, complex: S.complex, kbVisible: S.kbVisible,
      userFuncs: [...S.userFuncs], stored: [...S.stored],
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
    S.userFuncs = new Set(d.userFuncs || []); S.stored = new Set(d.stored || []);
  } catch (e) { /* ignore */ }
}

/* ======================= scaling ======================= */
const device = $('#device'), wrap = $('#deviceWrap'), stage = $('#stage');
function fit() {
  const W = 473, H = 1085;
  const availW = window.innerWidth - 8;
  const availH = stage.clientHeight - 20;
  const s = Math.max(0.3, Math.min(availW / W, availH / H));
  device.style.transform = `scale(${s})`;
  wrap.style.width = W * s + 'px';
  wrap.style.height = H * s + 'px';
}
window.addEventListener('resize', fit);

/* ======================= hardware keys ======================= */
const KEY_X = [45.5, 111.75, 178, 244.25, 310.5, 376.75];
const ROW_Y = [807.5, 858.5, 910, 960, 1011];
const DIG_X = [111, 199.5, 288];
const HW = [
  [{ l: '=', ins: '=' }, { l: 'x', ins: 'x', cls: 'var' }, { l: 'y', ins: 'y', cls: 'var' }, { l: 'z', ins: 'z', cls: 'var' }, { l: '<svg viewBox="0 0 18 12" width="17" height="11"><path d="M1.5 10.5 9 2.5l7.5 8" stroke="#fff" stroke-width="2.6" fill="none"/></svg>', ins: '^' }, { l: '÷', ins: '÷' }],
  [{ l: '(', ins: '(' }, '7', '8', '9', { l: '×', ins: '×' }],
  [{ l: ')', ins: ')' }, '4', '5', '6', { l: '−', ins: '−' }],
  [{ l: ',', ins: ',' }, '1', '2', '3', { l: '+', ins: '+' }],
  [{ l: '(−)', ins: '−', cls: 'small' }, '0', { l: '•', ins: '.', white: true }, { l: 'EXP', ins: 'ᴇ', white: true, cls: 'small' }, { l: 'EXE', act: 'exe', cls: 'exe' }],
];
function buildKeys() {
  const host = $('#keys');
  HW.forEach((row, r) => {
    if (r === 0) {
      row.forEach((k, c) => addKey(host, k, KEY_X[c], ROW_Y[r], 52));
    } else {
      row.forEach((k, c) => {
        if (c === 0) addKey(host, k, KEY_X[0], ROW_Y[r], 52);
        else if (c === row.length - 1) addKey(host, k, KEY_X[5], ROW_Y[r], 52);
        else addKey(host, typeof k === 'string' ? { l: k, ins: k, white: true } : k, DIG_X[c - 1], ROW_Y[r], 75);
      });
    }
  });
}
function addKey(host, k, x, y, w) {
  const b = document.createElement('button');
  b.className = 'key ' + (k.white ? 'white ' : (k.cls === 'exe' ? '' : 'dark ')) + (k.cls || '');
  b.style.left = x + 'px'; b.style.top = y + 'px'; b.style.width = w + 'px';
  b.innerHTML = k.l;
  press(b, () => (k.act ? doAct(k.act) : insert([k.cls === 'var' ? VAR + k.ins : k.ins])));
  host.appendChild(b);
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
      cur().pieces = []; S.pos = 0; S.sys = null; S.sel = null; return renderWork();
    case 'keyboard': S.kbVisible = !S.kbVisible; renderKb(); save(); return;
    case 'shift': return setShift(!S.shift);
    case 'copy': S.clipboard = S.sel != null && S.entries[S.sel] && S.entries[S.sel].res ? S.entries[S.sel].res : toText(cur().pieces); try { navigator.clipboard && navigator.clipboard.writeText(toPlain(S.clipboard)); } catch (e) {} return;
    case 'paste': return insertText(S.clipboard);
    case 'sys': return sysKey();
    case 'mat12': return matKey('12');
    case 'mat21': return matKey('21');
    case 'mat22': return matKey('22');
    case 'varcaps': S.varCaps = !S.varCaps; renderKb(); return;
    case 'noop': return;
  }
}
function setShift(v) { S.shift = v; $('#kShift').classList.toggle('on', v); }
function wakeIfOff() { const o = $('#screenOff'); if (!o.hidden) { o.hidden = true; return true; } return false; }
const toPlain = (s) => s.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/ℯ/g, 'e').replace(/ᴇ/g, 'E');

/* ======================= editing ======================= */
const cur = () => S.entries[S.cur];
// one-step undo/redo like Rückgängig/Wdh.: the snapshot is swapped with the current state
function snap() { S.undoSnap = JSON.stringify({ entries: S.entries, cur: S.cur, pos: S.pos, sys: S.sys }); }
function undoRedo() {
  if (!S.undoSnap) return;
  const now = JSON.stringify({ entries: S.entries, cur: S.cur, pos: S.pos, sys: S.sys });
  const d = JSON.parse(S.undoSnap);
  S.entries = d.entries; S.cur = d.cur; S.pos = d.pos; S.sys = d.sys; S.sel = null;
  S.undoSnap = now;
  renderWork();
}
// Cursor: S.pos in the top-level pieces; S.sys = {k, s, p} when inside a system template
// (k = index of the template piece, s = slot: rows 0..n-1, n = variables, p = position in slot)
const isSys = (p) => p && typeof p === 'object' && (p.t === 'sys' || p.t === 'mat');
const VAR = '\u0001'; // marker for bold-italic variable letters (x/y/z keys, Var tab)
const isVarPiece = (p) => typeof p === 'string' && p[0] === VAR;
const plain = (p) => (isVarPiece(p) ? p.slice(1) : p);
const sysPiece = () => cur().pieces[S.sys.k];
const slotsOf = (sp) => (sp.t === 'mat' ? sp.cells.flat() : [...sp.rows, sp.vars]);
const curArr = () => (S.sys ? slotsOf(sysPiece())[S.sys.s] : cur().pieces);
const curPos = () => (S.sys ? S.sys.p : S.pos);
const setPos = (p) => { if (S.sys) S.sys.p = p; else S.pos = p; };
const leaveSys = (after) => { const k = S.sys.k; S.sys = null; S.pos = after ? k + 1 : k; };
const gotoEntry = (n, atEnd = true) => { S.cur = n; S.sys = null; S.pos = atEnd ? cur().pieces.length : 0; };

/** pieces -> ClassPad text (the system template becomes solve({..},{..})) */
export function toText(pieces) {
  return pieces.map((p) => {
    if (!isSys(p)) return plain(p);
    if (p.t === 'mat') return '[' + p.cells.map((r) => '[' + r.map(toText).join(',') + ']').join('') + ']';
    const rows = p.rows.map(toText).filter((r) => r.trim());
    const vars = toText(p.vars).trim();
    return 'solve({' + rows.join(',') + '}' + (vars ? ',{' + vars + '}' : '') + ')';
  }).join('');
}

function insert(pieces, after = []) {
  if (S.field) { fieldInsert(pieces.map(plain).join('') + after.map(plain).join('')); return; }
  closeMenus();
  snap(); S.sel = null;
  const arr = curArr(), pos = curPos();
  arr.splice(pos, 0, ...pieces, ...after);
  setPos(pos + pieces.length);
  renderWork();
}
function sysKey() {
  if (S.field) return;
  closeMenus(); snap();
  if (S.sys) {
    // another tap adds a row below the current one
    const sp = sysPiece();
    const at = Math.min(S.sys.s + 1, sp.rows.length);
    sp.rows.splice(at, 0, []);
    S.sys = { k: S.sys.k, s: at, p: 0 };
  } else {
    const e = cur();
    e.pieces.splice(S.pos, 0, { t: 'sys', rows: [[], []], vars: [] });
    S.sys = { k: S.pos, s: 0, p: 0 };
  }
  renderWork();
}
function matKey(kind) {
  if (S.field) return;
  closeMenus(); snap();
  if (S.sys) {
    const sp = sysPiece();
    if (sp.t !== 'mat') return; // no nested templates
    const cols = sp.cells[0].length;
    const r = Math.floor(S.sys.s / cols), c = S.sys.s % cols;
    let nr = r, nc = c;
    if (kind === '12' || kind === '22') { sp.cells.forEach((row) => row.splice(c + 1, 0, [])); nc = c + 1; }
    if (kind === '21' || kind === '22') { sp.cells.splice(r + 1, 0, sp.cells[0].map(() => [])); nr = r + 1; }
    S.sys = { k: S.sys.k, s: nr * sp.cells[0].length + nc, p: 0 };
  } else {
    const [R, C] = kind === '12' ? [1, 2] : kind === '21' ? [2, 1] : [2, 2];
    const cells = Array.from({ length: R }, () => Array.from({ length: C }, () => []));
    cur().pieces.splice(S.pos, 0, { t: 'mat', cells });
    S.sys = { k: S.pos, s: 0, p: 0 };
  }
  renderWork();
}
function insertText(t) {
  if (!t) return;
  const map = { '*': '×', '/': '÷', '-': '−' };
  insert([...t].map((ch) => map[ch] || ch));
}
function backspace() {
  if (S.field) return fieldBackspace();
  snap(); S.sel = null;
  if (S.sys) {
    const sp = sysPiece(), arr = curArr();
    if (S.sys.p > 0) { arr.splice(S.sys.p - 1, 1); S.sys.p--; }
    else if (slotsOf(sp).every((a) => a.length === 0)) { cur().pieces.splice(S.sys.k, 1); leaveSys(false); }
    else if (S.sys.s > 0) {
      const s = S.sys.s;
      if (sp.t === 'sys' && s < sp.rows.length && arr.length === 0 && sp.rows.length > 2) sp.rows.splice(s, 1);
      const prev = slotsOf(sp)[s - 1];
      S.sys = { k: S.sys.k, s: s - 1, p: prev.length };
    }
    return renderWork();
  }
  const e = cur();
  if (S.pos > 0) {
    const p = e.pieces[S.pos - 1];
    if (isSys(p)) { const sl = slotsOf(p); S.sys = { k: S.pos - 1, s: sl.length - 1, p: sl[sl.length - 1].length }; }
    else { e.pieces.splice(S.pos - 1, 1); S.pos--; }
    renderWork();
  }
}
function delForward() {
  snap();
  const arr = curArr(), pos = curPos();
  if (pos < arr.length && !isSys(arr[pos])) { arr.splice(pos, 1); renderWork(); }
}
function moveH(d) {
  if (S.field) return;
  if (S.sys) {
    const sl = slotsOf(sysPiece());
    const np = S.sys.p + d;
    if (np < 0) { if (S.sys.s > 0) { S.sys.s--; S.sys.p = sl[S.sys.s].length; } else leaveSys(false); }
    else if (np > sl[S.sys.s].length) { if (S.sys.s < sl.length - 1) { S.sys.s++; S.sys.p = 0; } else leaveSys(true); }
    else S.sys.p = np;
    return renderWork();
  }
  const e = cur();
  const np = S.pos + d;
  if (d > 0 && isSys(e.pieces[S.pos])) S.sys = { k: S.pos, s: 0, p: 0 };
  else if (d < 0 && isSys(e.pieces[S.pos - 1])) { const sl = slotsOf(e.pieces[S.pos - 1]); S.sys = { k: S.pos - 1, s: sl.length - 1, p: sl[sl.length - 1].length }; }
  else if (np < 0) { if (S.cur > 0) gotoEntry(S.cur - 1); }
  else if (np > e.pieces.length) { if (S.cur < S.entries.length - 1) gotoEntry(S.cur + 1, false); }
  else S.pos = np;
  renderWork();
}
function moveV(d) {
  if (S.field) return;
  if (S.sys && sysPiece().t === 'mat') {
    const sp = sysPiece(), cols = sp.cells[0].length, n = sp.cells.length * cols;
    const s = S.sys.s + d * cols;
    if (s >= 0 && s < n) { S.sys.s = s; S.sys.p = Math.min(S.sys.p, slotsOf(sp)[s].length); return renderWork(); }
  } else if (S.sys) {
    const sp = sysPiece();
    let s = S.sys.s === sp.rows.length ? sp.rows.length - 1 + (d > 0 ? 1 : 0) : S.sys.s + d;
    if (S.sys.s === sp.rows.length && d < 0) s = sp.rows.length - 1;
    if (s >= 0 && s < sp.rows.length) { S.sys.s = s; S.sys.p = Math.min(S.sys.p, sp.rows[s].length); return renderWork(); }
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
/** render a piece array; cursorAt = index or null; attrs = extra data attributes for pieces */
function renderArr(arr, cursorAt, attrs, active, slotMode) {
  let h = '';
  const letter = (q) => typeof q === 'string' && /^[A-Za-z]$/.test(q);
  arr.forEach((p, i) => {
    if (cursorAt === i) h += CURSOR;
    if (isSys(p)) { h += p.t === 'mat' ? renderMat(p, i, active) : renderSys(p, i, active); return; }
    const inWord = (p === 'x' || p === 'y' || p === 'z') && (letter(arr[i - 1]) || letter(arr[i + 1]));
    h += `<span class="pc" data-i="${i}"${attrs}>${inWord ? p : pieceHtml(p)}</span>`;
  });
  if (cursorAt !== null && cursorAt >= arr.length) h += CURSOR;
  if (slotMode && arr.length === 0) h += '<span class="ph"></span>';
  return h;
}
function renderSys(sp, k, active) {
  const slot = (arr, s) => {
    const here = active && S.sys && S.sys.k === k && S.sys.s === s;
    return `<span class="slot" data-k="${k}" data-s="${s}">${renderArr(arr, here ? S.sys.p : null, ` data-k="${k}" data-s="${s}"`, active, true)}</span>`;
  };
  const rows = sp.rows.map((r, s) => `<span class="sys-row">${slot(r, s)}</span>`).join('');
  return `<span class="sys"><span class="sys-br"></span><span class="sys-rows">${rows}</span><span class="sys-vars">${slot(sp.vars, sp.rows.length)}</span></span>`;
}

function renderMat(mp, k, active) {
  const cols = mp.cells[0].length;
  const rows = mp.cells.map((row, r) => '<tr>' + row.map((cell, c) => {
    const s = r * cols + c;
    const here = active && S.sys && S.sys.k === k && S.sys.s === s;
    return `<td><span class="slot" data-k="${k}" data-s="${s}">${renderArr(cell, here ? S.sys.p : null, ` data-k="${k}" data-s="${s}"`, active, true)}</span></td>`;
  }).join('') + '</tr>').join('');
  return `<span class="mmat tmat"><table>${rows}</table></span>`;
}

function renderWork() {
  let h = '';
  S.entries.forEach((e, idx) => {
    const active = idx === S.cur;
    let inp = renderArr(e.pieces, active && !S.sys ? S.pos : null, '', active, false);
    if (active && !S.sys && e.pieces.length === 0) inp += '<span class="ph"></span>';
    h += `<div class="entry${active ? ' active' : ''}" data-e="${idx}"><div class="inp">${inp || '&nbsp;'}</div>`;
    if (e.out) h += `<div class="out-row${S.sel === idx ? ' sel' : ''}" data-o="${idx}"><div class="out"><span class="out-inner">${e.out}</span></div><button class="out-more">▶</button></div>`;
    h += '</div>';
  });
  work.innerHTML = h;
  work.querySelectorAll('.out-row').forEach((r) => {
    const o = r.firstElementChild;
    if (o.scrollWidth > o.clientWidth + 1) r.classList.add('ovf');
  });
  const a = work.querySelector('.entry.active .cursor');
  if (a) a.scrollIntoView({ block: 'nearest' });
  updateScroll();
  save();
}

work.addEventListener('pointerdown', (ev) => {
  if (wakeIfOff()) return;
  const more = ev.target.closest('.out-more');
  if (more) { ev.preventDefault(); const o = more.previousElementSibling; o.scrollLeft += 80; if (o.scrollLeft + o.clientWidth >= o.scrollWidth - 1) o.scrollLeft = 0; return; }
  const outRow = ev.target.closest('.out-row');
  if (outRow) { startOutputDrag(ev, +outRow.dataset.o); return; }
  const ent = ev.target.closest('.entry');
  S.sel = null;
  if (!ent) { gotoEntry(S.entries.length - 1); renderWork(); return; }
  closeMenus();
  S.field = null;
  S.cur = +ent.dataset.e;
  S.sys = null;
  const pc = ev.target.closest('.pc');
  const slot = ev.target.closest('.slot');
  if (pc) {
    const r = pc.getBoundingClientRect();
    const i = +pc.dataset.i + (ev.clientX > r.left + r.width / 2 ? 1 : 0);
    if (pc.dataset.k !== undefined) S.sys = { k: +pc.dataset.k, s: +pc.dataset.s, p: i };
    else S.pos = i;
  } else if (slot) {
    const k = +slot.dataset.k, s = +slot.dataset.s;
    S.sys = { k, s, p: slotsOf(cur().pieces[k])[s].length };
  } else S.pos = cur().pieces.length;
  renderWork();
});

/** tap on a result selects it; dragging it drops its text into an input line */
function startOutputDrag(ev, idx) {
  ev.preventDefault();
  closeMenus();
  const e = S.entries[idx];
  const x0 = ev.clientX, y0 = ev.clientY;
  let ghost = null;
  const move = (m) => {
    if (!ghost && Math.hypot(m.clientX - x0, m.clientY - y0) > 8 && e.res) {
      ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = e.res;
      document.body.appendChild(ghost);
    }
    if (ghost) { ghost.style.left = m.clientX + 'px'; ghost.style.top = m.clientY + 'px'; }
  };
  const up = (u) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (!ghost) { S.sel = S.sel === idx ? null : idx; renderWork(); return; }
    ghost.remove();
    const target = document.elementFromPoint(u.clientX, u.clientY);
    if (!target || !work.contains(target)) return;
    const ent = target.closest('.entry');
    const n = ent && !target.closest('.out-row') ? +ent.dataset.e : S.cur;
    S.sel = null; S.field = null;
    if (n !== S.cur) gotoEntry(n);
    const pc = target.closest('.pc');
    if (pc && n === S.cur && pc.dataset.k === undefined && !S.sys) S.pos = +pc.dataset.i + 1;
    insertText(e.res);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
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
const render = (ast, o) => { lastAst = ast; return renderAst(ast, o); };
const isFunc = (n) => CP_FUNCS.has(n) || n === '∫' || n === 'Σ' || n === 'Π' || S.userFuncs.has(n);
const isName = (n) => S.userFuncs.has(n) || S.stored.has(n);

class CPError extends Error {}

function compile(text, decimal) {
  const ctx = { deg: S.deg, decimal, userFuncs: S.userFuncs, stored: S.stored };
  let m = text.match(/^\s*Define\s+([A-Za-zα-ω]\w*)\s*\(([^)]*)\)\s*=(.+)$/);
  if (m) {
    const name = m[1];
    const params = m[2].split(',').map((s) => s.trim()).filter(Boolean);
    if (!params.length) throw new CPError('Syntaxfehler');
    S.userFuncs.add(name);
    const body = parse(m[3], { isName, isFunc });
    const giac = `${name}(${params.join(',')}):=${toGiac(body, ctx)}`;
    return { cmds: [giac], post: () => '<span class="mt">done</span>' };
  }
  if (/^\s*Define\b/.test(text)) throw new CPError('Syntaxfehler');
  if (/^\s*Clear_a_z\s*$/.test(text)) {
    const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');
    letters.forEach((l) => { S.userFuncs.delete(l); S.stored.delete(l); });
    return { cmds: letters.map((l) => `purge(${l})`), post: () => '<span class="mt">done</span>' };
  }

  const ast = parse(text, { isName, isFunc });
  const top = stripParen(ast);
  const wrapEval = (g) => (decimal ? `string(cpans:=evalf(${g}))` : `string(cpans:=(${g}))`);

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
    let g = toGiac(call, ctx);
    if (first && first.t === 'list') g = 'cpsys(' + g + ')';
    return {
      cmds: [wrapEval(g)],
      post: (res) => {
        const r = parseGiac(res);
        if ((r.t === 'vec' || r.t === 'list') && r.items.length === 0) return '<span class="mt">No Solution</span>';
        return render(solveResultAst(r, vars));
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
  const listish = top.t === 'list' || (top.t === 'call' && ['seq', 'sortA', 'sortD', 'invNormCDf'].includes(top.f));
  const g = toGiac(ast, ctx);
  return { cmds: [wrapEval(g)], post: (res) => render(parseGiac(res), { listMode: listish }) };
}

function giacError(res) {
  if (res == null) return 'Fehler';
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
  const results = await run(comp.cmds);
  setBusy(false);
  let res = results[results.length - 1];
  const errMsg = giacError(res);
  if (!errMsg && /^".*"$/s.test(res)) res = res.slice(1, -1).replace(/""/g, '"');
  if (errMsg) { showError(errMsg); return false; }
  lastAst = null;
  try {
    e.out = comp.post(res);
    e.res = lastAst ? astToText(lastAst) : '';
  } catch (err) {
    e.out = `<span class="mt">${esc(res)}</span>`;
    e.res = '';
  }
  return true;
}

async function exe() {
  if (S.busy) return;
  closeMenus();
  const idx = S.cur;
  const e = cur();
  if (!e.pieces.length) return;
  snap();
  delete e.dec;
  const ok = await evaluateEntry(idx);
  if (!ok) { renderWork(); return; }
  if (idx === S.entries.length - 1) S.entries.push({ pieces: [], out: null });
  S.cur = idx + 1; S.sys = null; S.pos = cur().pieces.length;
  renderWork();
}

function setBusy(v) { S.busy = v; $('#sbBusy').classList.toggle('on', v); }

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
  f.value += t; f.el.textContent = toDisplay(f.value);
}
function fieldBackspace() {
  const f = S.field; if (!f) return;
  f.value = [...f.value].slice(0, -1).join(''); f.el.textContent = toDisplay(f.value);
}
const toDisplay = (s) => s.replace(/ℯ/g, 'e').replace(/Ans/g, 'ans');

function openDefine() {
  openDialog(`<div class="dlg">
    <div class="dlg-title"><span>Define</span><button data-cancel>✕</button></div>
    <div class="dlg-body">
      <div class="dlg-row"><label>Fkt.-name:</label><div class="dlg-field" data-f="name"></div></div>
      <div class="dlg-row"><label>Variable/n:</label><div class="dlg-field" data-f="vars">x</div></div>
      <div class="dlg-row"><label>Ausdruck:</label><div class="dlg-field" data-f="expr"></div></div>
      <div class="dlg-btns"><button class="dlg-btn" data-ok>OK</button><button class="dlg-btn" data-cancel>Abbrechen</button></div>
    </div></div>`, (a) => {
    if (a === 'exe') { ok(); return true; }
    if (a === 'up' || a === 'down') { const i = fields.findIndex((f) => f === S.field); focus(fields[(i + (a === 'down' ? 1 : fields.length - 1)) % fields.length]); return true; }
    if (a === 'clear') { if (S.field) { S.field.value = ''; S.field.el.textContent = ''; } return true; }
    return false;
  });
  const fields = [...dlgLayer.querySelectorAll('[data-f]')].map((el) => ({ el, value: el.textContent }));
  const focus = (f) => { fields.forEach((x) => x.el.classList.remove('focus')); S.field = f; f.el.classList.add('focus'); };
  fields.forEach((f) => press(f.el, () => focus(f)));
  focus(fields[0]);
  const ok = () => {
    const [n, v, x] = fields.map((f) => f.value.trim());
    closeDialog();
    if (!n || !x) return;
    const e = cur();
    S.sys = null;
    e.pieces = ['Define ', ...[...n], '(', ...[...(v || 'x')], ')', '=', ...[...x]];
    S.pos = e.pieces.length;
    exe();
  };
  dlgLayer.querySelectorAll('[data-ok]').forEach((b) => press(b, ok));
  dlgLayer.querySelectorAll('[data-cancel]').forEach((b) => press(b, closeDialog));
}

const CMD_DIALOGS = {
  'norm(': ['Vektor'], 'unitV(': ['Vektor'], 'dim(': ['Vektor'],
  'dotP(': ['Vektor', 'Anderer'], 'crossP(': ['Vektor', 'Anderer'], 'angle(': ['Vektor', 'Anderer'], 'augment(': ['Vektor', 'Anderer'],
};
function openCmdDialog(fn, labels) {
  const name = fn.slice(0, -1);
  openDialog(`<div class="dlg">
    <div class="dlg-title"><span>${esc(name)}</span><button data-cancel>✕</button></div>
    <div class="dlg-body">
      ${labels.map((l, i) => `<div class="dlg-row"><label>${esc(l)}:</label><div class="dlg-field wide" data-f="${i}"></div></div>`).join('')}
      <div class="dlg-btns"><button class="dlg-btn" data-ok>OK</button><button class="dlg-btn" data-cancel>Abbrechen</button></div>
    </div></div>`, (a) => {
    if (a === 'exe') { ok(); return true; }
    if (a === 'up' || a === 'down') { const i = fields.findIndex((f) => f === S.field); focus(fields[(i + (a === 'down' ? 1 : fields.length - 1)) % fields.length]); return true; }
    if (a === 'clear') { if (S.field) { S.field.value = ''; S.field.el.textContent = ''; } return true; }
    return false;
  });
  const fields = [...dlgLayer.querySelectorAll('[data-f]')].map((el) => ({ el, value: '' }));
  const focus = (f) => { fields.forEach((x) => x.el.classList.remove('focus')); S.field = f; f.el.classList.add('focus'); };
  fields.forEach((f) => press(f.el, () => focus(f)));
  focus(fields[0]);
  const ok = () => {
    const vals = fields.map((f) => f.value.trim());
    if (vals.some((v) => !v)) return;
    closeDialog();
    const e = cur();
    S.sys = null;
    const pieces = [fn];
    vals.forEach((v, i) => { if (i) pieces.push(','); pieces.push(...v); });
    pieces.push(')');
    if (e.pieces.length) { S.entries.splice(S.cur + 1, 0, { pieces: [], out: null }); S.cur++; }
    cur().pieces = pieces;
    S.pos = pieces.length;
    exe();
  };
  dlgLayer.querySelectorAll('[data-ok]').forEach((b) => press(b, ok));
  dlgLayer.querySelectorAll('[data-cancel]').forEach((b) => press(b, closeDialog));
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
  if (left + dd.offsetWidth > W) left = Math.max(0, W - dd.offsetWidth);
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
  if (it.action) return menuAction(it.action);
  if (it.ins !== undefined) {
    if (key === 'interactive' && CMD_DIALOGS[it.ins]) return openCmdDialog(it.ins, CMD_DIALOGS[it.ins]);
    if (key === 'interactive' && cur().pieces.length && it.ins.endsWith('(')) return interactiveApply(it.ins);
    const ins = it.ins;
    insert([ins]);
  }
}
function interactiveApply(fn) {
  // apply the command to the expression in the current line, as Interaktiv does
  const e = cur();
  const needsVar = ['solve(', 'diff(', '∫(', 'fMin(', 'fMax(', 'tanLine(', 'normal('].includes(fn);
  S.sys = null;
  e.pieces = [fn, ...e.pieces, ...(needsVar ? [',', 'x'] : []), ')'];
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
    case 'cut': snap(); S.clipboard = toText(cur().pieces); cur().pieces = []; S.pos = 0; S.sys = null; return renderWork();
    case 'deleteLine': {
      snap();
      const idx = S.sel != null ? S.sel : S.cur;
      S.sel = null; S.sys = null;
      if (idx === S.entries.length - 1) { S.entries[idx] = { pieces: [], out: null }; S.pos = 0; return renderWork(); }
      S.entries.splice(idx, 1);
      S.cur = Math.min(idx, S.entries.length - 1); S.pos = cur().pieces.length;
      return renderWork();
    }
    case 'clearVars': {
      const names = new Set([...S.userFuncs, ...S.stored, ...'abcdefghjklmnopqrstuvwxyz'.split(''), 'theta', 'cpans']);
      run([...names].map((n) => `purge(${n})`)).then(() => run(['cpans:=0']));
      S.userFuncs.clear(); S.stored.clear(); save();
      return;
    }
    case 'copy': return doAct('copy');
    case 'paste': return doAct('paste');
    case 'clearAll':
      snap(); S.sel = null;
      S.entries = [{ pieces: [], out: null }]; S.cur = 0; S.pos = 0; S.sys = null; return renderWork();
  }
}
document.querySelectorAll('.mb-item').forEach((b) => press(b, () => {
  if (openMenuKey === b.dataset.menu) return closeMenus();
  openMenu(b.dataset.menu, b);
}));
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
  if (k.act === 'varcaps' && S.varCaps) b.classList.add('on');
  press(b, () => (k.act ? doAct(k.act) : insert(k.ins, k.after || [])), k.act === 'bs');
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

/* ======================= icon bar ======================= */
const launcher = $('#launcher');
const APPS = [
  ['Main', '#d6332f', '√<i>α</i>', false], ['Statistik', '#2b9a4e', '▥', true], ['Grafik &amp;<br>Tabelle', '#4d48c9', '⌗', true],
  ['Bildplot', '#3aa35a', '⛰', true], ['Num.<br>Lösung', '#ef8a00', 'ax=b', true], ['System', '#2c7f9c', '⚙', true],
  ['eActivity', '#e26db0', '✎', true], ['Tabellen-<br>kalkulat.', '#7ab26a', '▦', true], ['3D-Grafik', '#7b6fd6', '⬚', true],
  ['Geometrie', '#d78ab0', '△', true], ['Interaktive<br>Diff-Rechn', '#8aa8c8', '∂', true],
];
function buildLauncher() {
  launcher.innerHTML = `<div class="ln-head">Menü <svg viewBox="0 0 20 20" width="13" height="13"><path fill="#333" d="M8.6 1h2.8l.4 2.3 1.4.6 1.9-1.4 2 2-1.4 1.9.6 1.4 2.3.4v2.8l-2.3.4-.6 1.4 1.4 1.9-2 2-1.9-1.4-1.4.6-.4 2.3H8.6l-.4-2.3-1.4-.6-1.9 1.4-2-2 1.4-1.9-.6-1.4L1 11.4V8.6l2.3-.4.6-1.4-1.4-1.9 2-2 1.9 1.4 1.4-.6zM10 6.6a3.4 3.4 0 100 6.8 3.4 3.4 0 000-6.8z"/></svg></div>
    <div class="ln-grid">${APPS.map(([n, col, ic, dis], i) => `<button class="ln-app${i === 0 ? ' wide' : ''}${dis ? ' dis' : ''}" data-app="${i}"><span class="ic" style="background:${col}">${ic}</span>${n}</button>`).join('')}</div>
    <div class="ln-foot"><i></i><i></i></div>`;
  press(launcher.querySelector('[data-app="0"]'), () => { launcher.hidden = true; });
}
document.querySelectorAll('[data-ib]').forEach((b) => press(b, () => {
  const k = b.dataset.ib;
  if (k === 'menu') { closeMenus(); launcher.hidden = !launcher.hidden; }
  if (k === 'main') { closeMenus(); launcher.hidden = true; }
  if (k === 'settings') { launcher.hidden = true; openMenu('settings', $('.mb-gear')); }
  if (k === 'esc') { if (dialogOpen()) closeDialog(); else if (openMenuKey) closeMenus(); else launcher.hidden = true; }
  if (k === 'resize') { S.kbVisible = !S.kbVisible; renderKb(); save(); }
}));

/* ======================= physical keyboard ======================= */
document.addEventListener('keydown', (e) => {
  if (!$('#sheet').hidden) { if (e.key === 'Escape') $('#sheet').hidden = true; return; }
  if (e.target.closest && e.target.closest('select,input')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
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
document.addEventListener('paste', (e) => {
  const t = e.clipboardData && e.clipboardData.getData('text');
  if (t) { e.preventDefault(); insertText(t.replace(/\s+/g, ' ')); }
});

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
    <li>Statuszeile antippen: <b>Dezimal/Standard</b>, <b>Reell/Kplx</b>, <b>360°/Rad</b> umschalten.</li>
    <li>Vektoren: <code>[1,2,3]</code>, Matrizen: <code>[[1,2][3,4]]</code>.</li>
    <li>Beispiele: <code>solve(x^2=2,x)</code>, <code>diff(x^3,x)</code>, <code>∫(x^2,x,0,3)</code>, <code>dotP([1,2,3],[4,5,6])</code>, <code>binomialCDf(0,3,10,0.5)</code></li>
    <li>Ausgegraute Menüpunkte gibt es in dieser Version noch nicht.</li>
  </ul>
  <p><button id="resetAll" style="color:#c00;font-weight:600">Alles zurücksetzen</button></p>`));
document.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'resetAll') { try { localStorage.removeItem('cpweb'); } catch (x) {} location.reload(); }
});

/* ======================= boot ======================= */
load();
buildKeys();
buildNav();
buildLauncher();
renderStatus();
renderKb();
renderWork();
fit();
requestAnimationFrame(fit);
startCas((st, msg) => {
  if (st === 'fatal') showError('Rechenkern konnte nicht geladen werden: ' + msg);
});
// restore CAS state: modes + definitions/assignments from history
(async () => {
  await ready;
  const cmds = [`angle_radian:=${S.deg ? 0 : 1}`, `complex_mode:=${S.complex ? 1 : 0}`];
  await run(cmds);
  for (let i = 0; i < S.entries.length; i++) {
    const t = toText(S.entries[i].pieces);
    if (/^\s*Define\b|⇒|:=/.test(t)) {
      try { const c = compile(t, S.decimal); await run(c.cmds); } catch (e) { /* ignore */ }
    }
  }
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
