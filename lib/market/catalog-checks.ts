import {z} from 'zod';
import {catalogRefreshSchema,type CatalogDocument,type CatalogEntry} from './catalog-editor.ts';

/**
 * Store checks outside the catalog document (8 December 2026, migration 0030). A scheduled check used to rewrite the
 * whole catalog even when the store confirmed the card unchanged (500–700 full copies a day, each kept a day). Now the
 * check bookkeeping of such a card (its `refresh`, the draft's `lastCheckError`, the confirmed dates and the
 * publication time a check renews) is a row of
 * `market_catalog_checks`, laid over the stored document whenever a writer or the operator reads it. The catalog is
 * rewritten only when a card itself changed, or when the date the storefront shows for a confirmed card would
 * otherwise fall more than `catalogCheckFlushAge` behind; that write carries every confirmation at once.
 */
export const catalogCheckFlushAge=36*60*60*1000;

export const catalogCheckSchema=z.object({
  refresh:catalogRefreshSchema,
  lastCheckError:z.string().trim().max(500).optional(),
  /** The card the check confirmed (its content without check bookkeeping) and the dates the check gave it. */
  confirmed:z.object({
    fingerprint:z.string().min(1).max(40),
    draftCheckedAt:z.number().int().nonnegative(),
    publishedCheckedAt:z.number().int().nonnegative().optional(),
    publishedAt:z.number().int().nonnegative().optional(),
  }).optional(),
});
export type CatalogCheck=z.infer<typeof catalogCheckSchema>;

function stable(value:unknown):string{
  if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
  if(value&&typeof value==='object'){
    const record=value as Record<string,unknown>;
    return '{'+Object.keys(record).filter(key=>record[key]!==undefined).sort().map(key=>JSON.stringify(key)+':'+stable(record[key])).join(',')+'}';
  }
  return JSON.stringify(value)??'null';
}

/** cyrb53: two 32-bit lanes are plenty to tell one card's content from its next version. */
function hash(text:string){
  let first=0xdeadbeef,second=0x41c6ce57;
  for(let index=0;index<text.length;index++){
    const code=text.charCodeAt(index);
    first=Math.imul(first^code,2654435761);second=Math.imul(second^code,1597334677);
  }
  first=Math.imul(first^(first>>>16),2246822507)^Math.imul(second^(second>>>13),3266489909);
  second=Math.imul(second^(second>>>16),2246822507)^Math.imul(first^(first>>>13),3266489909);
  return (second>>>0).toString(16).padStart(8,'0')+(first>>>0).toString(16).padStart(8,'0');
}

const reasons=(value?:string[])=>value?.length?value:undefined;
/**
 * The card without what a check may change on its own: the check record, the dates, the publication time and the
 * draft's check error. No review reasons and an empty list of them are the same.
 */
/** Stock counts the storefront shows exactly ("Осталось 3 шт."); a larger count is "many" for the fingerprint.
 *  10.12.2026: 10 → 8 units on an eBay card still rewrote the catalog; a count above 5 follows with the next write and
 *  the cart checks the store live anyway. */
const exactStockUpTo=5;
const stockBucket=(quantity?:number)=>quantity===undefined?undefined:Math.min(quantity,exactStockUpTo+1);
/**
 * What a store check changes on its own from one run to the next without a difference a customer would act on: photo
 * addresses (an eBay adidas listing alternates between the brand's photos and eBay's), the counters inside warnings
 * ("всего отзывов 179" → "180") and a large stock count. Each of them rewrote the whole catalog (0.8 MB) on almost every
 * scheduled check: 536 copies on 9–10 December 2026. A new price, an option sold out or back, a small stock count, a new
 * warning or a new option still change the fingerprint. The photos follow with the next write (at most
 * `catalogCheckFlushAge` later).
 */
function settledCard(card:CatalogEntry["draft"]){
  return {
    ...card,image:undefined,images:undefined,colorwayImages:undefined,
    warnings:card.warnings?.map(warning=>warning.replace(/\d+(?:[.,\s]\d+)*/g,'#')),
    variants:card.variants?.map(variant=>({...variant,image:undefined,images:undefined,quantity:stockBucket(variant.quantity),quantityMoreThan:stockBucket(variant.quantityMoreThan)})),
  };
}
export function catalogContentFingerprint(entry:CatalogEntry){
  return hash(stable({
    ...entry,refresh:undefined,publishedAt:undefined,
    draft:{...settledCard(entry.draft),checkedAt:undefined,lastCheckError:undefined,reviewReasons:reasons(entry.draft.reviewReasons)},
    published:entry.published&&{...settledCard(entry.published),checkedAt:undefined,reviewReasons:reasons(entry.published.reviewReasons)},
  }));
}

/** The bookkeeping of a checked card, to store apart from the catalog. */
export function catalogCheckOf(entry:CatalogEntry):CatalogCheck|undefined{
  if(!entry.refresh)return undefined;
  return {
    refresh:entry.refresh,
    ...(entry.draft.lastCheckError?{lastCheckError:entry.draft.lastCheckError}:{}),
    confirmed:{
      fingerprint:catalogContentFingerprint(entry),draftCheckedAt:entry.draft.checkedAt,
      ...(entry.published?{publishedCheckedAt:entry.published.checkedAt,...(entry.publishedAt===undefined?{}:{publishedAt:entry.publishedAt})}:{}),
    },
  };
}

function laidOver(entry:CatalogEntry,check:CatalogCheck):CatalogEntry{
  let next=entry;
  // A newer attempt wins; an equal one is already in the document (an editor's later change to it stays).
  if(check.refresh.lastAttemptAt!==undefined&&check.refresh.lastAttemptAt>(entry.refresh?.lastAttemptAt??-1)){
    const draft={...entry.draft};
    if(check.lastCheckError)draft.lastCheckError=check.lastCheckError;else delete draft.lastCheckError;
    next={...entry,refresh:check.refresh,draft};
  }
  const confirmed=check.confirmed;
  if(!confirmed)return next;
  const newerDraft=confirmed.draftCheckedAt>next.draft.checkedAt;
  const newerPublished=Boolean(next.published&&confirmed.publishedCheckedAt!==undefined&&confirmed.publishedCheckedAt>next.published.checkedAt);
  const newerPublication=Boolean(next.published&&confirmed.publishedAt!==undefined&&confirmed.publishedAt>(next.publishedAt??-1));
  // The dates move only while the card is still the one the store confirmed.
  if((!newerDraft&&!newerPublished&&!newerPublication)||confirmed.fingerprint!==catalogContentFingerprint(entry))return next;
  next={...next,draft:newerDraft?{...next.draft,checkedAt:confirmed.draftCheckedAt}:next.draft};
  if(newerPublished)next.published={...next.published!,checkedAt:confirmed.publishedCheckedAt!};
  if(newerPublication)next.publishedAt=confirmed.publishedAt;
  return next;
}

/** The stored catalog with the newer check records laid over it; the input is not changed. */
export function withCatalogChecks(document:Readonly<CatalogDocument>,checks:ReadonlyMap<string,CatalogCheck>):CatalogDocument{
  if(!checks.size)return document as CatalogDocument;
  return {...document,entries:document.entries.map(entry=>{const check=checks.get(entry.id);return check?laidOver(entry,check):entry})};
}

/**
 * Whether a check run has to rewrite the stored catalog: a checked card changed (price, options, stock, publication),
 * or a confirmed card's public date in the stored catalog is older than `catalogCheckFlushAge`.
 */
export function catalogCheckNeedsWrite(stored:Readonly<CatalogDocument>,next:Readonly<CatalogDocument>,checkedIds:Iterable<string>,now:number){
  const before=new Map(stored.entries.map(entry=>[entry.id,entry])),after=new Map(next.entries.map(entry=>[entry.id,entry]));
  for(const id of new Set(checkedIds)){
    const previous=before.get(id),current=after.get(id);
    if(!previous||!current||catalogContentFingerprint(previous)!==catalogContentFingerprint(current))return true;
  }
  return next.entries.some(entry=>{
    const previous=before.get(entry.id)?.published;
    return Boolean(entry.published&&previous&&entry.published.checkedAt>previous.checkedAt&&now-previous.checkedAt>=catalogCheckFlushAge);
  });
}
