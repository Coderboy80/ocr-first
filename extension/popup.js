const ids = ['chatgpt', 'claude', 'grok', 'gemini', 'perplexity', 'copilot', 'deepseek', 'poe'];
const knownHosts = new Set([
  'chatgpt.com', 'chat.openai.com', 'claude.ai', 'grok.com', 'gemini.google.com', 'perplexity.ai',
  'www.perplexity.ai', 'copilot.microsoft.com', 'copilot.com', 'chat.deepseek.com', 'poe.com',
]);
const enabled = document.getElementById('enabled');
const status = document.getElementById('status');
const nativeUpload = document.getElementById('native-upload');
const extra = document.getElementById('extra-site');
let tab;
let origin;
let extraEnabled;

function renderStats({ count, difference } = { count: 0, difference: 0 }) {
  document.getElementById('saved').textContent = (difference > 0 ? '+' : '') + difference.toLocaleString();
  document.getElementById('count').textContent = count.toLocaleString();
}

async function initialize() {
  const state = await chrome.storage.local.get({
    enabled: true, sites: {}, estimatedSaved: 0, conversions: 0, extraOrigins: [], draftStats: { count: 0, difference: 0 },
  });
  enabled.checked = state.enabled;
  for (const id of ids) document.getElementById(id).checked = state.sites[id] !== false;
  renderStats(state.draftStats);
  if (state.conversions) {
    document.getElementById('legacy').textContent =
      `Legacy estimate: ${state.estimatedSaved.toLocaleString()} tokens across ${state.conversions.toLocaleString()} insertions.`;
  }
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url?.startsWith('https://')) return;
  const url = new URL(tab.url);
  origin = url.origin;
  extraEnabled = state.extraOrigins.includes(origin);
  nativeUpload.disabled = !knownHosts.has(url.hostname) && !extraEnabled;
  if (!knownHosts.has(url.hostname) && !url.port) {
    extra.hidden = false;
    extra.textContent = extraEnabled ? 'Disable OCR on this site' : 'Enable OCR on this site';
  }
}

initialize().catch(error => { status.textContent = error.message; });
chrome.storage.onChanged.addListener(changes => {
  if (changes.draftStats) renderStats(changes.draftStats.newValue);
});
enabled.addEventListener('change', () => chrome.storage.local.set({ enabled: enabled.checked }));
for (const id of ids) document.getElementById(id).addEventListener('change', async event => {
  const { sites = {} } = await chrome.storage.local.get('sites');
  await chrome.storage.local.set({ sites: { ...sites, [id]: event.target.checked } });
});

nativeUpload.addEventListener('click', async () => {
  try {
    const result = await chrome.tabs.sendMessage(tab.id, { type: 'OCR_ARM_UPLOAD' });
    if (!result?.ok) throw new Error(result?.error || 'Focus a chat composer first.');
    window.close();
  } catch (error) {
    status.textContent = error.message;
  }
});

extra.addEventListener('click', async () => {
  extra.disabled = true;
  try {
    if (!extraEnabled && !await chrome.permissions.request({ origins: [origin + '/*'] })) return;
    const result = await chrome.runtime.sendMessage({
      type: extraEnabled ? 'OCR_DISABLE_ORIGIN' : 'OCR_ENABLE_ORIGIN', origin, tabId: tab.id,
    });
    if (!result?.ok) throw new Error(result?.error || 'Could not update site access.');
    extraEnabled = !extraEnabled;
    nativeUpload.disabled = !extraEnabled;
    extra.textContent = extraEnabled ? 'Disable OCR on this site' : 'Enable OCR on this site';
    status.textContent = extraEnabled ? 'OCR enabled for this site.' : 'OCR disabled for this site.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    extra.disabled = false;
  }
});
