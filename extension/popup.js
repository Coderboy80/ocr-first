const ids=['chatgpt','claude','grok','gemini','perplexity','copilot','deepseek','poe'];
chrome.storage.local.get({enabled:true,sites:{chatgpt:true,claude:true,grok:true,gemini:true,perplexity:true,copilot:true,deepseek:true,poe:true},estimatedSaved:0,conversions:0},s=>{
  document.getElementById('enabled').checked=s.enabled;
  for(const id of ids)document.getElementById(id).checked=s.sites?.[id]!==false;
  document.getElementById('saved').textContent=`~${s.estimatedSaved.toLocaleString()}`;
  document.getElementById('count').textContent=s.conversions.toLocaleString();
});
document.getElementById('enabled').addEventListener('change',e=>chrome.storage.local.set({enabled:e.target.checked}));
for(const id of ids)document.getElementById(id).addEventListener('change',e=>chrome.storage.local.get({sites:{}},s=>chrome.storage.local.set({sites:{...s.sites,[id]:e.target.checked}})));
