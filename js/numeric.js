// Fast numeric functions for plotting: AST -> JS closure, plus zeros, extrema and integrals.

const gamma = (z) => { // Lanczos, for x! with non-integers
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  const c = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  let s = 0.99999999999980993;
  c.forEach((v, i) => { s += v / (z + i); });
  const t = z + 6.5;
  return Math.sqrt(2 * Math.PI) * t ** (z - 0.5) * Math.exp(-t) * s;
};
function fact(n) {
  if (n < 0 || n > 170) return NaN;
  if (n !== Math.round(n)) return gamma(n + 1);
  let r = 1; for (let i = 2; i <= n; i++) r *= i;
  return r;
}
const root = (a, n) => (a < 0 && Math.abs(n % 2) === 1 ? -((-a) ** (1 / n)) : a ** (1 / n));
const num = (n) => (n.t === 'paren' ? num(n.a) : n.t === 'num' ? +n.v : n.t === 'neg' ? -num(n.a) : NaN);

const PLAIN = {
  exp: Math.exp, ln: Math.log, log: Math.log, log10: Math.log10, sqrt: Math.sqrt, abs: Math.abs, sign: Math.sign,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
  erf: (x) => (2 / Math.sqrt(Math.PI)) * integral((t) => Math.exp(-t * t), 0, Math.max(-6, Math.min(6, x))),
  floor: Math.floor, ceil: Math.ceil, iPart: Math.trunc, fPart: (a) => a - Math.trunc(a), int: Math.trunc, frac: (a) => a - Math.trunc(a),
};

/** AST (Giac output or plain input) -> function of the variable v; throws if something is undefined */
export function numFn(n, deg, v = 'gxx') {
  const f = (m) => numFn(m, deg, v);
  const k = deg ? Math.PI / 180 : 1;
  switch (n.t) {
    case 'num': { const c = +n.v; return () => c; }
    case 'paren': return f(n.a);
    case 'neg': { const a = f(n.a); return (x) => -a(x); }
    case 'post': {
      const a = f(n.a);
      if (n.op === '!') return (x) => fact(a(x));
      if (n.op === '%') return (x) => a(x) / 100;
      if (n.op === '°') return (x) => a(x) * (deg ? 1 : Math.PI / 180);
      break;
    }
    case 'id': {
      if (n.v === v) return (x) => x;
      const c = { pi: Math.PI, e: Math.E, 'ℯ': Math.E, inf: Infinity, undef: NaN }[n.v];
      if (c !== undefined) return () => c;
      break;
    }
    case 'bin': {
      const a = f(n.a), b = f(n.b);
      switch (n.op) {
        case '+': return (x) => a(x) + b(x);
        case '-': return (x) => a(x) - b(x);
        case '*': return (x) => a(x) * b(x);
        case '/': return (x) => a(x) / b(x);
        case '^': {
          // odd roots of negative numbers are real: x^(1/3), x^(2/3)
          let e = n.b; while (e.t === 'paren') e = e.a;
          const neg = e.t === 'neg'; if (neg) { e = e.a; while (e.t === 'paren') e = e.a; }
          const p = e.t === 'bin' && e.op === '/' ? num(e.a) : NaN, q = e.t === 'bin' && e.op === '/' ? num(e.b) : NaN;
          if (Math.abs(q % 2) === 1 && Number.isInteger(p)) return (x) => root(a(x), q) ** (neg ? -p : p);
          return (x) => a(x) ** b(x);
        }
        case '=': return (x) => +(a(x) === b(x));
        case '<': return (x) => +(a(x) < b(x));
        case '>': return (x) => +(a(x) > b(x));
        case '<=': return (x) => +(a(x) <= b(x));
        case '>=': return (x) => +(a(x) >= b(x));
      }
      break;
    }
    case 'call': {
      const A = n.args.map(f), a = A[0];
      if (A.length === 1 && PLAIN[n.f]) { const g = PLAIN[n.f]; return (x) => g(a(x)); }
      switch (n.f) {
        case 'sin': return (x) => Math.sin(a(x) * k);
        case 'cos': return (x) => Math.cos(a(x) * k);
        case 'tan': return (x) => Math.tan(a(x) * k);
        case 'asin': return (x) => Math.asin(a(x)) / k;
        case 'acos': return (x) => Math.acos(a(x)) / k;
        case 'atan': return (x) => Math.atan(a(x)) / k;
        case 'surd': case 'root': return (x) => root(a(x), A[1](x));
        case 'min': return (x) => Math.min(...A.map((g) => g(x)));
        case 'max': return (x) => Math.max(...A.map((g) => g(x)));
        case 'piecewise': case 'when': case 'ifte': return (x) => {
          for (let i = 0; i + 1 < A.length; i += 2) if (A[i](x)) return A[i + 1](x);
          return A.length % 2 ? A[A.length - 1](x) : NaN;
        };
      }
    }
  }
  throw new Error('undefined ' + (n.v || n.f || n.op));
}

/** places in [a,b] where f changes its sign; jump: also where it jumps over 0 */
export function signChanges(f, a, b, jump = false, N = 1200) {
  const out = [], h = (b - a) / N;
  const add = (x) => { if (Math.abs(x) < h * 1e-9) x = 0; if (!out.length || x - out[out.length - 1] > h * 1e-3) out.push(x); };
  let px = a, py = f(a), flat = py === 0;
  for (let i = 1; i <= N; i++) {
    const x = a + h * i, y = f(x);
    if (y === 0) { if (!flat && py !== 0) add(x); flat = py === 0; } else {
      if (py === 0 && i === 1) add(px);
      if (py * y < 0) {
        let l = px, r = x, m = l;
        for (let s = 0; s < 80; s++) { m = (l + r) / 2; const t = f(m); if (t === 0) break; if (t * py < 0) r = m; else l = m; }
        const v = Math.abs(f(m));
        if (v < 1e-7 * (1 + Math.min(1e6, Math.abs(py)) + Math.min(1e6, Math.abs(y))) || (jump && !(v > 1e8))) add(m);
      }
      flat = false;
    }
    if (!jump && Number.isNaN(py) !== Number.isNaN(y)) { // zero at the edge of the domain: √(4-x²)
      let l = px, r = x;
      for (let s = 0; s < 80; s++) { const m = (l + r) / 2; if (Number.isNaN(f(m)) === Number.isNaN(py)) l = m; else r = m; }
      let e = Number.isNaN(py) ? r : l;
      if (Math.abs(e) < 1e-12) e = 0;
      if (Math.abs(f(e)) < 1e-6) add(e);
    }
    px = x; py = y;
  }
  return out;
}
/** zeros of f in [a,b], including those where the curve only touches the axis */
export function zeros(f, df, a, b) {
  const out = signChanges(f, a, b), tol = (b - a) * 1e-6;
  signChanges(df, a, b, true).forEach((x) => { if (Math.abs(f(x)) < 1e-10 && !out.some((z) => Math.abs(z - x) < tol)) out.push(x); });
  return out.sort((p, q) => p - q);
}
/** x values of local minima (s = 1) or maxima (s = -1) */
export function extrema(f, df, a, b, s) {
  const h = (b - a) * 1e-6;
  return signChanges(df, a, b, true).filter((x) => Math.abs(f(x)) < 1e9 && df(x - h) * s < 0 && df(x + h) * s > 0);
}

export function integral(f, a, b) {
  if (a === b) return 0;
  const simp = (l, r, fl, fm, fr) => ((r - l) / 6) * (fl + 4 * fm + fr);
  const rec = (l, r, fl, fm, fr, S, eps, d) => {
    const m = (l + r) / 2, f1 = f((l + m) / 2), f2 = f((m + r) / 2);
    const L = simp(l, m, fl, f1, fm), R = simp(m, r, fm, f2, fr), D = L + R - S;
    if (d <= 0 || Math.abs(D) < 15 * eps) return L + R + D / 15;
    return rec(l, m, fl, f1, fm, L, eps / 2, d - 1) + rec(m, r, fm, f2, fr, R, eps / 2, d - 1);
  };
  let sum = 0;
  const N = 16;
  for (let i = 0; i < N; i++) {
    const l = a + ((b - a) * i) / N, r = a + ((b - a) * (i + 1)) / N, m = (l + r) / 2;
    const fl = f(l), fm = f(m), fr = f(r);
    sum += rec(l, r, fl, fm, fr, simp(l, r, fl, fm, fr), 1e-12, 16);
  }
  return sum;
}

/** number with at most `len` characters, like the coordinates in the graph window */
export function fmt(v, len = 9) {
  if (!isFinite(v)) return 'ERROR';
  if (Math.abs(v) < 1e-10) return '0';
  const av = Math.abs(v);
  if (av < 1e-3 || av >= 10 ** (len - 1)) return v.toExponential(Math.max(0, len - 6)).replace(/\.?0*e\+?/, 'ᴇ').replace(/-/g, '−');
  for (let d = len; d >= 0; d--) {
    const s = String(+v.toFixed(d));
    if (s.length <= len || d === 0) return s.replace('-', '−');
  }
}
