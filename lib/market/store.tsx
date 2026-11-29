'use client';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import { toast } from '@/lib/market/toast';
import {blank,parseState,pricingSchema,tariff,type Pricing,type State} from './domain';
import {applyOptimistic,isOptimistic,withPending,type OptimisticAction} from './optimistic';
import {defaultPolicy,policySchema,type Policy} from './policy';
import type {Action} from './actions';
import {reloadAfterErrorCodes,screenLocale,serverError,setLocaleCookie,supportedLocale,type Locale} from './i18n';
import {explicitLanguageReplacement} from './language-url';
import type {SessionStatus} from './access';
import {type MerchantFind} from './catalog';
import type {CatalogCollection} from './catalog-editor';
import {nextPricing} from './pricing-equal';
import type {CatalogSeedValue} from './catalog-seed';
import {mergeSiteContent,type SiteContentView} from './site-content-schema';
import {withCyrillic,htmlLang} from './uz-cyrl.ts';
/** "operator" = full admin access. "role" and "permissions" come from the staff directory for other staff (lib/market/access.ts). */
export type AccountUser={name:string;email:string;contact?:string;method?:'email'|'phone'|'telegram'|'google'|'apple';phoneRequired?:boolean;operator:boolean;role?:string;permissions?:string[];createdAt:number};
type Store={telegramBot:string|null;/** The request carried a session cookie (unverified): the header and private pages show their signed-in shape while the account loads. Display only — the server checks everything. */sessionHint:boolean;catalogProducts:MerchantFind[];/** The public catalog request finished (with or without data). */catalogReady:boolean;collections:Array<CatalogCollection&{productIds:string[]}>;catalogError:string;loadCatalog:(force?:boolean)=>Promise<void>;applyPublicPricing:(value:unknown)=>void;/** Internal (<CatalogSeed>): the server catalog this provider has taken over, and how it takes one over. */catalogSeed:CatalogSeedValue|null;adoptCatalog:(seed:CatalogSeedValue)=>void;state:State;pricing:Pricing;policy:Policy;/** Contacts, legal entity, payment methods, reviews, parcel photos: the admin document merged with the code defaults (server-rendered, no flicker). */siteContent:SiteContentView;/** The admin form replaces the document after a successful save so the footer updates without a reload. */setSiteContent:(next:SiteContentView)=>void;ready:boolean;status:SessionStatus;error:string|null;user:AccountUser|null;setLocale:(locale:Locale)=>void;/** `queue`: wait for the action in flight instead of being dropped (cart checkboxes and services clicked in a row). */act:(action:Action,options?:{queue?:boolean})=>Promise<boolean>;/** Why the last refused action was refused (server error code and text), until the next success. */lastActionError:()=>{code?:string;message?:string}|null;refresh:()=>Promise<void>};
const Context=createContext<Store|null>(null);
/** The catalog a server page rendered with (lib/market/catalog-seed.ts), for the components under its <CatalogSeed>. */
const CatalogSeedContext=createContext<CatalogSeedValue|null>(null);
/** loadCatalog while a page shows its server catalog: there is nothing to load (the provider takes the seed over right after hydration). */
const seededLoad=()=>Promise.resolve();
const marketMessages:Record<Locale,{catalogLoad:string;accountLoad:string;connection:string;signin:string;sessionEnded:string;saveFailed:string;actionConnection:string}>=/*@__PURE__*/withCyrillic({
  ru:{catalogLoad:'Не удалось обновить витрину. Сохранённые ссылки остаются доступны; актуальную цену нужно подтвердить перед заказом.',accountLoad:'Не удалось загрузить кабинет. Повторите попытку.',connection:'Не удалось связаться с сервером. Проверьте подключение и повторите попытку.',signin:'Войдите, чтобы сохранить изменения.',sessionEnded:'Сессия завершилась. Войдите снова, чтобы продолжить.',saveFailed:'Не удалось сохранить изменения.',actionConnection:'Ответ сервера не получен. Проверяем состояние заказа.'},
  uz:{catalogLoad:'Vitrinani yangilab bo‘lmadi. Saqlangan havolalar mavjud; buyurtmadan oldin joriy narxni tasdiqlang.',accountLoad:'Kabinet yuklanmadi. Qayta urinib ko‘ring.',connection:'Server bilan bog‘lanib bo‘lmadi. Ulanishni tekshirib, qayta urinib ko‘ring.',signin:'O‘zgarishlarni saqlash uchun kiring.',sessionEnded:'Sessiya tugadi. Davom etish uchun qayta kiring.',saveFailed:'O‘zgarishlarni saqlab bo‘lmadi.',actionConnection:'Serverdan javob olinmadi. Buyurtma holatini tekshiramiz.'},
  en:{catalogLoad:'The storefront could not refresh. Saved links remain available; confirm the current price before ordering.',accountLoad:'Could not load your account. Try again.',connection:'Could not reach the server. Check your connection and try again.',signin:'Sign in to save changes.',sessionEnded:'Your session ended. Sign in again to continue.',saveFailed:'Could not save changes.',actionConnection:'No response from the server. Checking your order state.'},
});
// initialLocale comes from the server (saved cookie, Accept-Language, then the Uzbek default),
// so the first render already matches the server HTML.
// initialPricing is the tariff the server rendered with (lib/market/initial-data.ts); the client keeps it
// until the API returns a different one, so the example bill and tariffs do not change numbers on hydration.
export function MarketProvider({children,initialLocale='uz',initialPricing=null,initialSiteContent=null,sessionHint=false,telegramBot=null}:{children:ReactNode;initialLocale?:Locale;initialPricing?:Pricing|null;initialSiteContent?:SiteContentView|null;sessionHint?:boolean;telegramBot?:string|null}) {
 const [catalogProducts,setCatalogProducts]=useState<MerchantFind[]>([]),[collections,setCollections]=useState<Array<CatalogCollection&{productIds:string[]}>>([]),[catalogError,setCatalogError]=useState(''),[catalogReady,setCatalogReady]=useState(false);
 const [state,setState]=useState<State>(()=>{const initial=blank();return {...initial,communication:{...initial.communication,language:initialLocale}}}),[pricing,setPricing]=useState<Pricing>(()=>initialPricing??tariff),[policy,setPolicy]=useState<Policy>(defaultPolicy),[siteContent,setSiteContent]=useState<SiteContentView>(()=>initialSiteContent??mergeSiteContent(null)),[status,setStatus]=useState<SessionStatus>('loading'),[error,setError]=useState<string|null>(null),[user,setUser]=useState<AccountUser|null>(null);
 const revision=useRef(0),busy=useRef(false),generation=useRef(0),localeRef=useRef<Locale>(initialLocale),serverLocaleRef=useRef<Locale>('ru'),localeSyncRef=useRef<Locale|null>(null);
 const catalogLoaded=useRef(false),catalogRequest=useRef<Promise<void>|null>(null),[catalogSeed,setCatalogSeed]=useState<CatalogSeedValue|null>(null);
 const lastError=useRef<{code?:string;message?:string}|null>(null),inflight=useRef<Promise<void>|null>(null);
 // Signed in as of the last successful read. A network or server hiccup must not sign the customer out.
 const signedIn=useRef(false),retryTimer=useRef<ReturnType<typeof setTimeout>|null>(null),lastRefresh=useRef(0);
 const lastActionError=useCallback(()=>lastError.current,[]);
 // Optimistic actions (lib/market/optimistic.ts): the server's last state, the actions shown before it confirmed them,
 // and the tariff they are priced with. The screen is always the server's state with the pending ones on top.
 const serverState=useRef<State|null>(null),pending=useRef<{action:OptimisticAction}[]>([]),pricingRef=useRef<Pricing>(initialPricing??tariff);
 useEffect(()=>{pricingRef.current=pricing},[pricing]);
 const showServer=useCallback((server:State)=>{serverState.current=server;setState(pending.current.length?withPending(server,pending.current.map(item=>item.action),pricingRef.current):server)},[]);
 const applyPublicPricing=useCallback((value:unknown)=>{
  const publicPricing=pricingSchema.safeParse(value);
  if(publicPricing.success)setPricing(previous=>nextPricing(previous,publicPricing.data));
 },[]);
 const loadCatalog=useCallback((force=false)=>{
  if(force)catalogLoaded.current=false;
  if(catalogLoaded.current)return Promise.resolve();
  if(catalogRequest.current)return catalogRequest.current;
  const request=(async()=>{
   try{
    // The public list is cached for a minute (app/api/catalog/route.ts); a retry after a failure asks the server again.
    const response=await fetch('/api/catalog',{cache:force?'no-cache':'default'});
    if(!response.ok)throw Error('Catalog load failed');
    const data=await response.json() as {products:MerchantFind[];collections:Array<CatalogCollection&{productIds:string[]}>;pricing?:unknown};
    if(!Array.isArray(data.products)||!Array.isArray(data.collections))throw Error('Catalog response is invalid');
    catalogLoaded.current=true;
    // An empty catalog is an answer, not a failure: the storefront says it is being filled (no bundled demo cards).
    setCatalogProducts(data.products);
    setCatalogError('');
    setCollections(data.collections);
    applyPublicPricing(data.pricing);
   }catch{setCatalogError(marketMessages[localeRef.current].catalogLoad)}
   finally{catalogRequest.current=null;setCatalogReady(true)}
  })();
  catalogRequest.current=request;
  return request;
 },[applyPublicPricing]);
 // A page rendered with the server catalog (<CatalogSeed>) hands it over once hydrated: the same data the request would have brought.
 const adoptCatalog=useCallback((seed:CatalogSeedValue)=>{
  catalogLoaded.current=true;
  setCatalogProducts(seed.products);setCollections(seed.collections);setCatalogError('');setCatalogReady(true);
  setPricing(previous=>nextPricing(previous,seed.pricing));
  setCatalogSeed(seed);
 },[]);
 const readStoredLocale=useCallback(()=>{try{return supportedLocale(localStorage.getItem('atlas-language'))}catch{return null}},[]);
 const ready=status==='authenticated';
 const clearPrivate=useCallback(()=>{setUser(null);revision.current=0;setState({...blank(),communication:{...blank().communication,language:localeRef.current}});setPolicy(defaultPolicy)},[]);
 const refresh=useCallback(async function load(retry?:unknown):Promise<void>{
  // Only the internal retries pass a number; a click or event handler calling refresh starts over.
  const attempt=typeof retry==='number'?retry:0;
  const current=++generation.current;
  lastRefresh.current=Date.now();
  if(retryTimer.current){clearTimeout(retryTimer.current);retryTimer.current=null}
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  // While signed in, a failed read keeps what is on screen and quietly tries again.
  const keepAndRetry=()=>{if(attempt<5)retryTimer.current=setTimeout(()=>void load(attempt+1),Math.min(30000,2000*2**attempt))};
  try{
   const res=await fetch('/api/account',{cache:'no-store',credentials:'same-origin',signal:controller.signal});
   const data=await res.json().catch(()=>({})) as {state?:unknown;pricing?:unknown;policy?:unknown;revision:number;user:AccountUser;error?:string; errorCode?:string};
   if(current!==generation.current)return;
   if(!res.ok){
    if(res.status===401){
     // A session that worked a moment ago is asked once more before the customer is shown as signed out.
     if(signedIn.current&&attempt===0){retryTimer.current=setTimeout(()=>void load(1),1500);return}
     signedIn.current=false;clearPrivate();setStatus('guest');setError(null);return;
    }
    if(signedIn.current){keepAndRetry();return}
    clearPrivate();
    setStatus('error');setError((data.errorCode ? serverError(localeRef.current, data.errorCode) : undefined) ?? marketMessages[localeRef.current].accountLoad);return;
   }
   const parsed=parseState(JSON.stringify(data.state));
   serverLocaleRef.current=parsed.communication.language;
   // Keep the language this device already shows; signing in must not switch it.
   const display=readStoredLocale()??localeRef.current;
   const next={...parsed,communication:{...parsed.communication,language:display}};
   // Keep asynchronous request fallbacks in the locale the customer just selected.
   localeRef.current=next.communication.language;
   setLocaleCookie(next.communication.language);
   showServer(next);
   const parsedPricing=pricingSchema.safeParse(data.pricing);setPricing(previous=>nextPricing(previous,parsedPricing.success?parsedPricing.data:tariff));
   const parsedPolicy=policySchema.safeParse(data.policy);setPolicy(parsedPolicy.success?parsedPolicy.data:defaultPolicy);
   revision.current=data.revision;setUser(data.user);setStatus('authenticated');setError(null);signedIn.current=true;
  }catch{
   if(current!==generation.current)return;
   if(signedIn.current){keepAndRetry();return}
   clearPrivate();setStatus('error');setError(marketMessages[localeRef.current].connection);
  }
  finally{clearTimeout(timeout)}
 },[clearPrivate,readStoredLocale,showServer]);
 useEffect(()=>{
  // ?lang=uz|ru|en (hreflang URLs) is an explicit choice and is saved; otherwise a
  // locally saved choice wins over the server's pick.
  const fromQuery=supportedLocale(new URLSearchParams(window.location.search).get('lang'));
  if(fromQuery)try{localStorage.setItem('atlas-language',fromQuery)}catch{}
  const locale=fromQuery??readStoredLocale()??initialLocale;
  // The server reads this cookie to render pages and localized errors in the same language.
  setLocaleCookie(locale);
  if(locale!==localeRef.current){
   // This ref is intentionally updated outside render for callbacks that outlive this effect.
   localeRef.current=locale;
   queueMicrotask(()=>setState(s=>({...s,communication:{...s.communication,language:locale}})))
  }
  // Without a session cookie (sign-in is cookie-only) the first read could only answer 401: a guest is shown as one at once,
  // with no request and no console error. Coming back to the tab still asks the server (a sign-in in another tab).
  if(sessionHint)queueMicrotask(()=>void refresh());
  else{lastRefresh.current=Date.now();queueMicrotask(()=>setStatus(current=>current==='loading'?'guest':current))}
  // Coming back to the tab or back online reloads the account, at most every 10 seconds.
  const wake=()=>{if(!busy.current&&document.visibilityState!=='hidden'&&Date.now()-lastRefresh.current>10000)void refresh()};
  window.addEventListener('focus',wake);window.addEventListener('online',wake);document.addEventListener('visibilitychange',wake);
  // A signed-in tab that stays open also looks once a minute, so a new extra payment or status reaches the bell
  // without a reload (27 October 2026). A hidden tab and a guest do not ask.
  const poll=window.setInterval(()=>{if(signedIn.current)wake()},60_000);
  return()=>{window.clearInterval(poll);window.removeEventListener('focus',wake);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake);if(retryTimer.current)clearTimeout(retryTimer.current)};
 },[readStoredLocale,refresh,initialLocale,sessionHint]);
 useEffect(()=>{document.documentElement.lang=htmlLang(state.communication.language)},[state.communication.language]);
 const act=useCallback(async(action:Action,options?:{queue?:boolean})=>{
  if(!ready){toast.error(marketMessages[localeRef.current].signin);return false}
  // A safe action shows at once and waits its turn behind the others (taps are never dropped); the server's answer
  // then replaces it, or takes it back when the server refuses (lib/market/optimistic.ts).
  let intent:{action:OptimisticAction}|undefined;
  if(isOptimistic(action)){
   intent={action};pending.current=[...pending.current,intent];
   setState(current=>applyOptimistic(current,action,pricingRef.current)??current);
   options={...options,queue:true};
  }
  let answered=false;
  const settleIntent=()=>{if(!intent)return;pending.current=pending.current.filter(item=>item!==intent);if(!answered&&serverState.current)showServer(serverState.current)};
  // Without `queue` a second click during a save is dropped (a double-clicked "Pay" must not pay twice).
  while(busy.current&&options?.queue&&inflight.current)await inflight.current;
  if(busy.current){settleIntent();return false}
  busy.current=true;
  let settle=()=>{};inflight.current=new Promise<void>(resolve=>{settle=resolve});
  // A pending read must not overwrite the result of this newer mutation.
  const current=++generation.current;
  try{
   const res=await fetch('/api/actions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,revision:revision.current})});
   const data=await res.json() as {state?:unknown;revision:number;error?:string; errorCode?:string};
   if(current!==generation.current)return false;
   if(res.status===401){signedIn.current=false;clearPrivate();setStatus('guest');setError(null);toast.message(marketMessages[localeRef.current].sessionEnded);return false}
   if(data.state){
    const parsed=parseState(JSON.stringify(data.state));serverLocaleRef.current=parsed.communication.language;
    // The screen keeps its language; only a language the customer has just saved in the settings switches it (screenLocale).
    const shown=screenLocale(localeRef.current,parsed.communication.language,res.ok&&action.type==='communication-save');
    if(shown!==localeRef.current){localeRef.current=shown;try{localStorage.setItem('atlas-language',shown)}catch{}setLocaleCookie(shown)}
    if(intent)pending.current=pending.current.filter(item=>item!==intent);
    answered=true;showServer({...parsed,communication:{...parsed.communication,language:shown}});revision.current=data.revision;
   }
   // The server's reason ("the price changed…") is the useful part; the generic text is only a fallback.
   if(!res.ok){lastError.current={code:data.errorCode,message:data.error};toast.error((data.errorCode ? serverError(localeRef.current, data.errorCode) : undefined) ?? data.error ?? marketMessages[localeRef.current].saveFailed);if((res.status===409&&!data.state)||(data.errorCode&&reloadAfterErrorCodes.includes(data.errorCode)))await refresh();return false}
   lastError.current=null;
   return true;
  }catch{toast.error(marketMessages[localeRef.current].actionConnection);await refresh();return false}
  finally{busy.current=false;settle();settleIntent()}
 },[ready,refresh,clearPrivate,showServer]);
 useEffect(()=>{
  if(status!=='authenticated')return;
  const preferred=readStoredLocale();
  if(!preferred||preferred===serverLocaleRef.current||localeSyncRef.current===preferred)return;
  localeSyncRef.current=preferred;
  void act({type:'communication-save',value:{...state.communication,language:preferred}}).then(ok=>{if(ok)localeSyncRef.current=null});
 },[status,state.communication,act,readStoredLocale]);
 const setLocale=useCallback((locale:Locale)=>{
  const next=supportedLocale(locale);if(!next)return;
  // Toasts and failed requests can resolve after a locale switch, so they read this latest value.
  localeRef.current=next;
  setState(s=>({...s,communication:{...s.communication,language:next}}));
  try{localStorage.setItem('atlas-language',next)}catch{}
  setLocaleCookie(next);
  // Keep an explicit ?lang= version aligned with the new preference; otherwise a refresh would switch it back.
  try{const href=explicitLanguageReplacement(window.location.href,next);if(href)window.history.replaceState(window.history.state,'',href)}catch{/* language preference still applies when history is unavailable */}
 },[]);
 // One object per change, not per render: the ~70 screens that call useMarket() re-render only when something they read changed.
 const value=useMemo(()=>({telegramBot,sessionHint,catalogProducts,catalogReady,collections,catalogError,loadCatalog,applyPublicPricing,catalogSeed,adoptCatalog,state,pricing,policy,siteContent,setSiteContent,ready,status,error,user,setLocale,act,lastActionError,refresh}),[telegramBot,sessionHint,catalogProducts,catalogReady,collections,catalogError,loadCatalog,applyPublicPricing,catalogSeed,adoptCatalog,state,pricing,policy,siteContent,setSiteContent,ready,status,error,user,setLocale,act,lastActionError,refresh]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
/**
 * Wraps a page rendered with the public catalog (app/stores/page.tsx; null keeps the old way).
 * Until the provider has taken the seed over (an effect right after hydration), useMarket() under it answers with the
 * seed and catalogReady, so the server HTML and the first client render already show the final grid: no skeleton, no
 * fallback photos, no layout shift, no /api/catalog request. A store's part of the catalog (`scope`) is shown for as long as
 * the page under it is open and is never taken over (the provider's catalog stays the whole one, loaded when needed).
 */
export function CatalogSeed({value,children}:{value:CatalogSeedValue|null;children:ReactNode}){
 const adopt=useContext(Context)?.adoptCatalog;
 // One store's part (`scope`, /stores/[slug]) is never taken over as the whole catalog: /catalog opened next loads every product.
 useEffect(()=>{if(value&&!value.scope&&adopt)adopt(value)},[value,adopt]);
 return <CatalogSeedContext.Provider value={value}>{children}</CatalogSeedContext.Provider>;
}
export function useMarket(){
 const c=useContext(Context),seed=useContext(CatalogSeedContext);
 const shown=useMemo(()=>c&&seed&&(seed.scope||c.catalogSeed!==seed)?{...c,catalogProducts:seed.products,collections:seed.collections,catalogReady:true,catalogError:'',loadCatalog:seededLoad}:c,[c,seed]);
 if(!shown)throw Error('MarketProvider missing');
 return shown;
}
