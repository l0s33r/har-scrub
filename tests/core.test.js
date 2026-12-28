import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHAR, sanitizeHAR, buildHAR, summary, filterRecords, bugSummary, formatBytes, MASK, MAX_ENTRIES, MAX_BYTES } from '../public/core.js';
import { makeSample } from '../public/sample.js';

const clone = v => JSON.parse(JSON.stringify(v));
const sample = () => makeSample();
const cleaned = (rules = {}, value = sample()) => sanitizeHAR(parseHAR(JSON.stringify(value)), rules);
const serialized = value => JSON.stringify(value);

test('valid HAR and BOM accepted, malformed JSON errors never echo raw secrets', () => {
  assert.equal(parseHAR('\uFEFF' + JSON.stringify(sample())).log.entries.length, 10);
  assert.throws(() => parseHAR('broken secret-private-token'), e => !e.message.includes('secret-private-token'));
  assert.throws(() => parseHAR('{"log":{}}'), /log.entries/);
  assert.throws(() => parseHAR('{"log":{"entries":[{"request":{}}]}}'), /Request 1/);
  assert.throws(() => parseHAR(' '.repeat(MAX_BYTES+1)), /25 MiB/);
  const e={request:{},response:{}};
  assert.throws(() => parseHAR(JSON.stringify({log:{entries:Array(MAX_ENTRIES+1).fill(e)}})), /5,000/);
});

test('default removes authorization, cookies, query values, bodies, fragment, metadata, dates', () => {
  const result=cleaned();
  const out=serialized(result.har);
  for(const secret of ['DEMO_TOKEN_NOT_REAL','DEMO_API_KEY','DEMO_COOKIE','DEMO_SESSION','DEMO_TOKEN','DEMO_REGION','DEMO_ADDRESS','DEMO_CUSTOMER','DEMO_REQUEST_ID','DEMO_TRACE_ID','DEMO_FRAGMENT','DEMO_RESPONSE_BODY','DEMO_ERROR_TEXT','DEMO_PAGE_TITLE','DEMO_INTERNAL','demo@example.test','192.0.2.5','2026-01-01']) assert.ok(!out.includes(secret),secret);
  assert.equal(result.har.log.version,'1.2');
  assert.equal(result.har.log.creator.name,'har-scrub');
  assert.equal(result.har.log.pages,undefined);
  assert.equal(result.har.log.entries.length,10);
  for(const e of result.har.log.entries){
    assert.deepEqual(e.request.cookies,[]);assert.deepEqual(e.response.cookies,[]);
    assert.equal(e.request.postData,undefined);assert.equal(e.response.content.text,undefined);
    assert.ok(!e.request.url.includes('#'));
    assert.ok(e.request.headers.every(h=>h.value===MASK));
    assert.ok(e.response.headers.every(h=>h.value===MASK));
    assert.ok(e.request.queryString.every(q=>q.value===MASK));
    assert.ok(e.startedDateTime.startsWith('2000-01-01'));
    assert.equal(e.serverIPAddress,undefined);
  }
  assert.ok(result.counts.sensitiveHeaders>0);
  assert.ok(result.counts.bodies>0);
  assert.ok(result.counts.queryValues>0);
  assert.ok(result.counts.metadata>0);
});

test('unknown nested metadata, browser info, comments, cache and raw extra query are dropped',()=>{
  const raw=sample();
  const first=raw.log.entries[0];
  raw.log.browser={name:'HIDDEN_BROWSER'};
  raw.log.comment='HIDDEN_COMMENT';
  first.cache={beforeRequest:{etag:'HIDDEN_ETAG'}};
  first.request.headers[2].comment='HIDDEN_HEADER_COMMENT';
  first.response.content._raw='HIDDEN_RAW';
  first.request.queryString.push({name:'odd',value:'HIDDEN_QUERY'});
  first._webSocketMessages=[{data:'HIDDEN_WS'}];
  const result=cleaned({},raw);
  assert.ok(!serialized(result.har).includes('HIDDEN_'));
});

test('userinfo and URL fragments are not copied; malformed URLs and unsupported schemes masked',()=>{
  const raw=sample();
  raw.log.entries[0].request.url='https://user:password@example.test/private#secret';
  raw.log.entries[1].request.url='javascript:alert(1)';
  raw.log.entries[2].request.url='data:text/plain,supersecret';
  const result=cleaned({},raw);
  assert.equal(result.entries[0].entry.request.url,'https://example.test/private');
  assert.equal(result.entries[1].entry.request.url,'https://redacted.invalid/redacted');
  assert.equal(result.entries[2].entry.request.url,'https://redacted.invalid/redacted');
  assert.equal(result.counts.userinfo,1);
});

test('mask host/path and drop query removes route names; redirectURL is scrubbed too',()=>{
  const raw=sample();
  raw.log.entries[0].response.redirectURL='https://internal.example.test:8888/routes?token=HIDDEN#fragment';
  const result=cleaned({maskHosts:true,maskPaths:true,queryMode:'drop'},raw);
  assert.equal(result.entries[0].entry.response.redirectURL,'https://redacted.invalid/redacted');
  for(const {entry:e} of result.entries){
    assert.equal(new URL(e.request.url).hostname,'redacted.invalid');
    assert.equal(new URL(e.request.url).pathname,'/redacted');
    assert.equal(new URL(e.request.url).search,'');
    assert.deepEqual(e.request.queryString,[]);
  }
});

test('selective query is opt-in; known and custom sensitive fields and literals masked',()=>{
  const raw=sample();
  raw.log.entries[0].request.url='https://example.test/list?limit=20&token=HIDDEN&customer_id=HIDDEN&search=CaseSensitive&email=demo%40example.test&weird=a%2Bb';
  const result=cleaned({queryMode:'selective',names:'customer_id',literals:'casesensitive\na+b'},raw);
  const q=new URL(result.entries[0].entry.request.url).searchParams;
  assert.equal(q.get('limit'),'20');
  for(const key of ['token','customer_id','search','email','weird']) assert.equal(q.get(key),MASK,key);
});

test('literal and heuristic path rules mask decoded path segments without reporting original',()=>{
  const raw=sample();
  raw.log.entries[0].request.url='https://example.test/users/CASE%20NAME/89df30a61b2c5e7e468bf2bf/123456789/demo%40example.test';
  const result=cleaned({literals:'case name'},raw);
  assert.equal(new URL(result.entries[0].entry.request.url).pathname,'/users/redacted/redacted/redacted/redacted');
});

test('safe header mode preserves only validated structural fields; literal and bearer matches still removed',()=>{
  const raw=sample();
  raw.log.entries[0].request.headers.push(
    {name:'Content-Length',value:'123'},
    {name:'Accept-Encoding',value:'gzip, br'},
    {name:'X-Test',value:'Bearer SECRET_UNRECOGNIZED'},
    {name:'X-Custom',value:'hidden'}
  );
  const result=cleaned({headerMode:'safe',names:'x-custom',literals:'123'},raw);
  const headers=result.entries[0].entry.request.headers;
  assert.equal(headers.find(h=>h.name==='Content-Type').value,'application/json');
  assert.equal(headers.find(h=>h.name==='Content-Length').value,MASK);
  assert.equal(headers.find(h=>h.name==='Accept-Encoding').value,'gzip, br');
  assert.equal(headers.find(h=>h.name==='Accept').value,MASK);
  assert.ok(!headers.some(h=>h.name==='X-Test'||h.name==='X-Custom'));
});

test('drop header mode removes headers regardless of values',()=>{
  for(const {entry} of cleaned({headerMode:'drop'}).entries) assert.deepEqual([entry.request.headers,entry.response.headers],[[],[]]);
});

test('JSON shape retains structure only: every primitive masked, sensitive objects collapsed',()=>{
  const raw=sample();
  raw.log.entries[0].request.postData={mimeType:'application/json',text:JSON.stringify({user:{name:'hidden',number:5,active:true,nullable:null},password:{raw:'hidden'},custom_field:['secret'],items:[{name:'secret'}]})};
  const result=cleaned({bodyMode:'shape',names:'custom_field'},raw);
  const shape=JSON.parse(result.entries[0].entry.request.postData.text);
  assert.deepEqual(shape,{user:{name:MASK,number:MASK,active:MASK,nullable:MASK},password:MASK,custom_field:MASK,items:[{name:MASK}]});
  assert.ok(result.counts.bodyValues>0);
  assert.ok(!result.entries[0].entry.response.content.text.includes('DEMO_RESPONSE_BODY'));
});

test('JSON prototype names, excessive depth, base64 and non-JSON are never preserved raw',()=>{
  const raw=sample();
  raw.log.entries[0].request.postData={mimeType:'application/json',text:'{"__proto__":{"polluted":"SECRET"},"constructor":"SECRET","prototype":"SECRET","a":"SECRET"}'};
  raw.log.entries[0].response.content={mimeType:'application/json',size:123,text:'SECRET',encoding:'base64'};
  raw.log.entries[1].response.content={mimeType:'text/html',size:123,text:'<script>SECRET</script>'};
  raw.log.entries[2].response.content={mimeType:'application/json',size:123,text:'['.repeat(30)+'1'+']'.repeat(30)};
  const result=cleaned({bodyMode:'shape'},raw);
  const shape=JSON.parse(result.entries[0].entry.request.postData.text);
  assert.ok(!Object.hasOwn(shape,'__proto__'));
  assert.ok(!Object.hasOwn(shape,'constructor'));
  assert.ok(!Object.hasOwn(shape,'prototype'));
  assert.equal({}.polluted,undefined);
  for(let i=0;i<3;i++)assert.equal(result.entries[i].entry.response.content.text,undefined);
  assert.ok(!serialized(result.har).includes('SECRET'));
});

test('timing preserves relative offsets; optional absolute time is explicit',()=>{
  const result=cleaned();
  const a=Date.parse(result.entries[0].entry.startedDateTime);
  const b=Date.parse(result.entries[1].entry.startedDateTime);
  assert.equal(b-a,150);
  const original=cleaned({shiftTime:false});
  assert.equal(original.entries[0].entry.startedDateTime,'2026-01-01T10:00:00.000Z');
});

test('invalid types normalize to safe HAR fields, not arbitrary strings',()=>{
  const raw=sample();
  const e=raw.log.entries[0];
  e.request.method='SECRET_CUSTOM_METHOD';e.request.httpVersion='SECRET_VERSION';e.response.status=999;
  e.response.content.mimeType='SECRET TYPE';e.time='SECRET_TIME';e.response.bodySize=-10;
  e.timings.send=-1;e.timings.wait='SECRET_TIMING';
  const r=cleaned({},raw).entries[0].entry;
  assert.equal(r.request.method,'OTHER');
  assert.equal(r.response.status,0);
  assert.equal(r.response.content.mimeType,'application/octet-stream');
  assert.equal(r.response.bodySize,-1);
  assert.equal(r.timings.send,0);assert.equal(r.timings.wait,0);
  assert.ok(!serialized(r).includes('SECRET'));
});

test('filters, summary, and explicit included scope operate on sanitized records',()=>{
  const result=cleaned();
  const records=result.entries;
  const all=summary(records);
  assert.equal(all.total,10);assert.equal(all.errors,4);
  assert.equal(all.p95,2200);
  const failed=filterRecords(records,{status:'errors',sort:'slowest'});
  assert.equal(failed.length,4);assert.equal(failed[0].entry.response.status,0);
  assert.equal(filterRecords(records,{status:'4xx'}).length,2);
  assert.equal(filterRecords(records,{method:'POST',minDuration:1000}).length,1);
  assert.equal(filterRecords(records,{search:'DEMO_TOKEN'}).length,0);
  const excluded=sanitizeHAR(sample(),{},new Set([0,2]));
  assert.equal(excluded.entries.length,8);
  assert.equal(buildHAR(failed).log.entries.length,4);
  const report=bugSummary(failed);
  assert.ok(report.includes('Requests: 4'));
  assert.ok(!report.includes('DEMO_TOKEN'));
  assert.ok(!report.includes('?'));
  assert.equal(formatBytes(1024),'1.0 KiB');
  assert.equal(formatBytes(-1),'—');
});
