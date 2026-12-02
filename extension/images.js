globalThis.OcrImages = (() => {
  const MiB = 1024 * 1024;
  const types = new Set(['image/png', 'image/jpeg', 'image/webp']);
  const maxImages = 5;
  const maxBatchBytes = 25 * MiB;
  const maxPixels = 20000000;

  // Read dimensions before asking Chromium to allocate a decoded bitmap.
  function dimensions(bytes, type) {
    const view = new DataView(bytes);
    const tag = (offset, length) => String.fromCharCode(...new Uint8Array(bytes, offset, length));
    if (type === 'image/png' && view.getUint32(0) === 0x89504e47 &&
        view.getUint32(4) === 0x0d0a1a0a && tag(12, 4) === 'IHDR')
      return [view.getUint32(16), view.getUint32(20)];
    if (type === 'image/webp' && tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP') {
      const chunk = tag(12, 4);
      if (chunk === 'VP8X') return [(view.getUint32(24, true) & 0xffffff) + 1,
        (view.getUint32(26, true) >>> 8) + 1];
      if (chunk === 'VP8L' && view.getUint8(20) === 0x2f) {
        const bits = view.getUint32(21, true);
        return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
      }
      if (chunk === 'VP8 ' && tag(23, 3) === '\x9d\x01\x2a')
        return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    }
    if (type === 'image/jpeg' && view.getUint16(0) === 0xffd8) {
      const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
      for (let offset = 2; offset + 4 < view.byteLength;) {
        if (view.getUint8(offset++) !== 0xff) break;
        while (view.getUint8(offset) === 0xff) offset++;
        const marker = view.getUint8(offset++);
        if (marker === 0xda || marker === 0xd9) break;
        const length = view.getUint16(offset);
        if (length < 2) break;
        if (frameMarkers.has(marker)) return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
        offset += length;
      }
    }
    throw new Error('Cannot read image dimensions');
  }

  async function inspect(file) {
    if (!types.has(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
    if (file.size > 20 * MiB) throw new Error('Image exceeds the 20 MiB resize limit.');
    let width, height;
    try { [width, height] = dimensions(await file.arrayBuffer(), file.type); }
    catch { throw new Error('This image is corrupt or has an unsupported format.'); }
    if (!width || !height || width > 16384 || height > 16384 || width * height > 32_000_000)
      throw new Error('Image is too large to decode safely.');
    return { width, height, resize: file.size > 10 * MiB || width * height > maxPixels };
  }

  function canEnhance(info) {
    return !info.resize && info.width * info.height <= 500_000;
  }

  async function prepare(file, info, allowResize, enhance) {
    if (enhance && canEnhance(info)) {
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = new OffscreenCanvas(bitmap.width * 2, bitmap.height * 2);
        const ctx = canvas.getContext('2d');
        ctx.filter = 'contrast(135%)';
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return await canvas.convertToBlob();
      } finally {
        bitmap.close();
      }
    }
    if (!info.resize) return file;
    if (!allowResize) throw new Error('Allow resizing to process this image.');
    const scale = Math.min(Math.sqrt(8_000_000 / (info.width * info.height)), 0.9);
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = new OffscreenCanvas(Math.max(1, Math.floor(bitmap.width * scale)),
        Math.max(1, Math.floor(bitmap.height * scale)));
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const resized = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
      if (resized.size > 10 * MiB) throw new Error('Resized image exceeds the 10 MiB limit.');
      return resized;
    } finally {
      bitmap.close();
    }
  }

  function read(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function prepareEquation(blob) {
    const bitmap = await createImageBitmap(blob);
    try {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)),
        Math.max(1, Math.round(bitmap.height * scale)));
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return await canvas.convertToBlob({ type: 'image/png' });
    } finally {
      bitmap.close();
    }
  }

  async function recognize(file, info, language, resize, signal, enhance = false, equation = false, onProgress) {
    const input = await prepare(file, info, resize, enhance && !equation);
    signal.throwIfAborted();
    const prepared = equation ? await prepareEquation(input) : input;
    signal.throwIfAborted();
    const dataUrl = await read(prepared);
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: 'ocr-first-job' });
      const heartbeat = equation ? setInterval(() => port.postMessage({ type: 'OCR_KEEPALIVE' }), 15000) : null;
      function cleanup() {
        clearInterval(heartbeat);
        signal.removeEventListener('abort', abort);
      }
      const abort = () => {
        cleanup();
        port.disconnect();
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, { once: true });
      port.onDisconnect.addListener(() => {
        cleanup();
        reject(new Error('OCR connection was interrupted. Try again or reload the tab.'));
      });
      port.onMessage.addListener(result => {
        if (result?.type === 'EQUATION_OCR_PROGRESS') {
          onProgress?.(result);
          return;
        }
        cleanup();
        port.disconnect();
        if (!result?.ok) reject(new Error(result?.error || 'OCR failed.'));
        else resolve(result);
      });
      port.postMessage({ dataUrl, language, equation });
    });
  }

  function batchError(files) {
    if (files.length > maxImages || files.reduce((total, file) => total + file.size, 0) > maxBatchBytes)
      return 'Choose up to 5 images totaling at most 25 MiB.';
    return '';
  }

  return { supported: file => types.has(file.type), inspect, recognize, batchError, canEnhance };
})();
