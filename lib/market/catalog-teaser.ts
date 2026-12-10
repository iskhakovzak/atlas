import {applyCatalogQuery,catalogItems,emptyCatalogQuery} from './catalog-query.ts';
import {homeCatalogTeaserSize} from './catalog-summary.ts';
import {courierAllowanceUsd} from './customs.ts';
import type {MerchantFind} from './catalog.ts';
import type {Pricing} from './domain.ts';

export type HomeCatalogPreview={products:MerchantFind[];total:number;pricing:Pricing};

export function rankedHomeCatalog(products:MerchantFind[],pricing:Pricing){
  return applyCatalogQuery(catalogItems(products,pricing),emptyCatalogQuery,{dutyLimitUsd:pricing.customsAllowanceUsd??courierAllowanceUsd});
}

/** The photo servers of the rail's first cards (at most 3, https only): the page connects to them while it loads. */
export function homeRailPhotoOrigins(preview:HomeCatalogPreview|null,cards=4,limit=3):string[]{
  const origins:string[]=[];
  for(const product of preview?.products.slice(0,cards)??[]){
    try{const url=new URL(product.image??'');if(url.protocol==='https:'&&!origins.includes(url.origin))origins.push(url.origin)}catch{/* no photo */}
  }
  return origins.slice(0,limit);
}

export function homeCatalogPreview(products:MerchantFind[],pricing:Pricing):HomeCatalogPreview{
  const ranked=rankedHomeCatalog(products,pricing);
  return {products:ranked.slice(0,homeCatalogTeaserSize).map(item=>item.product),total:ranked.length,pricing};
}
