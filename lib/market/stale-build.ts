// A deploy replaces the hashed files under /_next/static and the old ones answer 404. A tab opened before the deploy
// still runs the old code, so the first part it loads lazily (the product sheet, the notifications, the home teaser)
// fails to arrive. One reload brings the page and its parts from the new build; the guard keeps a server that is
// really down from reloading the page in a loop.

/** Browser messages for a script part that failed to arrive: Chrome, Firefox, Safari, then Vite's own preload. */
const staleChunkPatterns=[/failed to fetch dynamically imported module/i,/error loading dynamically imported module/i,/importing a module script failed/i,/unable to preload css/i];
export const staleBuildStorageKey='atlas.staleBuildReloadAt';
/** A second failure within this time after a reload is a real outage, not an old tab: the error stays visible. */
export const staleBuildReloadPauseMs=60_000;
const navigationIntentMs=15_000;
type PendingImportNavigation = {from:string;to:string;expiresAt:number};
declare global {
  interface Window {
    __atlasImportNavigation?: PendingImportNavigation;
    __atlasCatalogNavigation?: { click: MouseEvent; expiresAt: number };
  }
}

// The browser can submit the server-rendered form before its client listeners exist.
export const earlyImportNavigationScript = `window.addEventListener('submit',function(event){
  var form=event.target;
  if(!(form instanceof HTMLFormElement)||form.method!=='get'||form.getAttribute('action')!=='/order-by-link')return;
  var data=new FormData(form),link=data.get('url');
  if(typeof link!=='string'||!link.trim())return;
  var destination=new URL('/order-by-link',location.origin);
  destination.searchParams.set('url',link);
  var lang=data.get('lang');
  if(typeof lang==='string'&&lang)destination.searchParams.set('lang',lang);
  window.__atlasImportNavigation={from:location.href,to:destination.href,expiresAt:Date.now()+${navigationIntentMs}};
},true);`;

// Listen before React: a still-hydrating boundary can stop propagation without cancelling the link's default.
// A hydrated card prevents the default to open its sheet. Recovery reads that flag when the error arrives.
export const earlyCatalogNavigationScript = `window.addEventListener('click',function(event){
  if(!event.isTrusted||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  var link=event.target instanceof Element&&event.target.closest('.pcard a[href]');
  if(!link||(link.target&&link.target!=='_self')||link.hasAttribute('download'))return;
  var destination=new URL(link.href);
  if(destination.origin===location.origin&&/^\\/catalog\\/p\\/[^/]+$/.test(destination.pathname)){
    window.__atlasCatalogNavigation={click:event,expiresAt:Date.now()+${navigationIntentMs}};
  }
},true);
window.addEventListener('pageshow',function(event){if(event.persisted)delete window.__atlasCatalogNavigation;});`;

// Cross-document view transitions (app/motion.css, @view-transition): the browser aborts one when the new page was
// revealed before it could run (a redirect right after sign-in, a quick back/forward, a hidden tab) and rejects its
// promises with "InvalidStateError: … Page already revealed" or "AbortError: Transition was skipped". Nothing awaits
// them, so each abort became an uncaught error in the console. The page itself is fine: the rejection is expected.
export const pageTransitionGuardScript = `(function(){function quiet(event){var t=event.viewTransition;if(!t)return;
  var none=function(){};[t.ready,t.finished,t.updateCallbackDone].forEach(function(p){if(p&&p.catch)p.catch(none);});}
window.addEventListener('pagereveal',quiet);window.addEventListener('pageswap',quiet);})();`;

/** Keep an explicitly submitted import if WebKit cancels a lazy chunk while leaving the page. */
export function rememberImportNavigation(href:URL):void{
  if(typeof window==='undefined'||href.origin!==window.location.origin||href.pathname!=='/order-by-link'||!href.searchParams.get('url'))return;
  window.__atlasImportNavigation={from:window.location.href,to:href.href,expiresAt:Date.now()+navigationIntentMs};
}

export function isStaleChunkError(reason:unknown):boolean{
  const message=reason instanceof Error?reason.message:typeof reason==='string'?reason:'';
  return staleChunkPatterns.some(pattern=>pattern.test(message));
}

export function staleBuildReloadAllowed(lastReloadAt:string|null,now:number):boolean{
  const last=Number(lastReloadAt);
  return !lastReloadAt||!Number.isFinite(last)||now-last>=staleBuildReloadPauseMs||now<last;
}

/** Reloads the page once when a script part of an older build is missing. True when the reload has started. */
export function reloadForStaleBuild(reason:unknown):boolean{
  if(typeof window==='undefined'||!isStaleChunkError(reason))return false;
  const now=Date.now();
  const catalogNavigation=window.__atlasCatalogNavigation;
  if(catalogNavigation&&now<catalogNavigation.expiresAt&&!catalogNavigation.click.defaultPrevented)return false;
  try{
    if(!staleBuildReloadAllowed(window.sessionStorage.getItem(staleBuildStorageKey),now))return false;
    window.sessionStorage.setItem(staleBuildStorageKey,String(now));
  }catch{return false;/* Without storage the loop guard cannot hold, so the error stays visible instead. */}
  const navigation=window.__atlasImportNavigation;
  delete window.__atlasImportNavigation;
  if(navigation&&now<navigation.expiresAt&&navigation.from===window.location.href&&navigation.to!==navigation.from&&
     typeof navigation.to==='string'&&navigation.to.startsWith(window.location.origin+'/order-by-link?')){
    window.location.assign(navigation.to);
  }else{
    window.location.reload();
  }
  return true;
}

/** For lazy parts: a missing part of an older build reloads the page and keeps the Suspense fallback meanwhile;
 *  any other failure reaches the caller as before. */
export function loadChunk<T>(load:()=>Promise<T>):Promise<T>{
  return load().catch((error:unknown)=>reloadForStaleBuild(error)?new Promise<T>(()=>{}):Promise.reject(error));
}
