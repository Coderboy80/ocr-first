import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { formatEquation } from '../extension/equation-layout.js';

test('Texify output keeps mixed prose and supplies compatible LaTeX delimiters', () => {
  assert.equal(formatEquation('Use $x^2$ to solve this.'), 'Use $x^2$ to solve this.');
  assert.equal(formatEquation(String.raw`\[\frac{3}{2}\]`), '$$\n' + String.raw`\frac{3}{2}` + '\n$$');
  assert.equal(formatEquation(String.raw`\(x+1\)`), '$x+1$');
  assert.equal(formatEquation('\x60\x60\x60latex\r\nx^2=1\u0000\r\n\x60\x60\x60'), '$$\nx^2=1\n$$');
  assert.equal(formatEquation('$$\n$$'), '');
});

test('neural worker falls back to WASM, reuses it, relays progress, and cancels cleanly', async () => {
  const workers = [];
  class Worker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      workers.push(this);
    }
    postMessage(request) {
      this.request = request;
      if (request.dataUrl === 'cancel') return;
      queueMicrotask(() => {
        if (this.terminated) return;
        this.onmessage({ data: { type: 'EQUATION_OCR_PROGRESS', status: 'loading' } });
        this.onmessage({ data: request.device === 'webgpu'
          ? request.dataUrl === 'empty GPU'
            ? { ok: true, result: { text: '', confidence: null } }
            : { ok: false, error: 'GPU unavailable' }
          : { ok: true, result: { text: '$x$', confidence: null } } });
      });
    }
    terminate() { this.terminated = true; }
  }
  const ctx = { Worker, navigator: { gpu: {} }, chrome: { runtime: { getURL: name => 'chrome-extension://test/' + name } } };
  runInNewContext(await readFile(new URL('../extension/equations.js', import.meta.url), 'utf8'), ctx);
  const status = [];
  const controller = new AbortController();
  const run = (data, signal = controller.signal) => ctx.recognizeEquation(data, event => status.push(event.status), signal);
  assert.equal((await run('image')).text, '$x$');
  assert.deepEqual(status, ['loading', 'fallback', 'loading']);
  assert.equal(workers[0].terminated, true);
  assert.equal(workers[1].request.device, 'wasm');
  assert.equal(workers[1].request.runtime, 'chrome-extension://test/vendor/transformers/');
  assert.equal(workers[1].url, 'chrome-extension://test/math-worker.js');
  await run('another');
  assert.equal(workers.length, 2);
  const pending = run('cancel');
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(workers[1].terminated, true);
  assert.equal((await run('empty GPU', new AbortController().signal)).text, '$x$');
  assert.equal(workers[2].terminated, true);
  assert.equal(workers[3].request.device, 'wasm');
});

test('the extension ships the browser module and both matching ONNX runtime files', async () => {
  const directory = new URL('../extension/vendor/transformers/', import.meta.url);
  const [bundle, loader, wasm] = await Promise.all([
    readFile(new URL('transformers.min.js', directory), 'utf8'),
    readFile(new URL('ort-wasm-simd-threaded.jsep.mjs', directory), 'utf8'),
    readFile(new URL('ort-wasm-simd-threaded.jsep.wasm', directory)),
  ]);
  assert.doesNotMatch(bundle, /\bfrom\s*['"](?:onnxruntime|https?:)/);
  assert.ok(loader.length > 0);
  assert.deepEqual([...wasm.subarray(0, 4)], [0, 97, 115, 109]);
});
