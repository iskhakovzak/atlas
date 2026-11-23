/** First-party shopping analytics contains counts and allowlisted values only. */
export const engagementDays=30;
export const engagementRetentionMs=engagementDays*24*60*60*1000;
export const engagementIdleMs=60_000;
export const engagementVisitIdleMs=30*60_000;
export const engagementSendMs=30_000;
export const engagementBatchLimit={activeMs:60_000,clicks:200,views:50,terms:10,products:20} as const;

export type EngagementDelta={activeMs:number;clicks:number;views:number;searches:string[];products:string[]};
export type EngagementBatch=EngagementDelta&{id:string;sessionId:string};
export type EngagementSummary={
 days:number;
 sessions:number;
 customers:number;
 activeSeconds:number;
 clicks:number;
 views:number;
 lastAt:number|null;
 searches:Array<{term:string;count:number;lastAt:number}>;
 products:Array<{id:string;count:number}>;
};

export const emptyEngagement=():EngagementDelta=>({activeMs:0,clicks:0,views:0,searches:[],products:[]});
export const hasEngagement=(batch:EngagementDelta)=>Boolean(batch.activeMs||batch.clicks||batch.views||batch.searches.length||batch.products.length);
const shoppingRoutes=new Set(['/','/catalog','/stores','/order-by-link','/cart','/favorites','/delivery']);

/** Only shopping surfaces. Private account, document, checkout and staff pages are excluded. */
export function shoppingEngagementPath(pathname:string){
 return shoppingRoutes.has(pathname)||/^\/(?:stores|catalog\/p)\/[a-z0-9_-]{1,100}$/i.test(pathname);
}
export const engagementProductId=(value:string)=>/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(value);
export function engagementPathProduct(pathname:string){
 const match=/^\/catalog\/p\/([^/]+)$/.exec(pathname);
 return match&&engagementProductId(match[1])?match[1]:null;
}

/** Keep ordinary product terms. Contact details, document/phone numbers, URLs and credentials are dropped. */
export function engagementSearchTerm(value:string){
 const term=value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
 if(term.length<2||term.length>64||!/\p{L}/u.test(term)||!/^[\p{L}\p{M}\p{Nd} '’‘ʻ-]+$/u.test(term))return null;
 if((term.match(/\p{Nd}/gu)?.length??0)>=7)return null;
 if(/(?:^|[\s-])(?:https?|www|t-me|mailto|tel|password|passcode|token|secret|otp|pinfl|pin|пароль|токен|пинфл|паспорт|парол|махфий|parol|pasport|maxfiy|jshshir)(?:$|[\s-])/iu.test(term))return null;
 if(/\b(?:sk|pk|rk)-(?:[a-z0-9]+-)*[a-z0-9]{12,}\b/i.test(term)||/(?:^|\s)[a-z0-9]{25,}(?:$|\s)/i.test(term))return null;
 return term;
}

/** Bound one sample to the foreground time before the idle cutoff. A stalled timer cannot add a whole hidden tab. */
export function engagementActiveMs(from:number,to:number,lastActivity:number,foreground:boolean){
 return foreground?Math.max(0,Math.floor(Math.min(engagementBatchLimit.activeMs,Math.min(to,lastActivity+engagementIdleMs)-from))):0;
}

/** Product/query hooks share a private in-module subscription. No browser storage or DOM events. */
type ShoppingSignal={kind:'search'|'product';value:string};
const observers=new Set<(signal:ShoppingSignal)=>void>();
export function subscribeShoppingEngagement(observer:(signal:ShoppingSignal)=>void){
 observers.add(observer);
 return ()=>{observers.delete(observer)};
}
export function recordShoppingSearch(query:string){
 if(!observers.size)return;
 const value=engagementSearchTerm(query);
 if(value)for(const observer of observers)observer({kind:'search',value});
}
export function recordShoppingProduct(value:string){
 if(!observers.size||!engagementProductId(value))return;
 for(const observer of observers)observer({kind:'product',value});
}
