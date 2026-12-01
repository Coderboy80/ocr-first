let worker;
let workerPromise;
let activeId;
async function getWorker() {
  if (worker) return worker;
  if (!workerPromise) workerPromise = Tesseract.createWorker('eng', 1, {
    workerPath: chrome.runtime.getURL('vendor/worker.min.js'),
    corePath: chrome.runtime.getURL('vendor/core/'),
    langPath: chrome.runtime.getURL('vendor/lang/'),
    workerBlobURL: false,
    cacheMethod: 'none'
  }).then(w => (worker=w)).finally(()=>{workerPromise=undefined});
  return workerPromise;
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.target !== 'offscreen') return;
  if (message.type === 'OCR_CANCEL') {
    if (activeId === message.id) { activeId=undefined; if(worker){const old=worker; worker=undefined; old.terminate();} }
    reply({ok:true}); return;
  }
  if (message.type !== 'OCR_REQUEST') return;
  (async () => {
    if (activeId) throw new Error('OCR is already running');
    activeId=message.id;
    const ocr=await getWorker();
    if (activeId !== message.id) return {ok:false,error:'Cancelled'};
    const result=await ocr.recognize(message.dataUrl);
    return {ok:true,text:result.data.text,confidence:result.data.confidence};
  })().then(reply).catch(error=>reply({ok:false,error:String(error.message||error)})).finally(()=>{if(activeId===message.id) activeId=undefined});
  return true;
});
