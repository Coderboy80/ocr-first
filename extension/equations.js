// Read printed formula regions with the bundled OCR worker.
globalThis.recognizeEquation = async function (ocr, dataUrl, isCancelled) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const scale = Math.min(2, Math.sqrt(1_200_000 / (bitmap.width * bitmap.height)),
    4096 / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const { width, height } = canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const gray = (i) => (data[4 * i] * 3 + data[4 * i + 1] * 6 + data[4 * i + 2]) / 10;
  const darkBackground = [0, width - 1, width * (height - 1), width * height - 1]
    .filter(i => gray(i) < 128).length >= 3;
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i++) ink[i] = darkBackground ? gray(i) > 160 : gray(i) < 145;

  if (isCancelled()) return { text: '', confidence: 0 };
  const glyphs = equationComponents(ink.slice(), width);
  const options = { tessedit_pageseg_mode: '7', user_defined_dpi: '300' };
  if (darkBackground) {
    ctx.filter = 'invert(1)';
    ctx.drawImage(canvas, 0, 0);
    ctx.filter = 'none';
  }
  if (!glyphs.length) {
    const { data: result } = await ocr.recognize(dataUrl, options);
    return { text: equationLatex(result.text), confidence: result.confidence };
  }

  let confidence = 100;
  async function read(node) {
    if (isCancelled() || node.type === 'unsupported') return '';
    if (node.type === 'fraction') {
      const numerator = await read(node.numerator);
      const denominator = await read(node.denominator);
      return numerator && denominator ? `\\frac{${numerator}}{${denominator}}` : '';
    }
    if (node.type === 'matrix') {
      const rows = [];
      for (const row of node.rows) {
        const cells = [];
        for (const cell of row) {
          const entry = await read(cell);
          if (!entry) return '';
          cells.push(entry);
        }
        rows.push(cells.join(' & '));
      }
      return `\\begin{${node.environment}}${rows.join(' \\\\ ')}\\end{${node.environment}}`;
    }
    if (node.type === 'sequence') {
      const parts = [];
      for (const part of node.parts) {
        const text = await read(part);
        if (!text) return '';
        parts.push(text);
      }
      return parts.join(' ');
    }
    const result = await readEquationLine(ocr, canvas, node.glyphs, options, isCancelled);
    confidence = Math.min(confidence, result.confidence);
    return equationLatex(result.text);
  }
  const text = await read(equationLayout(glyphs, ink, width));
  if (text || isCancelled()) return { text, confidence };
  throw new Error('Could not read every part of the equation. Try a clearer crop or use the original image.');
};

async function readEquationLine(ocr, canvas, glyphs, options, isCancelled) {
  if (glyphs.length === 1 && equationBar(glyphs[0])) return { text: '-', confidence: 100 };
  if (glyphs.length === 2 && glyphs.every(equationBar)) {
    const [first, second] = glyphs;
    const gap = Math.max(first.top - second.bottom, second.top - first.bottom);
    if (gap > 0 && gap < Math.min(first.width, second.width) * 0.65 &&
        Math.abs(first.left - second.left) <= 3 && Math.abs(first.right - second.right) <= 3) {
      return { text: '=', confidence: 100 };
    }
  }
  const bounds = equationBounds(glyphs);
  const border = 16;
  const cropped = equationCrop(canvas, bounds, border, 1);
  const image = await cropped.convertToBlob();
  const lineOptions = glyphs.length === 1 ? { ...options, tessedit_pageseg_mode: '10' } : options;
  const { data: original } = await ocr.recognize(image, lineOptions);
  if (glyphs.length === 1 && !isCancelled() &&
      (original.confidence < 94 || [...original.text.trim()].length !== 1)) {
    // A second border size helps with isolated glyphs in serif math fonts.
    const alternate = equationCrop(canvas, bounds, 32, 1);
    const { data: retry } = await ocr.recognize(await alternate.convertToBlob(), lineOptions);
    if ([...retry.text.trim()].length === 1 &&
        (retry.confidence > original.confidence || [...original.text.trim()].length !== 1)) return retry;
  }
  const scripts = findEquationScripts(glyphs);
  if (isCancelled()) return original;
  async function fallback() {
    if (original.text.trim() || isCancelled()) return original;
    return (await ocr.recognize(image, { ...options, tessedit_pageseg_mode: '13' })).data;
  }
  if (!scripts.length) return fallback();

  const line = cropped.getContext('2d');
  line.fillStyle = '#fff';
  for (const glyph of scripts) {
    line.fillRect(glyph.left - bounds.left + border - 1, glyph.top - bounds.top + border - 1,
      glyph.width + 2, glyph.height + 2);
  }
  const { data: base } = await ocr.recognize(await cropped.convertToBlob(), options, { blocks: true });
  const lines = base.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? [];
  const words = lines.length === 1 ? lines[0].words : [];
  if (!words.length) return fallback();

  const symbols = words.flatMap(word => word.symbols);
  const marks = new Map();
  let confidence = base.confidence;
  for (const glyph of scripts) {
    if (isCancelled()) return original;
    const anchor = glyph.left - bounds.left + border;
    const baseSymbol = symbols.findLast(symbol => symbol.bbox.x1 <= anchor + 2);
    if (!baseSymbol || !/[\p{L}\d)\]]/u.test(baseSymbol.text)) return fallback();
    const digitCrop = equationCrop(canvas, glyph, border, Math.max(1, 48 / glyph.height));
    const { data: digit } = await ocr.recognize(await digitCrop.convertToBlob(), {
      ...options, tessedit_pageseg_mode: '10', tessedit_char_whitelist: '0123456789',
    });
    if (!/^\d$/.test(digit.text.trim()) || digit.confidence < 35) return fallback();
    confidence = Math.min(confidence, digit.confidence);
    const mark = (glyph.raised ? '⁰¹²³⁴⁵⁶⁷⁸⁹' : '₀₁₂₃₄₅₆₇₈₉')[Number(digit.text.trim())];
    marks.set(baseSymbol, (marks.get(baseSymbol) ?? '') + mark);
  }
  return {
    text: words.map(word => word.symbols.map(symbol => symbol.text + (marks.get(symbol) ?? '')).join('')).join(' '),
    confidence,
  };
}

function equationCrop(source, bounds, padding, scale) {
  const width = bounds.right - bounds.left + 1;
  const height = bounds.bottom - bounds.top + 1;
  const canvas = new OffscreenCanvas(Math.ceil(width * scale) + 2 * padding, Math.ceil(height * scale) + 2 * padding);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, bounds.left, bounds.top, width, height, padding, padding, width * scale, height * scale);
  return canvas;
}

function equationComponents(ink, width) {
  const glyphs = [];
  const pending = new Int32Array(ink.length);
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start]) continue;
    let count = 1;
    let index = 0;
    pending[0] = start;
    ink[start] = 0;
    const box = { left: width, top: ink.length / width, right: 0, bottom: 0 };
    while (index < count) {
      const pixel = pending[index++];
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      box.left = Math.min(x, box.left);
      box.right = Math.max(x, box.right);
      box.top = Math.min(y, box.top);
      box.bottom = Math.max(y, box.bottom);
      for (const next of [x > 0 ? pixel - 1 : -1, x < width - 1 ? pixel + 1 : -1, pixel - width, pixel + width]) {
        if (!ink[next]) continue;
        ink[next] = 0;
        pending[count++] = next;
      }
    }
    if (count >= 4) glyphs.push({ ...box, width: box.right - box.left + 1, height: box.bottom - box.top + 1 });
    if (glyphs.length > 256) return [];
  }
  return glyphs.sort((a, b) => a.left - b.left);
}

function findEquationScripts(glyphs) {
  const tallest = Math.max(...glyphs.map(glyph => glyph.height));
  const main = glyphs.filter(glyph => glyph.height >= tallest * 0.65);
  const aligned = glyph => main.filter(other => Math.abs(glyph.bottom - other.bottom) <= tallest * 0.12);
  const baseline = main.map(aligned).sort((a, b) => b.length - a.length)[0];
  if (baseline.length < 2) return [];
  const bottom = baseline.reduce((sum, glyph) => sum + glyph.bottom, 0) / baseline.length;
  const height = baseline.reduce((sum, glyph) => sum + glyph.height, 0) / baseline.length;
  return glyphs.flatMap(glyph => {
    if (glyph.height < height * 0.35 || glyph.height > height * 0.85 || glyph.width > glyph.height * 1.4) return [];
    const raised = glyph.bottom < bottom - height * 0.28;
    const lowered = glyph.top > bottom - height * 0.35 && glyph.bottom > bottom + height * 0.15;
    if (!raised && !lowered) return [];
    const nearBase = main.some(base => glyph.left >= base.left + base.width * 0.7 &&
      glyph.left - base.right <= height * 0.25 && Math.abs(base.bottom - bottom) < tallest * 0.45);
    return nearBase ? [{ ...glyph, raised }] : [];
  });
}
