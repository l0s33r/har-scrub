/** A constrained HAR 1.2 exporter. Treat every imported string as untrusted. */
export const MAX_BYTES = 25 * 1024 * 1024;
export const MAX_ENTRIES = 5000;
const MAX_LIST = 500;
const MAX_STRING = 8192;
const MAX_BODY = 262144;
const RESET_DATE = Date.UTC(2000, 0, 1);
const MAX_OFFSET = 365 * 86400000;
export const MASK = '[REDACTED]';
export const DEFAULTS = Object.freeze({
  headerMode: 'mask', queryMode: 'mask', bodyMode: 'drop',
  maskHosts: false, maskPaths: false, shiftTime: true,
  names: '', literals: ''
});
export const COUNT_LABELS = Object.freeze({
  sensitiveHeaders: 'Sensitive headers removed',
  headerValues: 'Other header values masked or dropped',
  cookies: 'Cookie records removed',
  queryValues: 'Query values masked or dropped',
  fragments: 'URL fragments removed',
  userinfo: 'URL credentials removed',
  urlMasks: 'URLs and paths masked',
  bodies: 'Body payloads dropped or replaced',
  bodyValues: 'JSON values masked',
  metadata: 'Metadata fields dropped',
  literalMatches: 'Pattern / literal matches masked'
});

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const array = v => Array.isArray(v) ? v : [];
const string = v => typeof v === 'string' ? v : '';
const validNum = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
const size = v => validNum(v) && v >= 0 ? Math.floor(v) : -1;
const duration = v => validNum(v) && v >= 0 ? v : 0;
const timing = (v, fallback) => validNum(v) && v >= -1 ? (v < 0 ? -1 : v) : fallback;
const namePattern = /^(?:[A-Za-z0-9!#$%&'*+.^_`|~:-]){1,96}$/;
const control = /[\u0000-\u001f\u007f-\u009f]/;
const methods = new Set(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS','CONNECT','TRACE','PROPFIND','PROPPATCH','MKCOL','COPY','MOVE','LOCK','UNLOCK','REPORT','SEARCH','MERGE','PURGE','QUERY']);
const httpVersions = new Set(['HTTP/0.9','HTTP/1.0','HTTP/1.1','HTTP/2','HTTP/2.0','HTTP/3','HTTP/3.0','H2','H3']);
const sensitiveName = /(?:authorization|cookie|api[-_.]?key|token|secret|password|passwd|credential|session|signature|csrf|xsrf|private[-_.]?key|access[-_.]?key|id[-_.]?token|refresh[-_.]?token|authentication|auth[-_.]?key|client[-_.]?id|x[-_.]?auth|bearer|\bpin\b)/i;
const secretValue = /\b(?:Bearer|Basic)\s+\S+|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const pathSecret = /^(?:[A-F0-9]{24,}|[A-F0-9]{8}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{12}|\d{7,}|[A-Za-z0-9_-]{36,})$/i;
const mimePattern = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,62}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,62}$/;
const safeHeaderValues = new Set(['content-type','content-length','content-encoding','transfer-encoding','accept-encoding']);
const reservedNames = new Set(['__proto__','constructor','prototype']);

export function parseHAR(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BYTES) throw new Error('HAR files must be no larger than 25 MiB.');
  let har;
  try { har = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error('This file is not valid JSON. Choose a HAR file exported by your browser.'); }
  if (!object(har) || !Object.hasOwn(har, 'log') || !object(har.log) || !Object.hasOwn(har.log, 'entries') || !Array.isArray(har.log.entries)) throw new Error('Missing HAR log.entries array.');
  if (har.log.entries.length > MAX_ENTRIES) throw new Error('This HAR exceeds 5,000 requests. Export a smaller selection from DevTools.');
  for (let i = 0; i < har.log.entries.length; i++) {
    const entry = har.log.entries[i];
    if (!object(entry) || !object(entry.request) || !object(entry.response)) throw new Error('Request ' + (i + 1) + ' has an invalid HAR entry structure.');
  }
  return har;
}

function terms(value, delim) {
  return [...new Set(string(value).split(delim).map(t => t.trim()).filter(t => t.length >= 2 && t.length <= 128 && !control.test(t)))].slice(0, 30);
}

export function options(input = {}) {
  if (!object(input)) input = {};
  return {
    headerMode: ['mask','drop','safe'].includes(input.headerMode) ? input.headerMode : DEFAULTS.headerMode,
    queryMode: ['mask','drop','selective'].includes(input.queryMode) ? input.queryMode : DEFAULTS.queryMode,
    bodyMode: ['drop','shape'].includes(input.bodyMode) ? input.bodyMode : DEFAULTS.bodyMode,
    maskHosts: input.maskHosts === true, maskPaths: input.maskPaths === true,
    shiftTime: input.shiftTime !== false,
    names: terms(input.names, /[,\n]/).map(s => s.toLowerCase()),
    literals: terms(input.literals, /\n/)
  };
}

export function newCounts() {
  return Object.fromEntries(Object.keys(COUNT_LABELS).map(k => [k, 0]));
}

function maskText(value, rules, count) {
  if (typeof value !== 'string') return MASK;
  if (value.length > MAX_STRING || control.test(value)) { count.literalMatches++; return MASK; }
  let result = value.replace(secretValue, () => { count.literalMatches++; return MASK; });
  for (const literal of rules.literals) {
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'gi'), () => { count.literalMatches++; return MASK; });
  }
  return result;
}

function riskyName(value, rules) {
  return sensitiveName.test(value) || rules.names.includes(value.toLowerCase());
}

function safeName(value, rules, count) {
  const s = string(value);
  if (!namePattern.test(s) || reservedNames.has(s.toLowerCase()) || pathSecret.test(s)) {
    count.literalMatches++;
    return 'redacted-field';
  }
  const cleaned = maskText(s, rules, count);
  return namePattern.test(cleaned) ? cleaned : 'redacted-field';
}

function cleanMime(input, count, rules) {
  if (rules && typeof input === "string" && maskText(input, rules, count) !== input) return "application/octet-stream";
  const m = string(input).split(';', 1)[0].trim().toLowerCase();
  if (!mimePattern.test(m)) {
    if (input) count.metadata++;
    return 'application/octet-stream';
  }
  if (m !== input) count.metadata++;
  return m;
}

function httpVersion(value, count) {
  const v = string(value).toUpperCase();
  if (httpVersions.has(v)) return v;
  if (value) count.metadata++;
  return 'HTTP/1.1';
}

function sanitizeHeaders(input, rules, count) {
  const records = array(input);
  const output = [];
  count.metadata += Math.max(0, records.length - MAX_LIST);
  for (const h of records.slice(0, MAX_LIST)) {
    if (!object(h)) { count.metadata++; continue; }
    const rawName = string(h.name);
    const name = safeName(rawName, rules, count);
    const raw = string(h.value);
    // Drop sensitive names and obvious Authorization-like values in any header.
    secretValue.lastIndex = 0;
    if (riskyName(rawName, rules) || riskyName(name, rules) || secretValue.test(raw)) {
      count.sensitiveHeaders++;
      continue;
    }
    if (rules.headerMode === 'drop') { count.headerValues++; continue; }
    let value = MASK;
    if (rules.headerMode === 'safe' && safeHeaderValues.has(name.toLowerCase())) {
      const clean = maskText(raw, rules, count);
      const lower = name.toLowerCase();
      if (clean !== MASK) {
        if (lower === 'content-type') value = cleanMime(clean, count);
        else if (lower === 'content-length' && /^\d{1,15}$/.test(clean)) value = clean;
        else if (/^(?:(?:gzip|deflate|br|zstd|identity|chunked|compress|trailers)(?:,\s*)?)+$/i.test(clean) && !clean.endsWith(',')) value = clean;
      }
    }
    if (value === MASK) count.headerValues++;
    count.metadata += Object.keys(h).filter(k => k !== 'name' && k !== 'value').length;
    output.push({ name, value });
  }
  return output;
}

function queryPair(name, value, rules, count) {
  if (rules.queryMode === 'drop') { count.queryValues++; return null; }
  const key = safeName(name, rules, count);
  let output = MASK;
  if (rules.queryMode === 'selective' && !riskyName(name, rules) && !riskyName(key, rules) && key !== 'redacted-field') {
    output = maskText(value, rules, count);
  }
  if (output === MASK) count.queryValues++;
  return [key, output];
}

function sanitizeUrl(input, rules, count, base) {
  if (!input) return { url: '', query: [] };
  try {
    if (typeof input !== 'string' || input.length > MAX_STRING || control.test(input)) throw new Error();
    const u = base ? new URL(input, base) : new URL(input);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) throw new Error();
    if (u.username || u.password) { count.userinfo++; u.username = ''; u.password = ''; }
    if (u.hash) { count.fragments++; u.hash = ''; }
    // Optional masking of all host and route information, not only likely identifiers.
    const hostname = maskText(u.hostname, rules, count);
    if (rules.maskHosts || hostname !== u.hostname) {
      count.urlMasks++;
      u.hostname = 'redacted.invalid';
      u.port = '';
    }
    if (rules.maskPaths && u.pathname !== '/') { count.urlMasks++; u.pathname = '/redacted'; }
    else {
      u.pathname = u.pathname.split('/').map(part => {
        if (!part) return '';
        let decoded;
        try { decoded = decodeURIComponent(part); } catch { count.urlMasks++; return 'redacted'; }
        const clean = maskText(decoded, rules, count);
        if (clean !== decoded || pathSecret.test(decoded) || control.test(decoded)) {
          count.urlMasks++;
          return 'redacted';
        }
        return part;
      }).join('/');
    }
    const output = [];
    let i = 0;
    for (const [name, value] of u.searchParams) {
      if (++i > MAX_LIST) { count.queryValues++; continue; }
      const pair = queryPair(name, value, rules, count);
      if (pair) output.push(pair);
    }
    u.search = '';
    for (const [name, value] of output) u.searchParams.append(name, value);
    return { url: u.href, query: output.map(([name, value]) => ({ name, value })) };
  } catch {
    count.urlMasks++;
    return { url: 'https://redacted.invalid/redacted', query: [] };
  }
}

function jsonShape(text, rules, count) {
  if (typeof text !== 'string' || text.length > MAX_BODY) return null;
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  let nodes = 0;
  const local = newCounts();
  const walk = (v, depth) => {
    if (++nodes > 5000 || depth > 14) throw new Error();
    if (Array.isArray(v)) return v.map(x => walk(x, depth + 1));
    if (object(v)) {
      const result = Object.create(null);
      let index = 0;
      for (const [rawKey, val] of Object.entries(v)) {
        let key = safeName(rawKey, rules, local);
        if (key === 'redacted-field' || Object.hasOwn(result, key)) {
          do { key = 'redacted-field-' + (++index); } while (Object.hasOwn(result, key) || Object.hasOwn(v, key));
        }
        if (riskyName(rawKey, rules)) { local.bodyValues++; result[key] = MASK; }
        else result[key] = walk(val, depth + 1);
      }
      return result;
    }
    local.bodyValues++;
    // Do not preserve numbers, booleans, strings or nulls.
    return MASK;
  };
  // Only count successful shapes in the export.
  try {
    const output = JSON.stringify(walk(data, 0));
    for (const key of Object.keys(local)) count[key] += local[key];
    return output;
  } catch { return null; }
}

function dropped(o, accepted, count) {
  if (object(o)) count.metadata += Object.keys(o).filter(k => !accepted.includes(k)).length;
}

function dateValue(input) {
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(input)) return NaN;
  return Date.parse(input);
}

export function sanitizeHAR(har, inputRules = {}, excluded = new Set()) {
  const rules = options(inputRules);
  const entries = [];
  const all = newCounts();
  const times = har.log.entries.map(e => dateValue(e.startedDateTime)).filter(Number.isFinite);
  const baseDate = times.length ? Math.min(...times) : RESET_DATE;
  // Original creators, browser, comments, page titles, IPs, custom metadata are never copied.
  dropped(har, ['log'], all);
  dropped(har.log, ['version','creator','entries'], all);
  if (har.log.creator) all.metadata++;
  if (har.log.version !== '1.2') all.metadata++;
  for (let index = 0; index < har.log.entries.length; index++) {
    if (excluded.has(index)) continue;
    const original = har.log.entries[index];
    const req = original.request;
    const res = original.response;
    const count = newCounts();
    const url = sanitizeUrl(req.url, rules, count);
    // The URL is authoritative; do not preserve inconsistent query data.
    // The separate HAR queryString values are never copied.
    count.queryValues += array(req.queryString).length;
    const request = {
      method: methods.has(string(req.method).toUpperCase()) ? string(req.method).toUpperCase() : 'OTHER',
      url: url.url || 'https://redacted.invalid/redacted',
      httpVersion: httpVersion(req.httpVersion, count),
      cookies: [],
      headers: sanitizeHeaders(req.headers, rules, count),
      queryString: url.query,
      headersSize: size(req.headersSize),
      bodySize: size(req.bodySize)
    };
    count.cookies += array(req.cookies).length + array(res.cookies).length;
    if (req.postData !== undefined) {
      count.bodies++;
      if (rules.bodyMode === 'shape' && object(req.postData) && /(?:\/json|\+json)(?:;|$)/i.test(string(req.postData.mimeType))) {
        const shape = jsonShape(req.postData.text, rules, count);
        if (shape !== null) request.postData = { mimeType: 'application/json', text: shape };
      }
    }
    const rawContent = object(res.content) ? res.content : {};
    const content = { size: Math.max(0, size(rawContent.size)), mimeType: cleanMime(rawContent.mimeType, count, rules) };
    if (validNum(rawContent.compression)) content.compression = rawContent.compression;
    if (Object.hasOwn(rawContent, 'text') || Object.hasOwn(rawContent, 'encoding')) {
      count.bodies++;
      if (rules.bodyMode === 'shape' && !rawContent.encoding && /(?:\/json|\+json)(?:;|$)/i.test(string(rawContent.mimeType))) {
        const shape = jsonShape(rawContent.text, rules, count);
        if (shape !== null) { content.text = shape; content.size = new TextEncoder().encode(shape).length; delete content.compression; }
      }
    }
    const response = {
      status: Number.isInteger(res.status) && res.status >= 100 && res.status <= 599 ? res.status : 0,
      statusText: '',
      httpVersion: httpVersion(res.httpVersion, count),
      cookies: [],
      headers: sanitizeHeaders(res.headers, rules, count),
      content,
      redirectURL: sanitizeUrl(res.redirectURL, rules, count, request.url).url,
      headersSize: size(res.headersSize),
      bodySize: size(res.bodySize)
    };
    if (res.statusText) count.metadata++;
    if (!methods.has(string(req.method).toUpperCase())) count.metadata++;
    const time = dateValue(original.startedDateTime);
    const stamp = Number.isFinite(time)
      ? rules.shiftTime ? RESET_DATE + Math.min(MAX_OFFSET, Math.max(0, time - baseDate)) : time
      : RESET_DATE;
    if (rules.shiftTime || !Number.isFinite(time)) count.metadata++;
    const sourceTimings = object(original.timings) ? original.timings : {};
    const timings = {
      blocked: timing(sourceTimings.blocked, -1), dns: timing(sourceTimings.dns, -1),
      connect: timing(sourceTimings.connect, -1), send: duration(sourceTimings.send),
      wait: duration(sourceTimings.wait), receive: duration(sourceTimings.receive),
      ssl: timing(sourceTimings.ssl, -1)
    };
    // HAR 1.2 total time excludes ssl (already contained in connect).
    const timeTotal = validNum(original.time) && original.time >= 0 ? original.time :
      Object.entries(timings).filter(([k, v]) => k !== 'ssl' && v > 0).reduce((a, [, v]) => a + v, 0);
    const entry = { startedDateTime: new Date(stamp).toISOString(), time: timeTotal, request, response, cache: {}, timings };
    dropped(original, ['startedDateTime','time','request','response','cache','timings'], count);
    if (object(original.cache) && Object.keys(original.cache).length) count.metadata++;
    dropped(req, ['method','url','httpVersion','cookies','headers','queryString','headersSize','bodySize','postData'], count);
    dropped(res, ['status','statusText','httpVersion','cookies','headers','content','redirectURL','headersSize','bodySize'], count);
    dropped(rawContent, ['size','mimeType','compression','text','encoding'], count);
    dropped(sourceTimings, Object.keys(timings), count);
    for (const key of Object.keys(count)) all[key] += count[key];
    entries.push({ index, entry, counts: count });
  }
  return { har: buildHAR(entries), entries, counts: all };
}

export function buildHAR(records) {
  return { log: {
    version: '1.2',
    creator: { name: 'har-scrub', version: '1.0.0' },
    entries: records.map(r => r.entry)
  } };
}

export function endpointLabel(entry) {
  try {
    const u = new URL(entry.request.url);
    return u.host + u.pathname;
  } catch { return 'redacted.invalid/redacted'; }
}

export function summary(records) {
  const durations = records.map(({entry}) => duration(entry.time)).sort((a,b) => a-b);
  const n = durations.length;
  const errored = records.filter(({entry}) => entry.response.status === 0 || entry.response.status >= 400);
  const known = records.map(({entry}) => entry.response.bodySize).filter(v => v >= 0);
  const median = n ? (durations[Math.floor((n-1)/2)] + durations[Math.floor(n/2)])/2 : 0;
  return {
    total: n, errors: errored.length, median, p95: n ? durations[Math.ceil(n*.95)-1] : 0,
    knownBytes: known.reduce((a,b) => a+b,0), knownSizes: known.length
  };
}

export function formatBytes(value) {
  if (value < 0) return '—';
  if (value < 1024) return value + ' B';
  if (value < 1048576) return (value / 1024).toFixed(1) + ' KiB';
  if (value < 1073741824) return (value / 1048576).toFixed(1) + ' MiB';
  return (value / 1073741824).toFixed(1) + ' GiB';
}

export function filterRecords(records, filters = {}) {
  const query = string(filters.search).trim().toLowerCase();
  let result = records.filter(({entry}) => {
    const status = entry.response.status;
    return (!query || (entry.request.method + ' ' + status + ' ' + endpointLabel(entry)).toLowerCase().includes(query))
      && (!filters.method || filters.method === entry.request.method)
      && (!filters.status || filters.status === 'errors' && (status === 0 || status >= 400) || filters.status === '0' && status === 0 || /^\dxx$/.test(filters.status) && Math.floor(status / 100) === Number(filters.status[0]))
      && entry.time >= (Number(filters.minDuration) || 0);
  });
  if (filters.sort === 'slowest') result.sort((a,b) => b.entry.time-a.entry.time || a.index-b.index);
  if (filters.sort === 'largest') result.sort((a,b) => b.entry.response.bodySize-a.entry.response.bodySize || a.index-b.index);
  return result;
}

export function bugSummary(records) {
  const m = summary(records);
  const slowest = [...records].sort((a,b) => b.entry.time-a.entry.time);
  const failures = slowest.filter(r => r.entry.response.status === 0 || r.entry.response.status >= 400);
  const rows = Array.from(new Set([...failures.slice(0,5), ...slowest.slice(0,5)])).slice(0,8);
  const lines = [
    'Network trace summary (sanitized — review before sharing)',
    'Requests: ' + m.total + ' | Errors/failed: ' + m.errors,
    'Median: ' + m.median.toFixed(1) + ' ms | p95: ' + m.p95.toFixed(1) + ' ms',
    'Known response body sizes: ' + formatBytes(m.knownBytes) + ' (' + m.knownSizes + '/' + m.total + ' measured)',
    '',
    'Error and slow requests (query values and headers omitted):'
  ];
  for (const {entry} of rows) lines.push(entry.request.method + ' ' + (entry.response.status || 'FAILED') + ' ' + entry.time.toFixed(1) + ' ms — ' + endpointLabel(entry));
  if (!rows.length) lines.push('(none)');
  lines.push('', 'Hostnames, paths and other retained fields may still be sensitive. Review this summary and the sanitized HAR before sharing.');
  return lines.join('\n');
}
