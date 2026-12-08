import {createServer} from 'node:http';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createEnginePlanner,engineNames,fetchWithEngines,loadImpersonator} from './merchant-engines.mjs';
import {loadBrowserEngine} from './browser-engine.mjs';

const requestHeaderNames=new Set([
  'accept','accept-language','anti-csrftoken-a2z','cache-control','content-type','cookie','origin','referer',
  'sec-ch-ua','sec-ch-ua-mobile','sec-ch-ua-platform','sec-fetch-dest','sec-fetch-mode','sec-fetch-site','user-agent','x-requested-with',
  'authorization','locale','x-graphql-client-name',
]);
// PUMA US draws sizes from its own GraphQL after a guest sign-in (lib/importer/puma.ts): these two operations, nothing else.
const pumaGraphql=(target)=>target.hostname==='us.puma.com'&&target.pathname==='/api/graphql'&&!target.search;
function pumaOperation(body){try{const value=JSON.parse(body);return ['GuestLogon','LazyPDP'].includes(value?.operationName)?value.operationName:undefined}catch{return undefined}}
// Amazon's anonymous session sets the delivery address (lib/importer/fetch.ts amazonLocations): the amazon.com ZIP and,
// since 8.12.2026, the amazon.de Berlin postcode through its glow endpoint. Cookies only for these storefronts, POST only to these two addresses.
const amazonSessionHosts=new Set(['www.amazon.com','amazon.com','www.amazon.de','amazon.de']);
const amazonAddressChange=target=>target.hostname==='www.amazon.com'&&target.pathname==='/gp/delivery/ajax/address-change.html'&&!target.search||
  target.hostname==='www.amazon.de'&&target.pathname==='/portal-migration/hz/glow/address-change'&&target.search==='?actionSource=glow';
const maxRequestBytes=32_768;
const maxConcurrent=16;
const maxPerMinute=240;

export function safeMerchantTarget(value,allowedHosts){
  let url;
  try{url=new URL(value)}catch{return undefined}
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!allowedHosts.has(url.hostname.toLowerCase()))return undefined;
  return url;
}

function readBody(stream,limit){
  return new Promise((resolve,reject)=>{
    const chunks=[];let size=0;
    stream.on('data',chunk=>{
      size+=chunk.length;
      if(size>limit){reject(Object.assign(new Error('body_limit'),{status:413}));stream.destroy();return}
      chunks.push(chunk);
    });
    stream.on('end',()=>resolve(Buffer.concat(chunks,size)));
    stream.on('error',error=>reject(error));
  });
}

function send(res,status,body){
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','connection':'close'});
  res.end(JSON.stringify(body));
}

function validateHeaders(raw,target,body,method,allowedHosts){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return undefined;
  const result={};let total=0;
  for(const [name,value] of Object.entries(raw)){
    const key=name.toLowerCase();
    if(!requestHeaderNames.has(key)||typeof value!=='string'||value.length>4096||/[\r\n\0]/.test(value))return undefined;
    if(['authorization','locale','x-graphql-client-name'].includes(key)&&!pumaGraphql(target))return undefined;
    total+=key.length+value.length;
    if(total>8192)return undefined;
    if(key==='cookie'&&!amazonSessionHosts.has(target.hostname))return undefined;
    if(key==='referer'||key==='origin'){
      let referenced;
      try{referenced=new URL(value)}catch{return undefined}
      const apiReferer=method==='GET'&&(
        target.hostname==='redsky.target.com'&&referenced.hostname==='www.target.com'||
        target.hostname==='api.victoriassecret.com'&&['www.victoriassecret.com','victoriassecret.com'].includes(referenced.hostname));
      if(referenced.protocol!=='https:'||referenced.username||referenced.password||referenced.port||
        !apiReferer&&referenced.hostname.toLowerCase()!==target.hostname.toLowerCase()||!allowedHosts.has(referenced.hostname.toLowerCase()))return undefined;
      if(key==='origin'&&referenced.origin!==value)return undefined;
    }
    result[key]=value;
  }
  if(method==='GET'&&body!==undefined)return undefined;
  if(method==='POST'){
    if(pumaGraphql(target)){
      if(typeof body!=='string'||body.length>4096||!String(result['content-type']??'').toLowerCase().startsWith('application/json'))return undefined;
      const operation=pumaOperation(body);
      if(!operation||operation==='LazyPDP'&&!/^Bearer [\w.-]{20,4000}$/.test(result.authorization??''))return undefined;
    }else if(!amazonAddressChange(target)||typeof body!=='string'||body.length>8192||
      !String(result['content-type']??'').toLowerCase().startsWith('application/x-www-form-urlencoded'))return undefined;
  }
  return result;
}

/**
 * `impersonator` is the optional Chrome-fingerprint engine, `browser` the
 * optional installed-Chrome engine (browser-engine.mjs, desktop gateway only); `log` receives one
 * line per merchant request with the host and engine attempts only — never the
 * URL, headers, cookies or bodies.
 */
export function createImporterProxyServer({secret,allowedHosts,fetcher=fetch,impersonator,browser,engineHints={},now=Date.now,log=()=>{}}){
  if(typeof secret!=='string'||!/^[a-f0-9]{64,}$/i.test(secret))throw new Error('ATLAS_IMPORT_PROXY_SECRET must be a random 32-byte hex value.');
  if(!(allowedHosts instanceof Set)||!allowedHosts.size)throw new Error('Importer proxy store-host allowlist is empty.');
  const nonces=new Map(),recent=[];let active=0,requests=0;
  const engines={fetch:fetcher,...(impersonator?{impersonate:impersonator}:{}),...(browser?{browser}:{})};
  const planner=createEnginePlanner(engineNames.filter(name=>engines[name]),now,engineHints);
  const handler=async(req,res)=>{
    if(req.method!=='POST'||req.url!=='/v1/fetch')return send(res,404,{error:'not_found'});
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))return send(res,415,{error:'unsupported_media_type'});
    const length=Number(req.headers['content-length']??0);
    if(!Number.isFinite(length)||length<0||length>maxRequestBytes)return send(res,413,{error:'request_too_large'});
    let raw;
    try{raw=(await readBody(req,maxRequestBytes)).toString('utf8')}catch(error){return send(res,error.status??400,{error:'invalid_request'})}
    const timestamp=req.headers['x-atlas-proxy-timestamp'],nonce=req.headers['x-atlas-proxy-nonce'],signature=req.headers['x-atlas-proxy-signature'];
    if(typeof timestamp!=='string'||!/^\d{13}$/.test(timestamp)||Math.abs(now()-Number(timestamp))>60_000||
       typeof nonce!=='string'||! /^[a-f0-9]{32}$/i.test(nonce)||typeof signature!=='string'||! /^[a-f0-9]{64}$/i.test(signature))return send(res,401,{error:'unauthorized'});
    const expected=createHmac('sha256',secret).update(`${timestamp}\n${nonce}\n${raw}`).digest();
    const supplied=Buffer.from(signature,'hex');
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return send(res,401,{error:'unauthorized'});
    if(nonces.has(nonce))return send(res,409,{error:'replayed_request'});
    nonces.set(nonce,now()+120_000);
    requests++;
    if(requests%100===0){for(const [key,until] of nonces)if(until<now())nonces.delete(key)}
    while(recent.length&&recent[0]<now()-60_000)recent.shift();
    recent.push(now());
    if(recent.length>maxPerMinute)return send(res,429,{error:'rate_limited'});
    if(active>=maxConcurrent)return send(res,503,{error:'busy'});
    let payload;
    try{payload=JSON.parse(raw)}catch{return send(res,400,{error:'invalid_request'})}
    const target=payload?.version===1?safeMerchantTarget(payload.url,allowedHosts):undefined;
    const method=payload?.method;
    const body=payload?.body;
    // Clients that predate engines send no `engine` and keep the plain Node request.
    const mode=payload?.engine??'fetch';
    const headers=target&&(method==='GET'||method==='POST')?validateHeaders(payload.headers,target,body,method,allowedHosts):undefined;
    if(!target||!headers||body!==undefined&&typeof body!=='string'||body!==undefined&&body.length>16_384)return send(res,400,{error:'invalid_target_or_headers'});
    if(mode!=='auto'&&!(engineNames.includes(mode)&&engines[mode]))return send(res,400,{error:'engine_unavailable'});
    // The Worker's limit for this attempt (signed with the rest); without it, or out of range, the default 13 s.
    const deadlineMs=Number.isInteger(payload?.deadlineMs)&&payload.deadlineMs>=1000&&payload.deadlineMs<=30_000?payload.deadlineMs:undefined;
    // The Worker stopped waiting (its attempt timed out, the customer left): stop the engines too.
    const gone=new AbortController();
    // Only a real client drop stops the work (its socket is gone): behind a tunnel (cloudflared) the response's 'close' came
    // while the connection was still open, so every attempt was cut within milliseconds as 'timeout' (29 October 2026).
    res.on('close',()=>{if(!res.writableFinished&&(res.socket?.destroyed??req.socket?.destroyed??true))gone.abort()});
    active++;
    const started=Date.now();
    try{
      const result=await fetchWithEngines({target,method,headers,body,mode,engines,planner,signal:gone.signal,...(deadlineMs?{deadlineMs}:{})});
      log({host:target.hostname,attempts:result.attempts,ms:Date.now()-started});
      const responseHeaders={
        ...(result.contentType?{contentType:result.contentType.slice(0,256)}:{}),
        ...(result.location?{location:result.location.slice(0,4096)}:{}),
        setCookie:result.setCookie.slice(0,20).map(value=>value.slice(0,4096)),
      };
      // A client that reads gzip (payload.bodyEncodings, signed with the rest) gets the page compressed: product pages are
      // 1-6 MB of HTML and travel over the gateway's home upload and the tunnel, gzip makes them 8-10 times smaller.
      const gzip=Array.isArray(payload?.bodyEncodings)&&payload.bodyEncodings.includes('gzip')&&result.bytes.length>2048;
      const bodyBytes=gzip?gzipSync(result.bytes,{level:5}):result.bytes;
      return send(res,200,{version:1,status:result.status,engine:result.engine,attempts:result.attempts,headers:responseHeaders,...(gzip?{bodyEncoding:'gzip'}:{}),body:bodyBytes.toString('base64')});
    }catch(error){
      const status=error?.name==='TimeoutError'||error?.name==='AbortError'?504:error.status??502;
      const attempts=Array.isArray(error?.attempts)?error.attempts:[`failed:${status}`];
      log({host:target.hostname,attempts,ms:Date.now()-started});
      return send(res,200,{version:1,status,attempts,headers:{contentType:'text/plain'},body:''});
    }finally{active--}
  };
  return createServer((req,res)=>{void handler(req,res).catch(()=>{if(!res.headersSent)send(res,500,{error:'internal_error'});else res.destroy()})});
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const secret=process.env.ATLAS_IMPORT_PROXY_SECRET??'';
  const hosts=JSON.parse(readFileSync(new URL('./supported-store-hosts.json',import.meta.url),'utf8'));
  const allowedHosts=new Set(hosts);
  // Optional: which engine to start known hard stores on (scripts/export-importer-hosts.mjs). Without the file every
  // host starts on fetch, as before.
  let engineHints={};
  try{engineHints=JSON.parse(readFileSync(new URL('./importer-engine-hints.json',import.meta.url),'utf8'))}catch{/* no hints */}
  const port=Number(process.env.ATLAS_IMPORT_PROXY_PORT??8787);
  const impersonator=await loadImpersonator();
  const log=entry=>process.stdout.write(JSON.stringify(entry)+'\n');
  // The installed-Chrome engine only where ATLAS_BROWSER_EXECUTABLE names one (the Tashkent desktop gateway).
  const browser=loadBrowserEngine({allowedHosts,log});
  const server=createImporterProxyServer({secret,allowedHosts,impersonator,browser,engineHints,log});
  // A port already taken (8 December 2026: an orphaned earlier gateway process held 8789 and every restart by the
  // supervisor died with a stack trace, 368 times): one line and exit code 98, which deploy/upcloud/gateway-autoupdate.mjs
  // resolves by stopping the orphan. Any other listen error: one line and exit code 1.
  server.on('error',error=>{
    const inUse=error?.code==='EADDRINUSE';
    process.stdout.write(inUse?`atlas importer proxy port ${port} in use\n`:`atlas importer proxy listen error ${error?.code??'unknown'}\n`,()=>process.exit(inUse?98:1));
  });
  server.listen(port,'127.0.0.1',()=>{
    process.stdout.write(`atlas importer proxy ready (engines: fetch${impersonator?', impersonate':''}${browser?', browser':''})\n`);
    browser?.warm().catch(()=>log({browser:'start-failed'}));
  });
}
