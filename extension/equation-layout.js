// Separate two-dimensional structures before sending their individual lines to text OCR.
function equationBounds(glyphs) {
  return {
    left: Math.min(...glyphs.map(g => g.left)), right: Math.max(...glyphs.map(g => g.right)),
    top: Math.min(...glyphs.map(g => g.top)), bottom: Math.max(...glyphs.map(g => g.bottom)),
  };
}

function equationBands(glyphs, start, end, maxGap) {
  const bands = [];
  for (const glyph of [...glyphs].sort((a, b) => a[start] - b[start])) {
    const last = bands.at(-1);
    if (!last || glyph[start] - last.end > maxGap) {
      bands.push({ end: glyph[end], glyphs: [glyph] });
    } else {
      last.end = Math.max(last.end, glyph[end]);
      last.glyphs.push(glyph);
    }
  }
  return bands.map(band => band.glyphs);
}

function matrixDelimiter(glyph, ink, width) {
  if (glyph.height < 24 || glyph.width > glyph.height * 0.55 || glyph.width < 3) return null;
  function row(fraction) {
    const y = glyph.top + Math.round((glyph.height - 1) * fraction);
    let left = glyph.right + 1;
    let right = glyph.left - 1;
    for (let x = glyph.left; x <= glyph.right; x++) {
      if (!ink[y * width + x]) continue;
      left = Math.min(left, x);
      right = x;
    }
    return { left, right, size: Math.max(0, right - left + 1) };
  }
  const widest = (start, end) => {
    let best = { size: 0 };
    for (let y = start; y <= end; y++) {
      const sample = row(y / (glyph.height - 1));
      if (sample.size > best.size) best = sample;
    }
    return best;
  };
  const edge = Math.ceil(glyph.height * 0.12);
  const top = widest(0, edge);
  const middle = row(0.5);
  const bottom = widest(glyph.height - edge - 1, glyph.height - 1);
  if (!top.size || !middle.size || !bottom.size) return null;
  const minShift = glyph.width * 0.23;
  // Square brackets keep the outer stroke fixed and have wide end rows.
  if (Math.min(top.size, bottom.size) > middle.size + minShift) {
    if (Math.max(Math.abs(top.left - middle.left), Math.abs(bottom.left - middle.left)) < minShift) return 'left:bmatrix';
    if (Math.max(Math.abs(top.right - middle.right), Math.abs(bottom.right - middle.right)) < minShift) return 'right:bmatrix';
  }
  // Parentheses curve inward at the ends on both sides of their stroke.
  const above = row(0.14);
  const below = row(0.86);
  if (Math.min(above.left, below.left) > middle.left + minShift) return 'left:pmatrix';
  if (Math.max(above.right, below.right) < middle.right - minShift) return 'right:pmatrix';
  return null;
}

function findEquationMatrix(glyphs, ink, width) {
  const delimiters = glyphs.map(glyph => ({ glyph, kind: matrixDelimiter(glyph, ink, width) }))
    .filter(item => item.kind);
  let unsupported = false;
  for (const { glyph: left, kind } of delimiters) {
    if (!kind.startsWith('left:')) continue;
    const environment = kind.slice(5);
    for (const { glyph: right, kind: rightKind } of delimiters) {
      if (rightKind !== 'right:' + environment || right.left <= left.right) continue;
      if (Math.abs(left.top - right.top) > left.height * 0.15 ||
          Math.abs(left.bottom - right.bottom) > left.height * 0.15) continue;
      const inside = glyphs.filter(g => g.left > left.right && g.right < right.left &&
        g.top >= Math.min(left.top, right.top) && g.bottom <= Math.max(left.bottom, right.bottom));
      if (inside.length < 2) continue;
      const typicalHeight = medianEquationHeight(inside);
      const rows = equationBands(inside, 'top', 'bottom', typicalHeight * 0.35);
      if (rows.length < 2) continue;
      unsupported = true;
      const columns = equationBands(inside, 'left', 'right', typicalHeight * 0.6);
      if (rows.length > 8 || columns.length > 8 || rows.length * columns.length > 36) continue;
      const grid = rows.map(row => columns.map(column => column.filter(glyph => row.includes(glyph))));
      if (!grid.every(row => row.every(cell => cell.length))) continue;
      return { left, right, inside, grid, environment };
    }
  }
  return unsupported ? { unsupported } : null;
}

function medianEquationHeight(glyphs) {
  const heights = glyphs.map(glyph => glyph.height).sort((a, b) => a - b);
  return Math.max(4, heights[Math.floor(heights.length / 2)]);
}

function equationBar(glyph) {
  return glyph.width >= 9 && glyph.width >= glyph.height * 5;
}

function findEquationFraction(glyphs) {
  for (const bar of glyphs.filter(equationBar).sort((a, b) => b.width - a.width)) {
    const overhang = Math.min(bar.width * 0.1, 8);
    const spans = glyph => glyph.left >= bar.left - overhang && glyph.right <= bar.right + overhang;
    const numerator = glyphs.filter(g => spans(g) && g.bottom < bar.top);
    const denominator = glyphs.filter(g => spans(g) && g.top > bar.bottom);
    if (!numerator.length || !denominator.length) continue;
    const above = equationBounds(numerator);
    const below = equationBounds(denominator);
    if (above.bottom - above.top < Math.max(4, bar.height * 1.5) ||
        below.bottom - below.top < Math.max(4, bar.height * 1.5)) continue;
    if (bar.top - above.bottom > Math.max(bar.width * 0.4, 40) ||
        below.top - bar.bottom > Math.max(bar.width * 0.4, 40)) continue;
    // Avoid treating the upper or lower stroke of an equals sign as a fraction bar.
    const pairedBar = glyphs.some(g => g !== bar && equationBar(g) &&
      Math.abs(g.left - bar.left) <= overhang && Math.abs(g.right - bar.right) <= overhang &&
      Math.abs(g.top - bar.top) <= Math.max(bar.height * 3, 5));
    if (!pairedBar) return { bar, numerator, denominator };
  }
  return null;
}

function equationLayout(glyphs, ink, width, depth = 0) {
  if (!glyphs.length || depth >= 5) return { type: 'line', glyphs };
  const parse = part => equationLayout(part, ink, width, depth + 1);
  function withNeighbors(node, left, right, used) {
    const remaining = glyphs.filter(glyph => !used.includes(glyph));
    const before = remaining.filter(glyph => glyph.right < left);
    const after = remaining.filter(glyph => glyph.left > right);
    if (before.length + after.length !== remaining.length) return { type: 'line', glyphs };
    const parts = [];
    if (before.length) parts.push(parse(before));
    parts.push(node);
    if (after.length) parts.push(parse(after));
    return parts.length === 1 ? node : { type: 'sequence', parts };
  }

  const matrix = findEquationMatrix(glyphs, ink, width);
  if (matrix) {
    if (matrix.unsupported) return { type: 'unsupported' };
    const { left, right, inside, grid, environment } = matrix;
    return withNeighbors({ type: 'matrix', environment, rows: grid.map(row => row.map(parse)) },
      left.left, right.right, [left, right, ...inside]);
  }

  const fraction = findEquationFraction(glyphs);
  if (fraction) {
    const { bar, numerator, denominator } = fraction;
    const parts = [bar, ...numerator, ...denominator];
    const bounds = equationBounds(parts);
    return withNeighbors({ type: 'fraction', numerator: parse(numerator), denominator: parse(denominator) },
      bounds.left, bounds.right, parts);
  }
  return { type: 'line', glyphs };
}

function equationLatex(text) {
  const symbols = {
    '−': '-', '×': '\\times ', '÷': '\\div ', '·': '\\cdot ', '⋅': '\\cdot ', '±': '\\pm ',
    '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '≈': '\\approx ', '∞': '\\infty ',
    '√': '\\surd ', '∑': '\\sum ', '∫': '\\int ', 'π': '\\pi ', 'θ': '\\theta ',
    'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ', 'λ': '\\lambda ', 'μ': '\\mu ',
    'Δ': '\\Delta ', 'ω': '\\omega ', '{': '\\{', '}': '\\}', '\\': '\\backslash ',
    '#': '\\#', '$': '\\$', '%': '\\%', '&': '\\&',
  };
  const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const subscripts = '₀₁₂₃₄₅₆₇₈₉';
  return text.trim().replace(/\s+/gu, ' ').replace(
    /[\^_](?:\d+|[a-zA-Z])|[⁰¹²³⁴⁵⁶⁷⁸⁹]+|[₀₁₂₃₄₅₆₇₈₉]+|./gu,
    token => {
      if (token.length > 1 && /^[_^]/.test(token)) return token[0] + '{' + token.slice(1) + '}';
      if (superscripts.includes(token[0])) return '^{' + [...token].map(digit => superscripts.indexOf(digit)).join('') + '}';
      if (subscripts.includes(token[0])) return '_{' + [...token].map(digit => subscripts.indexOf(digit)).join('') + '}';
      if (token === '_') return '\\_';
      if (token === '^') return '\\textasciicircum{}';
      if (token === '~') return '\\sim ';
      return symbols[token] ?? token;
    },
  ).trimEnd();
}
