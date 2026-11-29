'use client';

import {useEffect,useRef} from 'react';
import {usePathname} from 'next/navigation';
import {cookieConsentVersion} from '@/lib/market/cookie-consent';
import {
 emptyEngagement,engagementActiveMs,engagementBatchLimit,engagementPathProduct,engagementSendMs,
 engagementVisitIdleMs,hasEngagement,shoppingEngagementPath,subscribeShoppingEngagement,type EngagementBatch,
} from '@/lib/market/customer-engagement';
import {useMarket} from '@/lib/market/store';

function ShoppingVisit(){
 const pathname=usePathname();
 const changePath=useRef<((path:string)=>void)|null>(null);

 useEffect(()=>{
  let delta=emptyEngagement(),sessionId=crypto.randomUUID(),path='',viewed=false;
  let sampledAt=performance.now(),lastActivity=sampledAt;
  let foreground=document.visibilityState==='visible';
  let lastProduct='',lastProductAt=0,retry:EngagementBatch|null=null,stopped=false;

  function sample(){
   const now=performance.now();
   const active=engagementActiveMs(sampledAt,now,lastActivity,foreground&&shoppingEngagementPath(path));
   delta.activeMs=Math.min(engagementBatchLimit.activeMs,delta.activeMs+active);
   sampledAt=now;
   return now;
  }

  function deliver(batch:EngagementBatch,mayRetry:boolean){
   void fetch('/api/customer-engagement',{
    method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',referrerPolicy:'strict-origin',
    cache:'no-store',keepalive:true,body:JSON.stringify(batch),
   }).then(response=>{
    if(response.status>=500&&mayRetry&&!stopped)retry=batch;
   }).catch(()=>{if(mayRetry&&!stopped)retry=batch});
  }

  function flush(){
   sample();
   if(retry){deliver(retry,false);retry=null}
   if(!hasEngagement(delta))return;
   const batch={...delta,id:crypto.randomUUID(),sessionId};
   delta=emptyEngagement();
   deliver(batch,true);
  }

  function interact(){
   if(!foreground||!shoppingEngagementPath(path))return;
   const now=sample();
   if(now-lastActivity>=engagementVisitIdleMs){
    flush();
    sessionId=crypto.randomUUID();
   }
   lastActivity=now;
  }

  function product(id:string){
   const now=performance.now();
   // A catalog sheet changes the URL and also emits an open event.
   if(lastProduct===id&&now-lastProductAt<1500)return;
   if(delta.products.length<engagementBatchLimit.products)delta.products.push(id);
   lastProduct=id;
   lastProductAt=now;
  }

  function view(){
   if(!foreground||viewed||!shoppingEngagementPath(path))return;
   interact();
   delta.views=Math.min(engagementBatchLimit.views,delta.views+1);
   viewed=true;
   const id=engagementPathProduct(path);
   if(id)product(id);
  }

  function onPath(next:string){
   if(next===path)return;
   sample();
   path=next;
   viewed=false;
   view();
  }

  function visibility(){
   sample();
   foreground=document.visibilityState==='visible';
   if(foreground){interact();view()}else flush();
  }

  function click(event:MouseEvent){
   const element=event.target;
   if(!event.isTrusted||!foreground||!shoppingEngagementPath(path)||!(element instanceof Element))return;
   const control=element.closest('a[href],button,input[type=checkbox],input[type=radio],select,summary,[role=button]');
   if(!control?.closest('main#main,.product-sheet')||control.closest('[inert],:disabled,[aria-disabled=true]'))return;
   interact();
   delta.clicks=Math.min(engagementBatchLimit.clicks,delta.clicks+1);
  }

  const unsubscribe=subscribeShoppingEngagement(signal=>{
   if(!foreground||!shoppingEngagementPath(path))return;
   if(signal.kind==='product')product(signal.value);
   else if(delta.searches.length<engagementBatchLimit.terms)delta.searches.push(signal.value);
  });
  changePath.current=onPath;
  onPath(window.location.pathname);
  document.addEventListener('visibilitychange',visibility);
  document.addEventListener('click',click,true);
  document.addEventListener('pointerdown',interact,{passive:true});
  window.addEventListener('focus',visibility);
  window.addEventListener('blur',visibility);
  window.addEventListener('scroll',interact,{passive:true,capture:true});
  window.addEventListener('pagehide',flush);
  const timer=window.setInterval(flush,engagementSendMs);
  return ()=>{
   // Do not send a final batch when consent is revoked or the signed-in account changes.
   stopped=true;
   changePath.current=null;
   unsubscribe();
   document.removeEventListener('visibilitychange',visibility);
   document.removeEventListener('click',click,true);
   document.removeEventListener('pointerdown',interact);
   window.removeEventListener('focus',visibility);
   window.removeEventListener('blur',visibility);
   window.removeEventListener('scroll',interact,true);
   window.removeEventListener('pagehide',flush);
   window.clearInterval(timer);
  };
 },[]);

 useEffect(()=>{if(pathname)changePath.current?.(pathname)},[pathname]);
 return null;
}

export function CustomerEngagementTracker({analytics}:{analytics:boolean}){
 const {status,user,state}=useMarket();
 const choice=state.cookieConsent;
 if(!analytics||status!=='authenticated'||!user||user.operator||user.role||choice?.version!==cookieConsentVersion||!choice.analytics)return null;
 return <ShoppingVisit key={user.email||user.contact||user.createdAt}/>;
}
