'use client';
import {useId,useState} from 'react';
import {Check,HandCoins,Scale,ShieldCheck,Star,Zap} from 'lucide-react';
import {formatKg,formatPercent,formatPriceUsd,formatSum,formatUsd} from '@/lib/market/format';
import {calcCopy} from '@/lib/market/calc-copy';
import {allowanceAfterCartUsd,courierAllowanceUsd} from '@/lib/market/customs';
import {customsDutySoum,deliveryPerKgUsdFor,customsHelpDifference,orderBill,sellerShippingUsd,storeOrderShipping,tariff,flatStoreShippingUsd,type CartItem,type CartCustoms,type CustomsEstimate,type DeliverySpeed,type Pricing,type Quote,type SavedDeliveryProfile} from '@/lib/market/domain';
import {daysRangeFor,deliverySpeedCopy,type DeliverySpeedOption} from '@/lib/market/delivery-speed';
import {packagingKg} from '@/lib/market/world';
import type {Locale} from '@/lib/market/i18n';
import {withCyrillic} from '@/lib/market/uz-cyrl';
import {SummaryLine} from './price-summary';
import {CustomsHow} from './customs-how';
import {InfoTip} from '@/components/info-tip';

type Sums=Pick<Quote,'merchandise'|'service'|'shipping'|'reserve'|'total'>&{buyout?:number;conversion?:number;sourceShipping?:number;deliveryMargin?:number;optionalServices?:number;storeShippingHold?:number;customsHelp?:number;customsDuty?:number;/** Parcel insurance (value-percent services), part of the total. */insurance?:number};

/** The guarantee's rate when every guaranteed line shares one (a parcel over the threshold takes the higher rate). */
type GuaranteeRate={insuranceRate?:number};

const storeDeliveryCopy = withCyrillic({
 ru: { charge: 'До склада', free: 'Доставка до склада бесплатна', remaining: 'До бесплатной доставки осталось' },
 uz: { charge: 'Omborgacha', free: 'Omborgacha yetkazish bepul', remaining: 'Bepul yetkazishgacha qoldi' },
 en: { charge: 'To the warehouse', free: 'Free delivery to the warehouse', remaining: 'Until free delivery' },
});

export function StoreDeliveryNote({items, locale, pricing}:{items:CartItem[];locale:Locale;pricing:Pricing}){
 // A marketplace seller's own stated delivery is on its line (domain.ts sellerShippingUsd), outside the flat rule.
 const linked=items.filter(item=>item.product.sourceUrl&&sellerShippingUsd(item.product)===undefined);
 if(!linked.length)return null;
 const subtotal=linked.reduce((sum,item)=>sum+item.product.usd*item.quantity,0);
 // One parcel is one store (or one brand family): its own threshold, else the operator's (lib/market/store-shipping.ts).
 const {chargeUsd,remainingUsd}=storeOrderShipping(subtotal,pricing,linked[0].product);
 const c=storeDeliveryCopy[locale];
 return <p className="basket-store-delivery" aria-live="polite" aria-atomic="true">
  {chargeUsd>0 ? <><strong>{c.charge} — {formatPriceUsd(chargeUsd,locale)}</strong>{remainingUsd!==null&&<span>{c.remaining} {formatPriceUsd(remainingUsd,locale)}</span>}</> : <strong>{c.free}</strong>}
 </p>;
}

/** Sum of quote lines, for a cart or the link-order preview. */
export function sumQuotes(quotes:(Partial<Sums>&Pick<Partial<Quote>,'serviceFees'|'parcelServiceFees'>)[]):Required<Sums>&GuaranteeRate{
 const keys=['merchandise','service','shipping','reserve','total','buyout','conversion','sourceShipping','deliveryMargin','optionalServices','storeShippingHold','customsHelp','customsDuty'] as const;
 const sums=Object.fromEntries(keys.map(key=>[key,quotes.reduce((sum,quote)=>sum+(quote[key]??0),0)])) as Omit<Required<Sums>,'insurance'>;
 // The parcel services ticked in the cart ($5 each, 29.11.2026) are in the total: one "extra services" line with them.
 sums.optionalServices+=quotes.reduce((sum,quote)=>sum+(quote.parcelServiceFees??[]).reduce((fees,fee)=>fees+fee.amount,0),0);
 const rates=new Set(quotes.flatMap(quote=>(quote.serviceFees??[]).filter(fee=>fee.amount>0).map(fee=>fee.rate)));
 return {...sums,insurance:quotes.reduce((sum,quote)=>sum+(quote.serviceFees??[]).reduce((fees,fee)=>fees+fee.amount,0),0),...(rates.size===1?{insuranceRate:[...rates][0]}:{})};
}

const kgText=(weightKg:number|undefined,locale:Locale)=>weightKg===undefined?'':new Intl.NumberFormat(locale==='en'?'en-US':'ru-RU',{maximumFractionDigits:2}).format(weightKg);
const percent=(value:number,locale:Locale)=>new Intl.NumberFormat(locale==='en'?'en-US':'ru-RU',{maximumFractionDigits:2}).format(value*100)+'%';
/** Dollars as the rest of the site writes them, sign first: "$101", "$126,03" ("126,03 $" read oddly next to "$69"). */
export const usdText=(value:number,locale:Locale)=>'$'+new Intl.NumberFormat(locale==='en'?'en-US':'ru-RU',{minimumFractionDigits:Number.isInteger(Math.round(value*100)/100)?0:2,maximumFractionDigits:2}).format(value);

/**
 * The calculation as the customer reads it, line for line as on the checkout (owner, 2 November 2026): the items, one
 * «Сервис Atlas» line (the Atlas fee, with the fee for paying customs when chosen, its parts named under it), international
 * delivery with its weight and speed, then the store delivery, the reserve, the guarantee and customs on their own lines.
 * Same lines as the checkout (app/checkout-view.tsx) and the order card (app/cost-lines.tsx, lib/market/quote-presentation.ts).
 */
export function CalcLines({sums,locale,pricing,weightKg,speed,children}:{sums:Required<Sums>&GuaranteeRate;locale:Locale;pricing:Pricing;weightKg?:number;storeShippingState:'stated'|'free'|'hold'|'none';anyFree?:boolean;/** Names the chosen delivery speed on the international line. */speed?:DeliverySpeed;children?:React.ReactNode}){
 const c=calcCopy[locale];
 // Free or held store delivery is not a line (owner, 12 October 2026): a held amount has its own block outside the
 // total, so only a stated charge, which is in the total, shows here. storeShippingState and anyFree stay in the props
 // for the callers but no longer change the lines.
 // «Сервис Atlas»: the fee (with buyout and conversion when a tariff sets them) and the fee for paying customs through
 // Atlas when chosen (owner, 12 October 2026); international delivery is its own line, as on the checkout (2 November 2026).
 const fee=formatPercent(pricing.margin+pricing.buyoutFee+pricing.conversionFee,locale);
 const service=sums.service+sums.buyout+sums.conversion+sums.customsHelp,international=sums.shipping+sums.deliveryMargin;
 return <>
  <div className="basket-lines">
   <SummaryLine label={c.lines.items} amount={sums.merchandise} locale={locale}/>
   {/* Just the line and its amount (owner, 29.11.2026): what the fee covers is behind the ⓘ. */}
   <SummaryLine label={c.lines.service} amount={service} locale={locale} help={c.feeHelp(fee)} helpLabel={c.lines.atlasFee('')}/>
   <SummaryLine label={c.lines.delivery(kgText(weightKg,locale),speed?c.speeds[speed]:'')} amount={international} locale={locale} help={c.weightRule(formatKg(packagingKg,locale))} helpLabel={c.blocks.weight}/>
   {sums.sourceShipping>0&&<SummaryLine label={c.lines.storeShipping} amount={sums.sourceShipping} locale={locale}/>}
   {sums.reserve>0&&<SummaryLine label={c.lines.intlReserve} amount={sums.reserve} locale={locale} help={c.intlReserveHelp} helpLabel={c.lines.intlReserve}/>}
   {/* The rate as on the order card (app/cost-lines.tsx); left out when the cart's parcels have different rates. */}
   {/* The rate is a small chip after the name: "· 2,9%" used to wrap to a line of its own in the narrow summary. */}
   {sums.insurance>0&&<SummaryLine label={c.lines.insurance} note={sums.insuranceRate===undefined?undefined:c.lines.insuranceRate(formatPercent(sums.insuranceRate,locale))} amount={sums.insurance} locale={locale}/>}
   {sums.optionalServices>0&&<SummaryLine label={c.lines.optional} amount={sums.optionalServices} locale={locale}/>}
   <SummaryLine label={c.vat} amount={orderBill(sums.total-sums.customsDuty).vat} locale={locale}/>
   {sums.customsDuty>0&&<SummaryLine label={c.lines.customsDuty} amount={sums.customsDuty} locale={locale} help={c.customsDutyHelp} helpLabel={c.lines.customsDuty}/>}
  </div>
  {children}
 </>;
}

/**
 * Express or standard delivery: two buttons that read as one control, each with its window and per-kg rate.
 * The cart saves the choice on the server (one speed per cart); the link-order page keeps it for the add.
 */
export function DeliverySpeedSwitch({value,options,locale,onChange,busy=false,note,tip,compact=false}:{value:DeliverySpeed;options:DeliverySpeedOption[];locale:Locale;onChange:(speed:DeliverySpeed)=>void;busy?:boolean;/** How much sooner express arrives (fasterText), under the cards. */note?:string;/** A secondary rule: in place on wide screens, behind a "?" by the title on phones. */tip?:string;compact?:boolean}){
 const c=deliverySpeedCopy[locale];
 const id=useId();
 return <div className={'speed-switch'+(compact?' compact':'')} aria-busy={busy||undefined}>
  <p className="speed-switch-title" id={id+'-title'}>{c.title}{tip&&<InfoTip locale={locale}>{tip}</InfoTip>}{busy&&<span className="speed-switch-saving" role="status">{c.saving}</span>}</p>
  <div className="speed-switch-options" role="radiogroup" aria-labelledby={id+'-title'}>
   {options.map(option=>{const selected=value===option.speed;return <button key={option.speed} type="button" role="radio" aria-checked={selected} className={'speed-option'+(selected?' selected':'')} disabled={busy} onClick={()=>{if(!selected)onChange(option.speed)}}>
    {/* A radio mark in the corner (owner, 14.10.2026: the chosen card read only by its tint); express wears a star. */}
    <i className="speed-option-mark" aria-hidden="true">{selected&&<Check size={12} strokeWidth={3}/>}</i>
    <b>{option.name}{option.speed==='express'&&<Star size={14} className="speed-option-star" aria-hidden="true"/>}</b><span>{option.days}</span><small>{option.rate}</small>
   </button>;})}
  </div>
  {note&&<p className="speed-switch-note speed-faster"><Zap size={14} aria-hidden="true"/>{note}</p>}
  {tip&&<p className="speed-switch-note tip-text">{tip}</p>}
 </div>;
}

/**
 * The bill before a link is pasted: the same rows as a real bill (CalcLines) — the items, «Сервис Atlas» (the Atlas fee)
 * and international delivery — the amounts left as blanks, each row stating its live rule from the tariff. It shows the
 * shape of the answer instead of a list of promises.
 */
export function BlankBill({pricing,locale}:{pricing:Pricing;locale:Locale}){
 const c=calcCopy[locale],b=c.blank;
 // Both speeds from the US window (the blank bill has no country yet).
 const daysText=(speed:DeliverySpeed)=>{const range=daysRangeFor(pricing,[],speed);const sc=deliverySpeedCopy[locale];return range?sc.days(range[0],range[1]):sc.daysUnknown;};
 const rows:[string,React.ReactNode][]=[
  [c.lines.items,b.itemSet],
  [c.lines.service,b.feeRule(formatPercent(pricing.margin+pricing.buyoutFee+pricing.conversionFee,locale))],
  [c.lines.international(''),b.deliveryRule(c.speedRule(formatUsd(deliveryPerKgUsdFor(pricing),locale),daysText('express'),formatUsd(deliveryPerKgUsdFor(pricing,undefined,'standard'),locale),daysText('standard')),formatKg(packagingKg,locale))],
  [c.lines.storeShipping,b.storeRule(formatUsd(pricing.storeShippingFreeFromUsd??tariff.storeShippingFreeFromUsd,locale),formatUsd(flatStoreShippingUsd,locale))],
  // A reserve on top of delivery only when the tariff still sets one (none since 5 October 2026).
  ...(pricing.reserve>0?[[c.lines.intlReserve,b.reserveRule] as [string,string]]:[]),
 ];
 return <section className="bill-blank" aria-labelledby="bill-blank-title">
  <h2 id="bill-blank-title">{b.title}<InfoTip locale={locale}>{b.lead}</InfoTip></h2>
  <p className="bill-blank-lead tip-text">{b.lead}</p>
  <dl className="bill">{rows.map(([label,rule])=><div key={label}><dt>{label}</dt><dd className="bill-fill" aria-hidden="true"/><dd className="bill-note">{rule}</dd></div>)}</dl>
  <p className="bill-total"><span>{c.lines.total}</span><span className="bill-fill" aria-hidden="true"/></p>
  <div className="bill-blank-outside"><h3>{c.outside}</h3><ul>
   <li>{b.customsRule(formatUsd(pricing.customsAllowanceUsd??courierAllowanceUsd,locale))}</li>
  </ul></div>
 </section>;
}

/**
 * Customs in one short block: the monthly allowance per recipient, the estimated duty when this cart goes over it,
 * and — where the customer can choose — who pays the duty: "Atlas pays customs" (a line in the bill at `customsHelpFee`
 * of the cart) or the customer at customs. `helpAmount` is that fee in soum (already in the bill when chosen). The
 * server works the figures out again. "How customs is calculated" opens a small calculator (CustomsHow).
 */
/** The duty prepaid with "Atlas pays customs for me": the same rounding as the server at checkout (checkoutCart). */
export const customsDutyAmount=(estimate:Pick<CustomsEstimate,'estimateUsd'>,pricing:Pick<Pricing,'fx'>)=>customsDutySoum(estimate,pricing.fx);

/**
 * Owner, 7.10.2026: no duty → one line, no choice (nothing for Atlas to pay, no fee). Duty → two cards, "Atlas pays"
 * first and chosen unless the customer picked otherwise. A choice remembered from an earlier cart shows as one line
 * with "Change" until the customer opens it.
 */
export function CustomsPanel({estimate,choices,locale,pricing,profiles,recipientId,onRecipient,onChoices,net,helpAmount,remembered=false,compact=false,busy=false,remember:rememberProp,onRemember}:{estimate:CustomsEstimate;choices:CartCustoms;locale:Locale;pricing:Pricing;profiles:SavedDeliveryProfile[];recipientId?:string;onRecipient?:(id:string)=>void;onChoices:(next:CartCustoms)=>void;net:number;helpAmount?:number;/** The choice comes from "remember for next orders", not from this cart. */remembered?:boolean;compact?:boolean;busy?:boolean;/** Shared by the cart's panel and the review's copy, so a cleared "remember" stays cleared in both. */remember?:boolean;onRemember?:(next:boolean)=>void}){
 const c=calcCopy[locale].customs;
 const id=useId();
 const [open,setOpen]=useState(false);
 const [ownRemember,setOwnRemember]=useState(true);
 const remember=rememberProp??ownRemember,setRemember=onRemember??setOwnRemember;
 const usd=(value:number)=>usdText(value,locale);
 const duty=customsDutyAmount(estimate,pricing),over=duty>0;
 // "Atlas pays customs" adds the duty, fee and VAT on the fee: the card names the whole addition, not the fee alone.
 const helpFee=helpAmount===undefined?'':c.choice.fee(formatSum(customsHelpDifference(net,helpAmount,duty,choices.help),locale),formatSum(duty,locale),percent(pricing.customsHelpFee,locale));
 // While a choice is saving the cards stay focusable (a disabled fieldset would drop keyboard focus); a second pick waits.
 const pick=(help:boolean)=>{if(!busy)onChoices({...choices,help,remember})};
 return <section className={'calc-customs'+(compact?' compact':'')} aria-labelledby={id+'-title'}>
  {/* No duty: one line says so (the allowance left is in it). Over the allowance: the allowance, then the excess and the duty. */}
  {over?<><header><Scale size={18} aria-hidden="true"/><h3 id={id+'-title'}>{c.allowanceTitle(usd(estimate.allowanceUsd))}</h3></header>
   <p className="calc-customs-over">{(choices.help?c.overIncluded:c.overNote)(usd(estimate.dutiableUsd),formatSum(duty,locale))}</p></>
   // No duty (owner, 14.10.2026): a short title with a shield, then how much of the month's allowance this order leaves,
   // as a bar like the home page's example (app/home-sections.tsx). The bar repeats the caption, so it is hidden from readers.
   :<><header className="calc-customs-none"><ShieldCheck size={18} aria-hidden="true"/><h3 id={id+'-title'}>{c.choice.noDutyTitle}</h3></header>
    <div className="calc-customs-meter"><span className="calc-customs-track" aria-hidden="true"><span style={{width:`${estimate.allowanceUsd>0?Math.min(100,Math.max(3,(1-allowanceAfterCartUsd(estimate)/estimate.allowanceUsd)*100)):100}%`}}/></span>
     <p>{c.choice.noDuty(usd(allowanceAfterCartUsd(estimate)),usd(estimate.allowanceUsd))}</p></div></>}
  {profiles.length>1&&onRecipient&&<div className="field calc-customs-recipient"><label htmlFor={id+'-recipient'}>{c.recipient}</label><select id={id+'-recipient'} value={recipientId} onChange={event=>onRecipient(event.target.value)}>{profiles.map(profile=><option key={profile.id} value={profile.id}>{profile.recipient}</option>)}</select></div>}
  {over&&helpAmount!==undefined&&(remembered&&!open
   ?<p className="customs-remembered">{choices.help?<HandCoins size={16} aria-hidden="true"/>:null}<span>{choices.help?c.choice.rememberedAtlas:c.choice.rememberedSelf}{choices.help&&<small>{helpFee}</small>}</span><button type="button" onClick={()=>setOpen(true)}>{c.choice.change}</button></p>
   :<fieldset className="customs-choice" aria-busy={busy||undefined}>
    <legend>{c.choice.title}</legend>
    <label className={'customs-option atlas'+(choices.help?' selected':'')}>
     <input type="radio" name={id+'-payer'} checked={choices.help} onChange={()=>pick(true)}/>
     <span className="customs-option-body">
      <span className="customs-option-head"><HandCoins size={16} aria-hidden="true"/><b>{c.choice.atlas}</b><em>{c.choice.badge}</em></span>
      <small>{c.choice.perk}</small>
      <small className="customs-option-fee">{helpFee}</small>
     </span>
    </label>
    <label className={'customs-option self'+(!choices.help?' selected':'')}>
     <input type="radio" name={id+'-payer'} checked={!choices.help} onChange={()=>pick(false)}/>
     <span className="customs-option-body">
      <span className="customs-option-head"><b>{c.choice.self}</b><small>{c.choice.selfFee}</small></span>
      <small>{c.choice.selfOver}</small>
     </span>
    </label>
    <label className="calc-check customs-remember"><input type="checkbox" checked={remember} onChange={event=>{if(busy)return;const next=event.target.checked;setRemember(next);onChoices({...choices,remember:next})}}/><span>{c.choice.remember}</span></label>
   </fieldset>)}
  <CustomsHow estimate={estimate} pricing={pricing} locale={locale}/>
 </section>;
}
