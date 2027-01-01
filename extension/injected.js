// Serialized functions for one user-selected top-level document. No page text or values.
export function installIsolated(config){
 const slot=Symbol.for('bugpack.isolated.v1');globalThis[slot]?.();
 const tasks=[],emit=event=>{try{chrome.runtime.sendMessage({kind:'event',captureId:config.id,event}).catch(()=>{});}catch{}};
 const listen=(target,type,fn,opt)=>{target.addEventListener(type,fn,opt);tasks.push(()=>target.removeEventListener(type,fn,opt));};
 function metadata(target){
  if(!(target instanceof Element))return {element:'generic',ordinal:0};
  const e=target.closest('button,a,input,select,textarea,form,summary,[role=button],[role=link]')||target,tag=e.tagName.toLowerCase();
  let kind='generic';
  if(tag==='a'||e.getAttribute('role')==='link')kind='link';
  else if(tag==='button'||e.getAttribute('role')==='button')kind='button';
  else if(tag==='input'){const t=e.getAttribute('type')?.toLowerCase();kind=t==='checkbox'?'checkbox':t==='radio'?'radio':'input';}
  else if(['select','textarea','form','summary'].includes(tag))kind=tag;
  let ordinal=1,p=e.previousElementSibling,n=0;while(p&&n++<50){if(p.tagName===e.tagName)ordinal++;p=p.previousElementSibling;}
  return {element:kind,ordinal:Math.min(ordinal,50)};
 }
 if(config.steps){
  for(const type of ['click','change','submit'])listen(document,type,e=>{if(e.isTrusted)emit({kind:'step',step:{kind:type,...metadata(e.target)}});},true);
  let last=null;
  async function navigation(){
   const path=location.origin+location.pathname;if(path===last)return;last=path;
   let route;try{const d=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(config.salt+'\n'+path)));route='route-'+[...d.slice(0,8)].map(x=>x.toString(16).padStart(2,'0')).join('');}catch{}
   if(globalThis[slot]===cleanup)emit({kind:'step',step:{kind:'navigate',element:'page',ordinal:0,route}});
  }
  const poll=setInterval(navigation,700);tasks.push(()=>clearInterval(poll));listen(window,'popstate',navigation);listen(window,'hashchange',navigation);queueMicrotask(navigation);
 }
 if(config.diagnostics)listen(document,config.bridge,e=>{
  // Page events are untrusted; only fixed enums may cross the extension boundary.
  const d=e instanceof CustomEvent?e.detail:null;
  if(d&&['warn','error','exception','rejection'].includes(d.level)&&['network','timeout','permission','syntax','reference','type','range','resource','security','abort','unknown'].includes(d.category))
   emit({kind:'diagnostic',diagnostic:{level:d.level,category:d.category}});
 },true);
 function cleanup(){if(globalThis[slot]!==cleanup)return;delete globalThis[slot];for(const t of tasks.splice(0))try{t();}catch{}}
 globalThis[slot]=cleanup;listen(window,'pagehide',cleanup,{once:true});const timer=setTimeout(cleanup,Math.max(0,Math.min(1200000,config.remainingMs)));tasks.push(()=>clearTimeout(timer));
 return true;
}
export function installMain(config){
 const slot=Symbol.for('bugpack.main.v1');try{globalThis[slot]?.();}catch{}
 const tasks=[];
 const classify=text=>{
  if(typeof text!=='string')return 'unknown';const s=text.slice(0,240);
  return /syntaxerror|syntax error/i.test(s)?'syntax':/referenceerror|not defined/i.test(s)?'reference':/typeerror|type error|not a function/i.test(s)?'type':/rangeerror|range error/i.test(s)?'range':/timeout|timed out/i.test(s)?'timeout':/permission|unauthori[sz]ed|forbidden|access denied/i.test(s)?'permission':/network|failed to fetch|connection/i.test(s)?'network':/security|content security policy|mixed content/i.test(s)?'security':/aborterror|aborted/i.test(s)?'abort':/failed to load|resource/i.test(s)?'resource':'unknown';
 };
 const emit=(level,category)=>{try{document.dispatchEvent(new CustomEvent(config.bridge,{detail:{level,category}}));}catch{}};
 for(const level of ['warn','error'])try{
  const original=console[level];if(typeof original!=='function')continue;
  const wrapped=function(...args){try{let category='unknown';for(let i=0;i<Math.min(4,args.length);i++){category=classify(args[i]);if(category!=='unknown')break;}emit(level,category);}catch{}return Reflect.apply(original,this,args);};
  console[level]=wrapped;tasks.push(()=>{if(console[level]===wrapped)console[level]=original;});
 }catch{}
 const error=e=>{try{emit('exception',e.target!==window?'resource':classify(e.message));}catch{}},rejection=()=>emit('rejection','unknown');
 window.addEventListener('error',error,true);window.addEventListener('unhandledrejection',rejection);
 tasks.push(()=>window.removeEventListener('error',error,true),()=>window.removeEventListener('unhandledrejection',rejection));
 function cleanup(){try{if(globalThis[slot]!==cleanup)return;delete globalThis[slot];}catch{}for(const t of tasks.splice(0))try{t();}catch{}}
 globalThis[slot]=cleanup;window.addEventListener('pagehide',cleanup,{once:true});tasks.push(()=>window.removeEventListener('pagehide',cleanup));
 const timer=setTimeout(cleanup,Math.max(0,Math.min(1200000,config.remainingMs)));tasks.push(()=>clearTimeout(timer));return true;
}
export function stopIsolated(){globalThis[Symbol.for('bugpack.isolated.v1')]?.();}
export function stopMain(){globalThis[Symbol.for('bugpack.main.v1')]?.();}
