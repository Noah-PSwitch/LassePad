// Giac result string -> 2D HTML
import { parse } from './parser.js';
import { GIAC_TO_GREEK } from './translate.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function formatNumber(s) {
  if (/^\d+$/.test(s)) return s;
  const x = Number(s);
  if (!isFinite(x)) return s;
  if (x === 0) return '0';
  const ax = Math.abs(x);
  if (ax >= 1e10 || ax < 1e-2) {
    let [m, e] = x.toExponential(9).split('e');
    m = m.replace(/\.?0+$/, '');
    return m + 'ᴇ' + (e[0] === '+' ? '+' : '') + e.replace('+', '');
  }
  let r = x.toPrecision(10);
  if (r.includes('e')) r = String(x);
  if (r.includes('.')) r = r.replace(/0+$/, '').replace(/\.$/, '');
  return r;
}

export function parseGiac(str) {
  let s = str.trim();
  s = s.replace(/^(list|set|seq|vector|poly1|matrix)\[/, '[');
  s = s.replace(/\+infinity/g, 'inf').replace(/infinity/g, 'inf');
  return unparen(parse(s, { mode: 'giac', implicit: false, autoClose: false, isFunc: () => true }));
}

// remove explicit grouping; the renderer adds parentheses from precedence
function unparen(n) {
  if (!n || typeof n !== 'object') return n;
  if (n.t === 'paren') return unparen(n.a);
  const o = { ...n };
  if (o.a) o.a = unparen(o.a);
  if (o.b) o.b = unparen(o.b);
  if (o.args) o.args = o.args.map(unparen);
  if (o.items) o.items = o.items.map(unparen);
  return o;
}

const PREC = { '⇒': 1, '|': 2, 'or': 3, 'xor': 3, 'and': 4, '=': 5, '!=': 5, '<': 5, '>': 5, '<=': 5, '>=': 5, '+': 6, '-': 6, '*': 7, '/': 7.5, '^': 9 };
const REL = { '=': '=', '!=': '≠', '<': '&lt;', '>': '&gt;', '<=': '≤', '>=': '≥' };

function precOf(n) {
  switch (n.t) {
    case 'bin': return n.op === '/' ? 12 : PREC[n.op] ?? 6;
    case 'neg': return 6.5;
    case 'post': return 10;
    case 'num': return n.v.startsWith('-') ? 6.5 : 12;
    default: return 12;
  }
}

const paren = (h) => `<span class="mp">(</span>${h}<span class="mp">)</span>`;

export function render(node, opts = {}, ctxPrec = 0) {
  const r = (n, p = 0) => render(n, opts, p);
  const wrap = (n, p) => (precOf(n) < p ? paren(r(n, 0)) : r(n, p));
  switch (node.t) {
    case 'num': {
      const f = formatNumber(node.v);
      const h = f.replace('ᴇ', '<span class="mE">ᴇ</span>').replace(/-/g, '−');
      return `<span class="mn">${h}</span>`;
    }
    case 'str': return `<span class="mt">${esc(node.v)}</span>`;
    case 'id': return renderId(node.v);
    case 'paren': return r(node.a, ctxPrec);
    case 'neg': return '−' + wrap(node.a, 7);
    case 'not': return 'not ' + wrap(node.a, 5);
    case 'post': return wrap(node.a, 10) + (node.op === '!' ? '!' : node.op);
    case 'seq': return node.items.map((x) => r(x)).join(',');
    case 'list': case 'vec': return renderBracket(node, opts);
    case 'bin': return renderBin(node, opts);
    case 'call': return renderCall(node, opts);
  }
  return esc(JSON.stringify(node));
}

function renderId(v) {
  if (v === 'pi') return '<span class="mi">π</span>';
  if (v === 'e') return '<span class="me">e</span>';
  if (v === 'inf') return '∞';
  if (v === 'undef') return '<span class="mt">Nicht definiert</span>';
  if (v === 'true') return 'TRUE';
  if (v === 'false') return 'FALSE';
  if (GIAC_TO_GREEK[v]) return `<span class="mv">${GIAC_TO_GREEK[v]}</span>`;
  return `<span class="mv">${esc(v)}</span>`;
}

function renderBin(n, opts) {
  const r = (x, p = 0) => render(x, opts, p);
  const wrap = (x, p) => (precOf(x) < p ? paren(r(x, 0)) : r(x, p));
  const { op, a, b } = n;
  if (op === '/') return `<span class="mf"><span class="mfn">${r(a)}</span><span class="mfd">${r(b)}</span></span>`;
  if (op === '^') {
    if (a.t === 'id' && a.v === 'e') return `${renderId('e')}<sup class="ms">${r(b)}</sup>`;
    // x^(1/2) -> sqrt
    let base = precOf(a) >= 12 && a.t !== 'bin' ? r(a) : paren(r(a));
    if (a.t === 'num' && a.v.startsWith('-')) base = paren(r(a));
    return `${base}<sup class="ms">${r(b)}</sup>`;
  }
  if (op === '+') {
    if (b.t === 'neg') return wrap(a, 6) + '−' + wrap(b.a, 6.01);
    if (b.t === 'num' && b.v.startsWith('-')) return wrap(a, 6) + '−' + r({ t: 'num', v: b.v.slice(1) });
    return wrap(a, 6) + '+' + wrap(b, 6.01);
  }
  if (op === '-') return wrap(a, 6) + '−' + wrap(b, 6.01);
  if (op === '*') {
    if (a.t === 'num' && a.v === '-1') return '−' + wrap(b, 7);
    if (a.t === 'neg') return '−' + wrap({ t: 'bin', op: '*', a: a.a, b }, 7);
    return wrap(a, 7) + '<span class="mdot">·</span>' + wrap(b, 7.01);
  }
  if (REL[op]) return r(a, 5.01) + REL[op] + r(b, 5.01);
  if (op === 'and' || op === 'or' || op === 'xor') return wrap(a, PREC[op]) + ` ${op} ` + wrap(b, PREC[op] + 0.01);
  if (op === '|') return wrap(a, 2.01) + '|' + wrap(b, 2.01);
  return r(a) + esc(op) + r(b);
}

const FN_NAMES = { asin: 'sin<sup class="ms">−1</sup>', acos: 'cos<sup class="ms">−1</sup>', atan: 'tan<sup class="ms">−1</sup>',
  asinh: 'sinh<sup class="ms">−1</sup>', acosh: 'cosh<sup class="ms">−1</sup>', atanh: 'tanh<sup class="ms">−1</sup>', log10: 'log' };

function renderCall(n, opts) {
  const r = (x, p = 0) => render(x, opts, p);
  const f = n.f, args = n.args;
  if (f === 'sqrt' && args.length === 1) return `<span class="mr"><span class="mrs">√</span><span class="mri">${r(args[0])}</span></span>`;
  if (f === 'abs' && args.length === 1) return `<span class="mabs">|</span>${r(args[0])}<span class="mabs">|</span>`;
  if (f === 'exp' && args.length === 1) return `${renderId('e')}<sup class="ms">${r(args[0])}</sup>`;
  if ((f === 'surd' || f === 'root') && args.length === 2) return `<sup class="ms mroot">${r(args[1])}</sup><span class="mr"><span class="mrs">√</span><span class="mri">${r(args[0])}</span></span>`;
  if (f === 'log' && args.length === 1) return 'ln' + paren(r(args[0]));
  const name = FN_NAMES[f] || esc(f);
  return name + paren(args.map((x) => r(x)).join(','));
}

function renderBracket(n, opts) {
  const r = (x) => render(x, opts);
  const items = n.items;
  const isMatrix = items.length > 0 && items.every((x) => x.t === 'vec' || x.t === 'list');
  if (opts.listMode || n.t === 'list') {
    const inner = items.map(r).join(',');
    const tall = /class="(mf|mmat)"/.test(inner) ? ' tall' : '';
    return `<span class="mbr${tall}">{</span>${inner}<span class="mbr${tall}">}</span>`;
  }
  if (isMatrix) {
    const rows = items.map((row) => '<tr>' + row.items.map((c) => `<td>${r(c)}</td>`).join('') + '</tr>').join('');
    return `<span class="mmat"><table>${rows}</table></span>`;
  }
  const row = '<tr>' + items.map((c) => `<td>${r(c)}</td>`).join('') + '</tr>';
  return `<span class="mmat"><table>${row}</table></span>`;
}

// AST -> ClassPad input text (for copy / drag & drop of results)
const OPTXT = { '*': '×', '/': '÷', '-': '−', '!=': '≠', '<=': '≤', '>=': '≥' };
export function astToText(n) {
  const t = astToText;
  const grp = (x) => (x.t === 'bin' || x.t === 'neg' ? '(' + t(x) + ')' : t(x));
  switch (n.t) {
    case 'num': return n.v.replace('-', '−').replace(/e([+-]?\d+)$/, 'ᴇ$1');
    case 'str': return '"' + n.v + '"';
    case 'id': return n.v === 'pi' ? 'π' : n.v === 'e' ? 'ℯ' : n.v === 'inf' ? '∞' : (GIAC_TO_GREEK[n.v] || n.v);
    case 'paren': return '(' + t(n.a) + ')';
    case 'neg': return '−' + grp(n.a);
    case 'not': return 'not ' + grp(n.a);
    case 'post': return grp(n.a) + n.op;
    case 'seq': return n.items.map(t).join(',');
    case 'list': return '{' + n.items.map(t).join(',') + '}';
    case 'vec':
      if (n.items.length && n.items.every((x) => x.t === 'vec')) return '[' + n.items.map((r) => '[' + r.items.map(t).join(',') + ']').join('') + ']';
      return '[' + n.items.map(t).join(',') + ']';
    case 'bin': {
      const op = OPTXT[n.op] || n.op;
      if (n.op === '=' || n.op === '<' || n.op === '>' || n.op === '!=' || n.op === '<=' || n.op === '>=') return t(n.a) + op + t(n.b);
      return grp(n.a) + op + grp(n.b);
    }
    case 'call': {
      const a = n.args.map(t);
      if (n.f === 'sqrt') return '√(' + a[0] + ')';
      if (n.f === 'exp') return 'ℯ^(' + a[0] + ')';
      if (n.f === 'log10') return 'log(' + a[0] + ')';
      if (n.f === 'log') return 'ln(' + a[0] + ')';
      if (n.f === 'surd') return 'root(' + a.join(',') + ')';
      const inv = { asin: 'sin⁻¹', acos: 'cos⁻¹', atan: 'tan⁻¹' }[n.f];
      return (inv || n.f) + '(' + a.join(',') + ')';
    }
  }
  return '';
}

// Build an equation list {x=a, x=b} from a giac solve() result
export function solveResultAst(resAst, vars) {
  const items = resAst.t === 'vec' || resAst.t === 'list' ? resAst.items : [resAst];
  const eqs = [];
  for (const it of items) {
    if ((it.t === 'vec' || it.t === 'list') && vars.length > 1) {
      eqs.push({ t: 'list', items: it.items.map((v, k) => ({ t: 'bin', op: '=', a: { t: 'id', v: vars[k] }, b: v })) });
    } else if (it.t === 'bin' && REL[it.op]) {
      eqs.push(it);
    } else {
      eqs.push({ t: 'bin', op: '=', a: { t: 'id', v: vars[0] }, b: it });
    }
  }
  if (eqs.length === 1 && eqs[0].t === 'list') return eqs[0];
  return { t: 'list', items: eqs };
}
