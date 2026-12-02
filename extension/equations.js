// Own one neural worker for the lifetime of the offscreen document.
let equationWorker;
let equationDevice;
const mathRuntime = chrome.runtime.getURL('vendor/transformers/');

function stopEquationWorker() {
  equationWorker?.terminate();
  equationWorker = undefined;
  equationDevice = undefined;
}

function runEquationWorker(dataUrl, device, onProgress, signal) {
  if (!equationWorker || equationDevice !== device) {
    stopEquationWorker();
    equationWorker = new Worker(chrome.runtime.getURL('math-worker.js'), { type: 'module' });
    equationDevice = device;
  }
  const worker = equationWorker;
  return new Promise((resolve, reject) => {
    function finish(error, result) {
      worker.onmessage = worker.onerror = null;
      signal.removeEventListener('abort', abort);
      if (error) {
        stopEquationWorker();
        reject(error);
      } else {
        resolve(result);
      }
    }
    function abort() { finish(signal.reason); }
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.type === 'EQUATION_OCR_PROGRESS') onProgress(data);
      else if (data.ok) finish(null, data.result);
      else finish(new Error(data.error));
    };
    worker.onerror = event => finish(new Error(event.message || 'Math worker could not start.'));
    worker.postMessage({ dataUrl, device, runtime: mathRuntime });
  });
}

async function recognizeEquation(dataUrl, onProgress, signal, forceWasm = false) {
  // Once the CPU provider works, subsequent jobs reuse it.
  const device = forceWasm ? 'wasm' : equationDevice || (navigator.gpu ? 'webgpu' : 'wasm');
  try {
    const result = await runEquationWorker(dataUrl, device, onProgress, signal);
    if (device === 'webgpu' && !result.text) {
      throw new Error('WebGPU returned an empty result.');
    }
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (device !== 'webgpu') throw error;
    onProgress({ type: 'EQUATION_OCR_PROGRESS', status: 'fallback' });
    return await runEquationWorker(dataUrl, 'wasm', onProgress, signal);
  }
}
