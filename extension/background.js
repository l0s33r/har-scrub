import {LIMITS,parseWebUrl,routeAlias,cleanStep,cleanDiagnostic,cleanNetwork} from './core.js';
import {installIsolated,installMain,stopIsolated,stopMain} from './injected.js';
const STATE='bugpackCapture',IMAGE='bugpackImage:',ALARM='bugpackExpire',WEB={urls:['http://*/*','https://*/*']};
let state,tail=Promise.resolve(),queued=0,activationVersion=0,navigationVersion=0;
const pending=new Map(), reasons=['user','limit','tab-closed','left-origin','capture-unavailable'];
function run(fn,eventKey=null){
 if(eventKey&&queued>=96){if(state?.phase==='active')state.dropped[eventKey]=Math.min(1e9,state.dropped[eventKey]+1);return Promise.resolve(null);}
 queued++;
 const job=tail.then(async()=>{
  if(state===undefined){const v=await chrome.storage.session.get(STATE);state=v[STATE]??null;}
  if(state?.phase==='active'&&Date.now()>=state.deadline)await stop('limit');
  return fn();
 }).finally(()=>queued--);tail=job.catch(()=>{});return job;
}
const save=()=>chrome.storage.session.set({[STATE]:state});
const target=tabId=>({tabId,frameIds:[0]});
const config=s=>({id:s.id,salt:s.salt,bridge:'bugpack:'+s.id,steps:s.options.steps,diagnostics:s.options.diagnostics,remainingMs:s.deadline-Date.now()});
async function badge(){
 try{if(state?.phase==='active'){await chrome.action.setBadgeText({text:'REC',tabId:state.tabId});await chrome.action.setBadgeBackgroundColor({color:'#a94140',tabId:state.tabId});}
 else if(state?.tabId!==undefined)await chrome.action.setBadgeText({text:'',tabId:state.tabId});}catch{}
}
async function install(){
 const s=state;if(s?.phase!=='active')return;
 const tab=await chrome.tabs.get(s.tabId);
 if(parseWebUrl(tab.url)?.origin!==s.origin)throw new Error('The selected page is no longer authorized.');
 const r=await chrome.scripting.executeScript({target:target(s.tabId),func:installIsolated,args:[config(s)],world:'ISOLATED'});
 if(r[0]?.result!==true)throw new Error('Could not instrument the page.');
 if(s.options.diagnostics){const m=await chrome.scripting.executeScript({target:target(s.tabId),func:installMain,args:[config(s)],world:'MAIN'});if(m[0]?.result!==true)throw new Error('Console diagnostics unavailable.');}
}
async function detach(s){
 if(!s)return;
 await Promise.allSettled([chrome.scripting.executeScript({target:target(s.tabId),func:stopIsolated,world:'ISOLATED'}),...(s.options.diagnostics?[chrome.scripting.executeScript({target:target(s.tabId),func:stopMain,world:'MAIN'})]:[])]);
}
async function stop(reason='user'){
 if(state?.phase!=='active')return;
 state.phase='stopped';state.endedAt=Math.min(Date.now(),state.deadline);state.reason=reasons.includes(reason)?reason:'user';pending.clear();await save();await chrome.alarms.clear(ALARM);await badge();await detach(state);
}
async function discard(){
 if(state?.phase==='active')await stop();
 await chrome.storage.session.remove([STATE,...Array.from({length:3},(_,i)=>IMAGE+(i+1))]);pending.clear();state=null;await chrome.alarms.clear(ALARM);
}
function publicState(s=state){
 if(!s)return null;
 return {phase:s.phase,tabId:s.tabId,startedAt:s.startedAt,endedAt:s.endedAt,deadline:s.deadline,reason:s.reason,options:s.options,steps:s.steps,network:s.network,diagnostics:s.diagnostics,screenshots:s.screenshots,dropped:s.dropped};
}
async function start(m){
 if(state)throw new Error('Discard the previous recording before starting another.');
 if(!Number.isInteger(m.tabId))throw new Error('Select an ordinary web page first.');
 const tab=await chrome.tabs.get(m.tabId),url=parseWebUrl(tab.url);
 if(!tab.active||!url||tab.incognito)throw new Error('Open BugPack from an active HTTP(S) tab. Private tabs are not recorded.');
 const options={steps:m.options?.steps===true,network:m.options?.network===true,diagnostics:m.options?.diagnostics===true};
 if(!Object.values(options).some(Boolean))throw new Error('Choose at least one evidence category.');
 const startedAt=Date.now();
 state={id:crypto.randomUUID(),salt:crypto.randomUUID()+crypto.randomUUID(),phase:'active',tabId:tab.id,origin:url.origin,options,startedAt,deadline:startedAt+LIMITS.durationMs,steps:[],network:[],diagnostics:[],screenshots:[],dropped:{steps:0,network:0,diagnostics:0}};
 await chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});await save();
 try{await chrome.alarms.create(ALARM,{when:state.deadline});await install();await badge();}
 catch{await discard();throw new Error('Cannot record this page. Try an ordinary web page; the browser may restrict extensions here.');}
 return publicState();
}
async function append(kind,record){
 if(!record||state?.phase!=='active'||!state.options[kind])return;
 if(state[kind].length>=LIMITS[kind]){state.dropped[kind]=Math.min(1e9,state.dropped[kind]+1);if(state.dropped[kind]%32===1)await save();return;}
 state[kind].push(record);await save();
}
async function screenshot(){
 if(state?.phase!=='active')throw new Error('Start a recording first.');
 if(state.screenshots.length>=3)throw new Error('Screenshot limit reached (3 per recording).');
 const s=state,tab=await chrome.tabs.get(s.tabId),act=activationVersion,nav=navigationVersion;
 if(!tab.active||parseWebUrl(tab.url)?.origin!==s.origin)throw new Error('Return to the recorded tab before taking a screenshot.');
 let data;try{data=await chrome.tabs.captureVisibleTab(tab.windowId,{format:'jpeg',quality:55});}catch{throw new Error('Browser could not capture this tab.');}
 const after=await chrome.tabs.get(s.tabId);
 if(!after.active||parseWebUrl(after.url)?.origin!==s.origin||act!==activationVersion||nav!==navigationVersion||Date.now()>=s.deadline)throw new Error('Tab or page changed. Screenshot discarded.');
 if(typeof data!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)||data.length>LIMITS.screenshotChars)throw new Error('Screenshot too large or unsupported. Reduce the browser window and try again.');
 const number=s.screenshots.length+1;
 await chrome.storage.session.set({[IMAGE+number]:data});s.screenshots.push({number,atMs:Math.min(LIMITS.durationMs,Date.now()-s.startedAt)});
 try{await save();}catch(e){s.screenshots.pop();await chrome.storage.session.remove(IMAGE+number);throw e;}
 return publicState();
}
async function review(){
 if(state?.phase==='active')throw new Error('Stop recording first.');
 const s=publicState();if(!s)return {state:null,images:{}};
 const values=await chrome.storage.session.get(s.screenshots.map(x=>IMAGE+x.number)),images={};
 for(const x of s.screenshots){const data=values[IMAGE+x.number];if(typeof data==='string'&&data.length<=LIMITS.screenshotChars&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data))images[x.number]=data;}
 return {state:s,images};
}
const extensionPage=sender=>sender.id===chrome.runtime.id&&[chrome.runtime.getURL('popup.html'),chrome.runtime.getURL('review.html')].includes(sender.url);
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
 if(!msg||typeof msg.kind!=='string'||sender.id!==chrome.runtime.id)return false;
 if(msg.kind==='event'){
  if(!sender.tab||sender.frameId!==0)return false;
  const kind=msg.event?.kind==='step'?'steps':msg.event?.kind==='diagnostic'?'diagnostics':null;if(!kind)return false;
  run(async()=>{
   if(state?.phase!=='active'||sender.tab.id!==state.tabId||msg.captureId!==state.id||parseWebUrl(sender.url)?.origin!==state.origin)return;
   await append(kind,kind==='steps'?cleanStep(msg.event.step,state.startedAt):cleanDiagnostic(msg.event.diagnostic,state.startedAt));
  },kind).then(()=>respond({ok:true})).catch(()=>respond({ok:false}));return true;
 }
 if(!extensionPage(sender))return false;
 const actions={get:async()=>publicState(),start:()=>start(msg),stop:async()=>{await stop();return publicState();},discard:async()=>{await discard();return null;},screenshot,review};
 if(!Object.hasOwn(actions,msg.kind))return false;
 run(actions[msg.kind]).then(value=>respond({ok:true,value})).catch(error=>respond({ok:false,error:error instanceof Error?error.message:'Action unavailable.'}));return true;
});
const authorized=d=>state?.phase==='active'&&state.options.network&&d.tabId===state.tabId&&parseWebUrl(d.url)?.origin===state.origin&&d.timeStamp>=state.startedAt;
chrome.webRequest.onBeforeRequest.addListener(d=>{
 if(state!==undefined&&state?.phase!=='active')return;
 run(async()=>{if(!authorized(d))return;if(pending.size>=1000)pending.delete(pending.keys().next().value);pending.set(d.requestId,d.timeStamp);},'network').catch(()=>{});
},WEB); // no requestBody or extraHeaders.
function finish(d){
 if(state!==undefined&&state?.phase!=='active')return;
 run(async()=>{
  if(!authorized(d))return;const earlier=pending.get(d.requestId);pending.delete(d.requestId);
  const route=await routeAlias(d.url,state.salt);await append('network',cleanNetwork(d,route,state.startedAt,earlier));
 },'network').catch(()=>{});
}
chrome.webRequest.onCompleted.addListener(finish,WEB);chrome.webRequest.onBeforeRedirect.addListener(finish,WEB);chrome.webRequest.onErrorOccurred.addListener(finish,WEB);
chrome.tabs.onActivated.addListener(()=>activationVersion++);
chrome.tabs.onUpdated.addListener((tabId,change,tab)=>{
 if((change.status==='loading'||change.url)&&tabId===state?.tabId)navigationVersion++;
 if(state!==undefined&&state?.phase!=='active'||!change.status&&!change.url)return;
 run(async()=>{
  if(state?.phase!=='active'||state.tabId!==tabId)return;
  if(change.url&&parseWebUrl(change.url)?.origin!==state.origin){await stop('left-origin');return;}
  if(change.status==='complete'){if(parseWebUrl(tab.url)?.origin!==state.origin){await stop('left-origin');return;}try{await install();}catch{await stop('capture-unavailable');}}
 }).catch(()=>{});
});
chrome.tabs.onRemoved.addListener(tabId=>{run(async()=>{if(state?.phase==='active'&&state.tabId===tabId)await stop('tab-closed');}).catch(()=>{});});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===ALARM)run(()=>stop('limit')).catch(()=>{});});
