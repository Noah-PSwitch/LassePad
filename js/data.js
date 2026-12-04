// Menu, keyboard and catalog definitions (German UI)

const c = (label, ins = label + '(') => ({ label, ins });
const off = (label, sub) => ({ label, disabled: true, sub });
const SEP = { sep: true };
const g = (label, graph) => ({ label, graph });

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
  { label: 'Berechnungen', sub: [c('dim'), c('det'), c('norm'), c('rank'), c('ref'), c('rref'), off('eigVl'), off('eigVc'), off('LU'), off('QR'), c('swap')] },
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
    { label: 'Rückgängig/Wdh.', action: 'undo' }, SEP,
    { label: 'Ausschneiden', action: 'cut' },
    { label: 'Kopieren', action: 'copy' },
    { label: 'Einfügen', action: 'paste' },
    { label: 'Alles auswählen', action: 'selectAll' }, SEP,
    { label: 'Löschen', action: 'deleteLine' },
    { label: 'Lösche alle Variablen', action: 'clearVars' },
    { label: 'Alles löschen', action: 'clearAll' },
  ],
  action: actionMenu(false),
  interactive: actionMenu(true),

  /* Grafik & Tabelle (g: command in graph.js) */
  gFile: [off('Grafikspeicher öffnen'), off('Grafikspeicher speichern')],
  gEdit: [
    { label: 'Rückgängig/Wdh.', action: 'undo' }, SEP,
    { label: 'Ausschneiden', action: 'cut' },
    { label: 'Kopieren', action: 'copy' },
    { label: 'Einfügen', action: 'paste' },
    { label: 'Alles auswählen', action: 'selectAll' }, SEP,
    g('Alles löschen', 'clearSheets'),
  ],
  gType: [{ label: 'y=Typ', action: 'noop' }, off('r=Typ'), off('ParamTyp'), off('x=Typ'), off('Ungleichung', []), off('SchattTyp')],
  gMoreEd: [off('Dynam.Grafik'), off('Integriert', []), { label: 'Blatt', sub: [g('Blatt löschen', 'clearSheet')] }],
  gEditGr: [g('Alles löschen', 'clearGraph')],
  gZoom: [
    g('Box', 'box'), off('Faktor'), g('Vergrößern', 'zin'), g('Verkleinern', 'zout'), SEP,
    g('Auto', 'auto'), g('Quadratisch', 'square'), g('Vorheriges', 'prev'), g('Initialisieren', 'init'),
  ],
  gAna: [
    g('Verfolgen', 'trace'),
    { label: 'Skizze', sub: [g('Tangente', 'tangent'), g('Normale', 'normal')] },
    { label: 'Grafische Lösung', sub: [
      { label: 'x/y-Berech.', sub: [g('x berechnen', 'xcal'), g('y berechnen', 'ycal')] },
      g('Nullstelle', 'root'), g('Minimum', 'min'), g('Maximum', 'max'), g('fMin', 'fMin'), g('fMax', 'fMax'),
      g('y-Achsen-Schnittpkt.', 'yint'), g('Schnittpunkt', 'inter'),
      { label: 'Integral', sub: [g('∫dx', 'int'), g('∫dx Nullstelle', 'intRoot'), g('∫dx Schnittpunkt', 'intInter')] },
      g('Wendepunkt', 'infl'), off('Punkte-Abstand'), off('π∫(f(x))²dx'),
    ] },
    off('Variieren'),
  ],
  gMoreGr: [off('Dynam.Grafik'), g('Neu zeichnen', 'redraw')],
  gEditTb: [g('Alles löschen', 'clearTable')],
  gFact: [g('Löschen', 'rowDel'), g('Einfügen', 'rowIns'), g('Hinzufügen', 'rowAdd')],
  gGraph: [g('Grafik zeichnen', 'draw')],
  gMoreTb: [g('Tabelle neu', 'retable')],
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
    [{ l: '<span class="kcond kline">Line</span>', act: 'line' }, { l: '<span class="kfr"><i class="kb"></i><i class="kw"></i></span>', tpl: 'frac' }, { l: '√<i class="kb"></i>', tpl: 'sqrt' }, K('<i>π</i>', 'π'), K('<b>➔</b>', '⇒')],
    [{ l: '<i class="kw"></i><sup><i class="kb ks"></i></sup>', tpl: 'pow' }, { l: '<b><i>e</i></b><sup><i class="kb ks"></i></sup>', tpl: 'exp' }, K('ln', 'ln('), { l: 'log<sub><i class="kb ks"></i></sub><i class="kw"></i>', tpl: 'logb' }, { l: '<sup><i class="kb ks"></i></sup>√<i class="kw"></i>', tpl: 'root' }],
    [K('|<i class="kb"></i>|', 'abs('), { l: 'x<sup>2</sup>', tpl: 'pow2' }, { l: 'x<sup>−1</sup>', tpl: 'powm1' }, K('<span class="ksm">log<sub>10</sub>(<i class="kb ks"></i>)</span>', 'log('), K('<span class="ksm">solve(</span>', 'solve(')],
    [NOOP('<i class="kb"></i><i class="kw"></i><i class="kw"></i>'), K('<span class="ksm">toDMS</span>', 'toDMS('), { l: '{<span class="kfr"><i class="kb"></i><i class="kw"></i></span>', act: 'sys' }, K('{ }', '{', '}'), K('( )', '(', ')')],
    [K('sin', 'sin('), K('cos', 'cos('), K('tan', 'tan('), K('<sup>°</sup>', '°'), K('<sup>r</sup>', 'ʳ')],
  ],
  Math2: [
    [{ l: '<span class="kcond kline">Line</span>', act: 'line' }, { l: '<span class="kfr"><i class="kb"></i><i class="kw"></i></span>', tpl: 'frac' }, { l: '√<i class="kb"></i>', tpl: 'sqrt' }, K('<i>π</i>', 'π'), K('<b>➔</b>', '⇒')],
    [{ l: '<i class="kw"></i><sup><i class="kb ks"></i></sup>', tpl: 'pow' }, { l: '<b><i>e</i></b><sup><i class="kb ks"></i></sup>', tpl: 'exp' }, K('ln', 'ln('), K('<i>i</i>', 'i'), K('∞', '∞')],
    [K('|<i class="kb"></i>|', 'abs('), K('<span class="kfr kfrt"><span>d</span><span>d<i class="kw ks"></i></span></span><i class="kb ks"></i>', 'diff('), K('<span class="kfr kfrt"><span>d²</span><span>d<i class="kw ks"></i><sup>2</sup></span></span><i class="kb ks"></i>', 'diff(', [',x,2', ')']), K('∫<sub>□</sub><sup>□</sup><i class="kb ks"></i>', '∫('), K('<span class="kfr kfrt"><span>lim</span><span style="font-size:8px">□→□</span></span>', 'lim(')],
    [{ l: '<span class="kmat">[<i class="kb"></i><i class="kw"></i>]</span>', act: 'mat12' }, { l: '<span class="kmat">[<span class="kfr"><i class="kb"></i><i class="kw"></i></span>]</span>', act: 'mat21' }, { l: '<span class="kmat">[<span class="kfr"><span><i class="kb"></i><i class="kw"></i></span><span><i class="kw"></i><i class="kw"></i></span></span>]</span>', act: 'mat22' }, K('Σ<i class="kb ks"></i>', 'Σ('), K('Π<i class="kb ks"></i>', 'Π(')],
    [K('sin', 'sin('), K('cos', 'cos('), K('tan', 'tan('), K('<i>θ</i>', 'θ'), K('<i>t</i>', 't')],
  ],
  Math3: [
    [K('=', '='), K('≠', '≠'), K('&lt;', '<'), K('&gt;', '>'), K('≤', '≤')],
    [K('≥', '≥'), K('<span class="ksm">and</span>', ' and '), K('<span class="ksm">or</span>', ' or '), K('|', '|'), K(',', ',')],
    [K('<span class="ksm">Define</span>', 'Define '), K('<span class="ksm">approx(</span>', 'approx('), K('<span class="kxs">simplify(</span>', 'simplify('), K('<span class="ksm">expand(</span>', 'expand('), K('<span class="ksm">factor(</span>', 'factor(')],
    [K('<span class="ksm">fMin(</span>', 'fMin('), K('<span class="ksm">fMax(</span>', 'fMax('), K('<span class="kxs">tanLine(</span>', 'tanLine('), K('<span class="kxs">normal(</span>', 'normal('), K('<span class="kxs">getRight(</span>', 'getRight(')],
    [K('[', '['), K(']', ']'), K('{', '{'), K('}', '}'), K('"', '"')],
  ],
  Trig: [
    [{ l: '<span class="kcond kline">Line</span>', act: 'line' }, { l: '<span class="kfr"><i class="kb"></i><i class="kw"></i></span>', tpl: 'frac' }, { l: '√<i class="kb"></i>', tpl: 'sqrt' }, K('<i>π</i>', 'π'), K('<b>➔</b>', '⇒')],
    [K('sin', 'sin('), K('cos', 'cos('), K('tan', 'tan('), K('<i>i</i>', 'i'), K('∞', '∞')],
    [K('sin<sup>−1</sup>', 'sin⁻¹('), K('cos<sup>−1</sup>', 'cos⁻¹('), K('tan<sup>−1</sup>', 'tan⁻¹('), K('<i>θ</i>', 'θ'), K('<i>t</i>', 't')],
    [K('sinh', 'sinh('), K('cosh', 'cosh('), K('tanh', 'tanh('), K('<sup>°</sup>', '°'), K('<sup>r</sup>', 'ʳ')],
    [K('<span class="ksm">sinh<sup>−1</sup></span>', 'sinh⁻¹('), K('<span class="ksm">cosh<sup>−1</sup></span>', 'cosh⁻¹('), K('<span class="ksm">tanh<sup>−1</sup></span>', 'tanh⁻¹('), { l: '<i class="kw"></i><sup><i class="kb ks"></i></sup>', tpl: 'pow' }, NOOP('')],
  ],
  Var: [
    ['a', 'b', 'c', 'd', 'e', 'f'].map((v) => ({ v })),
    ['g', 'h', 'i', 'j', 'k', 'l'].map((v) => ({ v })),
    ['m', 'n', 'o', 'p', 'q', 'r'].map((v) => ({ v })),
    ['s', 't', 'u', 'v', 'w', 'x'].map((v) => ({ v })),
    [{ v: 'y' }, { v: 'z' }, K('( )', '(', ')'), K(',', ','), K('<b>➔</b>', '⇒'), { l: '<span class="kxs" style="font-weight:700">CAPS</span>', act: 'varcaps' }],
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
  'sortD(', 'sum(', 'swap(', 'tan(', 'tanh(', 'tanLine(', 'tCollect(', 'tExpand(', 'trigToExp(', 'trn(', 'unitV(',
];
