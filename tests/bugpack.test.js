import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LIMITS,parseWebUrl,routeAlias,cleanStep,cleanDiagnostic,cleanNetwork,scrubNote,makeCapture,makeReport,zipFiles,crc32} from '../extension/core.js';
const salt='random-per-recording-not-exported';
test('route aliases correlate paths but hide actual origins, paths and query values',async()=>{
 const a=await routeAlias('https://private.example/account/SECRET?token=SEED#fragment',salt);
 const b=await routeAlias('https://private.example/account/SECRET?token=OTHER',salt);
 assert.equal(a.route,b.route);assert.notEqual(a.route,(await routeAlias('https://private.example/account/SECRET','different')).route);
 assert.equal(a.depth,2);assert.equal(a.query,true);
 assert.doesNotMatch(JSON.stringify(a),/private|SECRET|SEED|fragment|token/);
 assert.equal(parseWebUrl('file:///secret'),null);assert.equal(parseWebUrl('https://user:secret@example.test'),null);
});
test('steps, diagnostics and network reconstruct allowed metadata only',async()=>{
 const now=Date.now(),step=cleanStep({kind:'click',element:'button',ordinal:99,label:'SECRET',value:'PRIVATE'},now,now+10);
 assert.deepEqual(step,{atMs:10,kind:'click',element:'button',ordinal:50});
 assert.equal(cleanStep({kind:'keydown'},now),null);
 assert.equal(cleanDiagnostic({level:'error',category:'SECRET'},now),null);
 assert.deepEqual(cleanDiagnostic({level:'error',category:'type',message:'SECRET'},now,now+5),{atMs:5,level:'error',category:'type'});
 const r=await routeAlias('https://example.test/secret?a=SECRET',salt);
 const x=cleanNetwork({timeStamp:now+200,method:'GET',type:'xmlhttprequest',statusCode:503,url:'SECRET',requestBody:'SECRET',responseHeaders:'SECRET'},r,now,now+50);
 assert.equal(x.durationMs,150);assert.equal(x.status,503);assert.doesNotMatch(JSON.stringify(x),/SECRET/);
 assert.equal(cleanNetwork({timeStamp:now,method:'SECRET',type:'SECRET',error:'net::ERR_TIMED_OUT'},r,now).failure,'timeout');
});
test('manual note redaction handles recognizable credential and identifier patterns',()=>{
 const value='https://host.test/a?q=secret alice@example.org 127.0.0.1 Bearer abcdef token=superSecret password:"hidden pass" ghp_Abcdef1234 eyJaaa.bbb.ccc +1 (444) 555-1234';
 const masked=scrubNote(value);for(const secret of ['host.test','alice','127.0.0.1','abcdef','superSecret','hidden pass','ghp_','eyJ','555-1234'])assert.ok(!masked.includes(secret),masked);
 assert.match(masked,/REDACTED/);assert.ok(scrubNote('a'.repeat(9000)).length<=LIMITS.text);
});
test('export excludes internal state and non-allowlisted fields; scope enforced',()=>{
 const s={phase:'stopped',startedAt:20,endedAt:30,id:'PRIVATE',salt,origin:'https://PRIVATE.test',steps:[{kind:'click',element:'link',atMs:4,private:'PRIVATE'}],network:[{route:'route-abcdefabcdefabcd',method:'GET',resource:'script',atMs:5,url:'PRIVATE',status:200}],diagnostics:[{level:'error',category:'type',raw:'PRIVATE'}],dropped:{}};
 const c=makeCapture(s,{network:false},{title:'Bug #1 password=PRIVATE'},[{number:1,atMs:5,data:'PRIVATE'}]);
 assert.equal(c.durationMs,10);assert.equal(c.steps.length,1);assert.deepEqual(c.network,[]);assert.equal(c.screenshots[0].file,'screenshots/shot-1.png');
 assert.doesNotMatch(JSON.stringify(c),/PRIVATE|random-per-recording|origin|startedAt|id":/);assert.match(makeReport(c),/Recorded steps/);
 assert.throws(()=>makeCapture({...s,phase:'active'}));
});
test('ZIP paths bounded; CRC and archive records valid',()=>{
 assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
 const zip=zipFiles([{name:'report.md',data:'abc'},{name:'capture.json',data:'{}'}]);
 const d=new DataView(zip.buffer);assert.equal(d.getUint32(0,true),0x04034b50);assert.equal(d.getUint32(14,true),crc32(new TextEncoder().encode('abc')));
 assert.equal(d.getUint32(zip.length-22,true),0x06054b50);assert.equal(d.getUint16(zip.length-12,true),2);
 assert.throws(()=>zipFiles([{name:'../../evil',data:'x'}]));assert.throws(()=>zipFiles([{name:'report.md',data:'x'},{name:'report.md',data:'y'}]));
});
test('release manifest declares no persistent host scope or invasive APIs',()=>{
 const m=JSON.parse(fs.readFileSync(new URL('../extension/manifest.json',import.meta.url),'utf8'));
 assert.deepEqual(m.permissions.sort(),['activeTab','alarms','scripting','storage','webRequest']);assert.equal(m.host_permissions,undefined);
 assert.equal(m.optional_host_permissions,undefined);assert.equal(m.content_scripts,undefined);assert.equal(m.incognito,'not_allowed');assert.match(m.content_security_policy.extension_pages,/connect-src 'none'/);
});
