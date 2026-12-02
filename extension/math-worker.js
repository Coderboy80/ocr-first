import { env, pipeline, RawImage } from './vendor/transformers/transformers.min.js';
import { formatEquation } from './equation-layout.js';

// This Texify export provides the merged decoder required by Transformers.js v3.
const modelId = 'Xenova/texify2';
const revision = '96fe731fe67e4701a744ead79422bec6624eccc7';
let recognizer;
const progressByFile = new Map();

function progress({ status, progress, file }) {
  if (status === 'progress') {
    if (!file?.endsWith('.onnx') || !Number.isFinite(progress)) return;
    progress = Math.floor(progress);
    if (progressByFile.get(file) === progress) return;
    progressByFile.set(file, progress);
  }
  self.postMessage({ type: 'EQUATION_OCR_PROGRESS', status, progress, file });
}

self.onmessage = async ({ data: { dataUrl, device, runtime } }) => {
  try {
    if (!recognizer) {
      env.allowLocalModels = false;
      env.allowRemoteModels = true;
      env.useBrowserCache = true;
      env.backends.onnx.wasm.wasmPaths = runtime;
      env.backends.onnx.wasm.numThreads = 1;
      env.backends.onnx.wasm.proxy = false;
      progress({ status: 'loading' });
      recognizer = await pipeline('image-to-text', modelId, {
        revision, dtype: 'q8', device, progress_callback: progress,
      });
    }
    progress({ status: 'inference' });
    const image = await RawImage.fromBlob(await (await fetch(dataUrl)).blob());
    const output = await recognizer(image, { max_new_tokens: 768, do_sample: false });
    const text = formatEquation(output[0]?.generated_text);
    if (!text) {
      self.postMessage({ ok: true, result: { text: '', confidence: null } });
      return;
    }
    self.postMessage({ ok: true, result: { text, confidence: null } });
  } catch (error) {
    self.postMessage({ ok: false, error: error.message || String(error) });
  }
};
