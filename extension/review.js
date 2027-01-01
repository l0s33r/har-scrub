import {makeCapture,makeReport,zipFiles} from './core.js';
const $=id=>document.getElementById(id), categories=['steps','network','diagnostics'],notesFields=['title','expected','actual','reproduction'];
let state=null,busy=false;const excluded=new Map(categories.map(k=>[k,new Set()])),shots=[];
const stamp=x=>(x/1000).toFixed(2)+'s';
function node(tag,value,cls){const el=document.createElement(tag);if(value!==undefined)el.textContent=value;if(cls)el.className=cls;return el;}
async function send(kind){const r=await chrome.runtime.sendMessage({kind});if(!r?.ok)throw new Error(r?.error||'Recorder unavailable.');return r.value;}
function summary(k,x){
 if(k==='steps')return '['+stamp(x.atMs)+'] '+x.kind+' '+x.element+(x.ordinal?' #'+x.ordinal:'')+(x.route?' · '+x.route:'');
 if(k==='network')return '['+stamp(x.atMs)+'] '+x.method+' '+x.route+' · '+(x.status??x.failure??'unknown')+' · '+(x.durationMs===null?'unknown':x.durationMs+'ms');
 return '['+stamp(x.atMs)+'] '+x.level+' · '+x.category;
}
function selection(){
 const selected={...state},options={};
 for(const k of categories){selected[k]=state[k].filter((_,i)=>!excluded.get(k).has(i));options[k]=$('use-'+k).checked;}
 const notes=Object.fromEntries(notesFields.map(k=>[k,$(k).value]));
 const images=shots.filter(s=>s.use.checked).map(s=>s.metadata);
 return makeCapture(selected,options,notes,images);
}
function renderPreview(reset=true){
 if(!state)return;
 if(reset)$('reviewed').checked=false;
 const cap=selection();$('report-preview').textContent=makeReport(cap);$('json-preview').textContent=JSON.stringify(cap,null,2);
 $('download').disabled=busy||!$('reviewed').checked;
}
function renderEvidence(){
 for(const k of categories){
  const box=$(k+'-list');box.replaceChildren();
  $(k+'-label').textContent=k.toUpperCase()+' · '+state[k].length;
  $('use-'+k).checked=!!state.options[k];$('use-'+k).disabled=!state.options[k];
  if(!state[k].length)box.append(node('p','No events recorded.'));
  state[k].forEach((x,i)=>{const label=node('label',undefined,'checkline'),use=node('input');use.type='checkbox';use.checked=true;use.setAttribute('aria-label','Include '+k+' event '+(i+1));use.disabled=!state.options[k];label.append(use,node('span',summary(k,x)));box.append(label);
   use.addEventListener('change',()=>{if(use.checked)excluded.get(k).delete(i);else excluded.get(k).add(i);renderPreview();});
  });
 }
}
async function renderShot(metadata,data){
 if(!data)return;
 const card=node('article',undefined,'shot-card'),title=node('h3','Shot '+metadata.number+' · '+stamp(metadata.atMs)),label=node('label',undefined,'checkline'),use=node('input');
 use.type='checkbox';use.checked=false;use.setAttribute('aria-label','Include screenshot '+metadata.number);label.append(use,node('span','Include this reviewed screenshot'));
 const canvas=node('canvas');canvas.setAttribute('aria-label','Screenshot '+metadata.number+'. Drag to black out a rectangular region.');const image=new Image();
 await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=data;});
 const scale=Math.min(1,1600/image.width,1200/image.height);canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
 const ctx=canvas.getContext('2d',{alpha:false});ctx.drawImage(image,0,0,canvas.width,canvas.height);image.src='';
 const all=node('button','Black out all','secondary');all.type='button';
 const help=node('span','Drag a rectangle to black it out.','small'),actions=node('div',undefined,'shot-actions');actions.append(all,help);
 let start=null;function point(e){const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(canvas.width,(e.clientX-r.left)*canvas.width/r.width)),y:Math.max(0,Math.min(canvas.height,(e.clientY-r.top)*canvas.height/r.height))};}
 function black(x,y,w,h){if(busy)return;ctx.fillStyle='#000';ctx.fillRect(Math.floor(x),Math.floor(y),Math.ceil(w+2),Math.ceil(h+2));renderPreview();}
 canvas.addEventListener('pointerdown',e=>{if(busy||(e.button!==0&&e.pointerType==='mouse'))return;start=point(e);canvas.setPointerCapture(e.pointerId);});
 canvas.addEventListener('pointercancel',()=>start=null);
 canvas.addEventListener('pointerup',e=>{if(!start)return;const end=point(e),p=start;start=null;if(Math.abs(end.x-p.x)>=3&&Math.abs(end.y-p.y)>=3)black(Math.min(p.x,end.x),Math.min(p.y,end.y),Math.abs(end.x-p.x),Math.abs(end.y-p.y));});
 all.addEventListener('click',()=>black(0,0,canvas.width,canvas.height));use.addEventListener('change',()=>renderPreview());
 card.append(title,label,canvas,actions);$('shots').append(card);shots.push({metadata,use,canvas});
}
function wipe(){
 for(const s of shots){s.canvas.getContext('2d').clearRect(0,0,s.canvas.width,s.canvas.height);s.canvas.width=1;s.canvas.height=1;}
 shots.length=0;state=null;$('shots').replaceChildren();$('report-preview').textContent='';$('json-preview').textContent='';for(const k of notesFields)$(k).value='';
 $('workspace').hidden=true;$('empty').hidden=false;
}
async function init(){
 try{const data=await send('review');state=data.state;if(!state){$('empty').hidden=false;return;}
  $('summary').textContent='Duration '+stamp(state.endedAt-state.startedAt)+' · '+state.steps.length+' steps · '+state.network.length+' requests · '+state.diagnostics.length+' diagnostics. Stop reason: '+state.reason+'.';
  renderEvidence();
  for(const meta of state.screenshots)try{await renderShot(meta,data.images[meta.number]);}catch{$('shots').append(node('p','A screenshot could not be decoded and is excluded.'));}
  if(!shots.length)$('shots').append(node('p','No screenshots available.'));
  $('workspace').hidden=false;renderPreview();
 }catch(e){$('empty').hidden=false;$('error').textContent=e.message;}
}
for(const k of [...notesFields,...categories.map(k=>'use-'+k)])$(k).addEventListener('input',()=>renderPreview());
$('reviewed').addEventListener('change',()=>renderPreview(false));
$('discard').addEventListener('click',async()=>{if(!confirm('Permanently discard this recording?'))return;try{await send('discard');wipe();}catch(e){$('error').textContent=e.message;}});
$('download').addEventListener('click',async()=>{
 if(busy||!state||!$('reviewed').checked)return;busy=true;$('download').disabled=true;$('status').textContent='';
 // Snapshot options immediately, then lock all controls during asynchronous PNG encoding.
 const controls=[...document.querySelectorAll('input,textarea,button')];const disabled=controls.map(c=>c.disabled);controls.forEach(c=>c.disabled=true);
 try{
  const capture=selection(),selected=shots.filter(s=>s.use.checked),files=[{name:'capture.json',data:JSON.stringify(capture,null,2)},{name:'report.md',data:makeReport(capture)},{name:'README.txt',data:'BugPack local evidence. Review before transmitting. Screenshot PNG pixels may remain sensitive. Raw URL paths and console text are never included.\n'}];
  for(const s of selected){
   const blob=await new Promise(resolve=>s.canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('Cannot encode a screenshot.');
   files.push({name:'screenshots/shot-'+s.metadata.number+'.png',data:new Uint8Array(await blob.arrayBuffer())});
  }
  const bytes=zipFiles(files),url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'})),a=node('a');
  a.href=url;a.download='bugpack.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  $('status').textContent='ZIP generated locally. Check your browser downloads.';$('status').classList.add('ok');
  if($('delete-after').checked){await send('discard');wipe();$('error').textContent='Session discarded after generating the ZIP.';}
 }catch(e){$('status').classList.remove('ok');$('status').textContent=e.message;}
 finally{busy=false;controls.forEach((c,i)=>c.disabled=disabled[i]);if(state)renderPreview(false);}
});
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area==='session'&&changes.bugpackCapture&&state){const next=changes.bugpackCapture.newValue;if(!next||next.startedAt!==state.startedAt||next.phase!=='stopped'){wipe();$('error').textContent='Recording was discarded or replaced.';}}
});
init();
