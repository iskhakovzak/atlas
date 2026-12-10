import {applyCatalogQuery,catalogItems,emptyCatalogQuery} from './catalog-query.ts';
import {homeCatalogTeaserSize} from './catalog-summary.ts';
import {courierAllowanceUsd} from './customs.ts';
import {sizedImage,sizedSrcSet} from './image-size.ts';
import type {MerchantFind} from './catalog.ts';
import type {Pricing} from './domain.ts';

export type HomeCatalogPreview={products:MerchantFind[];total:number;pricing:Pricing};

export function rankedHomeCatalog(products:MerchantFind[],pricing:Pricing){
  return applyCatalogQuery(catalogItems(products,pricing),emptyCatalogQuery,{dutyLimitUsd:pricing.customsAllowanceUsd??courierAllowanceUsd});
}

/** The rail card's photo box (app/styles/home-only.css): 42 % of a phone's column (the screen less 2 x 16 px), a quarter of the column from 761 px,
 *  a sixth from 1024 px. The page's preload and the card's <img> use the same value, so both pick the same file. */
export const homeRailPhotoSizes='(min-width: 1024px) 260px, (min-width: 761px) 24vw, calc(42vw - 13px)';
/** Rail cards whose photo loads at once: the first two fill a phone's screen, and the first is its largest paint. */
export const homeRailEagerCards=2;

/** The first card's photo as the page preloads it: the same address, srcset and sizes its <img> gets (ProductImage, 600). */
export function homeRailLeadPhoto(preview:HomeCatalogPreview|null):{href:string;imageSrcSet?:string;imageSizes:string}|null{
  const image=preview?.products[0]?.image;
  if(!image||!/^https:\/\//i.test(image))return null;
  return {href:sizedImage(image,600),imageSrcSet:sizedSrcSet(image,600),imageSizes:homeRailPhotoSizes};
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
