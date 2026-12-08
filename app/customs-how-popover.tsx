'use client';
import {useCallback,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Popover as PopoverPrimitive} from 'radix-ui';
import {Calculator,Minus,Plus,X} from 'lucide-react';
import {calcCopy} from '@/lib/market/calc-copy';
import {allowanceLeftUsd,customsDutyUsd} from '@/lib/market/customs';
import {formatSum} from '@/lib/market/format';
import type {CustomsEstimate,Pricing} from '@/lib/market/domain';
import type {Locale} from '@/lib/market/i18n';

const step=50,maxUsd=10_000;
/** Two-column cart (summary on the right): the window opens to the left, over the free side of the page. */
const sideQuery='(min-width: 960px)';

function useWide(){
 const subscribe=useCallback((change:()=>void)=>{const media=window.matchMedia(sideQuery);media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[]);
 return useSyncExternalStore(subscribe,()=>window.matchMedia(sideQuery).matches,()=>false);
}

/**
 * Duty for goods worth `amountUsd` with `leftUsd` of allowance, in this cart's parcel: the cart's own formula
 * (customsDutyUsd, its weight included) and the same rounding to soum as the bill.
 */
export function dutyFor(amountUsd:number,leftUsd:number,estimate:Pick<CustomsEstimate,'rate'|'minimumPerKg'|'weightKg'>,fx:number){
 const excessUsd=Math.round(Math.max(0,amountUsd-leftUsd)*100)/100;
 return {excessUsd,dutySoum:Math.ceil(customsDutyUsd({excessUsd,rate:estimate.rate,minimumPerKg:estimate.minimumPerKg,weightKg:estimate.weightKg})*fx)};
}

const usd=(value:number,locale:Locale)=>new Intl.NumberFormat(locale==='en'?'en-US':'ru-RU',{style:'currency',currency:'USD',maximumFractionDigits:Number.isInteger(value)?0:2}).format(value);

/**
 * "How customs is calculated": a small window with the rule and a calculator instead of a link away from the cart.
 * The calculator starts at this cart's goods value; −/+ move it by $50. Owner, 7.10.2026: no timer — it stays open
 * until the customer closes it (outside click, Esc or the cross). It never covers the bill's total: on a wide screen
 * it opens beside the summary, on a phone above the link. Inside a dialog (the checkout review) it opens above the link,
 * in the dialog itself, so the dialog's scroll lock lets it scroll and the page underneath stays put.
 * Its own chunk (8.12.2026): app/customs-how.tsx draws the same link until it is first pressed, then mounts this one open.
 */
export function CustomsHowPopover({estimate,pricing,locale,initialOpen=false}:{estimate:CustomsEstimate;pricing:Pick<Pricing,'fx'>;locale:Locale;initialOpen?:boolean}){
 const c=calcCopy[locale].customs.how;
 const wide=useWide();
 const [open,setOpen]=useState(false);
 const left=allowanceLeftUsd(estimate);
 // The cart's own amount to the cent, so its duty here is the one the bill shows.
 const cartUsd=estimate.valueUsd;
 const [amount,setAmount]=useState(cartUsd>0?cartUsd:300);
 const [dialog,setDialog]=useState<HTMLElement|null>(null);
 const beside=wide&&!dialog;
 const triggerRef=useRef<HTMLButtonElement>(null),contentRef=useRef<HTMLDivElement>(null);

 // On a phone the window opens above the link: if it does not fit there, the page moves the link down (not under
 // the bars fixed at the bottom), so the whole window, result included, shows without scrolling inside it.
 useEffect(()=>{
  if(!open||wide||dialog)return;
  const frame=window.requestAnimationFrame(()=>{
   const trigger=triggerRef.current?.getBoundingClientRect(),body=contentRef.current?.querySelector('.customs-how-body');
   if(!trigger||!body)return;
   const need=body.scrollHeight+34+8+7+12;
   const floor=Math.min(window.innerHeight,...[...document.querySelectorAll('.basket-sticky:not(.is-hidden), .mobile-nav')].map(bar=>bar.getBoundingClientRect().top).filter(top=>top>0))-12;
   const down=Math.min(need-trigger.top,floor-trigger.bottom);
   if(down>0)window.scrollBy({top:-down,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  });
  return()=>window.cancelAnimationFrame(frame);
 },[open,wide,dialog]);

 // Each opening starts from this cart again.
 const change=(next:boolean)=>{
  if(next){setDialog(triggerRef.current?.closest<HTMLElement>('[role="dialog"]')??null);if(cartUsd>0)setAmount(cartUsd)}
  setOpen(next);
 };
 // Mounted by the first press of the stand-in link: open now, as that press would have done (dialog and amount included).
 useLayoutEffect(()=>{if(initialOpen)change(true)},[]); // eslint-disable-line react-hooks/exhaustive-deps
 const result=dutyFor(amount,left,estimate,pricing.fx);
 const percent=new Intl.NumberFormat(locale==='en'?'en-US':'ru-RU',{maximumFractionDigits:2}).format(estimate.rate*100)+'%';

 return <PopoverPrimitive.Root open={open} onOpenChange={change}>
  <PopoverPrimitive.Trigger asChild>
   <button ref={triggerRef} type="button" className="calc-customs-link customs-how-trigger"><Calculator size={16} aria-hidden="true"/>{c.title}</button>
  </PopoverPrimitive.Trigger>
  <PopoverPrimitive.Portal container={dialog??undefined}>
   <PopoverPrimitive.Content ref={contentRef} className="customs-how" side={beside?'left':'top'} align={beside?'center':'start'} sideOffset={beside?18:8} collisionPadding={12} aria-label={c.title}>
    <div className="customs-how-body">
     <header className="customs-how-head">
      <h3>{c.title}</h3>
      <PopoverPrimitive.Close className="customs-how-close" aria-label={c.close}><X size={16} aria-hidden="true"/></PopoverPrimitive.Close>
     </header>
     <p className="customs-how-rule">{c.rule(usd(estimate.allowanceUsd,locale),percent,usd(estimate.minimumPerKg,locale))}</p>
     <p className="customs-how-left">{left>0?c.left(usd(left,locale)):c.leftNone}</p>
     <div className="customs-how-calc" role="group" aria-label={c.try}>
      <span className="customs-how-label">{c.try}</span>
      <div className="customs-how-stepper">
       <button type="button" aria-label={c.minus} disabled={amount<=0} onClick={()=>setAmount(value=>Math.max(0,Math.ceil(value/step)*step-step))}><Minus size={16} aria-hidden="true"/></button>
       <output aria-label={c.amount}>{usd(amount,locale)}</output>
       <button type="button" aria-label={c.plus} disabled={amount>=maxUsd} onClick={()=>setAmount(value=>Math.min(maxUsd,Math.floor(value/step)*step+step))}><Plus size={16} aria-hidden="true"/></button>
      </div>
      <p className={'customs-how-result'+(result.excessUsd>0?' over':'')} aria-live="polite">{result.excessUsd>0?c.over(usd(result.excessUsd,locale),formatSum(result.dutySoum,locale)):c.none}</p>
     </div>
     <p className="customs-how-final">{c.final} <a href="/customs" target="_blank" rel="noopener">{c.details} ↗</a></p>
    </div>
    <PopoverPrimitive.Arrow className="customs-how-arrow" width={14} height={7}/>
   </PopoverPrimitive.Content>
  </PopoverPrimitive.Portal>
 </PopoverPrimitive.Root>;
}
