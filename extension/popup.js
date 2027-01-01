const $=id=>document.getElementById(id);let capture=null,tabId=null,busy=false;
function status(msg,ok=false){$('status').textContent=msg;$('status').classList.toggle('ok',ok);}
async function send(kind,details={}){const r=await chrome.runtime.sendMessage({kind,...details});if(!r?.ok)throw new Error(r?.error||'Recorder unavailable.');return r.value;}
function render(){
 $('empty').hidden=!!capture;$('recorded').hidden=!capture;const active=capture?.phase==='active';
 $('phase').classList.toggle('recording',active);$('phase-label').textContent=active?'Recording':capture?'Ready to review':'Ready';
 if(!capture){$('start').disabled=busy||!Number.isInteger(tabId);return;}
 $('record-title').textContent=active?'Recording one tab':'Review your recording';
 $('record-desc').textContent=active?(capture.tabId===tabId?'Reproduce the issue on this page.':'Recording continues in another tab.'):'Recording stopped. Inspect evidence before downloading.';
 for(const [field,kind] of [['count-steps','steps'],['count-network','network'],['count-diagnostics','diagnostics']])$(field).textContent=String(capture[kind].length);
 const sec=Math.max(0,Math.round((Math.min(active?Date.now():capture.endedAt,capture.deadline)-capture.startedAt)/1000));
 $('duration').textContent='Elapsed '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')+' · '+capture.screenshots.length+'/3 screenshots';
 $('shot').hidden=!active;$('screenshot-note').hidden=!active;$('shot').disabled=busy||capture.tabId!==tabId||capture.screenshots.length>=3;
 $('review').disabled=busy;$('discard').disabled=busy;$('review').textContent=active?'■ Stop & review':'Open review';
}
async function refresh(){
 if(busy)return;try{const tabs=await chrome.tabs.query({active:true,currentWindow:true});tabId=tabs[0]?.id??null;const latest=await send('get');if(!busy){capture=latest;render();}}catch(e){status(e.message);}
}
async function act(fn){if(busy)return;busy=true;render();status('');try{await fn();}catch(e){status(e.message);}finally{busy=false;render();}}
$('start').addEventListener('click',()=>act(async()=>{capture=await send('start',{tabId,options:{steps:$('steps').checked,network:$('network').checked,diagnostics:$('diagnostics').checked}});status('Recording started. Reproduce the issue.',true);}));
$('shot').addEventListener('click',()=>act(async()=>{capture=await send('screenshot');status('Screenshot captured; excluded until review opt-in.',true);}));
$('review').addEventListener('click',()=>act(async()=>{if(capture?.phase==='active')capture=await send('stop');await chrome.tabs.create({url:chrome.runtime.getURL('review.html')});}));
$('discard').addEventListener('click',()=>act(async()=>{if(!confirm('Permanently discard this recording?'))return;capture=await send('discard');status('Recording deleted.',true);}));
render();refresh();const timer=setInterval(refresh,1200);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
