const offscreenUrl = chrome.runtime.getURL('offscreen.html');
let creating;
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'], documentUrls:[offscreenUrl]});
  if (contexts.length) return;
  if (!creating) creating = chrome.offscreen.createDocument({url:'offscreen.html', reasons:['WORKERS'], justification:'Run bundled OCR locally in a Web Worker'}).finally(()=>{creating=undefined});
  await creating;
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.target === 'offscreen' || (message.type !== 'OCR_REQUEST' && message.type !== 'OCR_CANCEL')) return;
  (async () => {
    await ensureOffscreen();
    const result = await chrome.runtime.sendMessage({...message, target:'offscreen'});
    reply(result);
  })().catch(error=>reply({ok:false,error:String(error.message||error)}));
  return true;
});
