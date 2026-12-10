'use client';
import {useEffect,useRef,useState} from 'react';
import {homeCatalogTeaserSize} from '@/lib/market/catalog-summary';
import type {HomeCatalogPreview} from '@/lib/market/catalog-teaser';
import type {Product} from '@/lib/market/domain';
import {useMarket} from '@/lib/market/store';
import {DeliveryTariffs,HomeExample,HomeFaq,HomeHero,HowItWorks,TrustSection} from './home-sections';
import {LazyProductSheet} from './product-sheet-lazy';
import {SeasonGifts,SeasonSnow} from './season-greeting';
import {useBackToClose} from '@/components/use-back-to-close';

/** The home page shows a rail from this many catalog products; the full list lives on /catalog. */
const teaserMinimum=4;
/** Placeholder cards while the catalog loads (the rail shows up to 8). */
const skeletonCards=6;
// The rail's cards come in the server's HTML and hydrate with the page (11.12.2026). They were a separate chunk loaded
// after hydration; rendered on the server inside that lazy boundary, React 19 streamed them out of line and revealed them
// 300 ms after the first paint (or only once a background tab was shown), and a store update before the chunk arrived
// left a hidden copy of the rail in the page. Part of the page's own scripts, the rail is plain HTML in the shell.
import {CatalogTeaser} from './catalog-teaser';

/** The rail's shape while the catalog loads (a page that came without the rail), so the sections below do not jump. */
function RailSkeleton(){
 return <section className="home-rail is-loading" aria-hidden="true">
  <div className="home-rail-head"><span className="home-skeleton home-skeleton-title"/></div>
  <div className="home-rail-track">{Array.from({length:skeletonCards},(_,index)=><span key={index} className="home-rail-ghost"><span className="home-skeleton home-skeleton-photo"/><span className="home-skeleton home-skeleton-line"/><span className="home-skeleton home-skeleton-sum"/></span>)}</div>
 </section>;
}

/** Sections the header, the footer and other pages link to (/#how, /#tariffs, /#faq…). */
const anchors=new Set(['how','tariffs','trust','faq','bill','example']);

// Home order (owner, 1.11.2026, plan stage 3): the first screen holds the hero with the link field, the example bill beside
// it on wide screens, and a rail of real catalog products with their sums in soum. Then how it works (3 steps), rates in
// short, money and guarantees (3 cards) and five questions. The atmosphere stays behind the first screen only.
export function HomeCatalog({initialPreview=null}:{initialPreview?:HomeCatalogPreview|null}){
 const {catalogProducts,catalogReady,catalogError,loadCatalog,applyPublicPricing,state}=useMarket();
 // The server's rail (app/page.tsx) is the first state on both sides: the cards are in the HTML, so a phone sees them and
 // their first photo (its largest paint) without waiting for the scripts; hydration finds the same tree.
 const [preview,setPreview]=useState<HomeCatalogPreview|null>(initialPreview);
 const fullReady=catalogReady&&!catalogError;
 useEffect(()=>{
  if(fullReady)return;
  // The server sent the rail with the page (app/page.tsx): nothing to ask, only its prices to share with the store.
  if(initialPreview){queueMicrotask(()=>applyPublicPricing(initialPreview.pricing));return;}
  const controller=new AbortController();
  async function loadPreview(){
   try{
    const response=await fetch('/api/catalog?view=home',{signal:controller.signal});
    if(!response.ok)throw Error('Home catalog load failed');
    const data=await response.json() as HomeCatalogPreview;
    if(!Array.isArray(data.products)||!Number.isSafeInteger(data.total)||data.total<0||data.products.length!==Math.min(data.total,homeCatalogTeaserSize))throw Error('Home catalog response is invalid');
    if(controller.signal.aborted)return;
    applyPublicPricing(data.pricing);
    setPreview(data);
   }catch{
    if(!controller.signal.aborted)void loadCatalog();
   }
  }
  void loadPreview();
  return ()=>controller.abort();
 },[fullReady,loadCatalog,applyPublicPricing,initialPreview]);
 const [selected,setSelected]=useState<Product|null>(null);
 // Back closes a product opened from the rail instead of leaving the site (components/use-back-to-close.ts).
 useBackToClose(selected!==null,()=>setSelected(null));
 const previewForRail=fullReady?null:preview;
 const railReady=catalogReady||previewForRail!==null;
 const showTeaser=railReady&&(previewForRail?.total??catalogProducts.length)>=teaserMinimum;
 // The rail can differ from its placeholder by a few pixels: once it is in place (or known not to come), go back to the
 // section named in the address once, without animation.
 const rescrolled=useRef(false);
 useEffect(()=>{
  if(rescrolled.current||!railReady)return;
  rescrolled.current=true;
  let id:string;
  try{id=decodeURIComponent(window.location.hash.slice(1))}catch{return}
  if(!anchors.has(id))return;
  const frame=requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({block:'start',behavior:'instant'}));
  return ()=>cancelAnimationFrame(frame);
 },[railReady]);
 return <>
  <div className="home-top">
   <SeasonSnow/>
   <HomeHero/>
   {/* No products (an empty catalog) — no rail and no gap. */}
   {!railReady?<RailSkeleton/>:showTeaser&&<CatalogTeaser select={setSelected} preview={previewForRail}/>}
   <HomeExample/>
  </div>
  <SeasonGifts locale={state.communication.language}/>
  <HowItWorks/><DeliveryTariffs/><TrustSection/><HomeFaq/>
  <LazyProductSheet product={selected} onClose={()=>setSelected(null)}/>
 </>;
}
