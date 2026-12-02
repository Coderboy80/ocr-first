globalThis.OcrReview = (() => {
  function element(tag, text, attributes = {}) {
    const el = document.createElement(tag);
    el.textContent = text;
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
  }

  function button(label, action) {
    const el = element('button', label, { type: 'button' });
    el.addEventListener('click', action);
    return el;
  }

  function summary(items) {
    const text = items.map(item => item.text).join('\n\n');
    const imageTokens = items.reduce((total, item) =>
      total + Math.round(Math.min(item.width * item.height, 1_800_000) / 750), 0);
    const textTokens = Math.ceil(text.length / 4);
    return { text, imageTokens, textTokens, difference: imageTokens - textTokens };
  }

  function languagePicker() {
    const name = element('label', 'OCR language ');
    const select = element('select', '', { 'aria-label': 'OCR language' });
    select.append(element('option', 'English', { value: 'eng' }), element('option', 'Spanish', { value: 'spa' }));
    name.append(select);
    chrome.storage.local.get({ ocrLanguage: 'eng' }).then(({ ocrLanguage }) => {
      if (!select.dataset.changed && ['eng', 'spa'].includes(ocrLanguage)) select.value = ocrLanguage;
    }).catch(() => {});
    select.addEventListener('change', () => {
      select.dataset.changed = 'true';
      chrome.storage.local.set({ ocrLanguage: select.value }).catch(() => {});
    });
    return { name, select };
  }

  function create(files, container, onChange) {
    const { name, select } = languagePicker();
    const equation = element('input', '', { type: 'checkbox', 'aria-describedby': 'ocr-equation-hint' });
    const equationLabel = element('label', '');
    equationLabel.append(equation, ' Equation mode');
    const hint = element('p', 'Converts printed math to LaTeX locally. The first use downloads about 320 MB of model files.', { id: 'ocr-equation-hint' });
    const mode = element('div', '', { class: 'ocr-equation-mode' });
    mode.append(equationLabel, hint);
    const status = element('p', '', { role: 'status' });
    const list = element('div', '', { class: 'ocr-results' });
    const controller = new AbortController();
    const items = [];
    let running = false;

    function changed() {
      const result = summary(items.filter(item => item.ok && !item.skip && item.text.trim()));
      onChange(result, running);
    }

    async function extractItem(item, language, enhance, useEquation) {
      const previous = item.ok ? { skip: item.skip, enhanceHidden: item.enhance.hidden } : null;
      item.skip = false;
      item.area.disabled = false;
      item.skipButton.textContent = 'Skip';
      item.ok = false;
      item.area.hidden = true;
      item.retry.hidden = item.enhance.hidden = item.textFallback.hidden = true;
      item.skipButton.hidden = true;
      item.message.textContent = 'Reading image locally…';
      try {
        item.info ||= await OcrImages.inspect(item.file);
        controller.signal.throwIfAborted();
        if (!item.url) {
          item.url = URL.createObjectURL(item.file);
          item.preview.hidden = false;
          item.previewLink.href = item.url;
        }
        if (item.info.resize && !item.resize.checked) {
          item.resizeLabel.hidden = false;
          throw new Error('This image exceeds the OCR limits. Allow resizing, then retry.');
        }
        // Load just the currently opened preview so a batch cannot decode every image at once.
        const result = await OcrImages.recognize(item.file, item.info, language, item.resize.checked,
          controller.signal, enhance, useEquation, ({ status, progress, file }) => {
            if (status === 'inference') item.message.textContent = 'Converting equations to LaTeX…';
            else if (status === 'fallback') item.message.textContent = 'Switching to CPU for Equation mode…';
            else if (status === 'progress' && file?.endsWith('.onnx') && Number.isFinite(progress)) {
              const part = file.includes('encoder') ? 'encoder' : 'decoder';
              item.message.textContent = `Reading math model ${part} (download on first use) · ${Math.min(100, Math.floor(progress))}%`;
            } else if (status === 'loading' || status === 'download') {
              item.message.textContent = 'Loading the math model…';
            }
          });
        if (!result.text?.trim()) throw new Error('No text found.');
        item.width = item.info.width;
        item.height = item.info.height;
        item.text = result.text.trimEnd();
        item.area.value = item.text;
        item.ok = true;
        item.area.hidden = false;
        item.enhance.hidden = useEquation || !OcrImages.canEnhance(item.info);
        item.message.textContent = useEquation ? 'Check the result against the original, especially decimals, signs and superscripts.'
          : result.confidence < 95 ? 'Low OCR confidence. Check the image against the text.' : 'Review the extracted text.';
      } catch (error) {
        if (controller.signal.aborted) return;
        item.message.textContent = error.message || String(error);
        item.retry.hidden = Boolean(previous);
        item.textFallback.hidden = !useEquation;
        if (previous) {
          item.ok = true;
          item.skip = previous.skip;
          item.area.hidden = false;
          item.area.disabled = item.skip;
          item.skipButton.textContent = item.skip ? 'Include' : 'Skip';
          item.enhance.hidden = previous.enhanceHidden;
        }
      }
      item.skipButton.hidden = false;
    }

    async function run(selection, enhance = false, useEquation = equation.checked) {
      if (running || controller.signal.aborted) return;
      running = true;
      const language = select.value;
      extract.disabled = true;
      select.disabled = true;
      equation.disabled = true;
      changed();
      for (const item of selection) {
        if (controller.signal.aborted) return;
        status.textContent = `Processing ${item.index + 1} of ${items.length}`;
        await extractItem(item, language, enhance, useEquation);
      }
      if (controller.signal.aborted) return;
      running = false;
      select.disabled = false;
      equation.disabled = false;
      extract.hidden = true;
      status.textContent = 'Review the results before using them.';
      changed();
    }

    for (const [index, file] of files.entries()) {
      const section = element('section', '');
      const heading = element('h3', file.name || `Image ${index + 1}`);
      const message = element('p', '');
      const preview = element('details', '');
      const previewImage = element('img', '', { alt: file.name || 'Original image' });
      const previewLink = element('a', 'Open full-size image', { target: '_blank', rel: 'noopener' });
      preview.hidden = true;
      preview.append(element('summary', 'View original'), previewImage, previewLink);
      const area = element('textarea', '', {
        'aria-label': files.length === 1 ? 'Extracted text' : `Extracted text ${index + 1}`, spellcheck: 'false',
      });
      area.hidden = true;
      const resize = element('input', '', { type: 'checkbox' });
      const resizeLabel = element('label', '');
      resizeLabel.append(resize, ' Resize locally for OCR');
      resizeLabel.hidden = true;
      const item = { file, index, previewLink, preview, message, area, resize, resizeLabel };
      const retry = button('Retry', () => run([item]));
      const textFallback = button('Use Text OCR', () => run([item], false, false));
      const enhance = button('Retry with small-text enhancement', () => run([item], true, false));
      const skipButton = button('Skip', () => {
        if (running) return;
        item.skip = !item.skip;
        area.disabled = item.skip;
        skipButton.textContent = item.skip ? 'Include' : 'Skip';
        changed();
      });
      retry.hidden = enhance.hidden = textFallback.hidden = skipButton.hidden = true;
      Object.assign(item, { retry, enhance, textFallback, skipButton });
      preview.addEventListener('toggle', () => {
        if (preview.open && !previewImage.src) previewImage.src = item.url;
        if (!preview.open) previewImage.removeAttribute('src');
        for (const other of items) if (other !== item && preview.open) other.preview.open = false;
      });
      area.addEventListener('input', () => { item.text = area.value; changed(); });
      section.append(heading, preview, message, resizeLabel, retry, textFallback, enhance, skipButton, area);
      list.append(section);
      items.push(item);
    }

    const extract = button('Extract text', () => run(items));
    container.append(name, mode, extract, status, list);
    return {
      extract,
      close() {
        controller.abort();
        for (const item of items) if (item.url) URL.revokeObjectURL(item.url);
      },
    };
  }

  async function copy(text, fallback) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { fallback.hidden = false; fallback.focus(); fallback.select(); return false; }
  }

  const styles = `
    .ocr-equation-mode { margin: 8px 0; }
    .ocr-equation-mode p { margin: 2px 0; color: #52606d; }
    .ocr-results section { border-top: 1px solid #d8e0e8; margin: 12px 0; padding: 6px 0; }
    .ocr-results h3 { margin: 6px 0; font-size: 1em; overflow-wrap: anywhere; }
    .ocr-results p { margin: 6px 0; }
    .ocr-results img { display: block; width: 100%; max-height: 55vh; object-fit: contain; }
    .ocr-results textarea { width: 100%; box-sizing: border-box; min-height: 90px; margin-top: 6px; }
    [hidden] { display: none !important; }
  `;
  return { create, button, element, copy, styles };
})();
