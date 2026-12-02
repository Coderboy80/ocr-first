const offscreenUrl = chrome.runtime.getURL('offscreen.html');
let creating;
const equationClients = new Map();

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.url !== offscreenUrl || message.type !== 'EQUATION_OCR_PROGRESS') return;
  const port = equationClients.get(message.id);
  if (!port) return;
  try { port.postMessage(message); } catch { equationClients.delete(message.id); }
});

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [offscreenUrl] });
  if (contexts.length) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: 'offscreen.html', reasons: ['WORKERS'], justification: 'Run bundled OCR locally in a Web Worker',
    }).finally(() => { creating = undefined; });
  }
  await creating;
}

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'ocr-first-job') return;
  let id;
  let sent = false;
  let disconnected = false;
  port.onDisconnect.addListener(() => {
    disconnected = true;
    equationClients.delete(id);
    if (sent) chrome.runtime.sendMessage({ target: 'offscreen', type: 'OCR_CANCEL', id }).catch(() => {});
  });
  port.onMessage.addListener(async message => {
    if (id || message.type === 'OCR_KEEPALIVE') return;
    id = crypto.randomUUID();
    try {
      await ensureOffscreen();
      if (disconnected) return;
      sent = true;
      if (message.equation === true) equationClients.set(id, port);
      const result = await chrome.runtime.sendMessage({
        target: 'offscreen', type: 'OCR_REQUEST', id, dataUrl: message.dataUrl, language: message.language, equation: message.equation === true,
      });
      sent = false;
      if (!disconnected) port.postMessage(result);
    } catch (error) {
      if (!disconnected) port.postMessage({ ok: false, error: String(error.message || error) });
    } finally {
      equationClients.delete(id);
    }
  });
});

let statsWrites = Promise.resolve();
const maxEntries = 4096;
const retention = 60 * 60 * 1000;

async function updateStats(message) {
  const now = Date.now();
  if (typeof message.id !== 'string' || !/^[\da-f-]{36}$/.test(message.id) ||
      !Number.isSafeInteger(message.timestamp) || message.timestamp > now + 5000 ||
      message.timestamp < now - retention ||
      (message.type === 'OCR_STATS_ADD' && !Number.isSafeInteger(message.difference))) {
    return { ok: false };
  }
  const { draftStats } = await chrome.storage.local.get({
    draftStats: { difference: 0, count: 0, entries: {} },
  });
  const entries = draftStats.entries;
  for (const [id, entry] of Object.entries(entries)) {
    if (entry.timestamp < now - retention) delete entries[id];
  }
  const entry = entries[message.id];
  if (message.type === 'OCR_STATS_ADD') {
    if (entry) return { ok: true };
    if (Object.keys(entries).length >= maxEntries) return { ok: false };
    entries[message.id] = { timestamp: message.timestamp, difference: message.difference };
    draftStats.count++;
    draftStats.difference += message.difference;
  } else {
    if (!entry || entry.undone) return { ok: true };
    entry.undone = true;
    draftStats.count--;
    draftStats.difference -= entry.difference;
  }
  await chrome.storage.local.set({ draftStats });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!['OCR_STATS_ADD', 'OCR_STATS_UNDO'].includes(message.type) || !sender.tab) return;
  const update = statsWrites.then(() => updateStats(message));
  statsWrites = update.catch(() => {});
  update.then(reply, () => reply({ ok: false }));
  return true;
});

let originWrites = Promise.resolve();
const orderedOriginChange = (change) => {
  const update = originWrites.then(change);
  originWrites = update.catch(() => {});
  return update;
};

async function removeOrigin(origin) {
  const { extraOrigins = [] } = await chrome.storage.local.get('extraOrigins');
  await chrome.storage.local.set({ extraOrigins: extraOrigins.filter(value => value !== origin) });
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  const ids = scripts.filter(script => script.id.startsWith('ocr-extra-') && script.matches.includes(origin + '/*'))
    .map(script => script.id);
  if (ids.length) await chrome.scripting.unregisterContentScripts({ ids });
}

chrome.permissions.onRemoved.addListener(() => {
  orderedOriginChange(async () => {
    const { extraOrigins = [] } = await chrome.storage.local.get('extraOrigins');
    for (const origin of extraOrigins) {
      if (!await chrome.permissions.contains({ origins: [origin + '/*'] })) await removeOrigin(origin);
    }
  }).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('popup.html') ||
      !['OCR_ENABLE_ORIGIN', 'OCR_DISABLE_ORIGIN'].includes(message.type)) return;
  orderedOriginChange(async () => {
    const origin = new URL(message.origin).origin;
    if (origin !== message.origin || !origin.startsWith('https://')) throw new Error('Choose an HTTPS site.');
    const match = origin + '/*';
    if (message.type === 'OCR_DISABLE_ORIGIN') {
      await removeOrigin(origin);
      await chrome.permissions.remove({ origins: [match] });
      return;
    }
    if (!await chrome.permissions.contains({ origins: [match] })) throw new Error('Site permission is required.');
    const tab = await chrome.tabs.get(message.tabId);
    if (new URL(tab.url).origin !== origin) throw new Error('The tab changed. Try again.');
    const { extraOrigins = [] } = await chrome.storage.local.get('extraOrigins');
    if (!extraOrigins.includes(origin)) {
      const id = 'ocr-extra-' + crypto.randomUUID();
      await chrome.scripting.registerContentScripts([
        { id, matches: [match], js: ['images.js', 'review.js', 'content.js'], runAt: 'document_start' },
      ]);
      try {
        await chrome.storage.local.set({ extraOrigins: [...extraOrigins, origin] });
      } catch (error) {
        await chrome.scripting.unregisterContentScripts({ ids: [id] });
        throw error;
      }
    }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['images.js', 'review.js', 'content.js'] });
  }).then(() => reply({ ok: true }), error => reply({ ok: false, error: error.message }));
  return true;
});
