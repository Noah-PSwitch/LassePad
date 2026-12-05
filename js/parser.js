// Tokenizer + Pratt parser shared by LassePad input ("cp" mode) and Giac output ("giac" mode).

const GREEK = 'αβγδεζηθικλμνξοπρστυφχψω';

// Functions/keywords that are kept as a whole identifier in LassePad input.
export const CP_FUNCS = new Set([
  'sin','cos','tan','asin','acos','atan','sinh','cosh','tanh','asinh','acosh','atanh',
  'ln','log','exp','sqrt','abs','root','solve','diff','lim','sum','prod','mean','median',
  'approx','simplify','expand','factor','combine','propFrac','tExpand','tCollect','expToTrig','trigToExp',
  'dotP','crossP','norm','unitV','angle','dim','augment','det','rref','swap','ref','trn','ident','rank',
  'binomialPDf','binomialCDf','invBinomialCDf','normPDf','normCDf','invNormCDf','poissonPDf','poissonCDf',
  'geoPDf','geoCDf','nCr','nPr','fMin','fMax','tanLine','normal','gcd','lcm','mod','getLeft','getRight',
  'toDMS','dms','constn','int','frac','floor','ceil','min','max','arcLen','seq','sortA','sortD',
]);
export const CP_KEYWORDS = new Set(['and','or','not','xor','Ans','pi','inf','Define','Clear_a_z']);

const isLetter = (c) => /[A-Za-z_]/.test(c) || GREEK.includes(c) || c === 'θ' || c === 'ℯ';
const isDigit = (c) => c >= '0' && c <= '9';

/**
 * Tokenize a string.
 * opts.mode: 'cp' | 'giac'
 * opts.isName(name): true if a multi-letter identifier is a known name (cp mode only)
 */
export function tokenize(src, opts = {}) {
  const mode = opts.mode || 'cp';
  const isName = opts.isName || (() => false);
  const toks = [];
  let i = 0;
  const push = (type, v) => toks.push({ type, v });
  while (i < src.length) {
    let c = src[i];
    if (c === ' ' || c === '\n' || c === '\t') { i++; continue; }
    // numbers
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] || ''))) {
      let j = i;
      while (j < src.length && (isDigit(src[j]) || src[j] === '.')) j++;
      if (mode === 'cp' && src.slice(i, j).split('.').length > 2) throw new SyntaxError('Zahl');
      const expCh = src[j];
      if ((expCh === 'ᴇ' || (mode === 'giac' && (expCh === 'e' || expCh === 'E'))) ) {
        let k = j + 1;
        if (src[k] === '+' || src[k] === '-' || src[k] === '−') k++;
        if (isDigit(src[k] || '')) {
          while (k < src.length && isDigit(src[k])) k++;
          j = k;
        }
      }
      push('num', src.slice(i, j).replace('ᴇ', 'e').replace('−', '-'));
      i = j;
      continue;
    }
    if (c === 'ᴇ') { // EXP without leading mantissa: 1ᴇ...
      let k = i + 1; if (src[k] === '+' || src[k] === '-' || src[k] === '−') k++;
      let s = k; while (k < src.length && isDigit(src[k])) k++;
      push('num', '1e' + src.slice(i + 1, k).replace('−', '-')); i = k; continue;
    }
    if (c === '"') {
      let j = src.indexOf('"', i + 1); if (j < 0) j = src.length;
      push('str', src.slice(i + 1, j)); i = j + 1; continue;
    }
    if (isLetter(c)) {
      let j = i;
      if (c === 'ℯ') { j = i + 1; }
      else {
        while (j < src.length && (isLetter(src[j]) || isDigit(src[j])) && src[j] !== 'ℯ') j++;
      }
      let name = src.slice(i, j);
      i = j;
      // inverse trig: sin⁻¹
      if (src.startsWith('⁻¹', i) && /^(sin|cos|tan|sinh|cosh|tanh)$/.test(name)) {
        name = 'a' + name; i += 2;
      }
      if (mode === 'giac' || name.length === 1 || CP_FUNCS.has(name) || CP_KEYWORDS.has(name) || isName(name)) {
        pushName(name);
      } else {
        // try to split: known prefix name? else single letters (LassePad: ab = a·b)
        splitName(name);
      }
      continue;
    }
    // multi-char operators
    const two = src.slice(i, i + 2);
    if (two === '⁻¹') { push('op', '^'); push('lp', '('); push('op', '-'); push('num', '1'); push('rp', ')'); i += 2; continue; }
    if (two === ':=') { push('op', ':='); i += 2; continue; }
    if (two === '<=' || two === '>=' || two === '!=' || two === '==' || two === '->') {
      push('op', two === '==' ? '=' : two); i += 2; continue;
    }
    switch (c) {
      case '+': push('op', '+'); break;
      case '-': case '−': case '‐': push('op', '-'); break;
      case '*': case '×': case '·': push('op', '*'); break;
      case '/': case '÷': push('op', '/'); break;
      case '^': push('op', '^'); break;
      case '²': push('op', '^'); push('num', '2'); break;
      case '³': push('op', '^'); push('num', '3'); break;
      case '=': push('op', '='); break;
      case '≠': push('op', '!='); break;
      case '<': push('op', '<'); break;
      case '>': push('op', '>'); break;
      case '≤': push('op', '<='); break;
      case '≥': push('op', '>='); break;
      case '⇒': push('op', '⇒'); break;
      case '|': push('op', '|'); break;
      case '!': push('post', '!'); break;
      case '°': push('post', '°'); break;
      case 'ʳ': push('post', 'ʳ'); break;
      case '(': push('lp', '('); break;
      case ')': push('rp', ')'); break;
      case '[': push('lb', '['); break;
      case ']': push('rb', ']'); break;
      case '{': push('lc', '{'); break;
      case '}': push('rc', '}'); break;
      case ',': push('comma', ','); break;
      case ';': push('comma', ','); break;
      case 'π': push('id', 'pi'); break;
      case '∞': push('id', 'inf'); break;
      case '√': push('id', 'sqrt'); break;
      case '∫': push('id', '∫'); break;
      case 'Σ': push('id', 'Σ'); break;
      case 'Π': push('id', 'Π'); break;
      case '%': push('post', '%'); break;
      default:
        throw new SyntaxError('Unbekanntes Zeichen ' + c);
    }
    i++;
  }
  return toks;

  function pushName(name) {
    if (name === 'and' || name === 'or' || name === 'xor') return push('op', name);
    push('id', name);
  }
  function splitName(name) {
    // longest known prefix first (e.g. "sinx" -> sin x)
    let k = 0;
    while (k < name.length) {
      let found = null;
      for (let L = name.length - k; L >= 2; L--) {
        const sub = name.slice(k, k + L);
        if (CP_FUNCS.has(sub) || isName(sub)) { found = sub; break; }
      }
      if (found) { pushName(found); k += found.length; }
      else {
        // letter followed by digits stays together (a1)
        let j = k + 1;
        while (j < name.length && (isDigit(name[j]) || name[j] === '_')) j++;
        pushName(name.slice(k, j)); k = j;
      }
    }
  }
}

/* ---------------- Parser ---------------- */
// AST: {t:'num',v} {t:'id',v} {t:'str',v} {t:'call',f,args} {t:'bin',op,a,b,imp?} {t:'neg',a}
//      {t:'post',op,a} {t:'list',items} {t:'vec',items} {t:'not',a}

const BP = { '⇒': 1, ':=': 1, '|': 2, 'or': 3, 'xor': 3, 'and': 4, '=': 5, '!=': 5, '<': 5, '>': 5, '<=': 5, '>=': 5,
  '->': 0.5, '+': 6, '-': 6, '*': 7, '/': 7, '^': 9 };

export function parse(src, opts = {}) {
  const toks = tokenize(src, opts);
  const isFunc = opts.isFunc || (() => true);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const autoClose = opts.autoClose !== false;

  function expect(type) {
    const t = next();
    if (!t) { if (autoClose) return null; throw new SyntaxError('Unerwartetes Ende'); }
    if (t.type !== type) throw new SyntaxError('Erwartet ' + type);
    return t;
  }

  function startsPrimary(t) {
    return t && (t.type === 'num' || t.type === 'id' || t.type === 'lp' || t.type === 'lb' || t.type === 'lc' || t.type === 'str');
  }

  function parseExpr(minBp = 0) {
    let left = parsePrefix();
    for (;;) {
      const t = peek();
      if (!t) break;
      if (t.type === 'post') {
        if (10 < minBp) break;
        next(); left = { t: 'post', op: t.v, a: left }; continue;
      }
      if (t.type === 'op') {
        const bp = BP[t.v];
        if (bp === undefined || bp < minBp || (bp === minBp && t.v !== '^')) break;
        next();
        if (t.v === '^') {
          const right = parseExpr(9); // right assoc, allows unary
          left = { t: 'bin', op: '^', a: left, b: right };
        } else {
          const right = parseExpr(bp + 0.01);
          left = { t: 'bin', op: t.v, a: left, b: right };
        }
        continue;
      }
      // Matrix rows "[1,2][3,4]" are not a product
      if (t.type === 'lb' && left.t === 'vec') break;
      if (opts.implicit !== false && startsPrimary(t)) {
        // implicit multiplication, same binding as '*'
        if (7 < minBp || (7 === minBp)) break;
        const right = parseExpr(7.01);
        left = { t: 'bin', op: '*', a: left, b: right, imp: true };
        continue;
      }
      break;
    }
    return left;
  }

  function parseArgs(closeType) {
    const args = [];
    if (peek() && peek().type === closeType) { next(); return args; }
    if (!peek()) return args;
    for (;;) {
      args.push(parseExpr(0));
      const t = peek();
      if (!t) break; // auto close
      if (t.type === 'comma') { next(); continue; }
      if (t.type === closeType) { next(); break; }
      // Matrix rows: [[1,2][3,4]]
      if (closeType === 'rb' && t.type === 'lb') continue;
      throw new SyntaxError('Klammerfehler');
    }
    return args;
  }

  function parsePrefix() {
    const t = next();
    if (!t) throw new SyntaxError('Unerwartetes Ende');
    switch (t.type) {
      case 'num': return { t: 'num', v: t.v };
      case 'str': return { t: 'str', v: t.v };
      case 'op':
        if (t.v === '-') return { t: 'neg', a: parseExpr(8) };
        if (t.v === '+') return parseExpr(8);
        throw new SyntaxError('Syntax');
      case 'lp': {
        const e = parseExpr(0);
        const c = peek();
        if (c && c.type === 'comma') { // tuple -> treat as sequence list
          next(); const rest = parseArgs('rp'); return { t: 'seq', items: [e, ...rest] };
        }
        expect('rp');
        return { t: 'paren', a: e };
      }
      case 'lb': return { t: 'vec', items: parseArgs('rb') };
      case 'lc': return { t: 'list', items: parseArgs('rc') };
      case 'id': {
        const n = peek();
        if (t.v === 'not') return { t: 'not', a: parseExpr(4.5) };
        if (n && n.type === 'lp' && isFunc(t.v)) {
          next();
          return { t: 'call', f: t.v, args: parseArgs('rp') };
        }
        return { t: 'id', v: t.v };
      }
      default:
        throw new SyntaxError('Syntax');
    }
  }

  const ast = parseExpr(0);
  if (p < toks.length) throw new SyntaxError('Syntax');
  return ast;
}

export const stripParen = (n) => { while (n && n.t === 'paren') n = n.a; return n; };
