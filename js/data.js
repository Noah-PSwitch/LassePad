// Menu, keyboard and catalog definitions (German UI)

const c = (label, ins = label + '(') => ({ label, ins });
const off = (label, sub) => ({ label, disabled: true, sub });
const SEP = { sep: true };

const umformungen = [
  c('approx'), SEP,
  c('simplify'), c('expand'),
  { label: 'faktoris', sub: [c('factor'), off('rFactor'), off('factorOut')] },
  c('combine'), off('collect'), SEP,
  c('tExpand'), c('tCollect'), c('expToTrig'), c('trigToExp'), SEP,
  { label: 'Brüche', sub: [c('propFrac'), off('toFrac')] },
  { label: 'DMS', sub: [off('toDMS'), off('DMS')] },
];

const berechnungen = [
  c('diff'), off('impDiff'), c('∫', '∫('), c('lim'), c('Σ', 'Σ('), c('Π', 'Π('), SEP,
  c('tanLine'), c('normal'), c('arcLen'), SEP,
  c('fMin'), c('fMax'), SEP,
  c('gcd'), c('lcm'), c('mod'), SEP,
  c('nPr'), c('nCr'),
];

const liste = [
  { label: 'Erstellen', sub: [c('seq'), off('augment'), off('fill'), off('subList'), off('shift'), off('rotate'), c('sortA'), c('sortD'), off('listToMat'), off('matToList')] },
  { label: 'Statistik', sub: [c('min'), c('max'), c('mean'), c('median'), off('mode'), off('Q1'), off('Q3'), off('percentile'), off('stdDev'), off('variance')] },
  { label: 'Berechnungen', sub: [c('sum'), c('prod'), off('cuml'), off('ΔList'), off('percent'), off('polyEval'), off('sequence'), off('sumSeq')] },
];

const matrix = [
  { label: 'Erstellen', sub: [c('trn'), c('augment'), c('ident'), off('fill'), off('subMat'), off('diag'), off('listToMat'), off('matToList')] },
  { label: 'Berechnungen', sub: [c('dim'), c('det'), c('norm'), c('rank'), c('ref'), c('rref'), off('eigVl'), off('eigVc'), off('LU'), off('QR'), off('swap')] },
  off('Zeilen&Spalten'),
];

const vektor = [
  c('augment'), off('fill'), c('dim'), c('unitV'), SEP,
  c('angle'), c('norm'), SEP,
  c('crossP'), c('dotP'), SEP,
  off('toRect'), off('toPol'), off('toSph'), off('toCyl'),
];

const gleichungen = [
  c('solve'), off('dSolve'), SEP,
  off('rewrite'), off('exchange'), off('eliminate'), off('absExpand'), off('andConnect'), c('getRight'), c('getLeft'), SEP,
  { label: 'Logik', sub: [{ label: 'and', ins: ' and ' }, { label: 'or', ins: ' or ' }, { label: 'xor', ins: ' xor ' }, { label: 'not', ins: 'not ' }] },
];

const verteilung = [
  { label: 'Fortlaufend', sub: [c('normPDf'), c('normCDf'), off('tPDf'), off('tCDf'), off('chiPDf'), off('chiCDf'), off('fPDf'), off('fCDf')] },
  { label: 'Diskret', sub: [c('binomialPDf'), c('binomialCDf'), c('poissonPDf'), c('poissonCDf'), c('geoPDf'), c('geoCDf'), off('hypergeoPDf'), off('hypergeoCDf')] },
  { label: 'Umkehrfkt.', sub: [c('invNormCDf'), off('invTCDf'), off('invChiCDf'), off('invFCDf'), c('invBinomialCDf'), off('invPoissonCDf'), off('invGeoCDf'), off('invHypergeoCDf')] },
];

const finanz = ['Einfacher Zins', 'Zinseszins', 'Geldfluß', 'Amortisation/Tilgung', 'Zinsumwandlung', 'Kosten/Verk/Gewinn', 'dayCount', 'Wertpapierberechnung'].map((l) => off(l));

function actionMenu(interactive) {
  return [
    { label: 'Umformungen', sub: umformungen },
    off('Weiterführend', []),
    { label: 'Berechnungen', sub: berechnungen },
    off('Komplex', []),
    { label: 'Liste', sub: liste },
    { label: 'Matrix', sub: matrix },
    { label: 'Vektor', sub: vektor },
    { label: '(Un-)Gleichungen', sub: gleichungen },
    { label: 'Manuell', sub: interactive
      ? [off('arrange'), off('replace'), off('invert'), off('apply')]
      : [off('arrange'), off('replace'), off('invert'), { label: 'Clear_a_z', ins: 'Clear_a_z' }] },
    { label: 'Verteilungsfunktionen', sub: verteilung },
    { label: 'Finanzmath', disabled: true, sub: finanz },
    interactive ? { label: 'Define', action: 'define' } : off('Befehle', []),
  ];
}

export const MENUS = {
  settings: [
    off('Variablenverwaltung'), SEP,
    { label: 'Grundformat', action: 'basicFormat' },
    off('Grafikformat'), off('Geometrieformat'), off('Spezielles Format'), SEP,
    { label: 'Standardeinstellungen', action: 'defaults' },
  ],
  edit: [
    off('Rückgängig/Wiederh.'), SEP,
    { label: 'Ausschneiden', action: 'cut' },
    { label: 'Kopieren', action: 'copy' },
    { label: 'Einfügen', action: 'paste' },
    off('Alles auswählen'), SEP,
    { label: 'Alles löschen', action: 'clearAll' },
  ],
  action: actionMenu(false),
  interactive: actionMenu(true),
};

/* ---------------- Soft keyboards ---------------- */
const BOTTOM = [
  { l: '<span class="kbs">🡐</span>', act: 'bs' },
  { l: '<span class="kico kcopy"></span>', act: 'copy' },
  { l: '<span class="kico kpaste"></span>', act: 'paste' },
  { l: '<span class="kcond">Ans</span>', ins: ['Ans'] },
  { l: '<span class="kcond">EXE</span>', act: 'exe' },
];

const K = (l, ins, after) => ({ l, ins: Array.isArray(ins) ? ins : [ins], after: after ? (Array.isArray(after) ? after : [after]) : [] });
const NOOP = (l) => ({ l, act: 'noop' });

export const KEYBOARDS = {
  Math1: [
    [NOOP('<span class="kcond kline">Line</span>'), K('<span class="kfr"><i class="kb"></i><i class="kw"></i></span>', '/'), K('√<i class="kb"></i>', '√('), K('<i>π</i>', 'π'), K('<b>➔</b>', '⇒')],
    [K('<i class="kw"></i><sup><i class="kb ks"></i></sup>', '^('), K('<b><i>e</i></b><sup><i class="kb ks"></i></sup>', ['ℯ', '^(']), K('ln', 'ln('), K('log<sub><i class="kb ks"></i></sub><i class="kw"></i>', 'log('), K('<sup><i class="kb ks"></i></sup>√<i class="kw"></i>', 'root(')],
    [K('|<i class="kb"></i>|', 'abs('), K('x<sup>2</sup>', '²'), K('x<sup>−1</sup>', '⁻¹'), K('<span class="ksm">log<sub>10</sub>(<i class="kb ks"></i>)</span>', 'log('), K('<span class="ksm">solve(</span>', 'solve(')],
    [NOOP('<i class="kb"></i><i class="kw"></i><i class="kw"></i>'), K('<span class="ksm">toDMS</span>', 'toDMS('), K('{<span class="kfr"><i class="kb"></i><i class="kw"></i></span>', ['{'], [',', '}']), K('{ }', '{', '}'), K('( )', '(', ')')],
    [K('sin', 'sin('), K('cos', 'cos('), K('tan', 'tan('), K('<sup>°</sup>', '°'), K('<sup>r</sup>', 'ʳ')],
  ],
  Math2: [
    [K('<span class="kfr kfrt"><span>d</span><span>d<i class="kw ks"></i></span></span>', 'diff('), K('<span class="kfr kfrt"><span>d²</span><span>d<i class="kw ks"></i><sup>2</sup></span></span>', 'diff(', [',x,2', ')']), K('∫<i class="kb"></i>', '∫('), K('∫<sub>□</sub><sup>□</sup>', '∫(', [',x,', ',', ')']), K('<span class="ksm">lim</span>', 'lim(')],
    [K('Σ', 'Σ('), K('Π', 'Π('), K('<i>i</i>', 'i'), K('∞', '∞'), K('!', '!')],
    [K('[<i class="kb"></i> <i class="kw"></i>]', '[', [',', ']']), K('<span class="kmat">[<span class="kfr"><i class="kb"></i><i class="kw"></i></span>]</span>', '[[', ['][', ']]']), K('<span class="kmat">[<span class="kfr"><span><i class="kb"></i><i class="kw"></i></span><span><i class="kw"></i><i class="kw"></i></span></span>]</span>', '[[', [',', '][', ',', ']]']), K('<span class="ksm">dotP(</span>', 'dotP('), K('<span class="ksm">crossP(</span>', 'crossP(')],
    [K('<span class="ksm">norm(</span>', 'norm('), K('<span class="ksm">unitV(</span>', 'unitV('), K('<span class="ksm">angle(</span>', 'angle('), K('<span class="ksm">det(</span>', 'det('), K('<span class="ksm">rref(</span>', 'rref(')],
    [K('<span class="ksm">nCr(</span>', 'nCr('), K('<span class="ksm">nPr(</span>', 'nPr('), K('<span class="kxs">binomial<br>PDf(</span>', 'binomialPDf('), K('<span class="kxs">binomial<br>CDf(</span>', 'binomialCDf('), K('<span class="kxs">norm<br>CDf(</span>', 'normCDf(')],
  ],
  Math3: [
    [K('=', '='), K('≠', '≠'), K('&lt;', '<'), K('&gt;', '>'), K('≤', '≤')],
    [K('≥', '≥'), K('<span class="ksm">and</span>', ' and '), K('<span class="ksm">or</span>', ' or '), K('|', '|'), K(',', ',')],
    [K('<span class="ksm">Define</span>', 'Define '), K('<span class="ksm">approx(</span>', 'approx('), K('<span class="kxs">simplify(</span>', 'simplify('), K('<span class="ksm">expand(</span>', 'expand('), K('<span class="ksm">factor(</span>', 'factor(')],
    [K('<span class="ksm">fMin(</span>', 'fMin('), K('<span class="ksm">fMax(</span>', 'fMax('), K('<span class="kxs">tanLine(</span>', 'tanLine('), K('<span class="kxs">normal(</span>', 'normal('), K('<span class="kxs">getRight(</span>', 'getRight(')],
    [K('[', '['), K(']', ']'), K('{', '{'), K('}', '}'), K('"', '"')],
  ],
  Trig: [
    [K('sin', 'sin('), K('cos', 'cos('), K('tan', 'tan('), K('<sup>°</sup>', '°'), K('<sup>r</sup>', 'ʳ')],
    [K('sin<sup>−1</sup>', 'sin⁻¹('), K('cos<sup>−1</sup>', 'cos⁻¹('), K('tan<sup>−1</sup>', 'tan⁻¹('), K('<i>π</i>', 'π'), K('<i>θ</i>', 'θ')],
    [K('sinh', 'sinh('), K('cosh', 'cosh('), K('tanh', 'tanh('), K('<span class="kxs">tExpand(</span>', 'tExpand('), K('<span class="kxs">tCollect(</span>', 'tCollect(')],
    [K('<span class="ksm">sinh<sup>−1</sup></span>', 'sinh⁻¹('), K('<span class="ksm">cosh<sup>−1</sup></span>', 'cosh⁻¹('), K('<span class="ksm">tanh<sup>−1</sup></span>', 'tanh⁻¹('), NOOP(''), NOOP('')],
    [NOOP(''), NOOP(''), NOOP(''), NOOP(''), NOOP('')],
  ],
  Var: [
    [K('<b><i>x</i></b>', 'x'), K('<b><i>y</i></b>', 'y'), K('<b><i>z</i></b>', 'z'), K('<i>t</i>', 't'), K('<i>θ</i>', 'θ')],
    [K('<i>a</i>', 'a'), K('<i>b</i>', 'b'), K('<i>c</i>', 'c'), K('<i>d</i>', 'd'), K('<i>n</i>', 'n')],
    [K('<i>f</i>', 'f'), K('<i>g</i>', 'g'), K('<i>h</i>', 'h'), K('<i>k</i>', 'k'), K('<i>r</i>', 'r')],
    [K('<i>s</i>', 's'), K('<i>u</i>', 'u'), K('<i>v</i>', 'v'), K('<i>w</i>', 'w'), K('<i>p</i>', 'p')],
    [K('<i>λ</i>', 'λ'), K('<i>μ</i>', 'μ'), K('<i>σ</i>', 'σ'), K('<i>α</i>', 'α'), K('<i>β</i>', 'β')],
  ],
};
export const BOTTOM_ROW = BOTTOM;

export const ABC_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '−'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', '@'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';', ':'],
  ['⇧', 'z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', 'CAPS'],
];
export const GREEK_ROWS = [
  ['α', 'β', 'γ', 'δ', 'ε', 'ζ', 'η', 'θ', 'ι', 'κ', 'λ'],
  ['μ', 'ν', 'ξ', 'ο', 'π', 'ρ', 'σ', 'τ', 'υ', 'φ', 'χ'],
  ['ψ', 'ω', '', '', '', '', '', '', '', '', ''],
  ['⇧', '', '', '', '', '', '', '', '', '', 'CAPS'],
];
export const SYMBOL_ROWS = [
  ['(', ')', '[', ']', '{', '}', '<', '>', '=', '≠', '≤'],
  ['≥', '+', '−', '×', '÷', '^', '!', '"', "'", '_', '%'],
  ['°', '|', '&', '#', '$', '?', '~', '∠', '→', '⇒', '∞'],
  ['⇧', '·', '√', 'π', 'ℯ', '∫', 'Σ', 'Π', ',', '.', 'CAPS'],
];

// Catalog: commands available in this version (alphabetical, command names)
export const CATALOG = [
  'abs(', 'angle(', 'approx(', 'arcLen(', 'augment(', 'binomialCDf(', 'binomialPDf(', 'ceil(', 'Clear_a_z', 'combine(', 'cos(', 'cosh(',
  'crossP(', 'Define ', 'det(', 'diff(', 'dim(', 'dotP(', 'expand(', 'expToTrig(', 'factor(', 'floor(', 'fMax(', 'fMin(', 'frac(',
  'gcd(', 'geoCDf(', 'geoPDf(', 'getLeft(', 'getRight(', 'ident(', 'int(', 'invBinomialCDf(', 'invNormCDf(', 'lcm(', 'lim(', 'ln(',
  'log(', 'max(', 'mean(', 'median(', 'min(', 'mod(', 'nCr(', 'norm(', 'normal(', 'normCDf(', 'normPDf(', 'nPr(', 'poissonCDf(',
  'poissonPDf(', 'prod(', 'propFrac(', 'rank(', 'ref(', 'root(', 'rref(', 'seq(', 'simplify(', 'sin(', 'sinh(', 'solve(', 'sortA(',
  'sortD(', 'sum(', 'tan(', 'tanh(', 'tanLine(', 'tCollect(', 'tExpand(', 'trigToExp(', 'trn(', 'unitV(',
];
