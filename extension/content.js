(() => {
  const host=location.hostname;
  const site=host==='claude.ai'?'claude':host==='grok.com'?'grok':host==='gemini.google.com'?'gemini':host.endsWith('perplexity.ai')?'perplexity':host==='copilot.microsoft.com'?'copilot':host==='chat.deepseek.com'?'deepseek':host==='poe.com'?'poe':'chatgpt';
  const selectors={
    chatgpt:['#prompt-textarea','[data-testid="composer-input"]','[contenteditable="true"][role="textbox"]'],
    claude:['[data-testid="chat-input"]','div.ProseMirror[contenteditable="true"]','[contenteditable="true"][role="textbox"]'],
    grok:['[data-testid="chat-input"]','[contenteditable="true"][role="textbox"]','textarea[placeholder]'],
    gemini:['.ql-editor[contenteditable="true"]','rich-textarea [contenteditable="true"]','[role="textbox"][contenteditable="true"]'],
    perplexity:['[contenteditable="true"][role="textbox"]','textarea[placeholder]','[contenteditable="true"]'],
    copilot:['[data-testid="chat-input"]','[contenteditable="true"][role="textbox"]','textarea[placeholder]'],
    deepseek:['#chat-input','textarea[placeholder]','[contenteditable="true"][role="textbox"]'],
    poe:['[contenteditable="true"][role="textbox"]','textarea[placeholder]','[contenteditable="true"]']
  };
  let settings={enabled:true,alwaysReview:true,sites:{chatgpt:true,claude:true,grok:true,gemini:true,perplexity:true,copilot:true,deepseek:true,poe:true}};
  let busy=false, bypassUntil=0, job=0, undo;
  chrome.storage.local.get(settings, x=>settings=x);
  chrome.storage.onChanged.addListener(ch=>{for(const key of ['enabled','alwaysReview','sites'])if(ch[key])settings[key]=ch[key].newValue});
  const allowed=()=>settings.enabled&&settings.sites?.[site]!==false;
  function extensionAlive(){try{return Boolean(chrome.runtime?.id)}catch{return false}}
  function invalidated(error){return !extensionAlive()||/extension context invalidated|context invalidated/i.test(String(error?.message||error))}
  function reloadNotice(){notify('OCR First was updated. Reload this tab to reconnect.',{label:'Reload tab',run:()=>location.reload()})}
  function editors(){const found=[];for(const s of selectors[site])for(const el of document.querySelectorAll(s))if(el.getClientRects().length&&!found.includes(el))found.push(el);return found}
  function near(el,target){return el===target||el.contains(target)||el.parentElement===target||el.parentElement?.parentElement===target}
  function editor(target){const found=editors();if(target){const matched=found.find(el=>near(el,target));if(matched)return matched}const focused=document.activeElement;return found.find(el=>el===focused||el.contains(focused))||found[0]||null}
  function value(el){return el instanceof HTMLTextAreaElement?el.value:el.innerText}
  function put(el,text){
    el.focus();
    if(el instanceof HTMLTextAreaElement){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,text);el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));return el.value===text}
    const selection=getSelection(),range=document.createRange();range.selectNodeContents(el);selection.removeAllRanges();selection.addRange(range);
    const ok=document.execCommand('insertText',false,text);
    if(!ok||value(el).trim()!==text.trim()){el.replaceChildren(document.createTextNode(text));el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}))}
    return value(el).trim()===text.trim();
  }
  function targetIsComposer(target){return editors().some(el=>near(el,target)||document.activeElement===el)}
  function imageFrom(data){return [...(data?.items||[])].find(i=>i.kind==='file'&&i.type.startsWith('image/'))?.getAsFile()||[...(data?.files||[])].find(f=>f.type.startsWith('image/'))}
  function button(label,onClick,primary=false){const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText=`font:inherit;cursor:pointer;border-radius:8px;padding:9px 12px;border:1px solid ${primary?'#1b5fa7':'#b9c0c8'};background:${primary?'#1b5fa7':'#fff'};color:${primary?'#fff':'#17212b'}`;b.addEventListener('click',onClick);return b}
  function notify(text,action){const old=document.getElementById('ocr-first-notice');old?.remove();const bar=document.createElement('div');bar.id='ocr-first-notice';bar.setAttribute('role','status');bar.style.cssText='position:fixed;bottom:20px;left:20px;z-index:2147483647;background:#17212b;color:#fff;padding:12px 14px;border-radius:9px;font:14px system-ui;display:flex;gap:12px;align-items:center;max-width:min(450px,calc(100vw - 40px))';const span=document.createElement('span');span.textContent=text;bar.append(span);if(action)bar.append(button(action.label,()=>{bar.remove();action.run()}));document.documentElement.append(bar);setTimeout(()=>bar.remove(),10000)}
  function estimate(width,height,text){const image=Math.round(Math.min(width*height,1800000)/750);const typed=Math.ceil(text.length/4);return Math.max(0,image-typed)}
  function saved(n){chrome.storage.local.get({estimatedSaved:0,conversions:0},x=>chrome.storage.local.set({estimatedSaved:x.estimatedSaved+n,conversions:x.conversions+1}))}
  async function dimensions(file){const bitmap=await createImageBitmap(file);const result={width:bitmap.width,height:bitmap.height};bitmap.close();return result}
  function show(file,original,el){
    busy=true;const id=`${crypto.randomUUID()}-${++job}`;let closed=false,processing=false,completed=false,objectUrl=URL.createObjectURL(file),returnFocus=document.activeElement;
    // Keep the image preview and extracted text out of the chat page's DOM.
    const dialogHost=document.createElement('div');
    const shadow=dialogHost.attachShadow({mode:'closed'});
    const overlay=document.createElement('div');overlay.style.cssText='position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:grid;place-items:center;padding:16px;box-sizing:border-box';
    shadow.append(overlay);
    const panel=document.createElement('section');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','ocr-first-title');panel.style.cssText='background:#fff;color:#17212b;border-radius:14px;width:min(560px,100%);max-height:90vh;overflow:auto;box-sizing:border-box;padding:22px;font:14px/1.45 system-ui,sans-serif';overlay.append(panel);
    const heading=document.createElement('h2');heading.id='ocr-first-title';heading.textContent='OCR first?';heading.style.cssText='font-size:20px;margin:0 0 6px';panel.append(heading);
    const intro=document.createElement('p');intro.textContent='Convert text in this image into an editable prompt on your device. Review it before sending.';intro.style.cssText='margin:0 0 12px;color:#485563';panel.append(intro);
    const image=document.createElement('img');image.src=objectUrl;image.alt='Image being converted';image.style.cssText='display:block;max-width:100%;max-height:170px;object-fit:contain;margin:auto';panel.append(image);
    const status=document.createElement('p');status.setAttribute('role','status');status.style.cssText='min-height:20px;color:#485563';panel.append(status);
    const area=document.createElement('textarea');area.setAttribute('aria-label','Extracted text');area.style.cssText='display:none;width:100%;height:190px;box-sizing:border-box;font:14px/1.45 system-ui;border:1px solid #aeb8c2;border-radius:8px;padding:10px;resize:vertical';panel.append(area);
    const help=document.createElement('p');help.style.cssText='color:#5a6470;font-size:12px';help.textContent='Best for images containing text. Layout, charts, equations, and handwriting may be lost or misread.';panel.append(help);
    const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;gap:8px';panel.append(actions);
    function close(){if(closed)return;closed=true;if(processing&&!completed&&extensionAlive()){try{chrome.runtime.sendMessage({type:'OCR_CANCEL',id}).catch(()=>{})}catch{}}dialogHost.remove();URL.revokeObjectURL(objectUrl);busy=false;returnFocus?.focus?.()}
    function passThrough(){close();bypassUntil=Date.now()+15000;notify('Paste or drop the image again to upload it normally.')}
    function applyText(insert){
      if(!el.isConnected||!el.getClientRects().length){status.textContent='The chat editor changed. Copy the text instead.';return}
      const current=value(el);
      if(current!==original){status.textContent='Your draft changed while OCR ran. Please review it before replacing.';original=current;return}
      const next=insert&&current?`${current}\n${area.value}`:area.value;
      if(!put(el,next)){status.textContent='Could not write to this editor. Copy the text instead.';return}
      const change={el,previous:current,next};undo=change;
      setTimeout(()=>{if(undo===change)undo=undefined},10000);
      const n=estimate(image.naturalWidth,image.naturalHeight,area.value);saved(n);close();
      notify(`Text inserted · ~${n.toLocaleString()} estimated image tokens avoided`,{label:'Undo',run:()=>{if(undo?.el?.isConnected&&value(el)===undo.next)put(el,undo.previous);undo=undefined}});
    }
    const yes=button('Extract text',async()=>{
      if(processing)return;processing=true;yes.disabled=true;status.textContent='Reading image locally…';
      try{
        if(file.size>10*1024*1024)throw Error('Image exceeds the 10 MB limit');
        const size=await dimensions(file);if(size.width*size.height>20000000)throw Error('Image is too large to process safely');
        const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file)});
        if(closed)return;
        const result=await chrome.runtime.sendMessage({type:'OCR_REQUEST',id,dataUrl});if(closed)return;
        if(!result?.ok)throw Error(result?.error||'OCR failed');if(!result.text?.trim())throw Error('No text found in image');
        completed=true;area.value=result.text.trim();area.style.display='block';image.style.maxHeight='110px';
        status.textContent=`Review the text. Approximate image tokens avoided: ~${estimate(size.width,size.height,area.value).toLocaleString()}. This is a rough estimate; actual usage depends on the chat model.`;
        actions.replaceChildren(button('Replace draft',()=>applyText(false),true),button('Add after draft',()=>applyText(true)),button('Use image',passThrough),button('Cancel',close));
        area.focus();
      }catch(error){if(!closed){if(invalidated(error)){close();reloadNotice()}else{status.textContent=String(error.message||error);yes.disabled=false;processing=false}}}
    },true);
    actions.append(yes,button('Use image',passThrough),button('Cancel',close));
    overlay.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close()}if(e.key==='Tab'){const focusable=[...panel.querySelectorAll('button:not(:disabled),textarea')].filter(el=>el.getClientRects().length);const i=focusable.indexOf(shadow.activeElement);if(e.shiftKey&&i===0){e.preventDefault();focusable.at(-1).focus()}else if(!e.shiftKey&&i===focusable.length-1){e.preventDefault();focusable[0].focus()}}});
    document.documentElement.append(dialogHost);yes.focus();
  }
  function intercept(e,data){if(!allowed()||busy||!targetIsComposer(e.target))return;if(!extensionAlive()){reloadNotice();return}const image=imageFrom(data);if(!image)return;if(Date.now()<bypassUntil){bypassUntil=0;return}const files=[...(data?.files||[])];if(files.length>1||[...(data?.items||[])].filter(i=>i.kind==='file').length>1)return;e.preventDefault();e.stopImmediatePropagation();const el=editor(e.target);show(image,value(el),el)}
  document.addEventListener('paste',e=>intercept(e,e.clipboardData),true);
  document.addEventListener('dragover',e=>{if(allowed()&&extensionAlive()&&!busy&&targetIsComposer(e.target)&&[...(e.dataTransfer?.items||[])].some(i=>i.kind==='file'&&i.type.startsWith('image/')))e.preventDefault()},true);
  document.addEventListener('drop',e=>intercept(e,e.dataTransfer),true);
})();
