import {casioUkWatchModel} from './source-identity.ts';
import {env} from 'cloudflare:workers';
import {createMerchantProxyFetch} from './proxy-client.mjs';
import {locationIndependent, markDirectEgress, withDirectFallback} from './egress.ts';
import {amazonLocationFor,isAmazonUsUrl,type MerchantFetch} from './fetch.ts';
import type {EbayBrowseConfig} from './ebay.ts';
import {targetApiHost} from './target.ts';
import {hmApiHost} from './hm.ts';
import {createEbayAwareMerchantFetch} from './ebay-transport.ts';
import {createRouteMemory, withMerchantRoutes, type MerchantRoute} from './route-ladder.ts';
import {isBrowserStoreHost, isSupportedStoreHost, needsLongGatewayTurn} from './stores.ts';
import {macysProductId} from './source-identity.ts';
import type {BrightDataPurpose, BrightDataRuntime} from './brightdata.ts';
import {d1BrightDataJobs, readBrightDataSettings, type D1Like} from './brightdata-d1.ts';

// Routes that just refused a store are skipped for a few minutes (the next product of that store answers sooner).
const routeMemory=createRouteMemory();
// Keep failures of the legacy proxy and cookie-bearing sessions out of the public VPS route, and vice versa.
const publicRouteMemory=createRouteMemory({ttlMs:30_000});
let cached:{endpoint:string;secret:string;fetcher:(input:string|URL,init?:RequestInit)=>Promise<Response>}|undefined;

function prefersTashkentGateway(target: URL) {
  const host = target.hostname.replace(/^www2?\./, '');
  if (host === 'hm.com') return true;
  if (host === 'farfetch.com') return /^\/(?:us\/)?shopping\/[^/]+\/[^/]+-item-\d+\.aspx$/i.test(target.pathname);
  if (host === 'macys.com') return macysProductId(target) !== undefined;
  // The other stores only the gateway's own Chrome reads (browserStoreRoots: Sephora US, Nordstrom, Levi's…; 30.11.2026).
  // Akamai and the like answer 403 to every server address, so the old US proxy and a direct request from the VPS could
  // only return that wall: a gateway hiccup fell through to a direct VPS fetch, the customer got the manual form with
  // "HTTP 403", and route memory then skipped the gateway for five minutes (Sephora: "2 неудачи подряд").
  return isBrowserStoreHost(target.hostname);
}

/** Use NYC egress only when the complete proxy configuration is present. */
const pageRequest:MerchantFetch=createEbayAwareMerchantFetch(
async function merchantRequest(input:string|URL,init?:RequestInit):Promise<Response>{
  const endpoint=env.ATLAS_IMPORT_PROXY_URL?.trim()??'';
  const secret=env.ATLAS_IMPORT_PROXY_SECRET??'';
  const routing=env as unknown as {ATLAS_TASHKENT_PROXY_URL?:string;ATLAS_TASHKENT_PROXY_SECRET?:string;ATLAS_RESIDENTIAL_PROXY_URL?:string;ATLAS_RESIDENTIAL_PROXY_SECRET?:string;ATLAS_AMAZON_US_VPS_DIRECT?:string;ATLAS_OH_POLLY_US_VPS_DIRECT?:string;ATLAS_TARGET_US_VPS_DIRECT?:string;ATLAS_US_VPS_FALLBACK?:string};
  const tashkent=routing.ATLAS_TASHKENT_PROXY_URL?.trim()??'';
  const tashkentSecret=routing.ATLAS_TASHKENT_PROXY_SECRET??'';
  const residential=routing.ATLAS_RESIDENTIAL_PROXY_URL?.trim()??'';
  const residentialSecret=routing.ATLAS_RESIDENTIAL_PROXY_SECRET??'';
  // The Contabo host has US egress. Amazon still confirms the warehouse ZIP before trusting the quote.
  const target=new URL(input);
  const localAmazon=routing.ATLAS_AMAZON_US_VPS_DIRECT==='1'&&Boolean(amazonLocationFor(target));
  // amazon.de (8.12.2026): the VPS first, the gateway second. Its price comes from the Berlin postcode and the EUR cookie
  // (fetch.ts amazonLocations), not from the egress address; Amazon's EU storefronts answered the gateway's Tashkent
  // address with the "continue shopping" page on most requests, the VPS read the page. The page, the address change and
  // the priced page must come from one route: route memory keeps a route that refused the page out of the next two.
  const amazonVpsFirst=localAmazon&&!isAmazonUsUrl(target);
  // Oh Polly US exposes both the product and its USD currency over the public Shopify API.
  const localOhPolly=routing.ATLAS_OH_POLLY_US_VPS_DIRECT==='1'&&target.hostname==='us.ohpolly.com';
  // Target's page and public product endpoint answer from the US VPS.
  const localTarget=routing.ATLAS_TARGET_US_VPS_DIRECT==='1'&&['target.com','www.target.com',targetApiHost].includes(target.hostname);
  // H&M's search service (lib/importer/hm.ts) prices by the locale in its path, not by the caller's address, and has
  // no Akamai wall: the server asks it itself first, so H&M imports without the gateway computer; the gateway is second.
  const hmApi=target.hostname===hmApiHost;
  // Chanel US product pages deny server HTTP requests and answer the configured browser gateway.
  const chanelUsProduct=['chanel.com','www.chanel.com'].includes(target.hostname)
    && /^\/us\/(?:makeup|fragrance|skincare)\/p\/\d{6}(?:\/|$)/i.test(target.pathname);
  // These product pages answer the desktop gateway. A brief outage must not skip it for five minutes
  // or leave the request waiting for the older US proxy, which did not return the requested product pages.
  const casioUkProduct=Boolean(casioUkWatchModel(target));
  const preferTashkent=Boolean(tashkent)&&(prefersTashkentGateway(target)||casioUkProduct);
  if(tashkent||tashkentSecret||residential||residentialSecret||localAmazon||localOhPolly||localTarget||hmApi){
    if(Boolean(tashkent)!==Boolean(tashkentSecret)||Boolean(residential)!==Boolean(residentialSecret)||Boolean(endpoint)!==Boolean(secret))throw new Error('Importer route is not fully configured.');
    // On Contabo the retired US proxy can consume the entire remaining deadline after a PC timeout.
    // Replace only its public GET leg. Keep the gateway for browser-only pages and the existing
    // session routes for location-specific prices, cookies, API tokens and POSTs.
    const headers=new Headers(init?.headers);
    const publicFallback=routing.ATLAS_US_VPS_FALLBACK==='1' && Boolean(tashkent && endpoint)
      && !localAmazon && !localOhPolly && !localTarget && !hmApi && !preferTashkent && !chanelUsProduct
      && locationIndependent(target.hostname) && isSupportedStoreHost(target.hostname)
      && target.protocol==='https:' && !target.username && !target.password && !target.port && !target.hash
      && (init?.method??'GET').toUpperCase()==='GET' && !init?.body && !headers.has('cookie') && !headers.has('authorization');
    const routes:MerchantRoute[]=[];
    if(localOhPolly||localTarget||hmApi)routes.push({name:'us-vps',fetch});
    // A 1 MB Amazon page from the VPS takes 1-3 s: its turn is long enough for it before the gateway is asked.
    if(amazonVpsFirst)routes.push({name:'us-vps',fetch,attemptMs:()=>6_000});
    // Stores only the gateway's own Chrome reads, and slow pages like Amazon, get time for it (1-10 s); the rest keep 3 s.
    if(tashkent)routes.push({
      name:'tashkent',
      fetch:createMerchantProxyFetch({endpoint:tashkent,secret:tashkentSecret,engine:chanelUsProduct||casioUkProduct?'browser':'auto'}),
      attemptMs:target=>chanelUsProduct||casioUkProduct||needsLongGatewayTurn(target.hostname)?9_000:undefined,
    });
    if(localAmazon&&!amazonVpsFirst)routes.push({name:'us-vps',fetch});
    else if(publicFallback)routes.push({name:'us-vps',fetch:async (url,options)=>
      markDirectEgress(await fetch(url,{...options,redirect:'manual',credentials:'omit'}))});
    else if(endpoint&&!localAmazon&&!localOhPolly&&!localTarget&&!hmApi&&!preferTashkent)routes.push({name:'us-vps',fetch:createMerchantProxyFetch({endpoint,secret})});
    if(residential)routes.push({name:'residential',fetch:createMerchantProxyFetch({endpoint:residential,secret:residentialSecret})});
    const memory=publicFallback?publicRouteMemory:preferTashkent||chanelUsProduct?undefined:routeMemory;
    const routed=withMerchantRoutes(routes,undefined,memory);
    // amazon.de already has the VPS's own request in its ladder; another one outside it would split the session.
    return (preferTashkent||amazonVpsFirst||publicFallback?routed:withDirectFallback(routed,(target,options)=>fetch(target,options)))(input,init);
  }
  if(!endpoint&&!secret)return fetch(input,init);
  if(!endpoint||!secret)throw new Error('Importer egress proxy is not fully configured.');
  if(!cached||cached.endpoint!==endpoint||cached.secret!==secret){
    cached={endpoint,secret,fetcher:withDirectFallback(createMerchantProxyFetch({endpoint,secret}),(target,options)=>fetch(target,options))};
  }
  return cached.fetcher(input,init);
},
():EbayBrowseConfig=>{
  const bindings=env as unknown as {EBAY_CLIENT_ID?:string;EBAY_CLIENT_SECRET?:string;EBAY_ENV?:string;EBAY_SHIP_TO_COUNTRY?:string;EBAY_SHIP_TO_POSTAL_CODE?:string};
  const environment=bindings.EBAY_ENV?.trim().toLowerCase();
  return {
    clientId:bindings.EBAY_CLIENT_ID?.trim(),
    clientSecret:bindings.EBAY_CLIENT_SECRET,
    environment:environment==='sandbox'||environment==='production'?environment:undefined,
    // Atlas warehouse address: eBay prices seller shipping for it (defaults to the US without a postal code).
    shipToCountry:bindings.EBAY_SHIP_TO_COUNTRY?.trim(),
    shipToPostalCode:bindings.EBAY_SHIP_TO_POSTAL_CODE?.trim(),
  };
},
);

/** Bright Data for Walmart: only with the BRIGHTDATA_API_KEY secret and D1; settings live in market_settings. */
function brightDataRuntime(purpose:BrightDataPurpose){
  return async():Promise<BrightDataRuntime|undefined>=>{
    const apiKey=(env as unknown as {BRIGHTDATA_API_KEY?:string}).BRIGHTDATA_API_KEY?.trim()??'';
    if(!apiKey||!env.DB)return;
    const db=env.DB as unknown as D1Like;
    return {apiKey,settings:await readBrightDataSettings(db),jobs:d1BrightDataJobs(db),purpose};
  };
}
/** Customer links, the cart and checkout checks. */
export const merchantRequest:MerchantFetch=Object.assign((input:string|URL,init?:RequestInit)=>pageRequest(input,init),{ebayBrowseConfig:pageRequest.ebayBrowseConfig,brightData:brightDataRuntime('customer')});
/** The catalog editor and the hourly catalog refresh: Bright Data only when the "catalog" setting is on. */
export const catalogMerchantRequest:MerchantFetch=Object.assign((input:string|URL,init?:RequestInit)=>pageRequest(input,init),{ebayBrowseConfig:pageRequest.ebayBrowseConfig,brightData:brightDataRuntime('catalog')});
