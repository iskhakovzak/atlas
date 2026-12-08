import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {spawn} from 'node:child_process';
import {copyFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createImporterProxyServer} from '../deploy/upcloud/importer-proxy-server.mjs';

const secret='b'.repeat(64);
const nonce='c'.repeat(32);
const now=1_797_000_000_000;

function signedHeaders(payload,requestNonce=nonce){
  const body=JSON.stringify(payload);
  const timestamp=String(now);
  const signature=createHmac('sha256',secret).update(`${timestamp}\n${requestNonce}\n${body}`).digest('hex');
  return {
    body,
    headers:{
      'content-type':'application/json',
      'x-atlas-proxy-timestamp':timestamp,
      'x-atlas-proxy-nonce':requestNonce,
      'x-atlas-proxy-signature':signature,
    },
  };
}

async function withProxy(t,fetcher){
  const server=createImporterProxyServer({secret,allowedHosts:new Set(['www.nike.com']),fetcher,now:()=>now});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  });
  const address=server.address();
  return `http://127.0.0.1:${address.port}/v1/fetch`;
}

test('importer proxy accepts a fresh signed allowlisted fetch and rejects a replay',async t=>{
  let received;
  const endpoint=await withProxy(t,async(url,init)=>{
    received={url:String(url),init};
    return new Response('<title>Product</title>',{status:200,headers:{'content-type':'text/html'}});
  });
  const payload={version:1,url:'https://www.nike.com/t/example',method:'GET',headers:{accept:'text/html'}};
  const request=signedHeaders(payload);
  const first=await fetch(endpoint,{method:'POST',headers:request.headers,body:request.body});
  assert.equal(first.status,200);
  assert.equal((await first.json()).status,200);
  assert.equal(received.url,payload.url);
  assert.equal(received.init.redirect,'manual');

  const replay=await fetch(endpoint,{method:'POST',headers:request.headers,body:request.body});
  assert.equal(replay.status,409);
});

test('importer proxy requires exact versioned payload and same allowed-origin headers',async t=>{
  const endpoint=await withProxy(t,async()=>new Response('unexpected'));
  const cases=[
    {version:2,url:'https://www.nike.com/t/example',method:'GET',headers:{}},
    {version:1,url:'https://127.0.0.1/latest',method:'GET',headers:{}},
    {version:1,url:'https://www.nike.com/t/example',method:'GET',headers:{referer:'https://www.amazon.com/' }},
  ];
  for(let index=0;index<cases.length;index++){
    const request=signedHeaders(cases[index],String(index+1).padStart(32,'d'));
    const response=await fetch(endpoint,{method:'POST',headers:request.headers,body:request.body});
    assert.equal(response.status,400);
  }
});

test('signed native API referers accept exact merchant pairs only',async t=>{
 const hosts=['redsky.target.com','www.target.com','api.victoriassecret.com','www.victoriassecret.com','www.nike.com'];
 const server=createImporterProxyServer({secret,allowedHosts:new Set(hosts),fetcher:async()=>new Response('{}',{headers:{'content-type':'application/json'}}),now:()=>now});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const endpoint='http://127.0.0.1:'+server.address().port+'/v1/fetch';
 const cases=[['redsky.target.com','referer','https://www.target.com/p/-/A-12345678',200],['api.victoriassecret.com','referer','https://www.victoriassecret.com/us/',200],['redsky.target.com','referer','https://www.nike.com/',400],['redsky.target.com','origin','https://www.target.com',200],['redsky.target.com','origin','https://www.nike.com',400],['redsky.target.com','referer','http://www.target.com/',400],['redsky.target.com','referer','https://user@www.target.com/',400]];
 for(const [i,[host,key,value,status]] of cases.entries()){const req=signedHeaders({version:1,url:'https://'+host+'/product',method:'GET',headers:{[key]:value}},String(i+10).padStart(32,'e'));assert.equal((await fetch(endpoint,{method:'POST',...req})).status,status);}
});

test('a page goes back gzip-compressed only to a client that asked for it',async t=>{
  const {gunzipSync}=await import('node:zlib');
  const html='<html>'+'<p>Atlas product</p>'.repeat(500)+'</html>';
  const endpoint=await withProxy(t,async()=>new Response(html,{status:200,headers:{'content-type':'text/html'}}));
  const ask=async(extra,requestNonce)=>{
    const request=signedHeaders({version:1,url:'https://www.nike.com/t/example',method:'GET',headers:{accept:'text/html'},...extra},requestNonce);
    return (await fetch(endpoint,{method:'POST',headers:request.headers,body:request.body})).json();
  };
  const packed=await ask({bodyEncodings:['gzip']},'d'.repeat(32));
  assert.equal(packed.bodyEncoding,'gzip');
  assert.equal(gunzipSync(Buffer.from(packed.body,'base64')).toString(),html);
  assert.ok(packed.body.length<html.length/4);
  const plain=await ask({},'e'.repeat(32));
  assert.equal(plain.bodyEncoding,undefined);
  assert.equal(Buffer.from(plain.body,'base64').toString(),html);
});

test('PUMA GraphQL: only the guest sign-in and the sizes query pass, the sizes only with a token',async t=>{
 const server=createImporterProxyServer({secret,allowedHosts:new Set(['us.puma.com','www.nike.com']),fetcher:async()=>new Response('{}',{headers:{'content-type':'application/json'}}),now:()=>now});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const endpoint='http://127.0.0.1:'+server.address().port+'/v1/fetch';
 const json={'content-type':'application/json',locale:'en-US','x-graphql-client-name':'nitro-fe',origin:'https://us.puma.com'};
 const token='Bearer '+'a'.repeat(40);
 const cases=[
  ['https://us.puma.com/api/graphql',json,{operationName:'GuestLogon'},200],
  ['https://us.puma.com/api/graphql',{...json,authorization:token},{operationName:'LazyPDP'},200],
  ['https://us.puma.com/api/graphql',json,{operationName:'LazyPDP'},400],
  ['https://us.puma.com/api/graphql',{...json,authorization:token},{operationName:'AddToCart'},400],
  ['https://us.puma.com/api/graphql?x=1',json,{operationName:'GuestLogon'},400],
  ['https://www.nike.com/api/graphql',{'content-type':'application/json',authorization:token},{operationName:'LazyPDP'},400],
 ];
 for(const [i,[url,headers,body,status]] of cases.entries()){
  const req=signedHeaders({version:1,url,method:'POST',headers,body:JSON.stringify(body)},String(i+40).padStart(32,'f'));
  assert.equal((await fetch(endpoint,{method:'POST',...req})).status,status,`${url} ${body.operationName}`);
 }
});

test('a taken port ends the gateway process with one line and exit code 98 (8 December 2026: orphan on 8789)',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'atlas-proxy-port-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const name of ['importer-proxy-server.mjs','merchant-engines.mjs','browser-engine.mjs'])copyFileSync(new URL('../deploy/upcloud/'+name,import.meta.url),path.join(dir,name));
 writeFileSync(path.join(dir,'supported-store-hosts.json'),'["www.amazon.com"]');
 const holder=createServer();
 await new Promise(resolve=>holder.listen(0,'127.0.0.1',resolve));
 t.after(()=>holder.close());
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('ATLAS_')));
 const child=spawn(process.execPath,['importer-proxy-server.mjs'],{cwd:dir,env:{...env,ATLAS_IMPORT_PROXY_SECRET:secret,ATLAS_IMPORT_PROXY_PORT:String(holder.address().port)},stdio:['ignore','pipe','pipe']});
 let out='';child.stdout.on('data',chunk=>{out+=chunk});child.stderr.on('data',chunk=>{out+=chunk});
 const code=await new Promise(resolve=>child.on('close',resolve));
 assert.equal(code,98);
 assert.equal(out.trim(),`atlas importer proxy port ${holder.address().port} in use`);
});

// 8.12.2026: amazon.de's Berlin address (lib/importer/fetch.ts amazonLocations) is set through the gateway as amazon.com's
// ZIP is: the anonymous session's cookies and one form POST to its glow address change. Nothing broader.
test('Amazon session: cookies only for amazon.com/.de, POST only to their two address-change endpoints',async t=>{
 const upstream=[];
 const hosts=['www.amazon.com','www.amazon.de','www.amazon.co.uk','www.nike.com'];
 const server=createImporterProxyServer({secret,allowedHosts:new Set(hosts),now:()=>now,fetcher:async(target,init)=>{
  upstream.push({url:String(target),method:init.method,cookie:init.headers.cookie,body:init.body});
  return Response.json({isValidAddress:1});
 }});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const endpoint='http://127.0.0.1:'+server.address().port+'/v1/fetch';
 const form={'content-type':'application/x-www-form-urlencoded; charset=UTF-8',cookie:'session-id=1; i18n-prefs=EUR',origin:'https://www.amazon.de'};
 const glow='https://www.amazon.de/portal-migration/hz/glow/address-change?actionSource=glow';
 const body='locationType=LOCATION_INPUT&zipCode=10115';
 const cases=[
  ['GET','https://www.amazon.de/dp/B0DPB7RN2L',{cookie:'i18n-prefs=EUR'},undefined,200],
  ['GET','https://www.amazon.com/dp/B0DPB7RN2L',{cookie:'i18n-prefs=USD'},undefined,200],
  ['GET','https://www.amazon.co.uk/dp/B0DPB7RN2L',{cookie:'i18n-prefs=GBP'},undefined,400],
  ['GET','https://www.nike.com/t/example',{cookie:'a=1'},undefined,400],
  ['POST',glow,form,body,200],
  ['POST','https://www.amazon.com/gp/delivery/ajax/address-change.html',{...form,origin:'https://www.amazon.com'},body,200],
  ['POST','https://www.amazon.de/portal-migration/hz/glow/address-change',form,body,400],
  ['POST','https://www.amazon.de/portal-migration/hz/glow/address-change?actionSource=glow&x=1',form,body,400],
  ['POST','https://www.amazon.de/gp/delivery/ajax/address-change.html',form,body,400],
  ['POST','https://www.amazon.de/gp/cart/view.html',form,body,400],
  ['POST','https://www.amazon.co.uk/portal-migration/hz/glow/address-change?actionSource=glow',{...form,origin:'https://www.amazon.co.uk'},body,400],
  ['POST',glow,{...form,'content-type':'application/json'},'{}',400],
  ['POST',glow,form,'x'.repeat(9000),400],
 ];
 for(const [i,[method,url,headers,payloadBody,status]] of cases.entries()){
  const req=signedHeaders({version:1,url,method,headers,...(payloadBody!==undefined?{body:payloadBody}:{})},String(i+60).padStart(32,'a'));
  assert.equal((await fetch(endpoint,{method:'POST',...req})).status,status,`${method} ${url}`);
 }
 const sent=upstream.find(entry=>entry.method==='POST'&&entry.url===glow);
 assert.deepEqual(sent,{url:glow,method:'POST',cookie:'session-id=1; i18n-prefs=EUR',body});
 assert.equal(upstream.length,4);
});
