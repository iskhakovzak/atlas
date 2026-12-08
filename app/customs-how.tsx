'use client';
import {Suspense,lazy,useState} from 'react';
import {Calculator} from 'lucide-react';
import {calcCopy} from '@/lib/market/calc-copy';
import {loadChunk} from '@/lib/market/stale-build';
import type {CustomsEstimate,Pricing} from '@/lib/market/domain';
import type {Locale} from '@/lib/market/i18n';

// "How customs is calculated" in the cart, the checkout review and the product page (audit 8.12.2026): the window with
// its calculator is a Radix popover with a positioning library, ~25 KB of gzip that those pages loaded with their first
// screen. This link looks and reads like the popover's own trigger; the popover's chunk is asked for when a pointer or
// focus reaches the link and mounts open on the first press (app/customs-how-popover.tsx).
const load=()=>import('./customs-how-popover');
const Popover=lazy(()=>loadChunk(load).then(module=>({default:module.CustomsHowPopover})));
const preload=()=>{load().catch(()=>undefined)};

type Props={estimate:CustomsEstimate;pricing:Pick<Pricing,'fx'>;locale:Locale};

export function CustomsHow(props:Props){
 const [wanted,setWanted]=useState(false);
 const c=calcCopy[props.locale].customs.how;
 const link=<button type="button" className="calc-customs-link customs-how-trigger" aria-haspopup="dialog" aria-expanded={false} data-state="closed"
  onPointerEnter={preload} onPointerDown={preload} onFocus={preload} onClick={()=>setWanted(true)}><Calculator size={16} aria-hidden="true"/>{c.title}</button>;
 return wanted?<Suspense fallback={link}><Popover {...props} initialOpen/></Suspense>:link;
}
