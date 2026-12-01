const fileInput=document.getElementById('file'),status=document.getElementById('status'),result=document.getElementById('result'),extract=document.getElementById('extract');
extract.addEventListener('click',async()=>{
  const file=fileInput.files?.[0];if(!file){status.textContent='Choose an image first.';return}
  if(file.size>10*1024*1024){status.textContent='Image exceeds the 10 MB limit.';return}
  extract.disabled=true;status.textContent='Reading image locally…';
  try{const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(file)});
    const response=await chrome.runtime.sendMessage({type:'OCR_REQUEST',id:crypto.randomUUID(),dataUrl});if(!response?.ok)throw Error(response?.error||'OCR failed');result.value=response.text||'';status.textContent=result.value.trim()?'Text extracted. Review before using.':'No text found.';
  }catch(error){status.textContent=String(error.message||error)}finally{extract.disabled=false}
});
document.getElementById('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(result.value);status.textContent='Text copied.'}catch{result.select();status.textContent='Select and copy the text manually.'}});
