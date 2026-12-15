import {readFileSync} from 'node:fs';
import {routeHarness} from './tests/support/route-harness.mjs';
const urls=JSON.parse(readFileSync('/cases.json','utf8'));
const h=routeHarness({ATLAS_TASHKENT_PROXY_URL:'https://atlas-browser/v1/fetch',ATLAS_TASHKENT_PROXY_SECRET:readFileSync('/sign','utf8').trim(),ATLAS_TARGET_US_VPS_DIRECT:'1',ATLAS_AMAZON_US_VPS_DIRECT:'1',ATLAS_OH_POLLY_US_VPS_DIRECT:'1'});
const {merchantRequest}=await h.route('lib/importer/worker-fetch.ts');
const {fetchProduct}=await h.route('lib/importer/fetch.ts');
const {browserStoreRoots}=await h.route('lib/importer/stores.ts');
const probe=await fetch('https://atlas-browser/v1/fetch',{method:'POST'});
if(probe.status!==415)throw Error('unavailable');
async function run(i) {
 const url=urls[i],host=browserStoreRoots.find(x=>new URL(url).hostname.endsWith(x));
 const start=Date.now();let row={host,url};
 try{
 const p=await fetchProduct(url,merchantRequest);
 Object.assign(row,{ok:!!(p.title&&p.price&&p.currency&&(p.images?.length||p.image)),title:p.title?.slice(0,85),price:p.price,currency:p.currency,photos:p.images?.length??Number(!!p.image)});
 }catch(e){Object.assign(row,{ok:false,reason:e.reason??e.name,detail:e.diagnostic?.status??e.message?.slice(0,70)})}
 console.log(JSON.stringify({...row,ms:Date.now()-start}));
}
for(let i=0;i<urls.length;i+=2)await Promise.all(urls.slice(i,i+2).map((_,j)=>run(i+j)));
