// LassePad syntax (AST) -> Giac command string
import { stripParen, CP_FUNCS } from './parser.js';

const GREEK_NAMES = { 'α': 'alpha', 'β': 'beta', 'γ': 'gamma_', 'δ': 'delta', 'ε': 'epsilon', 'ζ': 'zeta', 'η': 'eta',
  'θ': 'theta', 'ι': 'iota', 'κ': 'kappa', 'λ': 'lambda_', 'μ': 'mu', 'ν': 'nu', 'ξ': 'xi', 'ο': 'omicron',
  'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'υ': 'upsilon', 'φ': 'phi', 'χ': 'chi', 'ψ': 'psi', 'ω': 'omega' };
export const GIAC_TO_GREEK = Object.fromEntries(Object.entries(GREEK_NAMES).map(([k, v]) => [v, k]));

// Giac reserved names that a user might use as single-letter variables
const RESERVED = { 'e': 'e', 'i': 'i' };

export class TranslateError extends Error {}

const ELEMENTWISE = ['sqrt', 'abs', 'sin', 'cos', 'tan', 'ln', 'exp', 'approx'];
/** {1,2} and everything calculated with it (lists are calculated element by element) */
export function isList(n) {
  if (n.t === 'list') return true;
  if (n.t === 'bin') return '+-*/^'.includes(n.op) && (isList(n.a) || isList(n.b));
  if (n.t === 'call') return ELEMENTWISE.includes(n.f) && n.args.some(isList);
  return (n.t === 'paren' || n.t === 'neg') && isList(n.a);
}
/** something with a variable in a denominator, e.g. (x^2+x)/x */
export const isFraction = (n) => !!n && (n.t === 'bin' ? '+-*/^'.includes(n.op) && !(n.op === '^' && hasVar(n.b)) && (isFraction(n.a) || isFraction(n.b) || (n.op === '/' && hasVar(n.b)))
  : n.t === 'paren' || n.t === 'neg' ? isFraction(n.a) : n.t === 'call' && n.f === 'diff' && isFraction(n.args[0]));
const hasVar = (n) => !!n && (n.t === 'id' ? !['pi', 'ℯ', 'i', 'inf'].includes(n.v) : [n.a, n.b, ...(n.args || [])].some(hasVar));
const COMPARE = ['<', '>', '<=', '>='];
const isNumber = (n) => n.t === 'num' || ((n.t === 'paren' || n.t === 'neg') && isNumber(n.a)) || (n.t === 'bin' && '+-*/'.includes(n.op) && isNumber(n.a) && isNumber(n.b));

export function toGiac(node, ctx) {
  const g = (n) => toGiac(n, ctx);
  const P = (n) => '(' + g(n) + ')';
  switch (node.t) {
    case 'num': return ctx.exact && node.v.includes('.') ? 'exact(' + node.v + ')' : node.v;
    case 'str': return '"' + node.v + '"';
    case 'paren': return P(node.a);
    case 'id': {
      const v = node.v;
      if (v === 'pi') return 'pi';
      if (v === 'ℯ') return 'e';
      if (v === 'inf') return 'inf';
      if (v === 'Ans') return 'cpans';
      if (GREEK_NAMES[v]) return GREEK_NAMES[v];
      if (v in RESERVED) return RESERVED[v];
      if (CP_FUNCS.has(v) || '∫ΣΠ'.includes(v) || ctx.userFuncs.has(v)) throw new TranslateError('Syntaxfehler'); // function without brackets
      return v;
    }
    case 'neg': return '(-' + P(node.a) + ')';
    case 'not': return '(not ' + P(node.a) + ')';
    case 'post':
      if (node.op === '!') return P(node.a) + '!';
      if (node.op === '%') return '(' + P(node.a) + '/100)';
      if (node.op === '°') return ctx.deg ? P(node.a) : '(' + P(node.a) + '*pi/180)';
      if (node.op === 'ʳ') return ctx.deg ? '(' + P(node.a) + '*180/pi)' : P(node.a);
      break;
    case 'list': case 'vec': case 'seq': {
      // matrix rows: [[1,2][3,4]] parsed as vec of vecs already
      return '[' + node.items.map(g).join(',') + ']';
    }
    case 'bin': {
      const { op, a, b } = node;
      if (op === '⇒') {
        const target = stripParen(b);
        if (target.t !== 'id') throw new TranslateError('Falscher Argumenttyp');
        ctx.userFuncs.delete(target.v);
        ctx.stored.add(target.v);
        return g(target) + ':=' + P(a);
      }
      if (op === ':=') return g(a) + ':=' + P(b);
      if (op === '|') return '(' + P(a) + '|' + P(b) + ')';
      if (op === 'and' || op === 'or' || op === 'xor') return '(' + P(a) + ' ' + op + ' ' + P(b) + ')';
      if (op === '=') return P(a) + '=' + P(b);
      const l = stripParen(a), r = stripParen(b);
      if (COMPARE.includes(op) && l.t === 'bin' && COMPARE.includes(l.op)) return '(' + g(l) + ' and ' + g({ t: 'bin', op, a: l.b, b }) + ')'; // 0≤x≤5
      if (op === '+' || op === '-') {
        if ((l.t === 'vec' || l.t === 'list') && l.t === r.t && l.items.length !== r.items.length) throw new TranslateError('Ungültige Dimension');
      }
      if ((op === '*' && isList(a) && isList(b)) || (op === '/' && isList(b)) || (op === '^' && isList(a))) {
        return isList(a) ? '(' + P(a) + '.' + op + P(b) + ')' : 'apply(cpt->' + P(a) + '/cpt,' + g(b) + ')';
      }
      // odd roots of negative numbers are real: (-8)^(1/3)
      if (op === '^' && !ctx.complex && isNumber(a) && r.t === 'bin' && r.op === '/' && r.a.t === 'num' && r.b.t === 'num' && r.b.v % 2 === 1) {
        return 'cproot(' + g(a) + ',' + r.a.v + ',' + r.b.v + ')';
      }
      return '(' + P(a) + op + P(b) + ')';
    }
    case 'call': return callToGiac(node, ctx);
  }
  throw new TranslateError('Syntaxfehler');
}

function callToGiac(node, ctx) {
  const g = (n) => toGiac(n, ctx);
  const A = node.args.map(g);
  const n = A.length;
  const f = node.f;
  const need = (min, max = min) => { if (n < min || n > max) throw new TranslateError('Falsche Anzahl Argumente'); };
  const varOr = (i, d = 'x') => (n > i ? A[i] : d);
  switch (f) {
    case 'sin': case 'cos': case 'tan': case 'asin': case 'acos': case 'atan':
    case 'sinh': case 'cosh': case 'tanh': case 'asinh': case 'acosh': case 'atanh':
    case 'ln': case 'exp': case 'abs': case 'sqrt':
      need(1); return f + '(' + A[0] + ')';
    case 'log':
      need(1, 2); return n === 1 ? 'log10(' + A[0] + ')' : '(ln(' + A[1] + ')/ln(' + A[0] + '))';
    case 'root': need(2); return 'surd(' + A[0] + ',' + A[1] + ')';
    case 'solve': {
      need(1, 2);
      return 'solve(' + A[0] + ',' + varOr(1) + ')';
    }
    case 'diff': {
      need(1, 4);
      const v = varOr(1);
      const ord = n >= 3 ? A[2] : '1';
      const d = 'diff(' + A[0] + ',' + v + (ord === '1' ? '' : ',' + ord) + ')';
      return n === 4 ? 'subst(' + d + ',' + v + ',' + A[3] + ')' : d;
    }
    case '∫': {
      need(1, 4);
      if (n === 3) throw new TranslateError('Falsche Anzahl Argumente');
      const v = varOr(1);
      if (n === 4) return (ctx.decimal ? 'romberg(' : 'integrate(') + A[0] + ',' + v + ',' + A[2] + ',' + A[3] + ')';
      return 'integrate(' + A[0] + ',' + v + ')';
    }
    case 'lim': need(3, 4); return 'limit(' + A[0] + ',' + A[1] + ',' + A[2] + (n === 4 ? ',' + A[3] : '') + ')';
    case 'Σ': case 'sum':
      if (n === 1) return 'sum(' + A[0] + ')';
      need(4); return 'factor(sum(' + A[0] + ',' + A[1] + ',' + A[2] + ',' + A[3] + '))';
    case 'Π': case 'prod':
      if (n === 1) return 'product(' + A[0] + ')';
      need(4); return 'product(' + A[0] + ',' + A[1] + ',' + A[2] + ',' + A[3] + ')';
    case 'approx': need(1); return 'evalf(' + A[0] + ')';
    case 'simplify': need(1); return 'simplify(' + A[0] + ')';
    case 'expand': need(1, 2); return 'expand(' + A[0] + ')';
    case 'factor': need(1, 2); return 'cpfactor(' + A[0] + ')';
    case 'combine': need(1); return 'normal(' + A[0] + ')';
    case 'propFrac': need(1); return 'propfrac(' + A[0] + ')';
    case 'tExpand': need(1); return 'texpand(' + A[0] + ')';
    case 'tCollect': need(1); return 'tcollect(' + A[0] + ')';
    case 'expToTrig': need(1); return 'exp2trig(' + A[0] + ')';
    case 'trigToExp': need(1); return 'trig2exp(' + A[0] + ')';
    case 'dotP': need(2); return 'dot(cpflat(' + A[0] + '),cpflat(' + A[1] + '))';
    case 'crossP': need(2); return 'cpcross(' + A[0] + ',' + A[1] + ')';
    case 'norm': need(1); return 'cpnorm(' + A[0] + ')';
    case 'unitV': need(1); return 'cpunit(' + A[0] + ')';
    case 'angle': need(2); return 'acos(simplify(dot(cpflat(' + A[0] + '),cpflat(' + A[1] + '))/(l2norm(cpflat(' + A[0] + '))*l2norm(cpflat(' + A[1] + ')))))';
    case 'dim': need(1); return 'cpdim(' + A[0] + ')';
    case 'augment': need(2); return 'augment(' + A[0] + ',' + A[1] + ')';
    case 'det': need(1); return 'det(' + A[0] + ')';
    case 'rref': need(1); return 'rref(' + A[0] + ')';
    case 'ref': need(1); return 'ref(' + A[0] + ')';
    case 'swap': need(3); return 'cpswap(' + A[0] + ',' + A[1] + ',' + A[2] + ')';
    case 'trn': need(1); return 'transpose(' + A[0] + ')';
    case 'ident': need(1); return 'idn(' + A[0] + ')';
    case 'rank': need(1); return 'rank(' + A[0] + ')';
    case 'nCr': need(2); return 'comb(' + A[0] + ',' + A[1] + ')';
    case 'nPr': need(2); return 'perm(' + A[0] + ',' + A[1] + ')';
    case 'binomialPDf': need(3); return 'evalf(binomial(' + A[1] + ',' + A[0] + ',' + A[2] + '))';
    case 'binomialCDf': need(4); return 'evalf(binomial_cdf(' + A[2] + ',' + A[3] + ',' + A[0] + ',' + A[1] + '))';
    case 'invBinomialCDf': need(3); return 'binomial_icdf(' + A[1] + ',' + A[2] + ',' + A[0] + ')';
    case 'normPDf': need(1, 3); return 'evalf(normald(' + (n === 3 ? A[2] : '0') + ',' + (n >= 2 ? A[1] : '1') + ',' + A[0] + '))';
    case 'normCDf': need(2, 4); return 'evalf(normal_cdf(' + (n === 4 ? A[3] : '0') + ',' + (n >= 3 ? A[2] : '1') + ',' + A[0] + ',' + A[1] + '))';
    case 'invNormCDf': {
      let k = 0, tail = 'L';
      if (node.args[0] && node.args[0].t === 'str') { tail = node.args[0].v.toUpperCase(); k = 1; }
      const p = A[k], s = n > k + 1 ? A[k + 1] : '1', m = n > k + 2 ? A[k + 2] : '0';
      if (p === undefined) throw new TranslateError('Falsche Anzahl Argumente');
      if (tail === 'R') return 'normal_icdf(' + m + ',' + s + ',1-(' + p + '))';
      if (tail === 'C') return '[normal_icdf(' + m + ',' + s + ',(1-(' + p + '))/2),normal_icdf(' + m + ',' + s + ',(1+(' + p + '))/2)]';
      return 'normal_icdf(' + m + ',' + s + ',' + p + ')';
    }
    case 'poissonPDf': need(2); return 'evalf(poisson(' + A[1] + ',' + A[0] + '))';
    case 'poissonCDf': need(3); return 'evalf(poisson_cdf(' + A[2] + ',' + A[0] + ',' + A[1] + '))';
    case 'geoPDf': need(2); return '((' + A[1] + ')*(1-(' + A[1] + '))^((' + A[0] + ')-1))';
    case 'geoCDf': need(3); return 'sum((' + A[2] + ')*(1-(' + A[2] + '))^(cpk-1),cpk,' + A[0] + ',' + A[1] + ')';
    case 'fMin': case 'fMax': {
      need(1, 4);
      const v = varOr(1);
      const lo = n === 4 ? A[2] : '-inf', hi = n === 4 ? A[3] : 'inf';
      return (f === 'fMin' ? 'cpfmin(' : 'cpfmax(') + A[0] + ',' + v + ',' + lo + ',' + hi + ')';
    }
    case 'tanLine': need(3); return 'cptan(' + A[0] + ',' + A[1] + ',' + A[2] + ')';
    case 'normal': need(3); return 'cpnormal(' + A[0] + ',' + A[1] + ',' + A[2] + ')';
    case 'arcLen': need(4); return 'romberg(sqrt(1+diff(' + A[0] + ',' + A[1] + ')^2),' + A[1] + ',' + A[2] + ',' + A[3] + ')';
    case 'gcd': need(2); return 'gcd(' + A[0] + ',' + A[1] + ')';
    case 'lcm': need(2); return 'lcm(' + A[0] + ',' + A[1] + ')';
    case 'mod': need(2); return 'irem(' + A[0] + ',' + A[1] + ')';
    case 'mean': need(1); return 'mean(' + A[0] + ')';
    case 'median': need(1); return 'median(' + A[0] + ')';
    case 'min': return 'min(' + A.join(',') + ')';
    case 'max': return 'max(' + A.join(',') + ')';
    case 'int': need(1); return 'iPart(' + A[0] + ')';
    case 'frac': need(1); return 'fPart(' + A[0] + ')';
    case 'floor': need(1); return 'floor(' + A[0] + ')';
    case 'ceil': need(1); return 'ceil(' + A[0] + ')';
    case 'seq': need(4, 5); return 'seq(' + A.join(',') + ')';
    case 'sortA': need(1); return 'sort(' + A[0] + ')';
    case 'sortD': need(1); return 'reverse(sort(' + A[0] + '))';
    case 'getLeft': need(1); return 'left(' + A[0] + ')';
    case 'getRight': need(1); return 'right(' + A[0] + ')';
    case 'toDMS': need(1); return 'evalf(' + A[0] + ')';
    case 'dms': need(1, 3); return '(' + A[0] + '+(' + (A[1] || 0) + ')/60+(' + (A[2] || 0) + ')/3600)';
    case 'constn': need(1); return 'n_' + A[0];
    default:
      if (ctx.userFuncs.has(f)) return f + '(' + A.join(',') + ')';
      throw new TranslateError('Syntaxfehler');
  }
}

// Giac helper functions defined at startup
export const GIAC_PRELUDE = [
  'cpnorm(v):={ if (type(v)==DOM_LIST && type(v[0])==DOM_LIST) return sqrt(sum(map(flatten(v),t->t^2))); return l2norm(v); }',
  'cpdim(v):={ if (type(v)==DOM_LIST && size(v)>0 && type(v[0])==DOM_LIST) return [rowdim(v),coldim(v)]; return size(v); }',
  'cpismat(v):=(type(v)==DOM_LIST && size(v)>0 && type(v[0])==DOM_LIST)',
  'cpflat(v):={ if (cpismat(v)) { if (coldim(v)==1) return transpose(v)[0]; if (rowdim(v)==1) return v[0]; } return v; }',
  'cpshape(v,r):={ if (cpismat(v) && coldim(v)==1) return transpose([r]); if (cpismat(v) && rowdim(v)==1) return [r]; return r; }',
  'cpcross(a,b):=cpshape(a,cross(cpflat(a),cpflat(b)))',
  'cpunit(a):=cpshape(a,normalize(cpflat(a)))',
  'cpswap(m,i,j):={ local r,t; r:=m; t:=r[i-1]; r[i-1]:=r[j-1]; r[j-1]:=t; return r; }',
  'cpsimp(e):={ if (size(lname(e))==0) return simplify(e); return regroup(e); }',
  'cpfrac(e):={ local r,s; if (size(lname(e))==0) return simplify(e); r:=regroup(e); s:=factor(normal(r)); if (size(string(s))<size(string(r))) return s; return r; }', // x/(2x)
  'cpfactor(e):={ if (type(e)==DOM_INT) return ifactor(e); return factor(e); }',
  'cproot(a,p,q):={ if (evalf(a)<0) return (-1)^p*(-a)^(p/q); return a^(p/q); }',
  'cpsys(L):={ if (size(L)==0) return L; return factor(L); }',
  'cptan(f,v,a):=expand(subst(diff(f,v),v,a)*(v-a)+subst(f,v,a))',
  'cpnormal(f,v,a):=expand(normal(-1/subst(diff(f,v),v,a)*(v-a)+subst(f,v,a)))',
  'cpfmin(f,v,lo,hi):={ local L,k,c,fv,best,bx; L:=solve(diff(f,v)=0,v); if(lo!=-inf){L:=append(L,lo);} if(hi!=inf){L:=append(L,hi);} best:=inf; bx:=undef; for(k:=0;k<size(L);k++){ c:=L[k]; if(evalf(c)>=evalf(lo) && evalf(c)<=evalf(hi)){ fv:=simplify(subst(f,v,c)); if(evalf(fv)<evalf(best)){best:=fv;bx:=c;} } } if(lo==-inf && angle_radian==1){ c:=limit(subst(f,v,-1/cph),cph,0,1); if(type(evalf(c))==DOM_FLOAT || c==-inf){ if(evalf(c)<evalf(best)){best:=c;bx:=-inf;} } } if(hi==inf && angle_radian==1){ c:=limit(subst(f,v,1/cph),cph,0,1); if(type(evalf(c))==DOM_FLOAT || c==-inf){ if(evalf(c)<evalf(best)){best:=c;bx:=inf;} } } return [best,bx]; }',
  'cpfmax(f,v,lo,hi):={ local L,k,c,fv,best,bx; L:=solve(diff(f,v)=0,v); if(lo!=-inf){L:=append(L,lo);} if(hi!=inf){L:=append(L,hi);} best:=-inf; bx:=undef; for(k:=0;k<size(L);k++){ c:=L[k]; if(evalf(c)>=evalf(lo) && evalf(c)<=evalf(hi)){ fv:=simplify(subst(f,v,c)); if(evalf(fv)>evalf(best)){best:=fv;bx:=c;} } } if(lo==-inf && angle_radian==1){ c:=limit(subst(f,v,-1/cph),cph,0,1); if(type(evalf(c))==DOM_FLOAT || c==inf){ if(evalf(c)>evalf(best)){best:=c;bx:=-inf;} } } if(hi==inf && angle_radian==1){ c:=limit(subst(f,v,1/cph),cph,0,1); if(type(evalf(c))==DOM_FLOAT || c==inf){ if(evalf(c)>evalf(best)){best:=c;bx:=inf;} } } return [best,bx]; }',
];
