import test from 'node:test';
import assert from 'node:assert/strict';
const event=()=>({listeners:[],addListener(fn){this.listeners.push(fn);},fire(...a){for(const f of this.listeners)f(...a);}});
const storage={},tabs=new Map([[1,{id:1,url:'https://fixture.test/app',active:true,windowId:1}],[2,{id:2,url:'https://other.test/',active:false,windowId:1}]]);
const clone=x=>structuredClone(x),worker='chrome-extension://fixture/';
const scriptCalls=[];
globalThis.chrome={
 storage:{session:{async get(keys){return Object.fromEntries((typeof keys==='string'?[keys]:keys).filter(k=>Object.hasOwn(storage,k)).map(k=>[k,clone(storage[k])]));},async set(obj){Object.assign(storage,clone(obj));},async remove(keys){for(const k of typeof keys==='string'?[keys]:keys)delete storage[k];},async setAccessLevel({accessLevel}){assert.equal(accessLevel,'TRUSTED_CONTEXTS');}}},
 action:{async setBadgeText(){},async setBadgeBackgroundColor(){}},
 alarms:{async create(){},async clear(){},onAlarm:event()},
 scripting:{async executeScript(x){scriptCalls.push(x);return [{result:true}];}},
 runtime:{id:'fixture',getURL:p=>worker+p,onMessage:event()},
 tabs:{async get(id){return clone(tabs.get(id));},async captureVisibleTab(){return 'data:image/jpeg;base64,AAAB';},onActivated:event(),onUpdated:event(),onRemoved:event()},
 webRequest:{onBeforeRequest:event(),onCompleted:event(),onBeforeRedirect:event(),onErrorOccurred:event()}
};
await import('../extension/background.js');
const popup={id:'fixture',url:worker+'popup.html'};
function send(kind,msg={},sender=popup){
 return new Promise((resolve,reject)=>{
  const ok=chrome.runtime.onMessage.listeners[0]({kind,...msg},sender,resolve);
  if(ok!==true)resolve({ok:false,blocked:true});
  else setTimeout(()=>reject(Error('Message stalled')),500).unref();
 });
}
const flush=async()=> (await send('get')).value;
test('recording authorizes one tab, bounds metadata, excludes untrusted senders, then stops and clears',async()=>{
 assert.equal((await send('get')).value,null);
 assert.equal((await send('start',{tabId:2,options:{steps:true}},popup)).ok,false);
 assert.equal((await send('start',{tabId:1,options:{steps:true,network:true,diagnostics:true}}, {id:'fixture',url:'https://fixture.test/app'})).blocked,true);
 const result=await send('start',{tabId:1,options:{steps:true,network:true,diagnostics:true}});
 assert.equal(result.ok,true);assert.equal(result.value.phase,'active');assert.equal(result.value.origin,undefined);assert.equal(result.value.salt,undefined);
 const id=storage.bugpackCapture.id,when=storage.bugpackCapture.startedAt+20;
 const sender={id:'fixture',url:'https://fixture.test/app',tab:{id:1},frameId:0};
 await send('event',{captureId:id,event:{kind:'step',step:{kind:'click',element:'button',raw:'SECRET'}}},sender);
 await send('event',{captureId:'bad',event:{kind:'step',step:{kind:'click',element:'button'}}},sender);
 await send('event',{captureId:id,event:{kind:'step',step:{kind:'click',element:'button'}}},{...sender,tab:{id:2}});
 await send('event',{captureId:id,event:{kind:'diagnostic',diagnostic:{level:'error',category:'type',message:'SECRET'}}},sender);
 const d={tabId:1,timeStamp:when,url:'https://fixture.test/private/SECRET?q=SECRET',requestId:'1',method:'POST',type:'xmlhttprequest'};
 chrome.webRequest.onBeforeRequest.fire(d);chrome.webRequest.onCompleted.fire({...d,timeStamp:when+10,statusCode:503,requestBody:'SECRET'});
 chrome.webRequest.onCompleted.fire({...d,tabId:2,statusCode:200});chrome.webRequest.onCompleted.fire({...d,url:'https://other.test/SECRET',statusCode:200});
 let s=await flush();assert.equal(s.steps.length,1);assert.equal(s.diagnostics.length,1);assert.equal(s.network.length,1);assert.equal(s.network[0].status,503);assert.equal(s.network[0].durationMs,10);
 assert.doesNotMatch(JSON.stringify(s),/SECRET|fixture\.test/);
 tabs.get(1).active=false;assert.equal((await send('screenshot')).ok,false);tabs.get(1).active=true;
 assert.equal((await send('screenshot')).ok,true);assert.equal((await send('review')).ok,false);
 assert.equal((await send('stop')).value.phase,'stopped');
 chrome.webRequest.onCompleted.fire({...d,statusCode:200});s=await flush();assert.equal(s.network.length,1);
 const review=await send('review');assert.equal(review.ok,true);assert.equal(review.value.state.screenshots.length,1);assert.equal(review.value.images[1],'data:image/jpeg;base64,AAAB');
 assert.ok(scriptCalls.some(x=>x.func.name==='stopMain'));assert.equal((await send('discard')).ok,true);assert.deepEqual(storage,{});
});
test('cross-origin navigation ends recording without retaining new origin',async()=>{
 tabs.get(1).url='https://fixture.test/app';
 assert.equal((await send('start',{tabId:1,options:{steps:true}})).ok,true);
 const next={...tabs.get(1),url:'https://other.test/private?secret=SECRET'};
 chrome.tabs.onUpdated.fire(1,{url:next.url},next);
 const s=await flush();assert.equal(s.phase,'stopped');assert.equal(s.reason,'left-origin');assert.doesNotMatch(JSON.stringify(s),/other.test|SECRET/);
 await send('discard');
});
