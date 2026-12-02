const maxJobs = 5;
const maxEncodedBytes = 30 * 1024 * 1024;
const queue = [];
let active;
let worker;
let workerLanguage;
let workerGeneration = 0;

async function resetWorker() {
  const previous = worker;
  workerGeneration++;
  worker = undefined;
  workerLanguage = undefined;
  await previous?.terminate();
}

async function getWorker(language) {
  if (worker && workerLanguage !== language) await resetWorker();
  if (!worker) {
    const generation = ++workerGeneration;
    let rejectStartup;
    let timer;
    const startupFailure = new Promise((_resolve, reject) => {
      rejectStartup = reject;
      timer = setTimeout(() => reject(new Error('OCR could not start. Try again.')), 30000);
    });
    let initializing = true;
    const loading = Tesseract.createWorker(language, 1, {
      workerPath: chrome.runtime.getURL('vendor/worker.min.js'),
      corePath: chrome.runtime.getURL('vendor/core/'),
      langPath: chrome.runtime.getURL('vendor/lang/'),
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler(error) {
        if (generation !== workerGeneration) return;
        const failure = new Error(String(error));
        if (initializing) rejectStartup(failure);
        else active?.interrupt?.(failure);
      },
    });
    try {
      worker = await Promise.race([loading, startupFailure]);
      workerLanguage = language;
    } catch (error) {
      // Tesseract may still resolve after a startup timeout. Retire that worker on arrival.
      loading.then(lateWorker => lateWorker.terminate()).catch(() => {});
      throw error;
    } finally {
      initializing = false;
      clearTimeout(timer);
    }
  }
  return worker;
}

async function runQueue() {
  if (active || !queue.length) return;
  const job = queue.shift();
  active = job;
  let timer;
  try {
    const ocr = job.equation ? null : await getWorker(job.language);
    if (job.cancelled) throw new Error('Cancelled');
    const interrupted = new Promise(resolve => {
      job.interrupt = error => resolve({ error });
    });
    timer = setTimeout(() => {
      job.cancelled = true;
      job.controller?.abort();
      job.interrupt(new Error('OCR timed out. Try again.'));
    }, job.equation ? 10 * 60 * 1000 : 90000);
    if (job.equation) job.controller = new AbortController();
    const recognition = job.equation
      ? recognizeEquation(job.dataUrl, progress => {
        if (!job.cancelled) chrome.runtime.sendMessage({ ...progress, id: job.id }).catch(() => {});
      }, job.controller.signal)
      : ocr.recognize(job.dataUrl).then(result => result.data);
    const outcome = await Promise.race([
      interrupted,
      recognition.then(result => ({ result })),
    ]);
    if (outcome.error) throw outcome.error;
    job.reply({ ok: true, text: outcome.result.text, confidence: outcome.result.confidence });
  } catch (error) {
    const message = String(error.message || error);
    job.reply({ ok: false, error: job.equation && !job.cancelled
      ? 'Equation mode could not load or run the model. Try again, use Text OCR, or keep the original image.' : message });
    if (job.equation && !job.cancelled) console.warn('Equation OCR:', message);
    if (!job.equation) await resetWorker().catch(() => {});
  } finally {
    clearTimeout(timer);
    active = undefined;
    void runQueue();
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.target !== 'offscreen') return;
  if (message.type === 'OCR_CANCEL') {
    const index = queue.findIndex(job => job.id === message.id);
    if (index !== -1) queue.splice(index, 1)[0].reply({ ok: false, error: 'Cancelled' });
    if (active?.id === message.id) {
      active.cancelled = true;
      active.reply({ ok: false, error: 'Cancelled' });
      active.controller?.abort();
      active.interrupt?.(new Error('Cancelled'));
    }
    reply({ ok: true });
    return;
  }
  if (message.type !== 'OCR_REQUEST') return;
  if (typeof message.dataUrl !== 'string' || !['eng', 'spa'].includes(message.language)) {
    reply({ ok: false, error: 'Invalid OCR request' });
    return;
  }
  const pendingBytes = queue.reduce((total, job) => total + job.dataUrl.length, active?.dataUrl.length || 0);
  if (queue.length + Number(Boolean(active)) >= maxJobs || pendingBytes + message.dataUrl.length > maxEncodedBytes) {
    reply({ ok: false, error: 'OCR queue is full. Wait for an image to finish and try again.' });
    return;
  }
  let replied = false;
  queue.push({ ...message, reply: response => {
    if (replied) return;
    replied = true;
    reply(response);
  }});
  void runQueue();
  return true;
});
