(() => {
  if (globalThis.ocrFirstLoaded) return;
  globalThis.ocrFirstLoaded = true;

  const siteByHost = {
    'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt', 'claude.ai': 'claude',
    'grok.com': 'grok', 'gemini.google.com': 'gemini', 'perplexity.ai': 'perplexity',
    'www.perplexity.ai': 'perplexity', 'copilot.microsoft.com': 'copilot', 'copilot.com': 'copilot',
    'chat.deepseek.com': 'deepseek', 'poe.com': 'poe',
  };
  const textbox = '[contenteditable="true"][role="textbox"]';
  const selectors = {
    chatgpt: ['#prompt-textarea', '[data-testid="composer-input"]', textbox],
    claude: ['[data-testid="chat-input"]', '.ProseMirror[contenteditable="true"]', textbox],
    grok: ['[data-testid="chat-input"]', textbox, 'textarea[placeholder]'],
    gemini: ['.ql-editor[contenteditable="true"]', 'rich-textarea [contenteditable="true"]', textbox],
    perplexity: [textbox, 'textarea[placeholder]', '[contenteditable="true"]'],
    copilot: ['[data-testid="chat-input"]', textbox, 'textarea[placeholder]'],
    deepseek: ['#chat-input', 'textarea[placeholder]', textbox],
    poe: [textbox, 'textarea[placeholder]', '[contenteditable="true"]'],
    generic: [textbox, 'textarea[aria-label][placeholder]'],
  };
  const site = siteByHost[location.hostname] || 'generic';
  const selector = selectors[site].join(',');
  let settings = { enabled: true, sites: {}, extraOrigins: [] };
  let busy = false;
  let ready = false;
  let closeReview;
  let bypass;
  let bypassTimer;

  chrome.storage.local.get(settings).then(values => { settings = values; ready = true; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of ['enabled', 'sites', 'extraOrigins']) {
      if (changes[key]) settings[key] = changes[key].newValue;
    }
    if (!enabled()) { clearBypass(); closeReview?.(); }
  });

  function enabled() {
    return ready && settings.enabled && (site === 'generic'
      ? settings.extraOrigins?.includes(location.origin)
      : settings.sites?.[site] !== false);
  }

  function editable(el) {
    return el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility === 'visible' &&
      !el.closest('[inert],[aria-hidden="true"],[aria-disabled="true"],[aria-readonly="true"]') &&
      (el instanceof HTMLTextAreaElement ? !el.matches(':disabled') && !el.readOnly : el.isContentEditable);
  }

  function composer(target) {
    if (!(target instanceof Element)) return null;
    const found = target.closest(selector);
    if (found && editable(found)) return found;
    const nested = [...target.querySelectorAll(selector)].filter(editable);
    return nested.length === 1 && target !== document.body && target !== document.documentElement &&
      nested[0].parentElement === target ? nested[0] : null;
  }

  function value(el) {
    if (el instanceof HTMLTextAreaElement) return el.value;
    // Rich-text editors may render adjacent paragraphs with an extra visual break.
    const children = [...el.childNodes];
    if (children.length && children.every(child =>
      child instanceof HTMLElement && child.matches('p,div'))) {
      return children.map(block => /^\n*$/.test(block.innerText) ? '' : block.innerText).join('\n');
    }
    const text = el.innerText;
    return /^\n+$/.test(text) ? '' : text;
  }

  function comparable(text) {
    return text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  }

  function insertedTextMatches(el, actual, expected) {
    if (actual === expected) return true;
    if (!el.isContentEditable) return false;
    const runs = actual.match(/\n+/g) ?? [];
    const expectedRuns = expected.match(/\n+/g) ?? [];
    return actual.replace(/\n+/g, '\n') === expected.replace(/\n+/g, '\n') &&
      expectedRuns.every((run, index) => runs[index].length >= run.length);
  }

  function write(el, text, paste = false) {
    el.focus();
    if (el instanceof HTMLTextAreaElement) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return;
    }
    const selection = getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
    if (paste) {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
      return;
    }
    if (text) {
      document.execCommand('insertText', false, text);
    } else {
      if (el.matches('[data-lexical-editor="true"]')) {
        document.execCommand('selectAll');
        const selected = selection.rangeCount && selection.getRangeAt(0);
        if (!selected || !el.contains(selected.commonAncestorContainer)) return;
        const targetRange = new StaticRange({
          startContainer: selected.startContainer, startOffset: selected.startOffset,
          endContainer: selected.endContainer, endOffset: selected.endOffset,
        });
        const handled = !el.dispatchEvent(new InputEvent('beforeinput', {
          inputType: 'deleteContentBackward', targetRanges: [targetRange], bubbles: true, cancelable: true,
        }));
        if (handled) return;
      }
      document.execCommand('delete');
    }
  }

  async function commit(el, text, previous) {
    const parent = el.parentElement;
    const page = location.href;
    const findEditor = () => {
      if (page !== location.href) return null;
      if (editable(el)) return el;
      if (el.isConnected || !parent?.isConnected) return null;
      const candidates = [...parent.querySelectorAll(selector)].filter(candidate =>
        candidate.parentElement === parent && editable(candidate) &&
        (el.id ? candidate.id === el.id : candidate.tagName === el.tagName));
      return candidates.length === 1 ? candidates[0] : null;
    };

    async function confirmed() {
      const expected = comparable(text);
      let matched;
      for (let attempt = 0; attempt < 18; attempt++) {
        const target = findEditor();
        const actual = target && comparable(value(target));
        if (target && insertedTextMatches(target, actual, expected)) {
          if (matched?.editor === target && matched.text === actual) return matched;
          matched = { editor: target, text: actual };
        } else {
          matched = null;
        }
        if (page !== location.href) return null;
        await new Promise(resolve => setTimeout(resolve, matched ? 150 : 50));
      }
      return null;
    }

    write(el, text);
    const written = await confirmed();
    if (written) return written;
    const target = findEditor();
    // Some controlled editors only accept edits through their paste handler.
    if (!target?.isContentEditable || !text || comparable(value(target)) !== comparable(previous)) return null;
    write(target, text, true);
    return confirmed();
  }

  function notice(text, action, duration = 10000) {
    document.getElementById('ocr-first-notice')?.remove();
    const bar = OcrReview.element('div', text, { id: 'ocr-first-notice', role: 'status' });
    bar.style.cssText = 'position:fixed;bottom:20px;left:20px;z-index:2147483647;background:#17212b;color:white;padding:12px;border-radius:8px;font:14px system-ui;display:flex;align-items:center;gap:12px;max-width:calc(100vw - 40px)';
    if (action) {
      const control = OcrReview.button(action.label, () => { bar.remove(); action.run(); });
      control.addEventListener('mousedown', event => event.preventDefault());
      bar.append(control);
    }
    (document.body || document.documentElement).append(bar);
    setTimeout(() => bar.remove(), duration);
    return bar;
  }

  function clearBypass() {
    bypass?.bar.remove();
    bypass = undefined;
    clearTimeout(bypassTimer);
  }

  function allowNext(el) {
    clearBypass();
    const duration = 15000;
    const bar = notice('Paste or drop the original image here within 15 seconds.', {
      label: 'Cancel upload permission', run: clearBypass,
    }, duration);
    bypass = { el, until: Date.now() + duration, bar };
    bypassTimer = setTimeout(clearBypass, duration);
  }

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message.type !== 'OCR_ARM_UPLOAD') return;
    const el = composer(document.activeElement);
    if (!enabled() || !el || busy) {
      reply({ ok: false, error: 'Focus a supported chat composer and close any OCR review first.' });
      return;
    }
    allowNext(el);
    reply({ ok: true });
  });

  function record(message) {
    return chrome.runtime.sendMessage(message).catch(() => chrome.runtime.sendMessage(message)).catch(() => null);
  }

  function show(files, el) {
    busy = true;
    const page = location.href;
    let original = value(el);
    let inserting = false;
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'closed' });
    const overlay = OcrReview.element('div', '', { class: 'overlay' });
    const panel = OcrReview.element('div', '', { class: 'panel', role: 'dialog',
      'aria-modal': 'true', 'aria-labelledby': 'ocr-first-title' });
    const style = OcrReview.element('style', OcrReview.styles + `
      .overlay { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: center; background: #11182788; }
      .panel { box-sizing: border-box; width: min(640px, 94vw); max-height: 88vh; overflow: auto; background: white; color: #17212b; padding: 20px; border-radius: 12px; font: 14px/1.45 system-ui, sans-serif; }
      h2 { margin: 0 0 8px; }
      p { margin: 8px 0; }
      button, textarea, select { font: inherit; }
      button { cursor: pointer; border: 1px solid #adb8c2; background: white; color: #17212b; padding: 6px 10px; margin: 4px 4px 4px 0; border-radius: 7px; }
      button:disabled { opacity: .55; cursor: default; }
      textarea { box-sizing: border-box; width: 100%; }
    `);
    const heading = OcrReview.element('h2', 'OCR first?', { id: 'ocr-first-title' });
    const status = OcrReview.element('p', '', { role: 'status', id: 'ocr-first-status' });
    const estimate = OcrReview.element('p', '', { 'aria-label': 'Token estimate' });
    const body = OcrReview.element('div', '');
    const fallback = OcrReview.element('textarea', '', { 'aria-label': 'Text to copy', readonly: '' });
    fallback.hidden = true;
    let result;
    const review = OcrReview.create(files, body, (updated, running) => {
      result = updated;
      copy.hidden = replace.hidden = append.hidden = running || !result.text;
      const signed = result.difference > 0 ? '+' + result.difference : result.difference;
      estimate.textContent = copy.hidden ? '' :
        `Estimated image tokens: ${result.imageTokens}. Estimated text tokens: ${result.textTokens}. Difference (image minus text): ${signed}.`;
    });

    function close(restoreFocus = true) {
      review.close();
      host.remove();
      busy = false;
      closeReview = undefined;
      if (restoreFocus && editable(el)) el.focus();
    }

    async function apply(appendToDraft) {
      if (inserting) return;
      if (location.href !== page || !editable(el)) {
        status.textContent = 'The chat editor changed. Copy the text or retry in the new editor.';
        return;
      }
      const current = value(el);
      if (current !== original) {
        original = current;
        status.textContent = 'Your draft changed. Check the draft before trying again.';
        return;
      }
      const next = appendToDraft && current ? current + '\n' + result.text : result.text;
      inserting = true;
      const difference = result.difference;
      let insertion;
      try {
        insertion = await commit(el, next, current);
        if (!insertion) {
          status.textContent = 'Could not confirm insertion. Copy the text to use it.';
          return;
        }
      } catch {
        status.textContent = 'Could not confirm insertion. Copy the text to use it.';
        return;
      } finally {
        inserting = false;
      }
      const id = crypto.randomUUID();
      const timestamp = Date.now();
      const recorded = record({ type: 'OCR_STATS_ADD', id, timestamp, difference });
      close(false);
      const { editor: target, text: inserted } = insertion;
      notice('Text inserted into your draft.', { label: 'Undo', run: async () => {
        if (location.href !== page || !editable(target) || comparable(value(target)) !== inserted) {
          notice('The draft changed. Undo could not restore it.');
          return;
        }
        if (!await commit(target, current, inserted).catch(() => false)) {
          notice('This editor could not restore the draft.');
          return;
        }
        if ((await recorded)?.ok) await record({ type: 'OCR_STATS_UNDO', id, timestamp });
      } });
    }

    const replace = OcrReview.button('Replace draft', () => apply(false));
    const append = OcrReview.button('Add after draft', () => apply(true));
    const copy = OcrReview.button('Copy text', async () => {
      fallback.value = result.text;
      status.textContent = await OcrReview.copy(result.text, fallback) ? 'Text copied.' : 'Select and copy the text manually.';
    });
    replace.hidden = append.hidden = copy.hidden = true;
    const nativeUpload = OcrReview.button('Use image', () => {
      if (inserting) return;
      close();
      allowNext(el);
    });
    const cancel = OcrReview.button('Cancel', () => { if (!inserting) close(); });
    panel.append(heading, body, estimate, status, replace, append, copy, nativeUpload, cancel, fallback);
    overlay.append(panel);
    shadow.append(style, overlay);
    overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); if (!inserting) close(); }
      if (event.key !== 'Tab') return;
      const controls = [...panel.querySelectorAll('button, textarea, select, input, summary, a[href]')]
        .filter(control => !control.disabled && control.getClientRects().length);
      const index = controls.indexOf(shadow.activeElement);
      if (event.shiftKey && index === 0) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && index === controls.length - 1) { event.preventDefault(); controls[0]?.focus(); }
    });
    closeReview = close;
    (document.body || document.documentElement).append(host);
    review.extract.focus();
  }

  function intercept(event, data) {
    if (!enabled() || busy || !data) return;
    if (!chrome.runtime?.id) {
      notice('OCR First was updated. Reload this tab to reconnect.', { label: 'Reload tab', run: () => location.reload() });
      return;
    }
    const el = composer(event.target);
    if (!el) return;
    const items = [...data.items];
    const files = data.files.length ? [...data.files] :
      items.filter(item => item.kind === 'file').map(item => item.getAsFile());
    if (!files.length || items.some(item => item.kind !== 'file') || files.some(file => !file || !OcrImages.supported(file))) return;
    if (bypass?.el === el && Date.now() < bypass.until) { clearBypass(); return; }
    const error = OcrImages.batchError(files);
    if (error) { notice(error + ' Use smaller batches for OCR.'); return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    show(files, el);
  }

  window.addEventListener('pagehide', () => { clearBypass(); closeReview?.(false); });
  document.addEventListener('paste', event => intercept(event, event.clipboardData), true);
  document.addEventListener('dragover', event => {
    if (enabled() && !busy && composer(event.target) && [...(event.dataTransfer?.items || [])].length &&
        [...event.dataTransfer.items].every(item => item.kind === 'file' && OcrImages.supported(item)))
      event.preventDefault();
  }, true);
  document.addEventListener('drop', event => intercept(event, event.dataTransfer), true);
})();
