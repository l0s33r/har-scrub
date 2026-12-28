/** Synthetic examples only. No live endpoints, sessions or credentials. */
export function makeSample() {
  const requests = [
    ['GET','/api/products?limit=20&session=DEMO_SESSION',200,147,1820],
    ['GET','/assets/catalog.css',200,55,4280],
    ['POST','/api/cart?token=DEMO_TOKEN',201,320,515],
    ['GET','/api/stock/120?warehouse=DEMO_REGION',404,810,240],
    ['POST','/api/checkout?customer=DEMO_CUSTOMER',500,1930,780],
    ['GET','/api/shipping?address=DEMO_ADDRESS',0,2200,0],
    ['GET','/assets/logo.svg',304,42,0],
    ['GET','/api/profile?email=demo%40example.test',200,670,960],
    ['GET','/api/orders/123456789',403,600,320],
    ['GET','/api/recommendations',200,1250,6702]
  ];
  return {log:{version:'1.2',creator:{name:'Synthetic browser',version:'0'},
    pages:[{id:'example-page', title:'DEMO_PAGE_TITLE'}], entries:requests.map(([method,path,status,time,bodySize],i)=>({
      startedDateTime:new Date(Date.UTC(2026,0,1,10,0,0)+i*150).toISOString(),time,
      request:{method,url:'https://shop.example.test'+path+'#DEMO_FRAGMENT',httpVersion:'HTTP/2',
        cookies:[{name:'session',value:'DEMO_COOKIE'}],
        headers:[{name:'Authorization',value:'Bearer DEMO_TOKEN_NOT_REAL'},
          {name:'X-API-Key',value:'DEMO_API_KEY'},{name:'Accept',value:'application/json'},
          {name:'X-Test-Request',value:'DEMO_REQUEST_ID'},{name:'Content-Type',value:'application/json; charset=utf-8'}],
        queryString:[],headersSize:150,bodySize:method==='POST'?120:0,
        ...(method==='POST'?{postData:{mimeType:'application/json',text:JSON.stringify({customer:'DEMO_CUSTOMER',amount:42,token:'DEMO_TOKEN',items:[{sku:'DEMO_SKU'}]})}}:{})},
      response:{status,statusText:status===500?'DEMO_ERROR_TEXT':'OK',httpVersion:'HTTP/2',
        cookies:[{name:'session',value:'DEMO_SERVER_COOKIE'}],
        headers:[{name:'Set-Cookie',value:'session=DEMO_COOKIE'},{name:'Content-Type',value:'application/json'},{name:'X-Trace-Id',value:'DEMO_TRACE_ID'}],
        content:{size:bodySize,mimeType:'application/json',text:JSON.stringify({message:'DEMO_RESPONSE_BODY',email:'demo@example.test',status})},redirectURL:'',headersSize:80,bodySize},
      cache:{},timings:{blocked:5,dns:5,connect:15,send:5,wait:Math.max(0,time-40),receive:10,ssl:10},
      serverIPAddress:'192.0.2.5',_initiator:{url:'https://shop.example.test/DEMO_INTERNAL'}
    }))}};
}
