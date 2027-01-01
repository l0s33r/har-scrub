// Boundary for captured metadata and local export. No third-party runtime.
export const VERSION='1.1.0';
export const LIMITS=Object.freeze({durationMs:20*60*1000,steps:250,network:500,diagnostics:200,screenshots:3,screenshotChars:1_400_000,text:4000});
const KINDS=['click','change','submit','navigate'],ELEMENTS=['button','link','input','checkbox','radio','select','textarea','form','summary','generic','page'];
const LEVELS=['warn','error','exception','rejection'],CLASSES=['network','timeout','permission','syntax','reference','type','range','resource','security','abort','unknown'];
const METHODS=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS','CONNECT','TRACE','OTHER'];
const RESOURCES=['main_frame','sub_frame','stylesheet','script','image','font','object','xmlhttprequest','ping','csp_report','media','websocket','webtransport','webbundle','other'];
const FAILURES=['timeout','aborted','connection','dns','blocked','certificate','other'];
const encoder=new TextEncoder(), pick=(v,allowed,fallback)=>allowed.includes(v)?v:fallback;
const int=(v,max)=>Number.isFinite(v)?Math.min(max,Math.max(0,Math.round(v))):0;
const elapsed=(start,now)=>int(now-start,LIMITS.durationMs);
const routePattern=/^route-[0-9a-f]{16}$/;

export function parseWebUrl(input){
 if(typeof input!=='string'||input.length>16000)return null;
 try{const u=new URL(input);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u:null;}catch{return null;}
}
// Only a per-session salted route alias survives. No origin/path/query values or salt exported.
export async function routeAlias(input,salt){
 const u=parseWebUrl(input);if(!u||typeof salt!=='string')return null;
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(salt+'\n'+u.origin+u.pathname)));
 return {route:'route-'+[...hash.slice(0,8)].map(x=>x.toString(16).padStart(2,'0')).join(''),depth:Math.min(64,u.pathname.split('/').filter(Boolean).length),query:!!u.search};
}
export function cleanStep(x,start,now=Date.now()){
 if(!x||!KINDS.includes(x.kind))return null;
 const v={atMs:elapsed(start,now),kind:x.kind,element:pick(x.element,ELEMENTS,'generic'),ordinal:int(x.ordinal,50)};
 if(x.kind==='navigate'&&routePattern.test(x.route))v.route=x.route;
 return v;
}
export function cleanDiagnostic(x,start,now=Date.now()){
 if(!x||!LEVELS.includes(x.level)||!CLASSES.includes(x.category))return null;
 return {atMs:elapsed(start,now),level:x.level,category:x.category};
}
export function failureClass(code){
 const s=typeof code==='string'?code.slice(0,100).toUpperCase():'';
 return s.includes('TIMED_OUT')?'timeout':s.includes('ABORTED')?'aborted':/NAME_NOT_RESOLVED|DNS/.test(s)?'dns':/BLOCKED|DENIED/.test(s)?'blocked':/CERT|SSL/.test(s)?'certificate':/CONNECTION|INTERNET_DISCONNECTED|NETWORK_CHANGED/.test(s)?'connection':'other';
}
export function cleanNetwork(x,route,start,earlier){
 if(!route||!routePattern.test(route.route))return null;
 return {atMs:elapsed(start,Number.isFinite(x.timeStamp)?x.timeStamp:Date.now()),method:pick(x.method,METHODS,'OTHER'),resource:pick(x.type,RESOURCES,'other'),route:route.route,pathDepth:int(route.depth,64),hasQuery:route.query===true,status:Number.isInteger(x.statusCode)&&x.statusCode>=100&&x.statusCode<=599?x.statusCode:null,durationMs:Number.isFinite(earlier)&&earlier>=start&&Number.isFinite(x.timeStamp)?int(x.timeStamp-earlier,LIMITS.durationMs):null,outcome:x.error?'failed':'completed',failure:x.error?failureClass(x.error):null,cached:x.fromCache===true};
}
// Only applies to manual notes; never imported arbitrary console or page text.
export function scrubNote(v){
 if(typeof v!=='string')return '';
 return v.slice(0,LIMITS.text)
 .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ')
 .replace(/\b(?:https?|wss?|ftp):\/\/[^\s<>]+|\bwww\.[^\s<>]+/gi,'[URL REDACTED]')
 .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[EMAIL REDACTED]')
 .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[IP REDACTED]')
 .replace(/\b(?:bearer|basic)\s+[A-Za-z0-9+/_=.-]+/gi,'[AUTH REDACTED]')
 .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[JWT REDACTED]')
 .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-)[A-Za-z0-9_-]{8,}/g,'[TOKEN REDACTED]')
 .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,'[KEY REDACTED]')
 .replace(/\b(?:password|passwd|passphrase|secret|token|api[_ -]?key|access[_ -]?key|session[_ -]?id|cookie|authorization)\b\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,'[SECRET REDACTED]')
 .replace(/(?:\+?\d[ .()-]*){9,19}(?!\d)/g,'[NUMBER REDACTED]').trim();
}
const safeArray=(v,limit,mapper)=>Array.isArray(v)?v.slice(0,limit).map(mapper).filter(Boolean):[];
function exportNetwork(x){
 if(!x||!routePattern.test(x.route))return null;
 const failed=x.outcome==='failed';
 return {atMs:int(x.atMs,LIMITS.durationMs),method:pick(x.method,METHODS,'OTHER'),resource:pick(x.resource,RESOURCES,'other'),route:x.route,pathDepth:int(x.pathDepth,64),hasQuery:x.hasQuery===true,status:Number.isInteger(x.status)&&x.status>=100&&x.status<=599?x.status:null,durationMs:Number.isFinite(x.durationMs)?int(x.durationMs,LIMITS.durationMs):null,outcome:failed?'failed':'completed',failure:failed?pick(x.failure,FAILURES,'other'):null,cached:x.cached===true};
}
export function makeCapture(s,options={},notes={},images=[]){
 if(!s||s.phase!=='stopped')throw new Error('Stop recording before export.');
 return {format:'bugpack/1',version:VERSION,durationMs:int(s.endedAt-s.startedAt,LIMITS.durationMs),
 notes:{title:scrubNote(notes.title).slice(0,160),expected:scrubNote(notes.expected),actual:scrubNote(notes.actual),reproduction:scrubNote(notes.reproduction)},
 scope:{singleTab:true,sameOriginOnly:true,logs:'categories-only',screenshotMode:'manual-reviewed',timestamps:'relative'},
 steps:options.steps===false?[]:safeArray(s.steps,LIMITS.steps,x=>cleanStep(x,0,int(x?.atMs,LIMITS.durationMs))),
 network:options.network===false?[]:safeArray(s.network,LIMITS.network,exportNetwork),
 diagnostics:options.diagnostics===false?[]:safeArray(s.diagnostics,LIMITS.diagnostics,x=>cleanDiagnostic(x,0,int(x?.atMs,LIMITS.durationMs))),
 screenshots:safeArray(images,LIMITS.screenshots,x=>x&&Number.isInteger(x.number)&&x.number>=1&&x.number<=3?{file:'screenshots/shot-'+x.number+'.png',atMs:int(x.atMs,LIMITS.durationMs)}:null),
 dropped:Object.fromEntries(['steps','network','diagnostics'].map(k=>[k,options[k]===false?0:int(s.dropped?.[k],1e9)]))};
}
const md=s=>s.replace(/[\\`*_{}\[\]()#+.!|<>]/g,'\\$&'),stamp=ms=>(ms/1000).toFixed(2)+'s';
export function makeReport(c){
 const note=(k,fallback)=>md(c.notes[k]||fallback);
 return ['# '+note('title','Bug report'),'','## Expected',note('expected','Not specified'),'','## Actual',note('actual','Not specified'),'','## Reproduction (manual context)',note('reproduction','Not specified'),'',
 '## Recorded steps (metadata only)',...(c.steps.length?c.steps.map((x,i)=>`${i+1}. [${stamp(x.atMs)}] ${x.kind} ${x.element}${x.ordinal?' (sibling '+x.ordinal+')':''}${x.route?' — '+x.route:''}`):['No steps included.']),'',
 '## Network summary (same-origin only)','','| Time | Method | Route alias | Status | Duration | Result |','|---|---|---|---|---|---|',
 ...c.network.map(x=>`| ${stamp(x.atMs)} | ${x.method} | ${x.route} | ${x.status??'unknown'} | ${x.durationMs===null?'unknown':x.durationMs+' ms'} | ${x.failure??x.outcome} |`),'',
 '## Console and page errors (categories only)',...(c.diagnostics.length?c.diagnostics.map(x=>`- [${stamp(x.atMs)}] ${x.level}: ${x.category}`):['No diagnostics included.']),'',
 '## Screenshots',...(c.screenshots.length?c.screenshots.map(x=>`- ${x.file} — ${stamp(x.atMs)}`):['No screenshots included.']),'',
 '## Capture limitations','Generated by BugPack '+c.version+'. A user-authorized top-level tab was recorded. Raw URLs, console text, headers, bodies, typed text and cookie values are omitted. Same-origin network coverage is best effort. Manual notes and selected screenshot pixels may identify people or systems; review before sharing.',
 'Duration: '+stamp(c.durationMs)+'. Omitted after limits: '+c.dropped.steps+' steps, '+c.dropped.network+' requests, '+c.dropped.diagnostics+' diagnostics.',''].join('\n');
}
const crcTable=new Uint32Array(256);
for(let i=0;i<256;i++){let n=i;for(let j=0;j<8;j++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);crcTable[i]=n>>>0;}
export function crc32(bytes){let c=0xffffffff;for(const v of bytes)c=crcTable[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
const safeName=/^(?:capture\.json|report\.md|README\.txt|screenshots\/shot-[1-3]\.png)$/;
export function zipFiles(files){
 if(!Array.isArray(files)||!files.length||files.length>6)throw new Error('Invalid archive.');
 const local=[],central=[],seen=new Set();let offset=0,centralSize=0;
 for(const f of files){
  if(!safeName.test(f.name)||seen.has(f.name))throw new Error('Unsafe or duplicate archive path.');
  seen.add(f.name);const name=encoder.encode(f.name),data=typeof f.data==='string'?encoder.encode(f.data):f.data;
  if(!(data instanceof Uint8Array)||data.length>8*1024*1024)throw new Error('Archive entry exceeds limit.');
  const crc=crc32(data),h=new Uint8Array(30+name.length),d=new DataView(h.buffer);
  d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(12,33,true);d.setUint32(14,crc,true);d.setUint32(18,data.length,true);d.setUint32(22,data.length,true);d.setUint16(26,name.length,true);h.set(name,30);
  const ch=new Uint8Array(46+name.length),c=new DataView(ch.buffer);
  c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);ch.set(name,46);
  local.push(h,data);central.push(ch);offset+=h.length+data.length;centralSize+=ch.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 const out=new Uint8Array(offset+centralSize+22);let pos=0;for(const b of [...local,...central,end]){out.set(b,pos);pos+=b.length;}return out;
}
