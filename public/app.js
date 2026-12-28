import { MAX_BYTES, DEFAULTS, COUNT_LABELS, parseHAR, sanitizeHAR, buildHAR, endpointLabel, summary, filterRecords, bugSummary, formatBytes } from './core.js';
import { makeSample } from './sample.js';

const $ = id => document.getElementById(id);
const ruleIDs = ['headerMode','queryMode','bodyMode','maskHosts','maskPaths','shiftTime','custom-names','custom-literals'];
const filters = ['search','status-filter','method-filter','min-duration','sort'];
const PAGE_SIZE = 25;
const urls = new Set();
let raw = null, sanitized = null, excluded = new Set(), selected = null, page = 1;
let matches = [], dirty = false, epoch = 0;

function text(id,value) { $(id).textContent = value; }
function make(tag,value,cls) {
  const el = document.createElement(tag);
  if (value !== undefined) el.textContent = value;
  if (cls) el.className = cls;
  return el;
}

function setRules(value = DEFAULTS) {
  for (const id of ['headerMode','queryMode','bodyMode']) $(id).value = value[id];
  for (const id of ['maskHosts','maskPaths','shiftTime']) $(id).checked = value[id];
  $('custom-names').value = value.names ?? '';
  $('custom-literals').value = value.literals ?? '';
}
function getRules() {
  return Object.fromEntries([
    ...['headerMode','queryMode','bodyMode'].map(id=>[id,$(id).value]),
    ...['maskHosts','maskPaths','shiftTime'].map(id=>[id,$(id).checked]),
    ['names',$('custom-names').value],['literals',$('custom-literals').value]
  ]);
}

function validateRules(rules) {
  for (const [value,split,label] of [[rules.names,/[,\n]/,'Field name'],[rules.literals,/\n/,'Literal']]) {
    const list = value.split(split).map(x=>x.trim()).filter(Boolean);
    if (list.length>30 || list.some(x=>x.length<2||x.length>128||/[\u0000-\u001f\u007f-\u009f]/.test(x))) {
      return label + ' rules: use up to 30 entries, 2–128 characters each, without control characters.';
    }
  }
  return '';
}

function setFilters() {
  for (const id of filters) $(id).value = '';
  $('filtered-export').checked = false;
  page=1;
}
function getFilters() {
  return { search:$('search').value, status:$('status-filter').value, method:$('method-filter').value,
    minDuration:$('min-duration').value, sort:$('sort').value };
}

function setStats() {
  const m = summary(sanitized.entries);
  text('total',m.total);text('error-total',m.errors);
  text('p95',m.total ? m.p95.toFixed(0)+' ms':'—');
  text('median','Median: '+(m.total?m.median.toFixed(0)+' ms':'—'));
  text('bytes',m.knownSizes?formatBytes(m.knownBytes):'—');
  text('known-sizes',m.knownSizes+'/'+m.total+' known body sizes');
}

function setMethods() {
  const select=$('method-filter');
  const previous=select.value;
  select.replaceChildren(new Option('All methods',''));
  for(const method of [...new Set(sanitized.entries.map(r=>r.entry.request.method))].sort()) select.append(new Option(method,method));
  select.value = [...select.options].some(o=>o.value===previous)?previous:'';
}

function renderCounts() {
  const box=$('redactions');box.replaceChildren();
  let count=0;
  for (const [key,label] of Object.entries(COUNT_LABELS)) {
    const value=sanitized.counts[key];count+=value;
    const item=make('div');item.append(make('b',String(value)),make('span',label));box.append(item);
  }
  text('operation-total',count+' OPERATIONS');
}

function renderDetail() {
  const record=sanitized?.entries.find(r=>r.index===selected);
  const times=$('timing-breakdown');times.replaceChildren();
  const counts=$('entry-counts');counts.replaceChildren();
  if (!record) {
    text('selected-index','NO REQUEST SELECTED');text('detail-label','Choose a request to inspect its sanitized fields.');
    text('detail-json','No request selected.');return;
  }
  const {entry,index}=record;
  text('selected-index','REQUEST '+(index+1)+(excluded.has(index)?' / EXCLUDED':''));
  text('detail-label',entry.request.method+' '+endpointLabel(entry)+' — '+(entry.response.status||'FAILED'));
  for(const [key,value] of Object.entries(entry.timings)){
    if(value<0) continue;
    const el=make('span',key+' ');el.append(make('b',value.toFixed(1)+' ms'));times.append(el);
  }
  for(const [key,value] of Object.entries(record.counts)){
    if(value) counts.append(make('span',COUNT_LABELS[key]+': '+value));
  }
  text('detail-json',JSON.stringify(entry,null,2));
}

function renderTable() {
  matches=filterRecords(sanitized.entries,getFilters());
  const pages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE));
  page=Math.max(1,Math.min(page,pages));
  if(!matches.some(r=>r.index===selected)) selected=matches[0]?.index??null;
  text('match-count',matches.length+' MATCH'+(matches.length===1?'':'ES'));
  text('page-label',matches.length?((page-1)*PAGE_SIZE+1)+'–'+Math.min(matches.length,page*PAGE_SIZE)+' / '+matches.length:'0 results');
  $('prev').disabled=page<=1;$('next').disabled=page>=pages;
  $('table-empty').hidden=matches.length!==0;
  const body=$('request-rows');body.replaceChildren();
  const maxTime=Math.max(1,...matches.map(r=>r.entry.time));
  for(const r of matches.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE)){
    const {entry,index}=r;
    const tr=make('tr');tr.classList.toggle('active',index===selected);tr.classList.toggle('excluded',excluded.has(index));
    const use=make('td');const check=make('input');check.type='checkbox';check.checked=!excluded.has(index);check.setAttribute('aria-label','Include request '+(index+1));check.dataset.index=String(index);use.append(check);
    const request=make('td',undefined,'request-cell');const btn=make('button');btn.type='button';btn.dataset.view=String(index);btn.setAttribute('aria-pressed',String(index===selected));btn.setAttribute('aria-label','Inspect request '+(index+1)+': '+entry.request.method+' '+endpointLabel(entry));
    btn.append(make('span',entry.request.method,'method'),document.createTextNode(endpointLabel(entry)));request.append(btn);
    const status=entry.response.status;const statusCell=make('td',status===0?'FAILED':String(status),'code-status '+(status===0||status>=400?'err':status>=200&&status<300?'ok':''));
    const timingCell=make('td',undefined,'duration');
    const meter=make('meter');meter.min=0;meter.max=maxTime;meter.value=entry.time;
    meter.setAttribute('aria-label','Request '+(index+1)+' duration '+entry.time.toFixed(0)+' milliseconds');
    timingCell.append(make('span',entry.time.toFixed(0)+' ms'),meter);
    tr.append(use,request,statusCell,timingCell,make('td',formatBytes(entry.response.bodySize)));body.append(tr);
  }
  renderDetail();
}

function scope() {
  if(!sanitized) return [];
  return ($('filtered-export').checked?matches:sanitized.entries).filter(r=>!excluded.has(r.index));
}

function reviewState({reset=false}={}) {
  if(reset) $('review').checked=false;
  const records=scope();
  const ready=!!sanitized&&!dirty&&records.length>0;
  $('review').disabled=!ready;
  const allowed=ready&&$('review').checked;
  for(const id of ['download-har','copy-summary','download-summary']) $(id).disabled=!allowed;
  text('export-count',records.length+' INCLUDED'+($('filtered-export').checked?' / FILTERED':''));
  text('bug-summary',dirty?'Rules have changed. Apply them to refresh the output.':bugSummary(records));
  if(reset)text('export-status','');
}

function render({resetReview=true}={}) {
  setStats();setMethods();renderTable();renderCounts();reviewState({reset:resetReview});
}

function applyRules({announce=true}={}) {
  if(!raw)return;
  const rules=getRules();
  const err=validateRules(rules);
  if(err){text('rule-status',err);return;}
  const next=sanitizeHAR(raw,rules);
  sanitized=next;dirty=false;
  text('rule-status',announce?'Rules applied. Review the updated preview and export scope.':'Safe defaults applied. Review before sharing.');
  render();
}

function markDirty() {
  if(!raw)return;
  dirty=true;reviewState({reset:true});
  text('rule-status','Rules changed. Apply to update the preview and unlock review.');
}

function load(newRaw,kind) {
  ++epoch;
  raw=newRaw;excluded=new Set();selected=null;setRules();setFilters();
  $('workspace').hidden=false;$('clear').disabled=false;
  text('session-tag',kind==='sample'?'SYNTHETIC TRACE':'LOCAL FILE');
  applyRules({announce:false});
  text('import-status',kind==='sample'?'Synthetic trace loaded. All values are fictional.':'HAR processed locally. No file was uploaded.');
  $('workspace-title').focus();
}

async function importFile(file) {
  if(!file)return;
  const ticket=++epoch;
  text('import-status','Reading file locally…');
  try {
    if(file.size>MAX_BYTES) throw new Error('HAR files must be no larger than 25 MiB.');
    let input;
    try { input=await file.text(); } catch { throw new Error('This file could not be read.'); }
    if(ticket!==epoch)return;
    const parsed=parseHAR(input);input='';
    load(parsed,'file');
  } catch(e) {
    if(ticket===epoch)text('import-status',(e instanceof Error?e.message:'Could not parse this file.')+(raw?' Existing trace unchanged.':''));
  }
}

function revoke() {for(const url of urls) URL.revokeObjectURL(url);urls.clear();}
function clear({focus=true}={}) {
  ++epoch;raw=null;sanitized=null;excluded=new Set();selected=null;matches=[];dirty=false;page=1;
  $('file').value='';setRules();setFilters();
  $('workspace').hidden=true;$('clear').disabled=true;
  $('request-rows').replaceChildren();$('redactions').replaceChildren();$('timing-breakdown').replaceChildren();$('entry-counts').replaceChildren();
  for(const id of ['detail-json','detail-label','bug-summary','rule-status','export-status'])text(id,'');
  $('review').checked=false;reviewState({reset:true});text('bug-summary','');
  revoke();text('import-status','Session cleared. The application retains no trace or rule values.');
  if(focus)$('open-file').focus();
}

$('open-file').addEventListener('click',()=> $('file').click());
$('file').addEventListener('change',()=>{
  const f=$('file').files[0];$('file').value='';void importFile(f);
});
$('sample').addEventListener('click',()=> load(makeSample(),'sample'));
$('clear').addEventListener('click',()=>clear());
$('drop').addEventListener('dragover',e=>{e.preventDefault();$('drop').classList.add('drag');});
$('drop').addEventListener('dragleave',()=> $('drop').classList.remove('drag'));
$('drop').addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('drag');void importFile(e.dataTransfer.files[0]);});
// Prevent accidental navigation if a file is dropped outside the target.
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>e.preventDefault());

for(const id of ruleIDs){$(id).addEventListener('input',markDirty);$(id).addEventListener('change',markDirty);}
$('apply').addEventListener('click',()=>applyRules());
$('reset-rules').addEventListener('click',()=>{if(raw){setRules();applyRules();}});
for(const id of filters)$(id).addEventListener('input',()=>{if(sanitized){page=1;renderTable();reviewState({reset:true});}});
$('prev').addEventListener('click',()=>{if(sanitized){page--;renderTable();}});
$('next').addEventListener('click',()=>{if(sanitized){page++;renderTable();}});
$('request-rows').addEventListener('click',e=>{
  const button=e.target.closest('button[data-view]');
  if(!button)return;
  selected=Number(button.dataset.view);
  for(const b of $('request-rows').querySelectorAll('button[data-view]')){
    const active=Number(b.dataset.view)===selected;
    b.setAttribute('aria-pressed',String(active));b.closest('tr').classList.toggle('active',active);
  }
  renderDetail();
});
$('request-rows').addEventListener('change',e=>{
  const check=e.target.closest('input[data-index]');
  if(!check)return;
  const index=Number(check.dataset.index);
  if(check.checked)excluded.delete(index);else excluded.add(index);
  check.closest('tr').classList.toggle('excluded',!check.checked);renderDetail();reviewState({reset:true});
});
$('filtered-export').addEventListener('change',()=> reviewState({reset:true}));
$('review').addEventListener('change',()=> reviewState());

function download(data,name,type) {
  const url=URL.createObjectURL(new Blob([data],{type}));urls.add(url);
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>{URL.revokeObjectURL(url);urls.delete(url);},1000);
}
function approved() {return !!sanitized&&!dirty&&$('review').checked&&scope().length>0;}
$('download-har').addEventListener('click',()=>{
  if(!approved())return;
  download(JSON.stringify(buildHAR(scope()),null,2),'sanitized.har','application/json;charset=utf-8');
  text('export-status','Download requested. Review the file once more before sharing.');
});
$('download-summary').addEventListener('click',()=>{
  if(!approved())return;
  download(bugSummary(scope())+'\n','network-summary.txt','text/plain;charset=utf-8');
  text('export-status','Summary download requested.');
});
$('copy-summary').addEventListener('click',async()=>{
  if(!approved())return;
  const ticket=epoch;
  try{
    if(!navigator.clipboard?.writeText)throw new Error();
    await navigator.clipboard.writeText(bugSummary(scope()));
    if(ticket===epoch)text('export-status','Sanitized excerpt copied. Review before sharing.');
  }catch{if(ticket===epoch)text('export-status','Clipboard unavailable. Download the summary instead.');}
});
window.addEventListener('pagehide',()=>clear({focus:false}));
window.addEventListener('pageshow',e=>{if(e.persisted)clear({focus:false});});

// Decorative, deterministic ASCII request bars. Paused when hidden or reduced-motion is requested.
const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
let frame=0,timer=null;
function drawTrace(){
  const data=[[1,9,200],[3,14,200],[5,8,404],[7,17,500]];
  const rows=data.map(([start,len,status],i)=>{
    const offset=Math.round(1.5*Math.sin(frame*.12+i));
    const a=Math.max(0,start+offset);
    return ('0'+(i+1))+'  ['+'.'.repeat(a)+'#'.repeat(len)+'.'.repeat(Math.max(0,27-a-len))+']  '+status;
  });
  const cleaned=data.map(([start,len],i)=>{
    const a=Math.max(0,start-1);return ('0'+(i+1))+'  ['+'.'.repeat(a)+'+'.repeat(Math.min(4,len))+'='.repeat(Math.max(0,len-4))+'.'.repeat(27-a-len)+']  OK ';
  });
  text('art',['    RAW TRACE / 4 REQUESTS',...rows,'','    ↓  MASK • PRUNE • REVIEW  ↓','',...cleaned].join('\n'));frame++;
}
function animate(){if(timer!==null)clearInterval(timer);timer=null;drawTrace();if(!motion.matches&&!document.hidden)timer=setInterval(drawTrace,140);}
motion.addEventListener('change',animate);document.addEventListener('visibilitychange',animate);animate();
