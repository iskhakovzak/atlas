import {readFileSync} from 'node:fs';
import {createServer} from 'node:https';
import {createImporterProxyServer} from './importer-proxy-server.mjs';
import {loadBrowserEngine} from './browser-engine.mjs';
import {loadImpersonator} from './merchant-engines.mjs';
const file = path => readFileSync(path,'utf8').trim();
const allowedHosts=new Set(JSON.parse(file('supported-store-hosts.json')));
const engineHints=JSON.parse(file('importer-engine-hints.json'));
const log=entry=>console.log(JSON.stringify(entry));
const browser=loadBrowserEngine({executable:'/usr/bin/chromium',profileDir:'/tmp/profile',allowedHosts,maxTabs:2,log});
const server=createImporterProxyServer({allowedHosts,engineHints,log,secret:file('/keys/sign'),browser,impersonator:await loadImpersonator()});
const tls=createServer({cert:file('/keys/tls.crt'),key:file('/keys/tls.key')},server.listeners('request')[0]);
await browser.warm();
tls.listen(443,'0.0.0.0',()=>console.log('gateway ready'));
let failures=0;
setInterval(async()=>{
  try {
    const res=await fetch('http://127.0.0.1:9339/json/version',{signal:AbortSignal.timeout(2000)});
    if(!(await res.json()).Browser)throw Error();
    failures=0;
  } catch { if(++failures>=3)process.exit(1); }
},20000);
