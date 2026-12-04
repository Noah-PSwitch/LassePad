// "Grafik & Tabelle": function editor, graph window and value table.
// The editor rows are ordinary input lines of app.js, so typing, 2D templates and marking work the same.
import { parse } from './parser.js';
import { toGiac } from './translate.js';
import { parseGiac, astToPieces } from './render.js';
import { numFn, signChanges, zeros, extrema, integral, fmt } from './numeric.js';

const $ = (s) => document.querySelector(s);
export const ROWS = 20;
export const ROW_COLORS = ['#2f3fc4', '#e8141c', '#12a51a', '#e32bd0', '#000000'];
const HALF = 205; // height of the graph when two windows are open
const initial = () => ({ x0: -7.7, x1: 7.7, xs: 1, y0: -4.6, y1: 4.6, ys: 1, h: HALF });

// what is saved with the rest of the app state
export const G = { sheet: 0, wins: ['ed', 'gr'], focus: 'ed', full: false, view: initial(), tab: { a: 1, b: 5, s: 1 }, xs: [], page: 0,
  main: { wins: ['ed'], focus: 'ed', full: false, page: 0 }, // windows opened inside Main ('ed' is the work area there)
  drops: [] }; // expressions dragged from Main into the graph window
const L = () => (inMain() ? G.main : G);
const inMain = () => app.S.app === 'main';
export const winFocus = () => L().focus;
let app;          // helpers from app.js
let fns = [];     // drawn functions {i, color, text, f, df, d2}
let A = null;     // running analysis (trace, zeros, integral, ...)
let message = ''; // line below the graph
let cell = null;  // table cell being edited {r, text}
let saving = 0;
let box = null;   // zoom box {on, a, b}

const cv = $('#gCanvas'), c2 = cv.getContext('2d');
const W = () => cv.clientWidth, H = () => cv.clientHeight;
const X = (x) => ((x - G.view.x0) / (G.view.x1 - G.view.x0)) * W();
const Y = (y) => ((G.view.y1 - y) / (G.view.y1 - G.view.y0)) * H();
const dot = () => (G.view.x1 - G.view.x0) / 308;

/* ======================= functions ======================= */
/** hand all rows of the sheet to the CAS (so y2 can use y1(x), f(x) from Main works, ...) and build the plot functions */
export async function update() {
  const { S, toText } = app;
  const rows = app.rows();
  const texts = rows.map((e) => toText(e.pieces).trim());
  texts.forEach((t, i) => (t ? S.userFuncs.add('y' + (i + 1)) : S.userFuncs.delete('y' + (i + 1))));
  const cmds = texts.map((t, i) => `purge(y${i + 1})`);
  const at = {}, state = {};
  let bad = null;
  const visit = (i) => {
    if (state[i] === 2 || !texts[i]) return state[i] !== 3;
    if (state[i] === 1) return false; // defined through itself
    state[i] = 1;
    let ok = [...texts[i].matchAll(/y(\d+)\(/g)].every((m) => !texts[m[1] - 1] || visit(m[1] - 1));
    if (ok) {
      try {
        const g = toGiac(parse(texts[i], app), { deg: S.deg, decimal: false, userFuncs: S.userFuncs, stored: S.stored }).replace(/\bx\b/g, 'gxx');
        const y = `y${i + 1}(gxx)`;
        at[i] = cmds.length + 1;
        cmds.push(`y${i + 1}:=unapply(${g},gxx)`, `string(${y})`, `string(diff(${y},gxx))`, `string(diff(${y},gxx,2))`);
      } catch (e) { ok = false; }
    }
    state[i] = ok ? 2 : 3;
    return ok;
  };
  texts.forEach((t, i) => { if (t && !visit(i) && rows[i].on) bad = 'Syntaxfehler'; });
  const own = cmds.length;
  if (inMain()) G.drops.forEach((t) => cmds.push(...dropCmds(t)));
  const res = await app.run(cmds);
  const fn = (s) => numFn(parseGiac(s.replace(/^"|"$/g, '')), S.deg);
  fns = [];
  const diffOf = (g, h) => (x) => (g(x + h) - g(x - h)) / (2 * h);
  if (inMain()) { readDrops(res.slice(own)); return null; }
  rows.forEach((e, i) => {
    if (!e.on || !texts[i] || !at[i]) return;
    try {
      const f = fn(res[at[i]]);
      let df, d2;
      try { df = fn(res[at[i] + 1]); } catch (x) { df = diffOf(f, 1e-5); }
      try { d2 = fn(res[at[i] + 2]); } catch (x) { d2 = diffOf(df, 1e-4); }
      fns.push({ i, color: ROW_COLORS[i % 5], text: `y${i + 1}=${pretty(texts[i])}`, f, df, d2 });
    } catch (x) { bad = bad || `y${i + 1}: Variable nicht definiert`; }
  });
  return bad;
}
const pretty = (t) => t.replace(/\^\((\w+)\)/g, '^$1').replace(/\(\(([^()]+)\)\/\((\w+)\)\)/g, (m, a, b) => (/[+−]/.test(a.slice(1)) ? `(${a})/${b}` : `${a}/${b}`)).replace(/×/g, '·').replace(/ℯ/g, 'e');

/* ---- expressions dragged from Main ---- */
/** f(x) is drawn as it is, an equation in x and y is solved for y first */
function dropCmds(t) {
  const { S } = app;
  const ast = parse(t.replace(/^\s*Define\s+\w+\([^)]*\)\s*=/, ''), app);
  const g = toGiac(ast, { deg: S.deg, decimal: false, userFuncs: S.userFuncs, stored: S.stored }).replace(/\bx\b/g, 'gxx').replace(/\by\b/g, 'gyy');
  return [ast.t === 'bin' && ast.op === '=' ? `cpd:=expand(solve(${g},gyy))` : `cpd:=[${g}]`, 'string(cpd)', 'string(diff(cpd,gxx))', 'string(diff(cpd,gxx,2))'];
}
function readDrops(res) {
  const items = (s) => parseGiac(s.replace(/^"|"$/g, '')).items;
  G.drops.forEach((t, k) => {
    try {
      const [f, df, d2] = res.slice(k * 4 + 1, k * 4 + 4).map(items);
      if (!f.length) throw new Error('nothing to draw');
      const color = ROW_COLORS[k % 5];
      fns.push(...f.map((ast, j) => {
        const [a, b, c] = [ast, df[j], d2[j]].map((n) => numFn(n, app.S.deg));
        const typed = !/=/.test(t);
        return { i: k, color, text: 'y=' + pretty(typed ? t : app.toText(astToPieces(ast)).replace(/gxx/g, 'x')), f: a, df: b, d2: c };
      }));
    } catch (e) { /* not a function of x: nothing to draw */ }
  });
}
/** something was dropped on the graph window: draw it */
export async function drop(pieces, row) {
  if (!inMain()) { // a line of the function editor
    const e = app.S.entries[row];
    if (e && e.pieces.length) e.on = e.def = true;
    return command('draw');
  }
  const t = app.toText(pieces).trim();
  const bad = () => { focus('gr'); app.showError('Keine Funktion von x'); };
  if (!t) return;
  try { dropCmds(t); } catch (e) { return bad(); }
  if (G.drops.includes(t)) return focus('gr');
  const n = fns.length;
  G.drops.push(t);
  A = null; message = '';
  await update();
  if (fns.length === n) { G.drops.pop(); return bad(); }
  focus('gr');
}

/** recalculate after a change that does not come from the editor (angle mode, other sheet) */
export async function refresh() {
  A = null; message = '';
  await update(); show();
}

/* ======================= windows ======================= */
const TITLES = {
  main: [['edit', 'Edit'], ['action', 'Aktion'], ['interactive', 'Interaktiv']],
  ed: [['gFile', 'Datei'], ['gEdit', 'Edit'], ['gType', 'Typ'], ['gMoreEd', '◆']],
  gr: [['gEditGr', 'Edit'], ['gZoom', 'Zoom'], ['gAna', 'Analyse'], ['gMoreGr', '◆']],
  tb: [['gEditTb', 'Edit'], ['gFact', 'T-Fakt'], ['gGraph', 'Grafik'], ['gMoreTb', '◆']],
};
const svg = (d, w = 30) => `<svg viewBox="0 0 30 22" width="${w}" height="22" fill="none" stroke="#000" stroke-width="1.2">${d}</svg>`;
const ICON = {
  draw: svg('<path d="M1 12h28M15 1v20" stroke-width="1"/><path d="M6 2c2 14 5 16 9 16s7-2 9-16" stroke-width="1.5"/>'),
  ed: '<span class="tb-y">Y1:···<br>Y2:···</span>',
  dyn: svg('<path d="M8 2c2 13 4 15 7 15s5-2 7-15M4 2c3 14 6 18 11 18s8-4 11-18M12 2c1 9 2 11 3 11s2-2 3-11" stroke-dasharray="1.5 1.5"/>'),
  table: svg('<path d="M5 3H3v16h2M25 3h2v16h-2M15 3v16"/><path d="M6 6h7M6 9h7M6 12h7M6 15h7M17 6h7M17 9h7M17 12h7M17 15h7" stroke-dasharray="3 1"/>'),
  type: '<span class="tb-t">y=</span>',
  win: svg('<path d="M4 2h22v18H4z"/><path d="M15 4v14M7 11h16"/><path d="M15 3l-3 4h6zM15 19l-3-4h6zM6 11l4-3v6zM24 11l-4-3v6z" fill="#000" stroke="none"/>'),
  input: svg('<path d="M4 2h22v18H4z"/><text x="15" y="10" font-size="8" font-weight="700" fill="#000" stroke="none">X··</text><text x="15" y="19" font-size="8" font-weight="700" fill="#000" stroke="none">Y··</text><path d="M10 4v5M6 15h8"/><path d="M10 3l-2.5 3h5zM5 15l3-2.5v5z" fill="#000" stroke="none"/>'),
  box: svg('<path d="M4 3h17v10M4 3v14h9" stroke-dasharray="2 1.5"/><circle cx="20" cy="14" r="4"/><path d="M23 17l4 4M18 14h4M20 12v4"/>'),
  auto: svg('<path d="M3 2h24v18H3zM3 11h24"/><path d="M4 15c3-11 7-11 11-4s8 7 11-4"/><path d="M9 3l-2.5 4h5zM21 19l-2.5-4h5z" fill="#000" stroke="none"/>'),
  trace: svg('<path d="M3 20C8 1 13 1 17 12s4 8 5 8M1 20h26"/><text x="17" y="8" font-size="8" font-weight="700" fill="#000" stroke="none">XY</text><path d="M20 9l-5 4"/>'),
  root: svg('<path d="M3 13h25M6 2v18M3 5c6 1 10 10 18 13"/><text x="11" y="8" font-size="8" font-weight="700" fill="#000" stroke="none">Y=0</text>'),
  max: svg('<path d="M3 20h24M6 20c5-12 13-12 18 0M15 9v5M12 11h6"/><text x="6" y="7" font-size="8" font-weight="700" fill="#000" stroke="none">MAX</text>'),
  min: svg('<path d="M3 10h24M6 10c5 12 13 12 18 0M15 16v5M12 19h6"/><text x="7" y="8" font-size="8" font-weight="700" fill="#000" stroke="none">MIN</text>'),
};
const TOOLS = {
  ed: [['draw', 'Grafik zeichnen'], ['dyn'], ['table', 'Wertetabelle'], ['type'], ['win', 'Fenster-Einst.'], ['input', 'Tabelleneingabe']],
  gr: [['ed', 'Funktionseditor'], ['dyn'], ['table', 'Wertetabelle'], ['win', 'Fenster-Einst.'], ['box', 'Zoom Box'], ['auto', 'Zoom Auto'], ['trace', 'Verfolgen'],
    ['root', 'Nullstelle'], ['max', 'Maximum'], ['min', 'Minimum'], ['input', 'Tabelleneingabe']],
  tb: [['draw', 'Grafik zeichnen'], ['ed', 'Funktionseditor'], ['win', 'Fenster-Einst.'], ['input', 'Tabelleneingabe']],
};
const PANES = { ed: '#paneEd', gr: '#paneGr', tb: '#paneTb' };

function toolbar() {
  const bar = $('#gTools'), all = TOOLS[L().focus], per = 7;
  const pages = Math.ceil(all.length / per);
  if (L().page >= pages) L().page = 0;
  // the last page is filled up with icons from the one before, so it is never nearly empty
  const from = Math.max(0, Math.min(L().page * per, all.length - per));
  bar.innerHTML = '';
  all.slice(from, from + per).forEach(([k, title]) => {
    const b = document.createElement('button');
    b.className = 'tb'; b.innerHTML = ICON[k];
    if (title) { b.title = title; app.press(b, () => { app.closeMenus(); command(k); }); } else b.disabled = true;
    bar.appendChild(b);
  });
  const n = document.createElement('button');
  n.className = 'tb tb-next'; n.textContent = '▶'; n.disabled = pages < 2;
  app.press(n, () => { if (pages > 1) { L().page = (L().page + 1) % pages; toolbar(); } });
  bar.appendChild(n);
}

/** lay out the open windows and draw them */
export function show() {
  const kb = app.S.kbVisible;
  if (kb && L().focus === 'gr') L().focus = 'ed'; // the keyboard belongs to the text window
  Object.entries(PANES).forEach(([w, sel]) => {
    const el = $(sel);
    el.hidden = !(L().full || kb ? w === L().focus : L().wins.includes(w));
    el.style.order = L().wins.indexOf(w);
  });
  chrome();
  $('#gTabs').innerHTML = [0, 1, 2, 3, 4].map((i) => `<button data-s="${i}" class="${i === G.sheet ? 'on' : ''}">Blatt${i + 1}</button>`).join('');
  app.renderWork();
  draw(); table();
}
/** menus, toolbar and frame of the active window */
function chrome() {
  const w = L().focus, main = inMain(), cls = $('#screen').classList;
  cls.toggle('graph', !main);
  cls.toggle('split', !main || L().wins.length > 1);
  cls.toggle('gtools', !main || w !== 'ed');
  Object.entries(PANES).forEach(([k, sel]) => $(sel).classList.toggle('focus', k === w));
  $('.mb-close').classList.toggle('can', main ? w !== 'ed' : L().wins.length > 1);
  app.menubar(TITLES[main && w === 'ed' ? 'main' : w]);
  toolbar();
}
/** the work area of Main was touched */
export function focusWork() { if (L().focus !== 'ed') { L().focus = 'ed'; cell = null; chrome(); } }
/** bring a window to the front; it replaces the one that is not in use */
function open(w) {
  if (!L().wins.includes(w)) {
    if (L().wins.length < 2) L().wins.push(w);
    else L().wins[L().wins.findIndex((o) => (inMain() ? o !== 'ed' : o !== L().focus))] = w; // Main keeps its work area
  }
  focus(w);
}
export function focus(w) { if (L().focus !== w) { L().focus = w; L().page = 0; cell = null; } show(); }
export function closeWindow() {
  if (L().wins.length < 2 || (inMain() && L().focus === 'ed')) return;
  L().wins = L().wins.filter((w) => w !== L().focus);
  L().full = false;
  focus(L().wins[0]);
}
export function resize() { L().full = !L().full; show(); }
export function swap() { if (L().full) focus(L().wins.find((w) => w !== L().focus) || L().focus); else { L().wins.reverse(); show(); } }

/* ======================= commands ======================= */
export async function command(k) {
  if ((k === 'draw' || k === 'table') && L().focus === 'ed' && !inMain()) { // EXE forgotten: store the row being typed
    const e = app.S.entries[app.S.cur];
    if (e.pieces.length && !e.def) e.on = e.def = true;
  }
  switch (k) {
    case 'ed': return inMain() ? app.openApp('graph') : open('ed');
    case 'draw': case 'redraw': {
      const err = await update();
      A = null; message = ''; app.hideKb();
      open('gr');
      if (err) app.showError(err);
      return;
    }
    case 'table': {
      const err = await update();
      fillTable(); app.hideKb(); open('tb');
      if (err) app.showError(err);
      return;
    }
    case 'win': return windowDialog();
    case 'input': return tableDialog();
    case 'box': A = null; box = { on: true }; return draw();
    case 'zin': return zoom(0.5);
    case 'zout': return zoom(2);
    case 'auto': return zoomAuto();
    case 'square': { // same scale on both axes
      const v = G.view, u = (v.x1 - v.x0) / W(), m = (v.y0 + v.y1) / 2;
      v.y0 = m - (u * H()) / 2; v.y1 = m + (u * H()) / 2; v.h = H(); return draw();
    }
    case 'init': G.view = initial(); return draw();
    case 'prev': if (G.last) { const v = G.view; G.view = G.last; G.last = v; draw(); } return;
    case 'clearSheet': case 'clearSheets':
      return app.formDialog('Alles löschen', [], () => { app.clearRows(k === 'clearSheets'); refresh(); }, { text: 'Sind Sie sicher?' });
    case 'clearGraph': fns = []; if (inMain()) G.drops = []; A = null; message = ''; return draw();
    case 'clearTable': G.xs = []; cell = null; return table();
    case 'retable': fillTable(); return table();
    case 'rowDel': if (cell) { G.xs.splice(cell.r, 1); cell = null; table(); } return;
    case 'rowIns': case 'rowAdd': if (cell) { const r = cell.r + (k === 'rowAdd' ? 1 : 0); G.xs.splice(r, 0, G.xs[cell.r]); cell = { r }; table(); } return;
  }
  analyse(k);
}

const val = (t) => { const v = numFn(parse(t, app), app.S.deg)(0); if (!isFinite(v)) throw new Error('not a number'); return v; };
/** read all fields as numbers; on a wrong entry the dialog stays open */
function numbers(vals, use) { let v; try { v = vals.map(val); } catch (e) { return false; } return use(...v); }

function windowDialog() {
  const s = (v) => fmt(v, 10);
  const vals = (v) => [v.x0, v.x1, v.xs, (v.x1 - v.x0) / 308, v.y0, v.y1, v.ys, (v.y1 - v.y0) / 184].map(s);
  const old = vals(G.view);
  const f = app.formDialog('Fenster-Einst.', ['xmin', ' max', ' Skala', ' Punkt', 'ymin', ' max', ' Skala', ' Punkt'].map((l, i) => ({ l, v: old[i] })), (t) => numbers(t, (x0, x1, xs, xd, y0, y1, ys, yd) => {
    if (t[3] !== old[3]) x1 = x0 + 308 * xd; // like on the device the maximum follows the dot size
    if (t[7] !== old[7]) y1 = y0 + 184 * yd;
    if (x1 <= x0 || y1 <= y0 || xs < 0 || ys < 0) return false;
    G.last = G.view; G.view = { x0, x1, xs, y0, y1, ys, h: H() || HALF };
    A = null; open('gr');
  }), { more: ['Vorgabe', () => f.fill(vals(initial()))], top: 20 });
}
function tableDialog() {
  const t = G.tab;
  app.formDialog('Tabelleneingabe', [['Start', t.a], ['Ende', t.b], ['Schritt', t.s]].map(([l, v]) => ({ l, v: fmt(v, 10) })), (v) => numbers(v, (a, b, s) => {
    if (!s || (b - a) / s < 0 || (b - a) / s > 999) return false;
    G.tab = { a, b, s };
    command('table');
  }));
}

/* ---- zoom ---- */
function zoom(k, cx, cy) {
  const v = G.view;
  cx ??= (v.x0 + v.x1) / 2; cy ??= (v.y0 + v.y1) / 2;
  const w = (v.x1 - v.x0) * k;
  if (w < 1e-6 || w > 1e7) return;
  G.last = { ...v };
  v.x0 = cx + (v.x0 - cx) * k; v.x1 = cx + (v.x1 - cx) * k; v.y0 = cy + (v.y0 - cy) * k; v.y1 = cy + (v.y1 - cy) * k;
  draw();
}
function zoomAuto() {
  let lo = Infinity, hi = -Infinity;
  const v = G.view;
  fns.forEach(({ f }) => { for (let i = 0; i <= 308; i++) { const y = f(v.x0 + i * dot()); if (isFinite(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); } } });
  if (!(hi >= lo)) return;
  if (hi === lo) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.06;
  G.last = { ...v };
  Object.assign(v, { y0: lo - pad, y1: hi + pad, ys: nice((hi - lo) / 10), h: H() });
  A = null; draw();
}

/* ======================= analysis ======================= */
const NAMES = {
  root: 'Nullstelle', min: 'Minimum', max: 'Maximum', fMin: 'fMin', fMax: 'fMax', yint: 'y-Achsen-Schnittpkt.', inter: 'Schnittpunkt', infl: 'Wendepunkt',
  xcal: 'x berechnen', ycal: 'y berechnen', trace: '', tangent: 'Tangente', normal: 'Normale',
};
function analyse(k) {
  if (!['gr'].includes(L().focus)) open('gr');
  app.hideKb(); box = null; message = ''; A = null;
  const two = k === 'inter' || k === 'intInter';
  if (fns.length < (two ? 2 : 1)) { draw(); return app.showError(two ? 'Zwei Grafiken nötig' : 'Keine Grafik gezeichnet'); }
  if (k === 'trace' || k === 'tangent' || k === 'normal') {
    const v = G.view;
    A = { kind: 'trace', k, i: 0, x: v.x0 < 0 && v.x1 > 0 ? 0 : (v.x0 + v.x1) / 2 };
    return draw();
  }
  if (fns.length === (two ? 2 : 1)) return solve(k, fns);
  // several graphs: choose with up/down and EXE
  A = { kind: 'pick', k, i: 0, n: two ? 2 : 1, got: [] };
  draw();
}
function solve(k, F) {
  const v = G.view, [p, q] = F;
  const f = q ? (x) => p.f(x) - q.f(x) : p.f, df = q ? (x) => p.df(x) - q.df(x) : p.df;
  const points = (xs, label = NAMES[k]) => {
    if (!xs.length) { A = null; draw(); return app.showError('Nicht gefunden'); }
    A = { kind: 'pts', F, label, pts: xs.map((x) => [x, p.f(x)]), j: 0 };
    follow(...A.pts[0]);
  };
  const best = (s) => {
    const c = [v.x0, v.x1, ...extrema(p.f, p.df, v.x0, v.x1, s)].filter((x) => isFinite(p.f(x)));
    return c.sort((a, b) => s * (p.f(a) - p.f(b))).slice(0, 1);
  };
  switch (k) {
    case 'root': case 'inter': return points(zeros(f, df, v.x0, v.x1).map(clean));
    case 'min': return points(extrema(p.f, p.df, v.x0, v.x1, 1).map(clean));
    case 'max': return points(extrema(p.f, p.df, v.x0, v.x1, -1).map(clean));
    case 'fMin': return points(best(1));
    case 'fMax': return points(best(-1));
    case 'infl': { const h = (v.x1 - v.x0) * 1e-6; return points(signChanges(p.d2, v.x0, v.x1).filter((x) => isFinite(p.f(x)) && p.d2(x - h) * p.d2(x + h) < 0).map(clean)); }
    case 'yint': return points(isFinite(p.f(0)) ? [0] : []);
    case 'ycal': return app.formDialog('Wert eingeben', [{ l: 'x-Wert', v: '' }], (t) => numbers(t, (x) => points(isFinite(p.f(x)) ? [x] : [])));
    case 'xcal': return app.formDialog('Wert eingeben', [{ l: 'y-Wert', v: '' }], (t) => numbers(t, (y) => points(zeros((x) => p.f(x) - y, p.df, v.x0, v.x1).map(clean))));
    case 'int': A = { kind: 'int', F, f, x: v.x0 < 0 && v.x1 > 0 ? 0 : (v.x0 + v.x1) / 2 }; return draw();
    case 'intRoot': case 'intInter': {
      const pts = zeros(f, df, v.x0, v.x1).map(clean);
      if (pts.length < 2) { A = null; draw(); return app.showError('Nicht gefunden'); }
      A = { kind: 'int', F, f, df, pts, j: 0, x: pts[0] };
      return draw();
    }
  }
}
const clean = (x) => +x.toPrecision(13);
/** integral from A.lo to A.hi: signed value and area */
function finish(lo, hi) {
  if (lo > hi) [lo, hi] = [hi, lo];
  const at = [lo, ...signChanges(A.f, lo, hi).filter((x) => x > lo && x < hi), hi];
  const parts = at.slice(1).map((b, i) => integral(A.f, at[i], b));
  Object.assign(A, { lo, hi, done: true, val: parts.reduce((s, p) => s + p, 0), area: parts.reduce((s, p) => s + Math.abs(p), 0) });
  draw();
}
/** keep a point in view */
function follow(x, y) {
  const v = G.view, w = v.x1 - v.x0, h = v.y1 - v.y0;
  if (x < v.x0 || x > v.x1) { v.x0 = x - w / 2; v.x1 = x + w / 2; }
  if (isFinite(y) && (y < v.y0 || y > v.y1)) { v.y0 = y - h / 2; v.y1 = y + h / 2; }
  draw();
}

/** device keys while the graph or table window is active; true = handled */
export function key(a) {
  if (L().focus === 'ed') {
    if (a !== 'exe' || inMain()) return false;
    storeRow(); return true;
  }
  if (L().focus === 'tb') return tableKey(a);
  const dx = { left: -1, right: 1 }[a], dy = { up: -1, down: 1 }[a];
  if (a === 'clear') { if (A || box || message) { A = null; box = null; message = ''; } draw(); return true; }
  if (!dx && !dy && a !== 'exe') return ['bs', 'del', 'copy', 'paste'].includes(a);
  const n = fns.length;
  if (!A) {
    const v = G.view, sx = ((dx || 0) * (v.x1 - v.x0)) / 8, sy = ((dy || 0) * (v.y1 - v.y0)) / 8;
    v.x0 += sx; v.x1 += sx; v.y0 -= sy; v.y1 -= sy;
    draw(); return true;
  }
  if (A.kind === 'pick') {
    if (dy) do A.i = (A.i + dy + n) % n; while (A.got.includes(fns[A.i]));
    if (a === 'exe') {
      A.got.push(fns[A.i]);
      if (A.got.length === A.n) solve(A.k, A.got); else A.i = fns.findIndex((f) => !A.got.includes(f));
    }
  } else if (A.kind === 'pts') {
    if (dx) { A.j = Math.max(0, Math.min(A.pts.length - 1, A.j + dx)); follow(...A.pts[A.j]); }
  } else if (A.kind === 'trace') {
    if (dy) A.i = (A.i + dy + n) % n;
    if (dx) { A.x = snap(A.x + dx * dot()); message = ''; follow(A.x, fns[A.i].f(A.x)); }
    if (a === 'exe' && A.k !== 'trace') message = lineText();
  } else if (A.kind === 'int' && !A.done) {
    if (dx && A.pts) { A.j = Math.max(0, Math.min(A.pts.length - 1, A.j + dx)); A.x = A.pts[A.j]; }
    else if (dx) { A.x = snap(A.x + dx * dot()); follow(A.x, NaN); }
    if (a === 'exe') { if (A.lo === undefined) { A.lo = A.x; if (A.pts && A.j < A.pts.length - 1) A.x = A.pts[++A.j]; } else if (A.x !== A.lo) finish(A.lo, A.x); }
  }
  draw(); return true;
}
const snap = (x) => { const d = dot(); return clean(Math.round(x / d) * d); };
/** typed characters while the graph or table window is active; true = handled */
export function typed(t) {
  if (L().focus === 'ed') return false;
  if (L().focus === 'tb') {
    if (cell) { cell.text = (cell.text ?? '') + t; table(); }
    return true;
  }
  if (t === '+') zoom(0.5);
  else if (t === '−') { if (A && (A.kind === 'trace' || A.kind === 'int')) ask(t); else zoom(2); }
  else if (/^[\d.]$/.test(t)) ask(t);
  return true;
}
/** a digit opens the dialog for the x value */
function ask(t) {
  if (A && A.kind === 'trace') app.formDialog('Wert eingeben', [{ l: 'x-Wert', v: t }], (v) => numbers(v, (x) => { A.x = x; message = A.k === 'trace' ? '' : lineText(); follow(x, fns[A.i].f(x)); }), { append: true });
  if (A && A.kind === 'int' && !A.pts && !A.done) {
    app.formDialog('Wert eingeben', A.lo === undefined ? [{ l: 'Untere', v: t }, { l: 'Obere', v: '' }] : [{ l: 'Untere', v: fmt(A.lo, 10) }, { l: 'Obere', v: t }],
      (v) => numbers(v, (a, b) => { if (a === b) return false; finish(a, b); }), { append: true, first: A.lo === undefined ? 0 : 1 });
  }
}
/** slope of the tangent or normal at the cursor */
const slope = () => { const m = fns[A.i].df(A.x); return A.k === 'normal' ? -1 / m : m; };
function lineText() {
  const m = slope(), b = fns[A.i].f(A.x) - m * A.x;
  if (!isFinite(m)) return 'x=' + fmt(A.x);
  const t = fmt(b, 10);
  const mx = fmt(m, 10);
  return 'y=' + (mx === '0' ? t : (mx === '1' ? 'x' : mx === '−1' ? '−x' : mx + '·x') + (t === '0' ? '' : t[0] === '−' ? t : '+' + t));
}

/* ======================= drawing ======================= */
const nice = (r) => { const p = 10 ** Math.floor(Math.log10(r)), m = r / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
/** tick distance: the chosen scale, or a rounder one if the ticks would be too close or too far apart */
const tick = (s, span, px) => (s > 0 && (s / span) * px >= 9 && s < span / 1.5 ? s : nice((span / px) * 24));

function draw() {
  if ($('#paneGr').hidden) return;
  const w = W(), h = H(), v = G.view;
  if (!w || !h) return;
  if (v.h !== h) { // other window height: keep the scale, show more or less of the y-axis
    const m = (v.y0 + v.y1) / 2, r = (((v.y1 - v.y0) / 2) * h) / v.h;
    Object.assign(v, { y0: m - r, y1: m + r, h });
  }
  const k = Math.max(1, Math.min(4, (devicePixelRatio * cv.getBoundingClientRect().width) / w));
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  c2.setTransform(k, 0, 0, k, 0, 0);
  const line = (x1, y1, x2, y2) => { c2.beginPath(); c2.moveTo(x1, y1); c2.lineTo(x2, y2); c2.stroke(); };
  const text = (t, x, y, col, font, align = 'left') => {
    c2.font = font; c2.textAlign = align; c2.textBaseline = 'alphabetic';
    c2.lineWidth = 3; c2.lineJoin = 'round'; c2.strokeStyle = 'rgba(255,255,255,.75)'; c2.strokeText(t, x, y);
    c2.fillStyle = col; c2.fillText(t, x, y);
  };
  const SM = '10.5px Arial, sans-serif', MONO = '14px "Courier Prime", "Courier New", monospace', UI = '500 15px "Roboto Condensed", Arial, sans-serif';

  // grid, axes, numbers
  const xs = tick(v.xs, v.x1 - v.x0, w), ys = tick(v.ys, v.y1 - v.y0, h);
  const ax = Y(0), ay = X(0);
  c2.lineWidth = 1; c2.strokeStyle = '#7fe3ea';
  const ticks = (a, b, s) => { const o = []; for (let i = Math.ceil(a / s); i * s <= b && o.length < 99; i++) o.push(i); return o; };
  const tx = ticks(v.x0, v.x1, xs), ty = ticks(v.y0, v.y1, ys);
  tx.forEach((i) => line(X(i * xs), 0, X(i * xs), h));
  ty.forEach((i) => line(0, Y(i * ys), w, Y(i * ys)));
  if (A && A.kind === 'int' && A.done) shade();
  c2.lineWidth = 1; c2.strokeStyle = '#000';
  line(0, ax, w, ax); line(ay, 0, ay, h);
  tx.forEach((i) => line(X(i * xs), ax - 2.5, X(i * xs), ax + 2.5));
  ty.forEach((i) => line(ay - 2.5, Y(i * ys), ay + 2.5, Y(i * ys)));
  const num = (n) => fmt(+n.toPrecision(6), 7).replace('−', '-');
  const every = (gap, need) => { const m = need / gap; return m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : Math.ceil(m / 10) * 10; };
  c2.font = SM;
  const widest = Math.max(...tx.map((i) => c2.measureText(num(i * xs)).width), 5) + 3;
  const ex = every((xs / (v.x1 - v.x0)) * w, widest), ey = every((ys / (v.y1 - v.y0)) * h, 12);
  const ly = Math.max(12, Math.min(h - 3, ax + 12)), lx = Math.max(22, Math.min(w - 2, ay - 4));
  tx.forEach((i) => { if (i && i % ex === 0 && X(i * xs) < w - 8 && X(i * xs) > 8) text(num(i * xs), X(i * xs), ly, '#000', SM, 'center'); });
  ty.forEach((i) => { if (i && i % ey === 0 && Y(i * ys) > 8) text(num(i * ys), lx, Y(i * ys) + 4, '#000', SM, 'right'); });
  if (ay > 0 && ay < w && ax > 0 && ax < h) text('O', ay - 4, ax + 12, '#000', 'bold 10.5px Arial', 'right');
  text('x', w - 3, Math.max(10, Math.min(h - 14, ax - 5)), '#000', 'bold 12px Arial', 'right');
  text('y', Math.max(4, Math.min(w - 12, ay + 5)), 10, '#000', 'bold 12px Arial');

  // graphs
  fns.forEach((f) => plot(f.f, f.color));
  if (A && A.kind === 'trace' && A.k !== 'trace') { // tangent or normal
    const m = slope(), y = fns[A.i].f(A.x);
    if (isFinite(m)) plot((x) => m * (x - A.x) + y, '#23ad1f');
    else { c2.strokeStyle = '#23ad1f'; c2.lineWidth = 2.4; line(X(A.x), 0, X(A.x), h); }
  }

  // analysis
  if (A) {
    let pt = null, shown = [], label = '';
    if (A.kind === 'pick') { const x = (v.x0 + v.x1) / 2; pt = [x, fns[A.i].f(x)]; shown = [...A.got, fns[A.i]]; }
    if (A.kind === 'pts') { pt = A.pts[A.j]; shown = A.F; label = A.label; }
    if (A.kind === 'trace') { pt = [A.x, fns[A.i].f(A.x)]; shown = [fns[A.i]]; label = NAMES[A.k]; }
    if (A.kind === 'int') {
      shown = A.F;
      if (A.done) {
        text('Untere=' + fmt(A.lo, 7), 3, h - 21, '#333', UI); text('Obere=' + fmt(A.hi, 7), w / 2, h - 21, '#333', UI);
        text('∫dx=' + fmt(A.val, 10), 3, h - 5, '#333', UI);
        c2.fillStyle = '#23ad1f'; c2.strokeStyle = '#000'; c2.lineWidth = 1; // area symbol
        c2.beginPath(); c2.moveTo(w / 2, h - 5); c2.lineTo(w / 2 + 4, h - 16); c2.lineTo(w / 2 + 15, h - 16); c2.lineTo(w / 2 + 11, h - 5); c2.closePath(); c2.fill(); c2.stroke();
        text('=' + fmt(A.area, 10), w / 2 + 18, h - 5, '#333', UI);
      } else {
        pt = [A.x, A.F[0].f(A.x)]; label = A.lo === undefined ? 'Untere' : 'Obere';
        c2.setLineDash([3, 2]); c2.strokeStyle = '#12a51a'; c2.lineWidth = 1.4;
        if (A.lo !== undefined) line(X(A.lo), 0, X(A.lo), h);
        line(X(A.x), 0, X(A.x), h); c2.setLineDash([]);
      }
    }
    shown.forEach((f, i) => text(f.text, 3, 14 + 16 * i, f.color, MONO));
    if (pt) {
      if (isFinite(pt[1])) {
        const px = X(pt[0]), py = Y(pt[1]);
        c2.setLineDash([1.5, 2]); c2.strokeStyle = '#000'; c2.lineWidth = 1;
        line(px, py, px, ax); line(px, py, ay, py); c2.setLineDash([]);
        c2.strokeStyle = A.kind === 'trace' && A.k !== 'trace' ? '#23ad1f' : '#e32bd0'; c2.fillStyle = '#fff'; c2.lineWidth = 1.6;
        c2.beginPath(); // hollow cross
        [[-2, -7], [2, -7], [2, -2], [7, -2], [7, 2], [2, 2], [2, 7], [-2, 7], [-2, 2], [-7, 2], [-7, -2], [-2, -2]].forEach(([a, b]) => c2.lineTo(px + a, py + b));
        c2.closePath(); c2.fill(); c2.stroke();
        const t = `(${fmt(pt[0], 6)},${fmt(pt[1], 6)})`.replace(/−/g, '-');
        c2.font = SM;
        const tw = c2.measureText(t).width;
        text(t, Math.max(2, Math.min(px + 9, w - tw - 2)), Math.min(py + 14, h - 38), '#000', SM);
      }
      text('xc=' + fmt(pt[0]), 3, h - 5, '#333', MONO); text('yc=' + fmt(pt[1]), w / 2, h - 5, '#333', MONO);
      if (label) text(label, w - 4, h - 21, '#333', UI, 'right');
    }
  }
  if (box && box.b) { c2.strokeStyle = '#e8141c'; c2.lineWidth = 1.2; c2.setLineDash([3, 2]); c2.strokeRect(box.a[0], box.a[1], box.b[0] - box.a[0], box.b[1] - box.a[1]); c2.setLineDash([]); }
  else if (box) text('Box', w - 4, h - 5, '#333', UI, 'right');
  $('#gMsg').textContent = message;
  clearTimeout(saving); saving = setTimeout(app.save, 400);
}
function plot(f, color) {
  const v = G.view, w = W(), h = H(), step = 0.5, dx = ((v.x1 - v.x0) / w) * step;
  const clip = (y) => Math.max(-h * 3, Math.min(h * 4, Y(y)));
  c2.beginPath();
  let last = null;
  for (let p = 0; p <= w; p += step) {
    const x = v.x0 + (p / w) * (v.x1 - v.x0), y = f(x);
    if (!isFinite(y)) { last = null; continue; }
    let on = last !== null;
    if (on && Math.abs(clip(y) - clip(last)) > h / 4) { // steep or a gap? the value in between tells
      const m = f(x - dx / 2);
      if (!(m >= Math.min(y, last) && m <= Math.max(y, last))) on = false;
    }
    if (on) c2.lineTo(p, clip(y)); else c2.moveTo(p, clip(y));
    last = y;
  }
  c2.strokeStyle = color; c2.lineWidth = 2.4; c2.lineJoin = 'round'; c2.stroke();
}
function shade() {
  const h = H(), a = X(A.lo), b = X(A.hi), lim = (y) => Math.max(-h, Math.min(2 * h, y));
  const top = A.F[0].f, low = A.F[1] ? A.F[1].f : () => 0;
  const xAt = (p) => A.lo + ((p - a) / (b - a)) * (A.hi - A.lo);
  c2.beginPath();
  for (let i = 0; i <= 300; i++) { const p = a + ((b - a) * i) / 300; c2.lineTo(p, lim(Y(top(xAt(p))))); }
  for (let i = 300; i >= 0; i--) { const p = a + ((b - a) * i) / 300; c2.lineTo(p, lim(Y(low(xAt(p))))); }
  c2.closePath(); c2.globalAlpha = 0.45; c2.fillStyle = A.F[0].color; c2.fill(); c2.globalAlpha = 1;
}

/* ---- touch and mouse on the graph: drag to move, two fingers or wheel to zoom ---- */
const ptrs = new Map();
const pos = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W(), ((e.clientY - r.top) / r.height) * H()]; };
const world = ([px, py]) => { const v = G.view; return [v.x0 + (px / W()) * (v.x1 - v.x0), v.y1 - (py / H()) * (v.y1 - v.y0)]; };
cv.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (app.wakeIfOff()) return;
  app.closeMenus();
  if (L().focus !== 'gr') focus('gr');
  try { cv.setPointerCapture(e.pointerId); } catch (x) { /* synthetic event */ }
  ptrs.set(e.pointerId, pos(e));
  if (box) box.a = pos(e);
});
let frame = 0;
const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };
cv.addEventListener('pointermove', (e) => {
  const old = ptrs.get(e.pointerId);
  if (!old) return;
  const now = pos(e), v = G.view;
  if (box) { box.b = now; return redraw(); }
  const other = [...ptrs].find(([id]) => id !== e.pointerId);
  ptrs.set(e.pointerId, now);
  if (other) {
    const d = (p) => Math.hypot(p[0] - other[1][0], p[1] - other[1][1]) || 1;
    const k = Math.max(0.5, Math.min(2, d(old) / d(now))), w = (v.x1 - v.x0) * k;
    if (w < 1e-6 || w > 1e7) return;
    const [cx, cy] = world(other[1]);
    Object.assign(v, { x0: cx + (v.x0 - cx) * k, x1: cx + (v.x1 - cx) * k, y0: cy + (v.y0 - cy) * k, y1: cy + (v.y1 - cy) * k });
  } else {
    const a = world(old), b = world(now);
    v.x0 += a[0] - b[0]; v.x1 += a[0] - b[0]; v.y0 += a[1] - b[1]; v.y1 += a[1] - b[1];
  }
  redraw();
});
const up = (e) => {
  if (!ptrs.delete(e.pointerId)) return;
  if (box && box.b) {
    const { a, b } = box;
    box = null;
    if (Math.abs(a[0] - b[0]) > 6 && Math.abs(a[1] - b[1]) > 6) {
      const p = world([Math.min(a[0], b[0]), Math.max(a[1], b[1])]), q = world([Math.max(a[0], b[0]), Math.min(a[1], b[1])]);
      G.last = { ...G.view };
      Object.assign(G.view, { x0: p[0], x1: q[0], y0: p[1], y1: q[1] });
    }
    draw();
  }
  app.save();
};
cv.addEventListener('pointerup', up);
cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, ...world(pos(e))); }, { passive: false });

/* ======================= table ======================= */
function fillTable() {
  const { a, b, s } = G.tab;
  G.xs = [];
  for (let i = 0; i <= (b - a) / s + 1e-9; i++) G.xs.push(clean(a + i * s));
  cell = null;
}
function table() {
  const el = $('#gTable');
  if ($('#paneTb').hidden) return;
  el.innerHTML = G.xs.length ? `<table><tr><th>x</th>${fns.map((f) => `<th style="color:${f.color}">y${f.i + 1}</th>`).join('')}</tr>${G.xs.map((x, r) =>
    `<tr><td data-r="${r}" class="${cell && cell.r === r ? 'sel' : ''}">${fmt(x, 10)}</td>${fns.map((f) => `<td style="color:${f.color}">${fmt(f.f(x), 10)}</td>`).join('')}</tr>`).join('')}</table>` : '';
  $('#tMsg').innerHTML = cell ? (cell.text === undefined ? `<span class="hl">${fmt(G.xs[cell.r], 10)}</span>` : app.esc(cell.text) + '<span class="cursor"></span>') : '';
}
function tableKey(a) {
  if (!cell) { if (a === 'up' || a === 'down') $('#gTable').scrollTop += a === 'up' ? -20 : 20; return ['exe', 'bs', 'del', 'clear', 'left', 'right', 'up', 'down', 'copy', 'paste'].includes(a); }
  switch (a) {
    case 'up': case 'down': cell = { r: Math.max(0, Math.min(G.xs.length - 1, cell.r + (a === 'up' ? -1 : 1))) }; break;
    case 'bs': cell.text = [...(cell.text ?? '')].slice(0, -1).join(''); break;
    case 'clear': cell = null; break;
    case 'exe':
      if (cell.text) { try { G.xs[cell.r] = val(cell.text); } catch (e) { app.showError('Syntaxfehler'); return true; } }
      cell = { r: Math.min(G.xs.length - 1, cell.r + 1) }; app.save(); break;
    default: return ['left', 'right', 'del', 'copy', 'paste'].includes(a);
  }
  table();
  $('#gTable .sel')?.scrollIntoView({ block: 'nearest' });
  return true;
}
$('#paneTb').addEventListener('pointerdown', (e) => {
  app.closeMenus();
  if (L().focus !== 'tb') focus('tb');
  const td = e.target.closest('[data-r]');
  if (td) { cell = { r: +td.dataset.r }; table(); }
});

/* ======================= editor ======================= */
function storeRow() {
  const { S } = app, e = S.entries[S.cur];
  if (e.pieces.length) {
    try { parse(app.toText(e.pieces), app); } catch (x) { return app.showError('Syntaxfehler'); }
    e.on = e.def = true;
  } else e.on = e.def = false;
  app.gotoRow(Math.min(ROWS - 1, S.cur + 1));
}

export function init(api) {
  app = api;
  $('#gTabs').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    L().focus = 'ed';
    if (+b.dataset.s !== G.sheet) { app.gotoSheet(+b.dataset.s); refresh(); } else show();
  });
  app.press($('#gCopy'), () => { if (message) app.copy(message.replace(/^[xy]=/, '')); });
}
