import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { test } from 'node:test';
import { chromium } from '@playwright/test';

const extension = resolve(process.env.OCR_EXTENSION_DIR || 'extension');
const markup = '<meta charset=utf-8><textarea id="prompt-textarea">Existing draft</textarea>';

async function browser(t, live = false, extensionDir = extension) {
  const profile = await mkdtemp(join(tmpdir(), 'ocr-first-test-'));

  const context = await chromium.launchPersistentContext(profile, {
    channel: process.env.OCR_CHROMIUM ? undefined : 'chromium',
    executablePath: process.env.OCR_CHROMIUM,
    headless: !process.env.OCR_HEADED,
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
  t.after(async () => {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  });
  if (!live) await context.route(/^https?:/, route => {
    if (new URL(route.request().url()).pathname === '/ocr-fixture')
      return route.fulfill({ contentType: 'text/html;charset=utf-8', body: markup });
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  return { context, worker, base: worker.url().replace(/\/[^/]+$/, '/') };
}

async function fixture(page, options = {}) {
  const { selector = '#prompt-textarea', ...optionsForImage } = options;
  const target = page.locator(selector).filter({ visible: true }).first();
  return target.evaluate(async (editor, { lines = ['Launch checklist'], type = 'paste', files = 1, width = 680,
    height = 160, font = '44px Arial', corrupt = false, mimeType = 'image/png' }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'black';
    ctx.font = font;
    lines.forEach((line, index) => ctx.fillText(line, 22, 55 + 46 * index));
    const blob = await new Promise(done => canvas.toBlob(done, mimeType));
    const transfer = new DataTransfer();
    for (let i = 0; i < files; i++) {
      transfer.items.add(new File([corrupt && i === 1 ? 'broken' : blob], `fixture-${i}.${mimeType.split('/')[1]}`, { type: mimeType }));
    }
    editor.focus();
    return editor.dispatchEvent(type === 'paste'
      ? new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer })
      : new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, optionsForImage);
}

async function dialog(page) {
  const session = await page.context().newCDPSession(page);
  return async (label, action = 'click', value) => {
      const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
      const findReview = node => {
        const match = node.shadowRoots?.find(shadow => shadow.shadowRootType === 'closed' &&
          shadow.children?.some(child => child.attributes?.includes('overlay')));
        return match || node.children?.map(findReview).find(Boolean);
      };
      const shadow = findReview(root);
      if (!shadow) return false;
      const { object } = await session.send('DOM.resolveNode', { backendNodeId: shadow.backendNodeId });
      const { result, exceptionDetails } = await session.send('Runtime.callFunctionOn', {
        objectId: object.objectId, arguments: [{ value: label }, { value: action }, { value }],
        functionDeclaration: function (label, action, value) {
          const control = [...this.querySelectorAll('button,textarea,select,p,input,summary')]
            .find(el => (el.getAttribute('aria-label') || el.getAttribute('id') || el.labels?.[0]?.textContent.trim() || el.textContent) === label && !el.disabled && el.getClientRects().length);
          if (!control) return false;
          if (action === 'click') control.click();
          if (action === 'set') {
            control.value = value;
            control.dispatchEvent(new Event('input', { bubbles: true }));
            control.dispatchEvent(new Event('change', { bubbles: true }));
          }
          return action === 'read' ? (control.value ?? control.textContent) : true;
        }.toString(), returnByValue: true,
      });
      if (exceptionDetails) throw Error(exceptionDetails.text);
      return result.value;
  };
}

async function until(check, timeout = 20000) {
  const end = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  } while (Date.now() < end);
  assert.fail('Expected browser state did not arrive');
}

test('bundled English OCR works offline and draft actions preserve intent', async t => {
  const { context } = await browser(t);
  const page = context.pages()[0];
  await page.goto('https://chatgpt.com/ocr-fixture');
  const draft = page.locator('#prompt-textarea');
  const control = await dialog(page);
  assert.equal(await fixture(page), false);
  await until(() => control('Cancel'));
  assert.equal(await draft.inputValue(), 'Existing draft');
  assert.equal(await fixture(page, { type: 'drop' }), false);
  const start = Date.now();
  await until(() => control('Extract text'));
  const recognized = await until(() => control('Extracted text', 'read'));
  t.diagnostic(`Cold English OCR took ${Date.now() - start} ms, recognized ${JSON.stringify(recognized.trim())}`);
  assert.equal(recognized.trim(), 'Launch checklist');
  await until(() => control('Add after draft'));
  assert.equal(await draft.inputValue(), 'Existing draft\nLaunch checklist');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal(await draft.inputValue(), 'Existing draft');
  assert.equal(await fixture(page), false);
  await until(() => control('Extract text'));
  await until(() => control('Replace draft'));
  assert.equal(await draft.inputValue(), 'Launch checklist');
  await page.getByRole('button', { name: 'Undo', exact: true }).waitFor();
  assert.equal(await fixture(page), false);
  await until(() => control('Use image'));
  assert.equal(await fixture(page), true);
});

const sites = [
  ['ChatGPT', 'https://chatgpt.com', '#prompt-textarea', 'id="prompt-textarea"'],
  ['Claude', 'https://claude.ai', '[data-testid=chat-input]', 'data-testid="chat-input"'],
  ['Gemini', 'https://gemini.google.com', '.ql-editor', 'class="ql-editor"'],
  ['Grok', 'https://grok.com', '[data-testid=chat-input]', 'data-testid="chat-input"'],
  ['Perplexity', 'https://perplexity.ai', '[role=textbox]', 'role="textbox"'],
  ['Copilot', 'https://copilot.microsoft.com', '[data-testid=chat-input]', 'data-testid="chat-input"'],
  ['DeepSeek', 'https://chat.deepseek.com', '#chat-input', 'id="chat-input"'],
  ['Poe', 'https://poe.com', '[role=textbox]', 'role="textbox"'],
];

test('all eight composer fixtures route correctly and preserve text through a rerender', async t => {
  const { context } = await browser(t);
  const page = context.pages()[0];
  for (const [name, origin, selector, attrs] of sites) {
    await t.test(name, async () => {
      await page.route(origin + '/ocr-fixture', route => route.fulfill({
        contentType: 'text/html', body: `<textarea id="decoy">Decoy</textarea>
          <div hidden contenteditable="true" ${attrs}></div>
          <div id="composer"><div contenteditable="true" ${attrs}>Old draft</div></div>`,
      }));
      await page.goto(origin + '/ocr-fixture');
      const selected = '#composer ' + selector;
      const control = await dialog(page);
      assert.equal(await fixture(page, { selector: '#decoy' }), true);
      assert.equal(await fixture(page, { selector: selected }), false);
      await until(() => control('Extract text'));
      await until(() => control('Extracted text', 'read'));
      await page.locator(selected).evaluate(el => {
        el.replaceWith(el.cloneNode(true));
        history.pushState({}, '', '/new-conversation');
      });
      await until(() => control('Replace draft'));
      await until(() => control('Copy text'));
      assert.equal(await page.locator(selected).textContent(), 'Old draft');
      assert.equal(await fixture(page, { selector: selected }), true); // Review is still open.
      await until(() => control('Cancel'));
      assert.equal(await fixture(page, { selector: selected }), false);
      await until(() => control('Extract text'));
      await until(() => control('Add after draft'));
      assert.equal(await page.locator(selected).innerText(), 'Old draft\nLaunch checklist');
      assert.equal(await page.locator('#decoy').inputValue(), 'Decoy');
    });
  }
});

test('batch skips an unreadable image, supports edits and reverses signed estimates on Undo', async t => {
  const { context, worker } = await browser(t);
  const page = context.pages()[0];
  await page.goto('https://chatgpt.com/ocr-fixture');
  const control = await dialog(page);
  await fixture(page, { type: 'drop', files: 3, corrupt: true });
  await until(() => control('Extract text'));
  assert.equal(await until(() => control('Extracted text 3', 'read')), 'Launch checklist');
  await until(() => control('Retry', 'read').then(value => value === '' ? true : value));
  await until(() => control('Extracted text 1', 'set', 'first'));
  await until(() => control('Extracted text 3', 'set', 'second '.repeat(200)));
  assert.match(await until(() => control('Token estimate', 'read')), /Difference \(image minus text\): -\d+/);
  await until(() => control('Add after draft'));
  const draft = page.locator('#prompt-textarea');
  assert.equal(await draft.inputValue(), 'Existing draft\nfirst\n\n' + 'second '.repeat(200));
  const stats = () => worker.evaluate(async () => (await chrome.storage.local.get('draftStats')).draftStats);
  await until(async () => (await stats())?.count === 1);
  assert.ok((await stats()).difference < 0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await until(async () => (await stats())?.count === 0);
  assert.equal((await stats()).difference, 0);
  assert.equal(await draft.inputValue(), 'Existing draft');
});

test('Manual OCR works offline and switches between Spanish and English jobs', async t => {
  const { context, base } = await browser(t);
  const page = context.pages()[0];
  await page.goto(base + 'manual.html');
  const image = async text => Buffer.from(await page.evaluate(async text => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 920, height: 120 });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 920, 120);
    ctx.fillStyle = 'black';
    ctx.font = '44px Arial';
    ctx.fillText(text, 20, 70);
    return canvas.toDataURL().split(',')[1];
  }, text), 'base64');
  for (const [language, phrase] of [['spa', 'Mañana llegará el camión.'], ['eng', 'Launch checklist']]) {
    const start = Date.now();
    await page.locator('#file').setInputFiles({ name: language + '.png', mimeType: 'image/png', buffer: await image(phrase) });
    await page.getByLabel('OCR language').selectOption(language);
    await page.getByRole('button', { name: 'Extract text' }).click();
    await until(async () => await page.getByLabel('Extracted text', { exact: true }).isVisible());
    const result = await page.getByLabel('Extracted text', { exact: true }).inputValue();
    t.diagnostic(`${language} recognized ${JSON.stringify(result)} in ${Date.now() - start} ms`);
    assert.equal(result, phrase);
  }
});

const liveSelectors = {
  ChatGPT: '#prompt-textarea,[data-testid=composer-input]',
  Claude: '[data-testid=chat-input],.ProseMirror[contenteditable=true]',
  Gemini: '.ql-editor[contenteditable=true],rich-textarea [contenteditable=true]',
  Grok: '[data-testid=chat-input],[role=textbox][contenteditable=true],textarea[placeholder]',
  Perplexity: '[role=textbox][contenteditable=true],textarea[placeholder]',
  Copilot: '[data-testid=chat-input],[role=textbox][contenteditable=true],textarea[placeholder]',
  DeepSeek: '#chat-input,textarea[placeholder],[role=textbox][contenteditable=true]',
  Poe: '[role=textbox][contenteditable=true],textarea[placeholder]',
};

test('live chat smoke check', { skip: !process.env.OCR_LIVE, timeout: 70000 }, async t => {
  const { context } = await browser(t, true);
  const pages = await Promise.all(sites.map(async ([site, origin]) => {
    const page = await context.newPage();
    try {
      const response = await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 25000 });
      const editor = page.locator(liveSelectors[site]).filter({ visible: true }).first();
      await editor.waitFor({ timeout: 10000 });
      return { site, page, editor, response };
    } catch (error) {
      return { site, page, error };
    }
  }));
  const results = [];
  async function verify({ site, page, editor, response, error }) {
    try {
      if (error) throw error;
      await page.bringToFront();
      await editor.click({ timeout: 3000 });
      // Editors can remount on first focus. A real paste is a separate user input.
      await until(() => editor.evaluate(el => el === document.activeElement || el.contains(document.activeElement)), 3000);
      const original = await editor.evaluate(el => el.value ?? el.innerText);
      if (original.trim()) return [site, 'unverified: composer already contained text'];
      if (await fixture(page, { selector: liveSelectors[site] })) return [site, 'unverified: extension did not intercept paste'];
      const control = await dialog(page);
      await until(() => control('Extract text'), 5000);
      const text = await until(() => control('Extracted text', 'read'), 5000);
      assert.equal(text.trim(), 'Launch checklist');
      await until(() => control('Replace draft'), 5000);
      await until(async () => (await editor.evaluate(el => el.value ?? el.innerText)).trim() === 'Launch checklist', 2500);
      const undo = page.locator('#ocr-first-notice button', { hasText: 'Undo' });
      if (!await until(() => undo.isVisible(), 3000).catch(() => false)) throw new Error((await control('ocr-first-status', 'read'))
        || 'Draft text appeared but Undo was missing after insertion');
      const beforeUndo = await editor.evaluate(el => ({
        tag: el.tagName, contentEditable: el.getAttribute('contenteditable'),
        testId: el.getAttribute('data-testid'), placeholder: el.getAttribute('placeholder'),
        sample: el.value ?? el.innerText, html: el.innerHTML.slice(0, 120),
      }));
      await undo.click({ timeout: 3000 });
      const restored = await until(async () => (await editor.evaluate(el => el.value ?? el.innerText)).trim() === original.trim(),
        2500).catch(() => false);
      if (!restored) throw new Error(((await page.locator('#ocr-first-notice').textContent().catch(() => '')) ||
        'Undo did not restore the live draft') + ' · ' + JSON.stringify(beforeUndo));
      return [site, `verified paste, OCR, draft insertion and Undo (HTTP ${response?.status()})`];
    } catch (error) {
      return [site, `unverified at ${page.url()} · ${error.message.split('\n').slice(0, 12).join(' | ') + ' · ' + (await page.title().catch(() => '')).slice(0, 80)}`];
    } finally {
      await page.close();
    }
  }
  for (const item of pages) results.push(await verify(item));
  for (const [site, status] of results) t.diagnostic(`${site} · ${status}`);
});

test('trusted clipboard paste and OS-style drag each consume a one-time native upload', async t => {
  const { context, worker } = await browser(t);
  const page = context.pages()[0];
  await page.goto('https://chatgpt.com/ocr-fixture');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://chatgpt.com' });
  const draft = page.locator('#prompt-textarea');
  const bytes = await page.evaluate(async () => {
    window.nativeUploads = [];
    for (const type of ['paste', 'drop']) document.addEventListener(type, event => {
      if (event.isTrusted && (event.clipboardData || event.dataTransfer).files.length)
        window.nativeUploads.push(type);
    });
    const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 80 });
    const draw = canvas.getContext('2d');
    draw.fillStyle = 'white';
    draw.fillRect(0, 0, 300, 80);
    draw.fillStyle = 'black';
    draw.font = '20px Arial';
    draw.fillText('Launch checklist', 12, 50);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  const arm = async () => {
    await draft.focus();
    assert.equal(await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return (await chrome.tabs.sendMessage(tab.id, { type: 'OCR_ARM_UPLOAD' })).ok;
    }), true);
  };
  await arm();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
  await until(() => page.evaluate(() => window.nativeUploads.includes('paste')));
  assert.equal(await fixture(page), false);
  await until(() => dialog(page).then(control => control('Cancel')));

  const files = await mkdtemp(join(tmpdir(), 'ocr-first-drop-'));
  t.after(() => rm(files, { recursive: true, force: true }));
  const filename = join(files, 'clipboard.png');
  await writeFile(filename, Buffer.from(bytes));
  await arm();
  const { x, y } = await draft.boundingBox();
  const cdp = await context.newCDPSession(page);
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await cdp.send('Input.dispatchDragEvent', {
      type, x: x + 8, y: y + 8, data: { items: [], files: [filename], dragOperationsMask: 1 },
    });
  }
  assert.deepEqual(await page.evaluate(() => window.nativeUploads), ['paste', 'drop']);
  assert.equal(await fixture(page, { type: 'drop' }), false);
});

test('counter serializes concurrent tabs and deduplicates retries', async t => {
  const { context, worker, base } = await browser(t);
  const first = context.pages()[0];
  const second = await context.newPage();
  await Promise.all([first.goto('https://chatgpt.com/ocr-fixture'), second.goto('https://claude.ai/ocr-fixture')]);
  // The actual extension content-script world exposes runtime messaging to its tab.
  const findWorld = async page => {
    const session = await context.newCDPSession(page);
    let id;
    session.on('Runtime.executionContextCreated', ({ context }) => {
      if (context.name === 'OCR First') id = context.id;
    });
    await session.send('Runtime.enable');
    return { session, id: await until(() => id) };
  };
  const [one, two] = await Promise.all([findWorld(first), findWorld(second)]);
  const send = async ({ session, id }, type, insertion, difference) => {
    const message = { type, id: insertion.id, timestamp: insertion.timestamp, difference };
    const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
      expression: `chrome.runtime.sendMessage(${JSON.stringify(message)})`, contextId: id, awaitPromise: true, returnByValue: true,
    });
    assert.equal(exceptionDetails, undefined);
    assert.equal(result.value.ok, true);
  };
  const left = { id: crypto.randomUUID(), timestamp: Date.now() };
  const right = { id: crypto.randomUUID(), timestamp: Date.now() };
  const get = () => worker.evaluate(async () => (await chrome.storage.local.get('draftStats')).draftStats);
  await Promise.all([send(one, 'OCR_STATS_ADD', left, 100), send(two, 'OCR_STATS_ADD', right, -20),
    send(one, 'OCR_STATS_ADD', left, 100)]);
  assert.equal((await get()).count, 2);
  assert.equal((await get()).difference, 80);
  await send(one, 'OCR_STATS_UNDO', left);
  await send(one, 'OCR_STATS_UNDO', left);
  assert.equal((await get()).count, 1);
  assert.equal((await get()).difference, -20);
  await worker.evaluate(() => chrome.storage.local.set({ estimatedSaved: 72, conversions: 2 }));
  const popup = await context.newPage();
  await popup.goto(base + 'popup.html');
  await until(async () => (await popup.locator('#saved').textContent()) === '-20');
  assert.equal(await popup.locator('#count').textContent(), '1');
  assert.match(await popup.locator('#legacy').textContent(), /72 tokens across 2 insertions/);
});

test('large supported images require resize consent and can be retried', async t => {
  const { context } = await browser(t);
  const page = context.pages()[0];
  await page.goto('https://chatgpt.com/ocr-fixture');
  const control = await dialog(page);
  assert.equal(await fixture(page, { width: 4600, height: 4400, font: '66px Arial' }), false);
  await until(() => control('Extract text'));
  await until(() => control('Resize locally for OCR'));
  await until(() => control('Retry'));
  await until(() => control('Extracted text', 'read'));
  await until(() => control('Cancel'));
  assert.equal(await page.locator('#prompt-textarea').inputValue(), 'Existing draft');
});

test('OCR benchmark reports accuracy and contrasts a local upscale candidate', async t => {
  const { context, base } = await browser(t);
  const page = context.pages()[0];
  await page.goto(base + 'manual.html');
  const scores = await page.evaluate(async () => {
    function distance(expected, result) {
      let row = Array.from({ length: result.length + 1 }, (_, i) => i);
      for (const [i, char] of [...expected].entries()) {
        const next = [i + 1];
        for (const [j, read] of [...result].entries())
          next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(char !== read)));
        row = next;
      }
      return row.at(-1);
    }

    const cases = [
      { name: 'small text', text: 'Log entry 41: file saved.', font: '11px Arial' },
      { name: 'indented code', text: 'if ready:\n    run_task()', font: '28px Menlo' },
      { name: 'two-column table', text: 'Item    Quantity\nPaper   12\nInk     3', font: '28px Menlo' },
      { name: 'cursive sample', text: 'Meet me at noon', font: '34px cursive' },
      { name: 'equation', text: 'x² + y² = r²', font: '30px Arial' },
    ];
    const results = [];
    for (const item of cases) {
      const canvas = Object.assign(document.createElement('canvas'), { width: 420, height: 145 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = item.name === 'small text' ? '#777' : '#000';
      ctx.font = item.font;
      item.text.split('\n').forEach((line, index) => ctx.fillText(line, 12, 45 + index * 37));
      for (const scale of item.name === 'small text' ? [1, 2] : [1]) {
        const file = new File([await new Promise(resolve => canvas.toBlob(resolve))], item.name + '.png', { type: 'image/png' });
        const result = await OcrImages.recognize(file, await OcrImages.inspect(file), 'eng', false,
          new AbortController().signal, scale > 1);
        results.push({ name: item.name, scale, text: result.text.trimEnd(), confidence: result.confidence,
          cer: distance(item.text, result.text.trimEnd()) / item.text.length });
      }
    }
    return results;
  });
  for (const score of scores) t.diagnostic(JSON.stringify(score));
  assert.equal(scores.length, 6);
  assert.ok(scores.some(score => score.cer > 0), 'Difficult fixtures should expose limitations');
});

test('capture store screenshots', { skip: !process.env.OCR_STORE_SHOTS }, async t => {
  const { context } = await browser(t);
  const page = context.pages()[0];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('https://chatgpt.com/ocr-fixture', route => route.fulfill({
    contentType: 'text/html',
    body: `<meta charset="utf-8"><style>
      * { box-sizing: border-box; }
      body { margin: 0; background: #f0f4f8; color: #16243a; font: 17px/1.5 system-ui, sans-serif; }
      header { background: #fff; border-bottom: 1px solid #d8e0e8; padding: 20px 48px; font-size: 20px; font-weight: 700; }
      main { width: 800px; margin: 70px auto; }
      h1 { font-size: 32px; margin: 0 0 14px; }
      article { background: #fff; border-radius: 14px; padding: 30px; border: 1px solid #d8e0e8; }
      h2 { margin: 0; font-size: 24px; }
      textarea { margin-top: 28px; width: 100%; height: 160px; border-radius: 14px; border: 1px solid #a5b8ce; padding: 20px; font: inherit; }
    </style><header>OCR First · Chat demo</header><main><h1>From screenshot to editable draft</h1>
    <article><h2>Launch checklist</h2><p>Confirm the release date.<br>Send the preview on Friday.</p></article>
    <textarea id="prompt-textarea" aria-label="Chat draft">Please summarize this checklist.</textarea></main>`,
  }));
  await page.goto('https://chatgpt.com/ocr-fixture');
  const control = await dialog(page);
  await fixture(page, { lines: ['Launch checklist', 'Confirm the release date.', 'Send the preview on Friday.'] });
  await until(() => control('Extract text', 'read').then(text => text === ''));
  await page.screenshot({ path: 'webstore/01-paste.png' });
  await until(() => control('Extract text'));
  await until(() => control('Extracted text', 'read'));
  await until(() => control('View original'));
  await page.screenshot({ path: 'webstore/02-review.png' });
  await until(() => control('Add after draft'));
  await page.getByRole('button', { name: 'Undo', exact: true }).waitFor();
  await page.screenshot({ path: 'webstore/03-draft.png' });
});

test('optional origin registration and disabling leave other sites unaffected', async t => {
  const origin = 'https://ocr-example.test';
  const secondOrigin = 'https://other-example.test';
  const extras = [origin, secondOrigin];
  const editor = 'textarea[aria-label=Message]';
  // Pregrant fixture hosts in a disposable copy to automate post-consent registration.
  const testExtension = await mkdtemp(join(tmpdir(), 'ocr-permission-fixture-'));
  await cp(extension, testExtension, { recursive: true });
  const manifestPath = join(testExtension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = extras.map(site => site + '/*');
  await writeFile(manifestPath, JSON.stringify(manifest));
  const { context, base, worker } = await browser(t, false, testExtension);
  t.after(() => rm(testExtension, { recursive: true, force: true }));
  const page = context.pages()[0];
  for (const site of extras) await context.route(site + '/ocr-fixture', route => route.fulfill({
    contentType: 'text/html', body: '<textarea aria-label="Message" placeholder="Ask a question"></textarea>',
  }));
  const popup = await context.newPage();
  await popup.goto(base + 'popup.html');
  await page.goto(origin + '/ocr-fixture');
  const other = await context.newPage();
  await other.goto(secondOrigin + '/ocr-fixture');
  const getId = async site => worker.evaluate(async site =>
    (await chrome.tabs.query({ url: site + '/*' }))[0].id, site);
  const change = (site, tabId, type) => popup.evaluate(message => chrome.runtime.sendMessage(message),
    { type, origin: site, tabId });
  for (const site of extras) {
    assert.deepEqual(await change(site, await getId(site), 'OCR_ENABLE_ORIGIN'), { ok: true });
  }
  await page.reload();
  await other.reload();
  await until(async () => !await fixture(page, { selector: editor }));
  await until(() => dialog(page).then(control => control('Cancel')));
  // This fixture has required host access, so Chrome rejects removing the grant itself.
  // The same action must still disable and unregister the site's integration.
  assert.match((await change(origin, await getId(origin), 'OCR_DISABLE_ORIGIN')).error, /required permissions/);
  await until(() => fixture(page, { selector: editor }));
  await page.reload();
  assert.equal(await fixture(page, { selector: editor }), true);
  await until(async () => !await fixture(other, { selector: editor }));
});

test('PNG, JPEG and WebP OCR requests from chat tabs and Manual OCR can overlap', async t => {
  const { context, base } = await browser(t);
  const first = context.pages()[0];
  const second = await context.newPage();
  const manual = await context.newPage();
  await Promise.all([first.goto('https://chatgpt.com/ocr-fixture'), second.goto('https://grok.com/ocr-fixture'),
    manual.goto(base + 'manual.html')]);
  await second.route('https://grok.com/ocr-fixture', route => route.fulfill({
    contentType: 'text/html', body: '<textarea id="prompt-textarea" placeholder="Ask a question"></textarea>',
  }));
  await second.reload();
  assert.equal(await fixture(first, { mimeType: 'image/jpeg', lines: ['First sample'] }), false);
  assert.equal(await fixture(second, { mimeType: 'image/webp', lines: ['Second sample'] }), false);
  const png = Buffer.from(await manual.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 500, height: 150 });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 500, 150);
    ctx.fillStyle = 'black';
    ctx.font = '44px Arial';
    ctx.fillText('Third sample', 30, 70);
    return canvas.toDataURL().split(',')[1];
  }), 'base64');
  await manual.locator('#file').setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: png });
  const [a, b] = await Promise.all([dialog(first), dialog(second)]);
  await Promise.all([a('Extract text'), b('Extract text'), manual.getByRole('button', { name: 'Extract text' }).click()]);
  const [r1, r2, r3] = await Promise.all([until(() => a('Extracted text', 'read')),
    until(() => b('Extracted text', 'read')),
    until(() => manual.getByLabel('Extracted text', { exact: true }).inputValue())]);
  assert.deepEqual([r1, r2, r3], ['First sample', 'Second sample', 'Third sample']);
});

test('Equation mode recovers printed powers and numeric subscripts offline', async t => {
  const { context, base } = await browser(t);
  const page = context.pages()[0];
  await page.goto(base + 'manual.html');
  const results = [];
  for (const [text, dark] of [['x² + y² = r²', false], ['a² + b² = c²', true], ['x₁ + x₂ = 12', false], ['E = mc²', false]]) {
    const png = Buffer.from(await page.evaluate(({ text, dark }) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 420, height: 145 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = dark ? '#171717' : '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = dark ? '#fff' : '#000';
      ctx.font = '30px Arial';
      ctx.fillText(text, 12, 45);
      return canvas.toDataURL().split(',')[1];
    }, { text, dark }), 'base64');
    await page.locator('#file').setInputFiles({ name: 'equation.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('checkbox', { name: 'Equation mode' }).check();
    await page.getByRole('button', { name: 'Extract text' }).click();
    const extracted = page.getByRole('textbox', { name: 'Extracted text', exact: true });
    await extracted.waitFor({ timeout: 10000 });
    const result = await extracted.inputValue();
    t.diagnostic(`${text} → ${result}`);
    results.push(result.replace(/\s/g, '').replaceAll('X', 'x'));
    assert.equal(await page.getByText('Open full-size image').count(), 1);
  }
  assert.deepEqual(results, ['x^{2}+y^{2}=r^{2}', 'a^{2}+b^{2}=c^{2}', 'x_{1}+x_{2}=12', 'E=mc^{2}']);

  await page.goto('https://chatgpt.com/ocr-fixture');
  const control = await dialog(page);
  assert.equal(await fixture(page, { lines: ['E = mc²'], font: '30px Arial' }), false);
  await until(() => control('Equation mode'));
  await until(() => control('Extract text'));
  const reviewed = await until(() => control('Extracted text', 'read'));
  assert.equal(reviewed.replace(/\s/g, ''), 'E=mc^{2}');
  await until(() => control('Replace draft'));
  const editor = page.locator('#prompt-textarea');
  await until(async () => (await editor.inputValue()) === reviewed);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await until(async () => (await editor.inputValue()) === 'Existing draft');
});

test('Equation mode exports stacked fractions and bracketed matrices as LaTeX offline', async t => {
  const { context, base } = await browser(t);
  const page = context.pages()[0];
  await page.goto(base + 'manual.html');
  const cases = [
    ['fraction', String.raw`\frac{1}{2}`],
    ['nested', String.raw`\frac{\frac{1}{2}}{3}`],
    ['inline', String.raw`\frac{1}{2}=0.5`],
    ['square', String.raw`\begin{bmatrix}1&2\\3&4\end{bmatrix}`],
    ['round', String.raw`\begin{pmatrix}12&-3\\4&5\end{pmatrix}`],
    ['vector', String.raw`\begin{bmatrix}7\\8\\9\end{bmatrix}`],
  ];
  for (const [kind, expected] of cases) {
    const png = Buffer.from(await page.evaluate(kind => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 500, height: 250 });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = ctx.strokeStyle = '#111';
      ctx.textAlign = 'center';
      ctx.font = '38px Arial';
      ctx.lineWidth = 2;
      if (['fraction', 'nested', 'inline'].includes(kind)) {
        if (kind === 'nested') {
          ctx.fillText('1', 150, 45);
          ctx.fillText('2', 150, 96);
          ctx.fillText('3', 150, 169);
          ctx.fillRect(125, 55, 50, 3);
          ctx.fillRect(110, 115, 80, 3);
        } else {
          ctx.fillText('1', 150, 58);
          ctx.fillText('2', 150, 127);
          ctx.fillRect(123, 76, 54, 3);
          if (kind === 'inline') ctx.fillText('= 0.5', 242, 91);
        }
      } else {
        const vector = kind === 'vector';
        const rows = vector ? [['7'], ['8'], ['9']] : kind === 'round' ? [['12', '−3'], ['4', '5']] : [['1', '2'], ['3', '4']];
        rows.forEach((row, y) => row.forEach((cell, x) => ctx.fillText(cell, 115 + x * 86, 72 + y * 58)));
        const right = vector ? 156 : 243;
        const bottom = vector ? 203 : 145;
        if (kind === 'round') {
          ctx.font = '145px Arial';
          ctx.fillText('(', 60, 128);
          ctx.fillText(')', right + 4, 128);
        } else {
          ctx.beginPath();
          ctx.moveTo(77, 30);
          ctx.lineTo(60, 30);
          ctx.lineTo(60, bottom);
          ctx.lineTo(77, bottom);
          ctx.moveTo(right - 17, 30);
          ctx.lineTo(right, 30);
          ctx.lineTo(right, bottom);
          ctx.lineTo(right - 17, bottom);
          ctx.stroke();
        }
      }
      return canvas.toDataURL().split(',')[1];
    }, kind), 'base64');
    await page.locator('#file').setInputFiles({ name: kind + '.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('checkbox', { name: 'Equation mode' }).check();
    await page.getByRole('button', { name: 'Extract text' }).click();
    const extracted = page.getByRole('textbox', { name: 'Extracted text', exact: true });
    await extracted.waitFor({ timeout: 10000 });
    const result = await extracted.inputValue();
    t.diagnostic(`${kind} → ${result}`);
    assert.equal(result.replace(/\s/g, ''), expected);
  }
});

test('Equation mode reads rendered MathML screenshots offline', async t => {
  const { context, base } = await browser(t);
  const page = context.pages()[0];
  await page.goto(base + 'manual.html');
  const renderer = await context.newPage();
  for (const [formula, expected] of [
    ['<mfrac><mn>17</mn><mn>25</mn></mfrac>', String.raw`\frac{17}{25}`],
    ['<mo>[</mo><mtable><mtr><mtd><mn>4</mn></mtd><mtd><mn>7</mn></mtd></mtr><mtr><mtd><mn>8</mn></mtd><mtd><mn>9</mn></mtd></mtr></mtable><mo>]</mo>',
      String.raw`\begin{bmatrix}4&7\\8&9\end{bmatrix}`],
  ]) {
    await renderer.setContent(`<div id="formula" style="display:inline-block;background:white;color:black;padding:12px">
      <math display="block" style="font-size:54px"><mrow>${formula}</mrow></math></div>`);
    const png = await renderer.locator('#formula').screenshot();
    await page.locator('#file').setInputFiles({ name: 'rendered-formula.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('checkbox', { name: 'Equation mode' }).check();
    await page.getByRole('button', { name: 'Extract text' }).click();
    const extracted = page.getByRole('textbox', { name: 'Extracted text', exact: true });
    await extracted.waitFor({ timeout: 10000 });
    const result = await extracted.inputValue();
    t.diagnostic(result);
    assert.equal(result.replace(/\s/g, ''), expected);
  }
});
