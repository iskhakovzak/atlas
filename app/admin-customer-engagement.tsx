"use client";

import {BarChart3,ChevronDown,ExternalLink} from "lucide-react";
import {useEffect,useState,type ReactNode} from "react";
import Link from "@/components/site-link";
import type {Locale} from "@/lib/market/i18n";
import {intlLocale,withCyrillic} from "@/lib/market/uz-cyrl";
import {money} from "./admin-shared";

type ViewedProduct={id:string;name:string;url:string|null;count:number};
type OrderedProduct={id:string;name:string;url:string|null;units:number};
export type CustomerEngagement={
 days:number;sessions:number;activeSeconds:number;clicks:number;views:number;
 searches:Array<{term:string;count:number;lastAt:number}>;
 products:ViewedProduct[];
 cartAdds?:number;lastAt?:number|null;
};
type Summary={
 engagement:CustomerEngagement&{customers:number};
 commerce:{
  orders:number;units:number;openCarts:number;averageOrderTotal:number|null;
  averageCartTotal:number|null;averageItemPrice:number|null;products:OrderedProduct[];
 };
};

const labels=withCyrillic({
 ru:{
  overview:"Аналитика клиентов",personal:"Активность на сайте",period:(days:string)=>"Последние "+days+" дн.",
  customers:"Активных клиентов",sessions:"Посещений",active:"Активное время (оценка)",clicks:"Кликов",views:"Просмотров страниц",
  cartAdds:"Добавлений в корзину",lastSeen:"Последнее действие",searches:"Поисковые запросы",products:"Просмотренные товары",
  noSearches:"Поисковых запросов за период нет.",noProducts:"Просмотров товаров за период нет.",
  orders:"Заявок",units:"Единиц в заявках",carts:"Корзин с товарами сейчас",averageOrder:"Средняя сумма заявки",
  averageCart:"Средняя сумма текущей корзины",averageItem:"Средняя цена единицы",
  savedAmounts:"Суммы по сохранённым расчётам Atlas.",
  ordered:"Популярные товары в заявках",noOrders:"За период нет товаров в заявках.",noValue:"Нет данных",
  unavailable:"Данные об активности недоступны.",loading:"Загружаем аналитику…",
  failed:"Не удалось загрузить аналитику.",retry:"Повторить",shop:"В магазин",catalog:"В каталоге",
 },
 uz:{
  overview:"Mijozlar tahlili",personal:"Saytdagi faollik",period:(days:string)=>"So‘nggi "+days+" kun",
  customers:"Faol mijozlar",sessions:"Tashriflar",active:"Faol vaqt (taxminiy)",clicks:"Bosishlar",views:"Sahifa ko‘rishlar",
  cartAdds:"Savatga qo‘shishlar",lastSeen:"So‘nggi harakat",searches:"Qidiruv so‘rovlari",products:"Ko‘rilgan tovarlar",
  noSearches:"Bu davrda qidiruv so‘rovlari yo‘q.",noProducts:"Bu davrda tovarlar ko‘rilmagan.",
  orders:"Arizalar",units:"Arizalardagi dona",carts:"Hozirgi tovarli savatlar",averageOrder:"Arizaning o‘rtacha summasi",
  averageCart:"Hozirgi savatning o‘rtacha summasi",averageItem:"Bir donaning o‘rtacha narxi",
  savedAmounts:"Summalar Atlasda saqlangan hisob-kitoblardan olingan.",
  ordered:"Arizalardagi ommabop tovarlar",noOrders:"Bu davrda arizalarda tovarlar yo‘q.",noValue:"Ma’lumot yo‘q",
  unavailable:"Faollik ma’lumotlari mavjud emas.",loading:"Tahlil yuklanmoqda…",
  failed:"Tahlilni yuklab bo‘lmadi.",retry:"Qayta urinish",shop:"Do‘konga",catalog:"Katalogda",
 },
 en:{
  overview:"Customer analytics",personal:"Site activity",period:(days:string)=>"Last "+days+" days",
  customers:"Active customers",sessions:"Visits",active:"Active time (estimated)",clicks:"Clicks",views:"Page views",
  cartAdds:"Adds to basket",lastSeen:"Last activity",searches:"Search terms",products:"Viewed products",
  noSearches:"No searches in this period.",noProducts:"No product views in this period.",
  orders:"Order requests",units:"Items in requests",carts:"Current baskets with items",averageOrder:"Average request value",
  averageCart:"Average current basket value",averageItem:"Average unit price",
  savedAmounts:"Amounts reflect saved Atlas estimates.",
  ordered:"Popular products in requests",noOrders:"No products in requests in this period.",noValue:"No data",
  unavailable:"Activity data is unavailable.",loading:"Loading analytics…",
  failed:"Could not load analytics.",retry:"Try again",shop:"Open shop",catalog:"View in catalog",
 },
});

function shopUrl(value:string|null|undefined):string|null{
 if(!value)return null;
 try{
  const url=new URL(value);
  return url.protocol==="https:"&&!url.username&&!url.password&&!url.port?url.href:null;
 }catch{return null}
}

function catalogUrl(value:string|null|undefined):string|null{
 return value&&/^\/catalog\/p\/[\w.%~-]+$/.test(value)?value:null;
}

/** These URLs are projected by the staff API. Keep unsafe or obsolete values inert in the UI. */
export function CustomerProductLinks({sourceUrl,catalogUrl:productUrl,name,locale}:{sourceUrl?:string|null;catalogUrl?:string|null;name:string;locale:Locale}){
 const shop=shopUrl(sourceUrl),catalog=catalogUrl(productUrl),copy=labels[locale];
 if(!shop&&!catalog)return null;
 return <div className="admin-customer-links">
  {shop&&<a href={shop} target="_blank" rel="noreferrer" aria-label={copy.shop+" · "+name}>{copy.shop}<ExternalLink size={13} aria-hidden="true"/></a>}
  {catalog&&<Link href={catalog} aria-label={copy.catalog+" · "+name}>{copy.catalog}</Link>}
 </div>;
}

function ProductName({name,url}:{name:string;url:string|null}){
 const catalog=catalogUrl(url),shop=shopUrl(url);
 if(catalog)return <Link href={catalog}>{name}</Link>;
 if(shop)return <a href={shop} target="_blank" rel="noreferrer">{name}<ExternalLink size={13} aria-hidden="true"/></a>;
 return <b>{name}</b>;
}

function activeTime(seconds:number,locale:string):string{
 const time=Math.max(0,Math.floor(seconds));
 const unit=(value:number,unit:"hour"|"minute"|"second")=>new Intl.NumberFormat(locale,{style:"unit",unit,unitDisplay:"short"}).format(value);
 if(time<60)return unit(time,"second");
 const minutes=Math.floor(time/60);
 if(minutes<60)return unit(minutes,"minute");
 const hours=Math.floor(minutes/60),remaining=minutes%60;
 return remaining?unit(hours,"hour")+" "+unit(remaining,"minute"):unit(hours,"hour");
}

function Measures({values}:{values:Array<[string,ReactNode]>}){
 return <dl className="admin-customer-measures">
  {values.map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}
 </dl>;
}

function EngagementContent({data,locale,customers}:{data:CustomerEngagement;locale:Locale;customers?:number}){
 const copy=labels[locale],language=intlLocale(locale),count=new Intl.NumberFormat(language);
 const date=new Intl.DateTimeFormat(language,{timeZone:"Asia/Tashkent",dateStyle:"short",timeStyle:"short"});
 const values:Array<[string,ReactNode]>=[
  [copy.sessions,count.format(data.sessions)],[copy.active,activeTime(data.activeSeconds,language)],
  [copy.clicks,count.format(data.clicks)],[copy.views,count.format(data.views)],
 ];
 if(customers!==undefined)values.unshift([copy.customers,count.format(customers)]);
 if(data.cartAdds!==undefined)values.push([copy.cartAdds,count.format(data.cartAdds)]);
 return <>
  <p className="micro">{copy.period(count.format(data.days))}</p>
  <Measures values={values}/>
  {data.lastAt!=null&&<p className="micro">{copy.lastSeen} · <time dateTime={new Date(data.lastAt).toISOString()}>{date.format(data.lastAt)}</time></p>}
  <div className="admin-customer-insight-grid">
   <div>
    <h4>{copy.searches}</h4>
    {data.searches.length?<ul className="admin-plain-list admin-customer-ranked">
     {data.searches.map(search=><li key={search.term}>
      <div><b>{search.term}</b>{customers===undefined&&search.lastAt>0&&<small><time dateTime={new Date(search.lastAt).toISOString()}>{date.format(search.lastAt)}</time></small>}</div>
      <span>{count.format(search.count)}</span>
     </li>)}
    </ul>:<p className="micro">{copy.noSearches}</p>}
   </div>
   <div>
    <h4>{copy.products}</h4>
    {data.products.length?<ul className="admin-plain-list admin-customer-ranked">
     {data.products.map(item=><li key={item.id}><ProductName name={item.name} url={item.url}/><span>{count.format(item.count)}</span></li>)}
    </ul>:<p className="micro">{copy.noProducts}</p>}
   </div>
  </div>
 </>;
}

export function CustomerSiteEngagement({data,locale}:{data:CustomerEngagement|null|undefined;locale:Locale}){
 const copy=labels[locale];
 return <section className="admin-customer-insights" aria-labelledby="customer-engagement-heading">
  <h3 id="customer-engagement-heading">{copy.personal}</h3>
  {data?<EngagementContent data={data} locale={locale}/>:<p className="micro">{copy.unavailable}</p>}
 </section>;
}

export function CustomerAnalyticsOverview({locale}:{locale:Locale}){
 const copy=labels[locale];
 const [expanded,setExpanded]=useState(false),[attempt,setAttempt]=useState(0);
 const [result,setResult]=useState<{data:Summary}|{failedAt:number}|null>(null);
 const loaded=!!result&&"data" in result;
 const failed=!!result&&"failedAt" in result&&result.failedAt===attempt;
 useEffect(()=>{
  if(!expanded||loaded||failed)return;
  const controller=new AbortController();
  fetch("/api/operations/customers/engagement",{cache:"no-store",credentials:"same-origin",signal:controller.signal})
   .then(async response=>{
    if(!response.ok)throw Error();
    const data=await response.json() as Summary;
    if(!data.engagement||!data.commerce)throw Error();
    if(!controller.signal.aborted)setResult({data});
   })
   .catch(()=>{if(!controller.signal.aborted)setResult({failedAt:attempt})});
  return ()=>controller.abort();
 },[expanded,loaded,failed,attempt]);
 const count=new Intl.NumberFormat(intlLocale(locale));
 const amount=(value:number|null)=>value===null?copy.noValue:money(value,locale);
 return <details className="admin-customer-overview" onToggle={event=>setExpanded(event.currentTarget.open)}>
  <summary><BarChart3 size={18} aria-hidden="true"/><b>{copy.overview}</b><ChevronDown size={17} aria-hidden="true"/></summary>
  {expanded&&<div className="admin-customer-insights">
   {failed&&<div className="admin-customer-insight-retry"><p className="micro" role="status">{copy.failed}</p><button type="button" className="btn secondary" onClick={()=>setAttempt(value=>value+1)}>{copy.retry}</button></div>}
   {!loaded&&!failed&&<p className="micro" role="status">{copy.loading}</p>}
   {result&&"data" in result&&<>
    <EngagementContent data={result.data.engagement} locale={locale} customers={result.data.engagement.customers}/>
    <Measures values={[
     [copy.orders,count.format(result.data.commerce.orders)],[copy.units,count.format(result.data.commerce.units)],[copy.carts,count.format(result.data.commerce.openCarts)],
     [copy.averageOrder,amount(result.data.commerce.averageOrderTotal)],[copy.averageCart,amount(result.data.commerce.averageCartTotal)],[copy.averageItem,amount(result.data.commerce.averageItemPrice)],
    ]}/>
    <p className="micro">{copy.savedAmounts}</p>
    <h4>{copy.ordered}</h4>
    {result.data.commerce.products.length?<ul className="admin-plain-list admin-customer-ranked">
     {result.data.commerce.products.map(item=><li key={item.id}><ProductName name={item.name} url={item.url}/><span>{count.format(item.units)}</span></li>)}
    </ul>:<p className="micro">{copy.noOrders}</p>}
   </>}
  </div>}
 </details>;
}
