import {z} from 'zod';
import {bundledMerchantFinds, type MerchantFind} from './catalog.ts';
import {toUsd,paddedWeight,currencies} from './world.ts';
import {tariff,sourceVariantSchema,sourceColorwayGallerySchema,type Pricing,type Product} from './domain.ts';
import {dedupeSafeImages,inferProductCategory,safeImage,type Extracted} from '../importer/extract.ts';
import {isManualEntryStoreHost,isSupportedStoreHost} from '../importer/stores.ts';
import {isConfirmedVariantAvailable,isOrderableVariant} from '../importer/variant-normalization.ts';
import {isConfirmedEbaySoldOut} from '../importer/ebay.ts';
import {estimateBoxedWeight} from './weight.ts';
import {topDealIds,topDealPriceFresh} from './top-deal.ts';
import {catalogFacetsSchema,catalogFacetsVersion,categoryFromFacets,deriveCatalogFacets,weightForFacets,type CatalogFacets} from './catalog-facets.ts';

export const catalogCategories=['Обувь','Одежда','Электроника','Аксессуары','Красота и уход','Дом и быт','Спорт','Другое'] as const;
const text=z.string().trim();
const catalogRefreshStatusSchema=z.enum(['available','sold-out','unknown','failed']);
export const catalogRefreshSchema=z.object({
  lastAttemptAt:z.number().int().nonnegative().optional(),lastSuccessAt:z.number().int().nonnegative().optional(),nextCheckAt:z.number().int().nonnegative().optional(),
  status:catalogRefreshStatusSchema.optional(),lastError:text.max(500).optional(),consecutiveFailures:z.number().int().min(0).max(100).optional(),
  availableVariantCount:z.number().int().min(0).max(250).optional(),lastChange:text.max(500).optional(),
});
export type CatalogRefresh=z.infer<typeof catalogRefreshSchema>;
export const catalogDraftSchema=z.object({
  sourceUrl:text.url().max(3000),name:text.max(140),brand:text.max(100),category:z.enum(catalogCategories),
  image:text.max(3000),images:z.array(text.max(3000)).max(12),price:z.number().finite().nonnegative().optional(),currency:text.max(3),
  referencePrice:z.number().finite().positive().optional(),country:text.max(80),boxedWeight:z.number().finite().positive().max(49.5),
  sourceShippingUsd:z.number().finite().nonnegative().max(10000).optional(),sourceShippingEstimated:z.boolean().optional(),
  groupId:text.max(300).optional(),variantScope:z.enum(['group','color','item']).optional(),variantsComplete:z.boolean().optional(),
  variants:z.array(sourceVariantSchema).max(250),
  colorwayImages:z.array(sourceColorwayGallerySchema).max(250).optional(),
  collectionIds:z.array(text.max(80)).max(20),description:text.max(600),checkedAt:z.number().int().nonnegative(),
  warnings:z.array(text.max(500)).max(20),soldOut:z.boolean().optional(),reviewReasons:z.array(text.max(240)).max(10).optional(),lastCheckError:text.max(500).optional(),
  importFailureReason:z.enum(['blocked','network','upstream','response','redirect','timeout','incomplete','pending','manual','parse','unknown']).optional(),
  /** Where boxedWeight came from; legacy drafts without it are treated as possibly operator-edited. */
  weightBasis:z.enum(['store','estimate','operator']).optional(),
  /** Operator-set showcase position: lower comes first; empty means no position. */
  rank:z.number().int().min(0).max(1000).optional(),
  /** The operator confirmed stock without a store response; a later successful store check replaces it. */
  confirmedBy:z.enum(['operator']).optional(),confirmedAt:z.number().int().nonnegative().optional(),
  /** Colors and sizes the operator took off the card (10.10.2026); store refreshes keep them off. */
  excludedOptions:z.object({colors:z.array(text.max(140)).max(100).default([]),sizes:z.array(text.max(140)).max(100).default([])}).optional(),
  /** Filter facets derived on the server (lib/market/catalog-facets.ts); refreshed by imports and the background backfill. */
  facets:catalogFacetsSchema.optional(),
  /** The store's item specifics and category trail the facets were derived from, kept so a new derivation needs no store read. */
  aspects:z.array(z.object({name:text.max(80),value:text.max(140)})).max(24).optional(),categoryPath:text.max(300).optional(),
  /** 'operator' once the editor chose the category: imports and the backfill then keep it. */
  categoryBasis:z.enum(['operator']).optional(),
});
export type CatalogDraft=z.infer<typeof catalogDraftSchema>;
type CatalogVariant=CatalogDraft['variants'][number];
const optionKey=(value:string)=>value.trim().toLocaleLowerCase('ru');
/** The exclusion list without blanks or repeats; nothing excluded is no list at all. */
export function cleanExcludedOptions(value?:CatalogDraft['excludedOptions']):CatalogDraft['excludedOptions']{
  const unique=(items:string[]=[])=>[...new Map(items.map(item=>item.trim()).filter(Boolean).map(item=>[optionKey(item),item])).values()];
  const colors=unique(value?.colors),sizes=unique(value?.sizes);
  return colors.length||sizes.length?{colors,sizes}:undefined;
}
/** Drops every variant of an excluded color or size, matched without regard to case. */
export function withoutExcludedOptions(variants:CatalogVariant[],excluded?:CatalogDraft['excludedOptions']){
  if(!excluded)return variants;
  const colors=new Set(excluded.colors.map(optionKey)),sizes=new Set(excluded.sizes.map(optionKey));
  return variants.filter(variant=>!(variant.color&&colors.has(optionKey(variant.color)))&&!(variant.size&&sizes.has(optionKey(variant.size))));
}
/** The lowest price of the remaining options when every one of them has its own price. */
function lowestVariantPrice(variants:CatalogVariant[]){
  const prices=variants.map(variant=>variant.price).filter((price):price is number=>typeof price==='number'&&price>0);
  return prices.length&&prices.length===variants.length?Math.min(...prices):undefined;
}
export const collectionSchema=z.object({id:text.min(1).max(80),name:text.min(1).max(80),nameUz:text.max(80).default(''),nameEn:text.max(80).default(''),description:text.max(240).default(''),visible:z.boolean(),position:z.number().int().min(0).max(1000)});
export type CatalogCollection=z.infer<typeof collectionSchema>;
export const catalogOriginSchema=z.enum(['operator-import','customer-link','bundled']);
export const catalogQueueStateSchema=z.enum(['queued','published','archived']);
export const catalogEntrySchema=z.object({
  id:text.min(1).max(100),draft:catalogDraftSchema,published:catalogDraftSchema.optional(),publishedAt:z.number().optional(),
  createdAt:z.number().int().nonnegative().optional(),origin:catalogOriginSchema.optional(),queueState:catalogQueueStateSchema.optional(),
  autoManaged:z.boolean().optional(),
  refresh:catalogRefreshSchema.optional(),autoHiddenAt:z.number().int().nonnegative().optional(),autoHideReason:z.enum(['source-sold-out']).optional(),
});
export type CatalogEntry=z.infer<typeof catalogEntrySchema>;
export const catalogRecheckBatchSize=10;
export function catalogRecheckBatches(ids:string[]){
  const unique=[...new Set(ids)],batches:string[][]=[];
  for(let index=0;index<unique.length;index+=catalogRecheckBatchSize)batches.push(unique.slice(index,index+catalogRecheckBatchSize));
  return batches;
}
export const catalogAvailabilityReportSchema=z.object({
  id:text.min(1).max(100),productId:text.min(1).max(100),sourceUrl:text.url().max(3000),
  answer:z.enum(['available','unavailable']),variant:text.max(140).optional(),reporterId:text.max(320),
  createdAt:z.number().int().nonnegative(),resolvedAt:z.number().int().nonnegative().optional(),
});
export type CatalogAvailabilityReport=z.infer<typeof catalogAvailabilityReportSchema>;
export const catalogMaxEntries=2000;
export const catalogMaxCollections=30;
const bundledCatalogIds=new Set(bundledMerchantFinds.map(item=>item.id));
export function isBundledCatalogEntry(id:string){return bundledCatalogIds.has(id)}
export const catalogDocumentSchema=z.object({revision:z.number().int().nonnegative(),entries:z.array(catalogEntrySchema).max(catalogMaxEntries),collections:z.array(collectionSchema).max(catalogMaxCollections),availabilityReports:z.array(catalogAvailabilityReportSchema).max(300).optional(),bundledSyncDisabled:z.boolean().optional()});
export type CatalogDocument=z.infer<typeof catalogDocumentSchema>;
export const catalogLifetime=7*24*60*60*1000;
/** A card is due once a day; the scheduler spreads the work across small runs. */
export const catalogRefreshInterval=24*60*60*1000;
export const catalogRefreshBatchSize=5;
const catalogRefreshRetryBase=60*60*1000;
const customerUnavailableReason='Покупатель сообщил, что товар или вариант отсутствует — проверьте магазин.';
const legacyBundledWeights:Record<string,number>={
  'nike-club-fn3859-657':.8,'apple-airtag-1pack-2026':.15,'nike-gato-ih3587-400':1.3,
  'nike-cortez-dm4044-108':1.3,'anker-nano-a2147113':.2,'merrell-wrapt':1.3,'brooks-revel-7':1.3,
  'nike-hyperspeed':1.3,'ekouaer-pajama':.5,'hanes-hoodie':.8,'silkworld-swim':.4,
  'nyx-butter-gloss':.15,'real-perfection-brushes':.4,'laura-geller-balm':.15,'elf-lip-stain':.2,
  'galaxy-s25-ultra':.6,'moto-g-power':.6,'softsoap-refill':1.6,
};
/** Bundled cards that used to carry Russian titles (13.10.2026): renamed only while the operator has not edited the name. */
const legacyBundledNames:Record<string,string>={
  'anker-prime-200w':'Anker Prime · зарядная станция 200W, 6 портов','wusthof-fresh-rosemary':'WÜSTHOF Classic · нож 8″ Fresh Rosemary',
  'lego-city-burger-truck':'LEGO City · Burger Truck 60404, 194 детали','logitech-k780-resale':'Logitech K780 · беспроводная клавиатура, Amazon Resale',
  'bircen-polarized-sunglasses':'BIRCEN · поляризационные солнцезащитные очки','real-perfection-brushes':'Real Perfection · 16 кистей',
};

function bundledDraft(item:MerchantFind):CatalogDraft{
  return catalogDraftSchema.parse({
    sourceUrl:item.sourceUrl!,name:item.name,brand:item.brand,category:item.category as CatalogDraft['category'],
    image:item.image,images:[item.image],price:item.sourcePrice,currency:item.sourceCurrency??'USD',
    referencePrice:item.referenceUsd,country:item.country??'',boxedWeight:item.boxedWeight??1,
    sourceShippingUsd:item.sourceShippingUsd??10,sourceShippingEstimated:item.sourceShippingEstimated??true,
    variants:item.variants.map(label=>({label,size:/^(?:US )?\d+(?:\.5)?$|^(?:XS|S|M|L|XL|\dXL)$/i.test(label)?label:undefined,available:true})),
    collectionIds:item.collectionIds??[],description:item.description??'',checkedAt:Date.parse(item.observedOn),warnings:[],
  });
}

export function canonicalCatalogUrl(value:string){
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port||!isSupportedStoreHost(url.hostname))throw Error('Используйте ссылку поддерживаемого магазина.');
  url.hash='';for(const key of [...url.searchParams.keys()])if(/^(utm_.+|gclid|fbclid)$/i.test(key))url.searchParams.delete(key);
  url.searchParams.sort();return url.href;
}
export function initialCatalog():CatalogDocument{
  return {revision:0,collections:[],entries:bundledMerchantFinds.map(item=>{
    const draft=bundledDraft(item);
    return{id:item.id,draft,published:structuredClone(draft),publishedAt:Date.parse(item.observedOn),origin:'bundled' as const,queueState:'published' as const};
  })};
}

/** Adds newly bundled products to an existing D1 catalog without overwriting edits or hidden entries. */
export function synchronizeBundledCatalog(current:CatalogDocument){
  // A deliberately reset catalog must stay empty across reads and deployments.
  // Imported/operator-created entries still use the ordinary catalog flow.
  if(current.bundledSyncDisabled)return {document:catalogDocumentSchema.parse(structuredClone(current)),added:0,updated:0};
  const next=structuredClone(current);let added=0,updated=0;
  for(const seed of initialCatalog().entries){
    const existing=next.entries.find(entry=>{
      if(entry.id===seed.id)return true;
      try{return canonicalCatalogUrl(entry.draft.sourceUrl)===canonicalCatalogUrl(seed.draft.sourceUrl)}catch{return entry.draft.sourceUrl===seed.draft.sourceUrl}
    });
    if(existing){
      const legacy=legacyBundledWeights[seed.id];
      const draftIsLegacy=legacy!==undefined&&Math.abs(existing.draft.boxedWeight-legacy)<1e-6;
      const draftNeedsRounding=existing.draft.boxedWeight!==seed.draft.boxedWeight&&Math.abs(existing.draft.boxedWeight-seed.draft.boxedWeight)<1e-6;
      if(draftIsLegacy||draftNeedsRounding){existing.draft.boxedWeight=seed.draft.boxedWeight;updated++}
      const publishedIsLegacy=legacy!==undefined&&existing.published&&Math.abs(existing.published.boxedWeight-legacy)<1e-6;
      const publishedNeedsRounding=existing.published&&existing.published.boxedWeight!==seed.published!.boxedWeight&&Math.abs(existing.published.boxedWeight-seed.published!.boxedWeight)<1e-6;
      if(existing.published&&(publishedIsLegacy||publishedNeedsRounding)){existing.published.boxedWeight=seed.published!.boxedWeight;updated++}
      const legacyName=legacyBundledNames[seed.id];
      if(legacyName&&existing.draft.name===legacyName){existing.draft.name=seed.draft.name;updated++}
      if(legacyName&&existing.published?.name===legacyName){existing.published.name=seed.published!.name;updated++}
      continue;
    }
    if(next.entries.length>=catalogMaxEntries)continue;
    next.entries.push(seed);added++;
  }
  if(added||updated)next.revision++;
  return {document:catalogDocumentSchema.parse(next),added,updated};
}
export type CatalogCategory=typeof catalogCategories[number];
const asCatalogCategory=(value:string|undefined,fallback:CatalogCategory):CatalogCategory=>catalogCategories.includes(value as CatalogCategory)?value as CatalogCategory:fallback;
/** What the facets of a stored card are derived from: its name, category, kept store specifics and every option. */
export function catalogFacetInput(draft:Pick<CatalogDraft,'name'|'category'|'brand'|'categoryPath'|'aspects'|'variants'>){
  return {title:draft.name,category:draft.category,brand:draft.brand,categoryPath:draft.categoryPath,aspects:draft.aspects,variants:draft.variants.map(v=>({color:v.color,label:v.label,options:v.options}))};
}
const isEbaySource=(url:string)=>{try{return /(^|\.)ebay\.[a-z.]+$/i.test(new URL(url).hostname)}catch{return false}};
/**
 * The importer, not the editor, set this card's category, so a facet derivation may move it. Cards from before facets
 * carry no provenance: only a category the old importer would have given (eBay's "Clothing, Shoes & ..." root read as
 * shoes, or the plain name match) counts as automatic; any other was an editor's fix and stays.
 */
export function catalogCategoryIsAutomatic(draft:Pick<CatalogDraft,'name'|'brand'|'category'|'categoryBasis'|'categoryPath'|'facets'|'sourceUrl'>){
  if(draft.categoryBasis==='operator')return false;
  if(draft.facets)return true;
  return (draft.category==='Обувь'&&isEbaySource(draft.sourceUrl))||draft.category===inferProductCategory([draft.name,draft.categoryPath].filter(Boolean).join(' '),draft.brand);
}
export function importDraft(data:Extracted,collectionIds:string[],country:string,now=Date.now()):CatalogDraft{
 const images=dedupeSafeImages([data.image??'',...(data.images??[])],data.sourceUrl,12);
 const soldOut=Boolean(data.variants?.length&&data.variants.every(variant=>!variant.available&&variant.availabilityKnown!==false));
 // The store's own "before the discount" price is kept only when it is really above the price; display only.
 const referencePrice=typeof data.referencePrice==='number'&&Number.isFinite(data.referencePrice)&&typeof data.price==='number'&&data.referencePrice>data.price?data.referencePrice:undefined;
 // Shipping the store itself quoted to a US address in USD (eBay Browse for the warehouse, JSON-LD shippingDetails) replaces the $10 placeholder; the operator still sees the editor.
 const statedShippingUsd=typeof data.shipping==='number'&&Number.isFinite(data.shipping)&&data.shipping>=0&&data.shipping<=10000
  &&(data.shippingCurrency??data.currency)?.toUpperCase()==='USD'&&(!data.shippingDestination||/^(US|USA|United States)$/i.test(data.shippingDestination.trim()))?data.shipping:undefined;
 // Filter facets; the derived item type corrects the category (socks are clothes, not shoes) and sizes the weight estimate.
 const storeCategory=asCatalogCategory(data.category,'Другое'),aspects=data.aspects?.slice(0,24),categoryPath=data.categoryPath?.slice(0,300)||undefined;
 const facets=deriveCatalogFacets({title:data.title??'',category:storeCategory,brand:data.brand,categoryPath,aspects,variants:data.variants});
 const category=asCatalogCategory(categoryFromFacets(facets,storeCategory),storeCategory);
 const estimatedWeight=weightForFacets(facets)??estimateBoxedWeight(category,data.title??'').kg;
 return catalogDraftSchema.parse({sourceUrl:canonicalCatalogUrl(data.sourceUrl),name:data.title??'',brand:data.brand??new URL(data.sourceUrl).hostname,category,facets,...(aspects?.length?{aspects}:{}),...(categoryPath?{categoryPath}:{}),image:safeImage(data.image,data.sourceUrl)??images[0]??'',images,groupId:data.groupId,variantScope:data.variantScope,variantsComplete:data.variantsComplete,colorwayImages:data.colorwayImages?.map(g=>({color:g.color,colorId:g.colorId,images:dedupeSafeImages(g.images,data.sourceUrl,12)})),price:data.price,currency:data.currency??'',referencePrice,country:data.country||country,boxedWeight:data.boxedWeight??estimatedWeight,weightBasis:data.boxedWeight===undefined?'estimate':'store',sourceShippingUsd:statedShippingUsd??10,sourceShippingEstimated:statedShippingUsd===undefined,variants:(data.variants??[]).map(v=>({...v,id:v.id,label:v.label,size:v.size,sizeLabel:v.sizeLabel,...(v.sizeAlternates?{sizeAlternates:v.sizeAlternates}:{}),...(v.quantity===undefined?{}:{quantity:v.quantity}),...(v.quantityMoreThan===undefined?{}:{quantityMoreThan:v.quantityMoreThan}),color:v.color,available:v.available,...(v.availabilityKnown===undefined?{}:{availabilityKnown:v.availabilityKnown}),price:v.price,image:safeImage(v.image,data.sourceUrl),...(v.images?{images:dedupeSafeImages(v.images,data.sourceUrl,12)}:{})})),collectionIds,description:'',checkedAt:now,warnings:data.warnings,soldOut});
}

/** Keep a supported merchant link reviewable when its public importer is blocked. */
/** A store Atlas does not read (lib/importer/stores.ts manualEntryStoreRoots, Best Buy): the operator types the card in. */
export const manualStoreReviewReason='Ручной ввод: магазин не отдаёт данные — заполните название, цену, фото и варианты со страницы магазина';
export function isManualCatalogSource(url:string){
 try{return isManualEntryStoreHost(new URL(url).hostname)}catch{return false}
}
export function manualFallbackCatalogDraft(data:Extracted|undefined,sourceUrl:string,collectionIds:string[],country:string,now=Date.now(),failureMessage?:string,failureReason:CatalogDraft['importFailureReason']='unknown'):CatalogDraft{
 const host=new URL(sourceUrl).hostname.replace(/^www\./,'');
 const draft=importDraft({
  ...data,sourceUrl,brand:data?.brand??host,price:undefined,currency:'',
  variants:(data?.variants??[]).map(variant=>({...variant,price:undefined,available:false,availabilityKnown:false})),
  warnings:[...(data?.warnings??[]),'Автоимпорт не подтвердил данные магазина. Проверьте карточку вручную перед публикацией.'],
 },collectionIds,country,now);
 return catalogDraftSchema.parse({...draft,weightBasis:'estimate',reviewReasons:[isManualCatalogSource(sourceUrl)?manualStoreReviewReason:'Требуется ручная проверка цены, варианта и фото перед публикацией.'],lastCheckError:(failureMessage||'Магазин не подтвердил цену и наличие.').slice(0,500),importFailureReason:failureReason});
}

const generatedCatalogDescriptions = new Set([
  'Товар из каталога Atlas. Цена, выбранный вариант и наличие повторно проверяются в магазине перед добавлением в корзину.',
  'Товар из каталога Atlas. При добавлении Atlas сверяет цену и валюту с данными магазина, если они доступны.',
]);
export function cleanGeneratedCatalogDescription(value:string){
  const normalized=value.normalize('NFKC').replace(/^[\uFEFF\u200B\u200E\u200F\u2060]+/u,'').trim();
  // A few legacy drafts were saved with a stray leading Cyrillic “в” before
  // this generated copy. Treat only that exact whole-field variant as boilerplate.
  const withoutLegacyPrefix=normalized.replace(/^[вВ](?=Товар из каталога Atlas\.)/u,'');
  return generatedCatalogDescriptions.has(withoutLegacyPrefix)?'':value;
}

const customerLinkReviewReason='Добавлен после запроса покупателя — проверьте источник и опубликуйте вручную.';

/**
 * Turn the verified link-order snapshot into an operator-reviewable catalog
 * draft. It deliberately does not create a published snapshot: a customer
 * request is a useful demand signal, not editorial approval or a stock claim.
 */
export function customerLinkDraft(product:Product,source:Extracted,now=Date.now()):CatalogDraft{
  if(!product.sourceUrl)throw Error('Для каталога нужна ссылка на источник.');
  const category=catalogCategories.includes(product.category as typeof catalogCategories[number])
    ? product.category as typeof catalogCategories[number]
    : source.category??'Другое';
  const sourceImages=[...(source.images??[]),source.image??'',product.image].map(image=>safeImage(image,product.sourceUrl!)).filter((image):image is string=>Boolean(image)).slice(0,12);
  const variants=source.variants?.length
    ? source.variants
    : product.variants.map((label,index)=>({id:index===0?product.sourceVariantId:undefined,label,available:true}));
  const merged:Extracted={
    ...source,
    sourceUrl:product.sourceUrl,
    title:source.title??product.name,
    brand:source.brand??product.brand,
    category,
    image:sourceImages[0]??'',
    images:sourceImages,
    price:source.price??product.sourcePrice,
    currency:source.currency??product.sourceCurrency,
    boxedWeight:source.boxedWeight??product.boxedWeight,
    country:source.country??product.country,
    variants,
    warnings:[...source.warnings,customerLinkReviewReason],
  };
  const draft=importDraft(merged,[],product.country??merged.country??'',now);
  // A customer-entered weight is never authoritative; only a store-published one is.
  const weightBasis=source.boxedWeight!==undefined?'store':'estimate';
  return catalogDraftSchema.parse({...draft,weightBasis,sourceShippingUsd:product.sourceShippingUsd??10,sourceShippingEstimated:product.sourceShippingEstimated??true,description:cleanGeneratedCatalogDescription(product.description??''),reviewReasons:[customerLinkReviewReason]});
}
export function catalogIssues(draft:CatalogDraft,now=Date.now(),rates=tariff.rates){
  const issues:string[]=[];
  try{canonicalCatalogUrl(draft.sourceUrl)}catch{issues.push('Ссылка магазина')}
  if(!draft.name)issues.push('Название');
  if(!safeImage(draft.image,draft.sourceUrl))issues.push('Фото');
  if(!draft.price||draft.price<=0)issues.push('Цена');
  if(!currencies.includes(draft.currency)||!rates[draft.currency])issues.push('Валюта');
  else if(draft.price&&toUsd(draft.price,draft.currency,rates)>10000)issues.push('Стоимость выше лимита Atlas');
  if(!draft.country)issues.push('Страна отправки');
  if(!draft.variants.length)issues.push('Доступный вариант');
  if(draft.variants.some(variant=>!variant.label.trim()))issues.push('Название варианта');
  if(draft.variants.length&&!draft.variants.some(isOrderableVariant))issues.push('Подтвердите доступный вариант');
  if(draft.soldOut)issues.push('Нет доступных вариантов');
  // Options without a stock answer are sold subject to stock (owner, 27 October 2026); pendingCatalogIssues notes them.
  if(draft.lastCheckError)issues.push('Ошибка проверки магазина');
  if(draft.reviewReasons?.length)issues.push(...draft.reviewReasons);
  // The operator's own stock confirmation keeps a card current for one lifetime; the price keeps its own date (checkedAt).
  const confirmedFresh=draft.confirmedAt!==undefined&&draft.confirmedAt<=now&&now-draft.confirmedAt<catalogLifetime;
  if(!draft.checkedAt||draft.checkedAt>now||(now-draft.checkedAt>=catalogLifetime&&!confirmedFresh))issues.push('Обновите источник');
  return issues;
}


/**
 * What the store has not confirmed but a card can still be sold without (27 October 2026, owner: the catalog is a
 * showcase, the final truth comes at the order): the shown options are the confirmed ones, the card says other options
 * are checked when ordering, and the scheduler keeps rechecking it sooner. Price, photo, country and at least one
 * confirmed available option still block publication (automaticCatalogIssues).
 */
export function pendingCatalogIssues(draft:CatalogDraft){
 const pending:string[]=[];
 if(draft.variantsComplete!==true)pending.push('Магазин ещё не подтвердил полноту вариантов');
 if(draft.variants.some(v=>!v.id))pending.push('Не подтверждены точные доступные варианты');
 if(draft.variants.some(v=>v.availabilityKnown!==true))pending.push('Наличие части вариантов уточним перед выкупом');
 if(draft.variants.some(v=>!safeImage(v.image,draft.sourceUrl)&&!v.images?.some(image=>safeImage(image,draft.sourceUrl))))pending.push('Нет фотографии конкретного варианта');
 return pending;
}
/** Automatic publication is based on store evidence, never the editor's stock override. Only what blocks a sale. */
export function automaticCatalogIssues(draft:CatalogDraft,now=Date.now(),rates=tariff.rates){
 const issues=catalogIssues({...draft,reviewReasons:[]},now,rates);
 if(!draft.variants.some(isOrderableVariant))issues.push('Нет подтверждённого доступного варианта');
 if(draft.variants.some(v=>!v.price||v.price<=0||toUsd(v.price,draft.currency,rates)>10000))issues.push('Не подтверждена цена каждого варианта');
 const identities=draft.variants.map(v=>JSON.stringify([v.productId??'',v.id??'',v.sellerId??'',v.offerId??'']));
 if(new Set(identities).size!==identities.length)issues.push('Повторяются идентификаторы вариантов');
 if(draft.confirmedBy)issues.push('Ожидается подтверждение магазина');
 return [...new Set(issues)];
}
/** Exact groups deduplicate only in the same storefront/region/currency context. */
export function sameCatalogGroup(left:CatalogDraft,right:CatalogDraft){
 if(canonicalCatalogUrl(left.sourceUrl)===canonicalCatalogUrl(right.sourceUrl))return true;
 const a=new URL(left.sourceUrl),b=new URL(right.sourceUrl);
 if(left.groupId&&right.groupId&&left.variantScope==='group'&&right.variantScope==='group')return left.groupId===right.groupId&&a.host===b.host&&left.currency===right.currency&&left.country===right.country&&a.pathname.split('/')[1]===b.pathname.split('/')[1];
 return false;
}
/** Apply a server-imported observation; persistence is the caller's single authenticated CAS write. */
export function applyAutomaticCatalogImport(document:CatalogDocument,fresh:CatalogDraft,now=Date.now(),rates=tariff.rates,target?:CatalogEntry){
 // The public minimum is a group summary; each exact option retains its own price.
 const variants=fresh.variants.filter(isOrderableVariant);
 const prices=variants.map(v=>v.price).filter((p):p is number=>typeof p==='number'&&p>0);
 // One option the store confirms is the whole product: nothing else to be complete about.
 const single=fresh.variantsComplete!==false&&fresh.variants.length===1;
 const draft=catalogDraftSchema.parse({...fresh,variantsComplete:single?true:fresh.variantsComplete,variants,price:prices.length===variants.length&&prices.length?Math.min(...prices):fresh.price});
 let entry=target??document.entries.find(item=>sameCatalogGroup(item.draft,draft));
 if(!entry){if(document.entries.length>=catalogMaxEntries)throw Error(`В каталоге уже ${catalogMaxEntries} товаров.`);entry={id:'find-'+crypto.randomUUID(),draft,createdAt:now,origin:'operator-import',queueState:'queued',autoManaged:true};document.entries.push(entry)}
 else{const collections=[...new Set([...entry.draft.collectionIds,...draft.collectionIds])];entry.draft={...recheckedDraft(entry.draft,draft),collectionIds:collections,reviewReasons:[]};if(entry.queueState!=='archived')entry.autoManaged=true;}
 const issues=automaticCatalogIssues(entry.draft,now,rates);
 if(entry.queueState==='archived')return {id:entry.id,published:false,note:'Карточка скрыта редактором; автоматическая публикация отключена.'};
 const pending=issues.length?[]:pendingCatalogIssues(entry.draft);
 // A card with options still to confirm goes out when it claims no discount (a crossed-out price needs the whole group).
 // A published card takes such an answer only when it keeps every option the card showed: a partial answer must not
 // drop options, but a new price or a stock note on the same options is taken (PUMA never states stock).
 const shown=entry.published?.variants??[],drops=shown.some(old=>!entry!.draft.variants.some(item=>item.label===old.label));
 const keepPublished=Boolean(pending.length&&entry.published&&drops),strict=Boolean(entry.draft.referencePrice&&entry.draft.variantsComplete!==true);
 const publishable=!issues.length&&!keepPublished&&!strict,soldOut=isDefinitivelySoldOut(fresh);
 // A card published with options still to confirm is checked again soon, not after the full interval.
 entry.refresh={lastAttemptAt:now,lastSuccessAt:publishable||soldOut?now:entry.refresh?.lastSuccessAt,nextCheckAt:now+(publishable&&!pending.length?catalogRefreshInterval:catalogRefreshRetryBase),status:soldOut?'sold-out':publishable?'available':'unknown',availableVariantCount:entry.draft.variants.filter(isConfirmedVariantAvailable).length,lastError:(issues.length?issues:pending).join(' · ').slice(0,500)||undefined,consecutiveFailures:0};
 if(soldOut){hideSoldOutCatalogEntry(document,entry,now);entry.queueState='queued';}
 if(publishable){entry.published=structuredClone(entry.draft);entry.publishedAt=now;entry.queueState='published';delete entry.autoHiddenAt;delete entry.autoHideReason;}
 else{if(!entry.published)entry.queueState='queued';entry.draft.lastCheckError=entry.refresh.lastError;}
 if(keepPublished)return {id:entry.id,published:false,note:'Опубликованная карточка сохранена; новый ответ магазина неполный: '+pending.join(' · ')};
 return {id:entry.id,published:publishable,note:publishable?(pending.length?'Опубликовано; уточняем у магазина: '+pending.join(' · '):undefined):entry.refresh.lastError};
}

export function recheckedDraft(previous:CatalogDraft,store:CatalogDraft){
  // The operator's excluded colors and sizes stay off whatever the store returns; the card's price follows what is left.
  const excludedOptions=cleanExcludedOptions(previous.excludedOptions),kept=withoutExcludedOptions(store.variants,excludedOptions);
  const fresh=kept.length===store.variants.length?store:{...store,variants:kept,price:lowestVariantPrice(kept.filter(variant=>variant.available))??store.price};
  const reasons:string[]=[];
  if(previous.currency!==fresh.currency)reasons.push(`Валюта: ${previous.currency} → ${fresh.currency}`);
  if(previous.price!==fresh.price)reasons.push(`Цена: ${previous.price??'—'} → ${fresh.price??'—'} ${fresh.currency}`);
  const before=previous.variants.filter(v=>v.available).length,after=fresh.variants.filter(v=>v.available).length;
  if(before!==after)reasons.push(`Доступные варианты: ${before} → ${after}`);
  if(previous.soldOut!==fresh.soldOut)reasons.push(fresh.soldOut?'Товар закончился':'Товар снова доступен');
  // Editorial fields stay as the operator left them; the store's values are surfaced for review instead.
  const name=previous.name||fresh.name;
  if(fresh.name&&fresh.name!==name)reasons.push(`Название в магазине: ${fresh.name}`.slice(0,240));
  const storeWeight=fresh.weightBasis==='store'&&(previous.weightBasis==='store'||previous.weightBasis==='estimate');
  // A better estimate (from the item type) replaces an earlier estimate; an operator's weight always stays.
  const estimateWeight=fresh.weightBasis==='estimate'&&previous.weightBasis==='estimate';
  // The store's category follows the derived item type unless the editor chose one; an unknown type keeps the card's.
  const automatic=catalogCategoryIsAutomatic(previous),category=automatic&&fresh.facets?.type?fresh.category:previous.category;
  // Facets follow what the card keeps (excluded options gone, the editor's name and category), not the store's full answer.
  const brand=previous.brand||fresh.brand,aspects=fresh.aspects??previous.aspects,categoryPath=fresh.categoryPath??previous.categoryPath;
  const facets=fresh.facets?deriveCatalogFacets(catalogFacetInput({name,category,brand,categoryPath,aspects,variants:fresh.variants})):previous.facets;
  if(fresh.weightBasis==='store'&&fresh.boxedWeight!==previous.boxedWeight)reasons.push(`Вес магазина: ${previous.boxedWeight} → ${fresh.boxedWeight} кг${storeWeight?'':' (оставлен вес редактора)'}`);
  const image=previous.image||fresh.image,images=previous.images.length?previous.images:fresh.images;
  // A fresh store answer outranks the operator's own stock confirmation, so confirmedBy/confirmedAt are not carried over.
  return catalogDraftSchema.parse({...fresh,name,brand,category,categoryBasis:automatic?previous.categoryBasis:'operator',facets,aspects,categoryPath,country:previous.country||fresh.country,image,images,boxedWeight:storeWeight||estimateWeight?fresh.boxedWeight:previous.boxedWeight,weightBasis:storeWeight?'store':previous.weightBasis,referencePrice:fresh.referencePrice??previous.referencePrice,sourceShippingUsd:previous.sourceShippingUsd??10,sourceShippingEstimated:previous.sourceShippingEstimated??true,description:previous.description,collectionIds:previous.collectionIds,rank:previous.rank,reviewReasons:reasons,lastCheckError:undefined,confirmedBy:undefined,confirmedAt:undefined,excludedOptions});
}

export function catalogRefreshDueAt(entry:CatalogEntry){
  return entry.refresh?.nextCheckAt??(entry.draft.checkedAt+catalogRefreshInterval);
}

/**
 * Pick a bounded, merchant-fair batch. Only a published card (or one this job
 * hid while it was still in its published lifecycle) is watched; manually
 * hidden or re-queued drafts are deliberately left alone, including legacy
 * archived/queued entries that still carry an auto-hide marker.
 */
/** The scheduler checks a published card and an auto-hidden one it may bring back; never one an operator hid. */
export function isWatchedCatalogEntry(entry:CatalogEntry){return Boolean(entry.published||(entry.autoManaged&&entry.queueState==='queued')||(entry.autoHiddenAt&&(entry.queueState==='published'||entry.queueState===undefined)))}
export function dueCatalogEntries(document:CatalogDocument,now=Date.now(),limit=catalogRefreshBatchSize){
  const selected:CatalogEntry[]=[],hosts=new Set<string>();
  const candidates=document.entries
    .filter(entry=>isWatchedCatalogEntry(entry))
    // A manual-entry store never answers the scheduler; its card stays current by the operator's confirmation.
    .filter(entry=>!isManualCatalogSource(entry.draft.sourceUrl))
    .filter(entry=>catalogRefreshDueAt(entry)<=now)
    .sort((left,right)=>catalogRefreshDueAt(left)-catalogRefreshDueAt(right));
  for(const entry of candidates){
    let host:string;
    try{host=new URL(entry.draft.sourceUrl).hostname.toLowerCase().replace(/^www\./,'')}catch{continue}
    if(hosts.has(host))continue;
    hosts.add(host);selected.push(entry);
    if(selected.length>=Math.min(Math.max(1,limit),catalogRefreshBatchSize))break;
  }
  return selected;
}

/** A live customer import refreshes the card of the same page at most this often (the scheduler checks daily). */
export const catalogLiveRefreshGap=30*60*1000;
/**
 * Watched cards of the page a customer just loaded live, when their last confirmed check is older than the gap:
 * the customer's fresh answer becomes the card's (owner, 30 October 2026: the catalog said $43, the store $27).
 */
export function catalogEntriesForLiveSource(document:CatalogDocument,sourceUrl:string,now=Date.now(),confirmedSoldOut=false){
  let canonical:string;
  try{canonical=canonicalCatalogUrl(sourceUrl)}catch{return []}
  return document.entries.filter(entry=>{
    if(!isWatchedCatalogEntry(entry)||isManualCatalogSource(entry.draft.sourceUrl))return false;
    try{if(canonicalCatalogUrl(entry.draft.sourceUrl)!==canonical)return false}catch{return false}
    const lastCheck=entry.refresh?.lastSuccessAt??entry.draft.checkedAt;
    return confirmedSoldOut?Boolean(entry.published)&&lastCheck<=now:now-lastCheck>=catalogLiveRefreshGap;
  });
}

function resolveAvailabilityReports(document:CatalogDocument,ids:string|ReadonlySet<string>,now:number){
  document.availabilityReports=document.availabilityReports?.map(report=>
    !report.resolvedAt&&(typeof ids==='string'?report.productId===ids:ids.has(report.productId))?{...report,resolvedAt:now}:report);
}

function catalogStockIsExplicit(draft:CatalogDraft){
  return draft.variantsComplete===true&&draft.variants.length>0&&draft.variants.every(variant=>variant.availabilityKnown===true);
}

function isDefinitivelySoldOut(draft:CatalogDraft){
  return catalogStockIsExplicit(draft)&&draft.variants.every(variant=>!isOrderableVariant(variant));
}

function hideSoldOutCatalogEntry(document:CatalogDocument,entry:CatalogEntry,now:number){
  if(entry.published){delete entry.published;delete entry.publishedAt;entry.autoHiddenAt=now;entry.autoHideReason='source-sold-out'}
  else if(!isWatchedCatalogEntry(entry)){delete entry.autoHiddenAt;delete entry.autoHideReason}
  resolveAvailabilityReports(document,entry.id,now);
}

function refreshError(value:unknown){
  const message=value instanceof Error?value.message:String(value);
  return message.replace(/[\r\n\t]+/g,' ').trim().slice(0,500)||'Магазин не подтвердил данные.';
}

export type ScheduledRefreshOutcome='available'|'sold-out'|'unknown'|'failed'|'skipped';

/**
 * Apply a successful source observation without deleting editorial data. A
 * public snapshot changes only when the source supplied a complete, explicit
 * option matrix. A definitive all-sold-out matrix unpublishes the card but
 * keeps its draft so a later source recovery can restore it.
 */
export function applyScheduledCatalogRefresh(current:CatalogDocument,id:string,fresh:CatalogDraft,now=Date.now(),rates=tariff.rates):{document:CatalogDocument;outcome:ScheduledRefreshOutcome}{
  const next=structuredClone(current),entry=next.entries.find(item=>item.id===id);
  if(!entry)return {document:catalogDocumentSchema.parse(next),outcome:'skipped'};
  if(entry.autoManaged&&fresh.variants.some(isOrderableVariant)){const outcome=applyAutomaticCatalogImport(next,fresh,now,rates,entry);next.revision++;return {document:catalogDocumentSchema.parse(next),outcome:outcome.published?'available':'unknown'};}
  const checked=recheckedDraft(entry.draft,fresh);
  const changes=(checked.reviewReasons??[]).join(' · ').slice(0,500)||undefined;
  const candidate=catalogDraftSchema.parse({...checked,reviewReasons:[],lastCheckError:undefined});
  const availableVariantCount=fresh.variants.filter(variant=>variant.available&&variant.availabilityKnown!==false).length;
  const unknownVariantCount=fresh.variants.filter(variant=>variant.availabilityKnown===false).length;
  const hasExplicitMatrix=fresh.variants.length>0;
  const successBase:CatalogRefresh={
    ...entry.refresh,lastAttemptAt:now,lastSuccessAt:now,nextCheckAt:now+catalogRefreshInterval,
    consecutiveFailures:0,availableVariantCount,lastChange:changes,lastError:undefined,
  };
  if(!hasExplicitMatrix||fresh.variantsComplete===false){
    entry.refresh={...successBase,status:'unknown',lastError:'Магазин не отдал подтверждённую матрицу вариантов.'};
    entry.draft.lastCheckError=entry.refresh.lastError;
    next.revision++;
    return {document:catalogDocumentSchema.parse(next),outcome:'unknown'};
  }
  if(unknownVariantCount){
    const message='Магазин не отдал подтверждённую матрицу наличия — опубликованный снимок сохранён до следующей проверки.';
    entry.refresh={...successBase,status:'unknown',lastError:message};
    entry.draft.lastCheckError=message;
    next.revision++;
    return {document:catalogDocumentSchema.parse(next),outcome:'unknown'};
  }
  if(!availableVariantCount){
    entry.draft=candidate;
    entry.refresh={...successBase,status:'sold-out'};
    hideSoldOutCatalogEntry(next,entry,now);
    next.revision++;
    return {document:catalogDocumentSchema.parse(next),outcome:'sold-out'};
  }
  const publishable=!(entry.autoManaged?automaticCatalogIssues(candidate,now,rates):catalogIssues(candidate,now,rates)).length;
  if(!publishable){
    entry.refresh={...successBase,status:'unknown',lastError:'Магазин отдал неполные данные для безопасного обновления карточки.'};
    entry.draft.lastCheckError=entry.refresh.lastError;
    next.revision++;
    return {document:catalogDocumentSchema.parse(next),outcome:'unknown'};
  }
  entry.draft=candidate;
  entry.refresh={...successBase,status:'available'};
  if(isWatchedCatalogEntry(entry)){
    entry.published=structuredClone(candidate);entry.publishedAt=now;entry.queueState='published';delete entry.autoHiddenAt;delete entry.autoHideReason;
  }else{delete entry.autoHiddenAt;delete entry.autoHideReason}
  resolveAvailabilityReports(next,id,now);
  next.revision++;
  return {document:catalogDocumentSchema.parse(next),outcome:'available'};
}

/** Only an explicit result covering the whole listing can turn an unsuccessful import into a stock observation. */
function recordCatalogRefreshFailure(document:CatalogDocument,entry:CatalogEntry,error:unknown,now:number){
  const lastError=refreshError(error);
  if(isConfirmedEbaySoldOut(error)){
    entry.draft.variants=entry.draft.variants.map(variant=>({...variant,available:false,availabilityKnown:true,quantity:undefined,quantityMoreThan:undefined}));
    entry.draft.soldOut=true;
    entry.draft.lastCheckError=lastError;
    entry.refresh={...entry.refresh,status:'sold-out',lastError,lastAttemptAt:now,lastSuccessAt:now,nextCheckAt:now+catalogRefreshInterval,availableVariantCount:0,consecutiveFailures:0};
    hideSoldOutCatalogEntry(document,entry,now);
    return 'sold-out' as const;
  }
  const consecutiveFailures=Math.min(100,(entry.refresh?.consecutiveFailures??0)+1);
  const retry=Math.min(catalogRefreshInterval,catalogRefreshRetryBase*2**Math.min(5,consecutiveFailures-1));
  entry.refresh={...entry.refresh,lastAttemptAt:now,nextCheckAt:now+retry,status:'failed',lastError,consecutiveFailures};
  entry.draft.lastCheckError=lastError;
  return 'failed' as const;
}

export function markCatalogRefreshFailed(current:CatalogDocument,id:string,error:unknown,now=Date.now()):{document:CatalogDocument;outcome:ScheduledRefreshOutcome}{
  const next=structuredClone(current),entry=next.entries.find(item=>item.id===id);
  if(!entry)return {document:catalogDocumentSchema.parse(next),outcome:'skipped'};
  const outcome=recordCatalogRefreshFailure(next,entry,error,now);
  next.revision++;
  return {document:catalogDocumentSchema.parse(next),outcome};
}

export type CatalogRecheckOutcome={id:string;status:'checked'|'review'|'sold-out'|'failed'|'missing';message?:string};
export type CatalogRecheckPatch={
  fromRevision:number;
  revision:number;
  entries:CatalogEntry[];
  availabilityReports?:CatalogDocument['availabilityReports'];
};

/** Recheck the selected entry in place. The caller saves the batch at the revision the operator reviewed. */
export function applyCatalogRecheck(
  document:CatalogDocument,
  entry:CatalogEntry,
  observation:{draft:CatalogDraft}|{error:unknown;reason?:CatalogDraft['importFailureReason']},
  now=Date.now(),
  rates=tariff.rates,
):CatalogRecheckOutcome{
  const {id}=entry;
  if('error' in observation){
    const status=recordCatalogRefreshFailure(document,entry,observation.error,now);
    entry.draft.importFailureReason=observation.reason;
    return {id,status,message:entry.refresh?.lastError};
  }

  const fresh=observation.draft,explicitStock=catalogStockIsExplicit(fresh);
  if(entry.autoManaged&&entry.queueState!=='archived'){
    const result=applyAutomaticCatalogImport(document,fresh,now,rates,entry);
    if(entry.refresh?.status==='sold-out')return {id,status:'sold-out',message:'Магазин подтвердил отсутствие товара.'};
    if(explicitStock)resolveAvailabilityReports(document,id,now);
    if(!result.published||result.note)return {id,status:'review',message:result.note??'Проверьте данные карточки.'};
    return {id,status:'checked'};
  }

  // Incomplete merchant data must not replace the operator's price or options or dismiss a customer's report.
  const soldOut=explicitStock&&!fresh.variants.some(isOrderableVariant);
  const hasPrice=Boolean(fresh.price&&rates[fresh.currency]);
  if(!explicitStock||(!soldOut&&!hasPrice)){
    const message='Магазин отдал неполные данные о цене или наличии. Сохранённые цена и варианты оставлены для проверки.';
    entry.draft.lastCheckError=message;
    entry.draft.importFailureReason='incomplete';
    entry.refresh={...entry.refresh,status:'unknown',lastError:message,lastAttemptAt:now,nextCheckAt:now+catalogRefreshRetryBase,consecutiveFailures:0};
    return {id,status:'review',message};
  }

  const observationWithPrice=hasPrice?fresh:{...fresh,price:entry.draft.price,currency:entry.draft.currency,checkedAt:entry.draft.checkedAt};
  const checked=recheckedDraft(entry.draft,observationWithPrice);
  entry.draft=checked;
  entry.refresh={
    status:soldOut?'sold-out':'available',lastAttemptAt:now,lastSuccessAt:now,nextCheckAt:now+catalogRefreshInterval,
    consecutiveFailures:0,availableVariantCount:fresh.variants.filter(isOrderableVariant).length,
    lastChange:checked.reviewReasons?.join(' · ').slice(0,500)||undefined,
  };
  if(soldOut){
    entry.draft.soldOut=true;
    hideSoldOutCatalogEntry(document,entry,now);
    return {id,status:'sold-out',message:'Магазин подтвердил отсутствие товара.'};
  }
  resolveAvailabilityReports(document,id,now);
  const issues=catalogIssues(checked,now,rates);
  return issues.length?{id,status:'review',message:issues.join('; ').slice(0,500)}:{id,status:'checked'};
}

/**
 * A customer's stock answer about a catalog card, checked against the card. Since 8 December 2026 it is stored outside
 * the catalog document (lib/market/catalog-signals-server.ts) and the catalog is not rewritten for it.
 */
export function catalogAvailabilityReport(document:Readonly<CatalogDocument>,input:{productId:string;sourceUrl:string;answer:'available'|'unavailable';variant?:string;reporterId:string},now=Date.now()):CatalogAvailabilityReport{
  const entry=document.entries.find(item=>item.id===input.productId);
  if(!entry||canonicalCatalogUrl(entry.draft.sourceUrl)!==canonicalCatalogUrl(input.sourceUrl))throw Error('Товар каталога не найден.');
  return catalogAvailabilityReportSchema.parse({id:crypto.randomUUID(),...input,sourceUrl:entry.draft.sourceUrl,createdAt:now});
}
/** Answers kept in the document before 8 December 2026 first, then the stored open ones; the newest 300 travel. */
export function withAvailabilityReports(document:Readonly<CatalogDocument>,open:readonly CatalogAvailabilityReport[]):CatalogDocument{
  const byId=new Map<string,CatalogAvailabilityReport>();
  for(const report of [...(document.availabilityReports??[]),...open])if(!byId.has(report.id))byId.set(report.id,report);
  const next:CatalogDocument={...document};delete next.availabilityReports;
  if(byId.size)next.availabilityReports=[...byId.values()].sort((a,b)=>b.createdAt-a.createdAt).slice(0,300);
  return next;
}
/**
 * An open "unavailable" answer flags its card for the operator, as the stored review reason used to: publication
 * waits until a store check, a confirmation or an edit. Applied to the operator's view only; the input is not changed.
 */
export function withCustomerReportReasons(document:CatalogDocument):CatalogDocument{
  const flagged=new Set((document.availabilityReports??[]).filter(report=>!report.resolvedAt&&report.answer==='unavailable').map(report=>report.productId));
  if(!flagged.size)return document;
  return {...document,entries:document.entries.map(entry=>{
    if(!flagged.has(entry.id)||entry.draft.reviewReasons?.includes(customerUnavailableReason))return entry;
    return {...entry,draft:{...entry.draft,reviewReasons:[...(entry.draft.reviewReasons??[]),customerUnavailableReason].slice(0,10)}};
  })};
}
/** A customer link draft nobody has acted on yet: since 8 December 2026 such drafts live outside the catalog. */
export function isWaitingCustomerLink(entry:CatalogEntry){
  return entry.origin==='customer-link'&&!entry.published&&entry.queueState==='queued'&&!entry.autoManaged&&!entry.autoHiddenAt;
}
export function publicCatalog(document:Readonly<CatalogDocument>,pricing:Pricing,now=Date.now()){
  const products:MerchantFind[]=document.entries.flatMap(entry=>{
    const d=entry.published;if(!d)return [];
    const issues=catalogIssues(d,now,pricing.rates);
    const freshnessOnly=issues.every(issue=>['Обновите источник','Ошибка проверки магазина','Наличие не подтверждено магазином'].includes(issue));
    if(issues.length&&!freshnessOnly)return [];
    const priceNeedsConfirmation=issues.length>0;
    const variants=d.variants.filter(v=>v.available&&v.availabilityKnown!==false).map(v=>v.label);
    const sourceImages=dedupeSafeImages([d.image,...d.images,...d.variants.map(variant=>variant.image??'')],d.sourceUrl,12);
    const sourceVariants=d.variants.map(variant=>{
      const image=safeImage(variant.image,d.sourceUrl);
      return {
        ...variant,
        ...(image?{image}:{image:undefined}),
        ...(priceNeedsConfirmation?{available:true,availabilityKnown:false,price:undefined}:{}),
      };
    });
    const hasRecordedPrice=typeof d.price==='number'&&d.price>0&&Boolean(pricing.rates[d.currency]);
    const recordedUsd=hasRecordedPrice?toUsd(d.price!,d.currency,pricing.rates):undefined;
    const sourceShippingUsd=d.sourceShippingUsd??10,sourceShippingEstimated=d.sourceShippingEstimated??true;
    return [{id:entry.id,name:d.name,brand:d.brand,category:d.category,store:new URL(d.sourceUrl).hostname.replace(/^www\./,''),observedOn:new Date(d.checkedAt).toISOString().slice(0,10),usd:recordedUsd??1,sourcePrice:hasRecordedPrice?d.price:undefined,sourceCurrency:hasRecordedPrice?d.currency:undefined,referenceUsd:(!priceNeedsConfirmation||(hasRecordedPrice&&d.currency==='USD'))&&d.referencePrice&&d.referencePrice>d.price!?toUsd(d.referencePrice,d.currency,pricing.rates):undefined,image:sourceImages[0]??'',sourceImages,sourceVariants,sourceColorwayImages:d.colorwayImages?.map(g=>({color:g.color,colorId:g.colorId,images:dedupeSafeImages(g.images,d.sourceUrl,12)})),sourceUrl:d.sourceUrl,sourceGroupId:d.groupId,sourceVariantScope:d.variantScope,sourceVariantsComplete:d.variantsComplete,description:cleanGeneratedCatalogDescription(d.description),country:d.country,boxedWeight:d.boxedWeight,weight:paddedWeight(d.boxedWeight),variants:priceNeedsConfirmation?['Уточнить вариант в магазине']:variants.length?variants:['Уточнить вариант в магазине'],sourceShipping:sourceShippingUsd,sourceShippingUsd,sourceShippingCurrency:'USD',sourceShippingEstimated,shippingKnown:!sourceShippingEstimated,sourceExpiresAt:Math.max(d.checkedAt,d.confirmedAt??0)+catalogLifetime,sourceCheckedAt:d.checkedAt,collectionIds:d.collectionIds,priceNeedsConfirmation,...(entry.publishedAt??entry.createdAt?{addedAt:entry.publishedAt??entry.createdAt}:{}),...(d.rank===undefined?{}:{rank:d.rank}),...(d.confirmedAt===undefined?{}:{confirmedAt:d.confirmedAt}),...(d.facets?{facets:d.facets}:{})}];
  });
  const collections=document.collections.filter(c=>c.visible).sort((a,b)=>a.position-b.position).map(c=>({...c,productIds:products.filter(p=>p.collectionIds?.includes(c.id)).map(p=>p.id)})).filter(c=>c.productIds.length);
  // «Топ-цена»: the best ~12 % of the catalogue by discount × savings, ranked within each category (lib/market/top-deal.ts);
  // a dated or unconfirmed price is never a candidate (it still counts towards the 12 %).
  const top=topDealIds(products.map(p=>{const savingsUsd=topDealPriceFresh(p,now)&&p.referenceUsd&&p.referenceUsd>p.usd?p.referenceUsd-p.usd:0;return {id:p.id,category:p.category,savingsUsd,discount:p.referenceUsd&&savingsUsd>0?Math.round(savingsUsd/p.referenceUsd*100):0}}));
  return {products:top.size?products.map(p=>top.has(p.id)?{...p,topDeal:true as const}:p):products,collections};
}

export type CatalogCommand=
  |{kind:'edit';id:string;draft:CatalogDraft}
  |{kind:'publish';ids:string[]}
  /** The operator confirmed stock themselves (for example by opening the store page) and publishes without a store response. */
  |{kind:'confirm';ids:string[]}
  |{kind:'hide';ids:string[]}
  |{kind:'delete-drafts';ids:string[]}
  |{kind:'collection';collection:CatalogCollection};

/**
 * The operator's own stock confirmation: every listed option becomes a known stock state and the check
 * errors are cleared. The price was not re-read, so `checkedAt` (the date of the price) stays as it was:
 * `catalogIssues` treats the card as current for one lifetime from `confirmedAt`, and the storefront keeps
 * printing the price with its date. Publication still has to pass the same review as `publish`, so a
 * card without a price or a photo stays unpublished.
 */
function confirmedDraft(draft:CatalogDraft,now:number):CatalogDraft{
  return {
    ...draft,soldOut:false,reviewReasons:[],lastCheckError:undefined,importFailureReason:undefined,
    variants:draft.variants.map(variant=>({...variant,available:variant.available!==false,availabilityKnown:true})),
    confirmedBy:'operator',confirmedAt:now,
  };
}

export function catalogPublicationIssues(entry:Pick<CatalogEntry,'draft'|'autoManaged'>,kind:'publish'|'confirm',now=Date.now(),rates=tariff.rates){
  if(entry.autoManaged){
    if(kind==='confirm')return ['Наличие этой карточки подтверждает магазин. Проверьте источник.'];
    return automaticCatalogIssues(entry.draft,now,rates);
  }
  return catalogIssues(kind==='confirm'?confirmedDraft(entry.draft,now):entry.draft,now,rates);
}

/** With a `report`, publish/confirm publish every card that passes review and list the rest in `skipped`; without it, the first problem throws. */
export function changeCatalog(current:CatalogDocument,command:CatalogCommand,now=Date.now(),pricing:Pricing=tariff,report?:{published:number;skipped:string[];skippedIds?:string[]}):CatalogDocument{
  const next=structuredClone(current);
  if(command.kind==='collection'){
    const value=collectionSchema.parse(command.collection),index=next.collections.findIndex(c=>c.id===value.id);
    if(index<0){
      if(next.collections.length>=catalogMaxCollections)throw Error(`Можно создать до ${catalogMaxCollections} подборок.`);
      next.collections.push(value);
    }else next.collections[index]=value;
  }else if(command.kind==='edit'){
    const entry=next.entries.find(e=>e.id===command.id);if(!entry)throw Error('Товар не найден');
    const draft=catalogDraftSchema.parse(command.draft);
    // Source identity and observation time come only from server imports.
    draft.sourceUrl=entry.draft.sourceUrl;draft.checkedAt=entry.draft.checkedAt;draft.soldOut=entry.draft.soldOut&&!entry.draft.variants.some(variant=>variant.availabilityKnown===false);draft.reviewReasons=[];draft.lastCheckError=undefined;
    // The operator's stock confirmation is server-recorded too: an edit neither grants nor removes it.
    draft.confirmedBy=entry.draft.confirmedBy;draft.confirmedAt=entry.draft.confirmedAt;
    // Weight provenance is server-owned: a changed weight is the operator's and outranks later store refreshes.
    draft.weightBasis=draft.boxedWeight!==entry.draft.boxedWeight?'operator':entry.draft.weightBasis;
    // Category provenance and facets are server-owned too: a changed category is the editor's; facets follow the edited card.
    draft.categoryBasis=draft.category!==entry.draft.category||!catalogCategoryIsAutomatic(entry.draft)?'operator':entry.draft.categoryBasis;
    draft.aspects=entry.draft.aspects;draft.categoryPath=entry.draft.categoryPath;
    draft.image=safeImage(draft.image,draft.sourceUrl)??'';
    draft.images=draft.images.map(i=>safeImage(i,draft.sourceUrl)).filter((i):i is string=>!!i);
    if(draft.collectionIds.some(id=>!next.collections.some(c=>c.id===id)))throw Error('Подборка не найдена');
    if(entry.autoManaged){for(const key of ['price','currency','variants','groupId','variantScope','variantsComplete','checkedAt','image','images','colorwayImages','reviewReasons','lastCheckError','soldOut'] as const)Object.assign(draft,{[key]:entry.draft[key]});}
    // Excluded colors and sizes narrow even a store-kept card: its options leave the draft and the shown card at once and
    // stay off after refreshes. One taken back returns with the next store check (the draft no longer holds its options).
    draft.excludedOptions=cleanExcludedOptions(draft.excludedOptions);
    const kept=withoutExcludedOptions(draft.variants,draft.excludedOptions);
    if(draft.variants.length&&!kept.length)throw Error('Нельзя убрать все цвета и размеры — оставьте хотя бы один вариант.');
    if(kept.length!==draft.variants.length){draft.variants=kept;if(entry.autoManaged)draft.price=lowestVariantPrice(kept)??draft.price}
    if(entry.published&&draft.excludedOptions){
      const shown=withoutExcludedOptions(entry.published.variants,draft.excludedOptions);
      if(!shown.length){delete entry.published;delete entry.publishedAt;entry.queueState='queued'}
      else if(shown.length!==entry.published.variants.length)entry.published={...entry.published,variants:shown,excludedOptions:draft.excludedOptions,...(entry.autoManaged?{price:lowestVariantPrice(shown)??entry.published.price}:{}),...(entry.published.facets?{facets:deriveCatalogFacets(catalogFacetInput({...entry.published,variants:shown}))}:{})};
    }
    draft.facets=deriveCatalogFacets(catalogFacetInput(draft));
    entry.draft=draft;
    // The showcase position is ordering, not a claim about the product, so a published card takes it at once.
    if(entry.published){if(draft.rank===undefined)delete entry.published.rank;else entry.published.rank=draft.rank}
  }else if(command.kind==='delete-drafts'){
    const removed=new Set(command.ids),entriesById=new Map(next.entries.map(entry=>[entry.id,entry]));
    for(const id of removed){
      const entry=entriesById.get(id);if(!entry)throw Error('Товар не найден');
      if(entry.published)throw Error('Опубликованный товар сначала уберите из публичного каталога.');
      if(isBundledCatalogEntry(id))throw Error('Встроенный товар нельзя удалить; его можно только скрыть.');
    }
    next.entries=next.entries.filter(entry=>!removed.has(entry.id));
    next.availabilityReports=next.availabilityReports?.filter(report=>!removed.has(report.productId));
  }else{
    const entriesById=new Map(next.entries.map(entry=>[entry.id,entry])),resolved=new Set<string>();
    for(const id of new Set(command.ids)){
      const entry=entriesById.get(id);if(!entry)throw Error('Товар не найден');
      // A manual hide outranks an earlier auto-hide, so the scheduler stops watching the card.
      if(command.kind==='hide'){entry.autoManaged=false;delete entry.published;delete entry.publishedAt;delete entry.autoHiddenAt;delete entry.autoHideReason;entry.queueState='archived';resolved.add(id);continue}
      const issues=catalogPublicationIssues(entry,command.kind,now,pricing.rates);
      if(issues.length){
        const text=`${entry.draft.name||'Товар'}: ${issues.join(', ')}`;
        if(!report)throw Error(text);
        report.skipped.push(text);
        report.skippedIds?.push(id);
        continue;
      }
      const draft=command.kind==='confirm'?confirmedDraft(entry.draft,now):entry.draft;
      entry.draft=draft;
      entry.published=structuredClone(draft);entry.publishedAt=now;entry.queueState='published';delete entry.autoHiddenAt;delete entry.autoHideReason;
      if(command.kind==='confirm')resolved.add(id);
      if(report)report.published++;
    }
    if(resolved.size)resolveAvailabilityReports(next,resolved,now);
    if(report&&!report.published&&report.skipped.length)throw Error(report.skipped.slice(0,5).join('; ')+(report.skipped.length>5?` и ещё ${report.skipped.length-5}`:''));
  }
  next.revision++;return catalogDocumentSchema.parse(next);
}

// ---------- Facet backfill (cards published before facets existed, or derived by an older rule set) ----------

/** Cards a background run may re-read from the store when their stored data says too little; the rest are derived offline. */
export const catalogFacetNetworkBatch=5;
/** Cards a run derives from stored data (about 2-4 ms of CPU each, more for cards with many options). */
export const catalogFacetOfflineBatch=120;
const staleFacets=(draft?:CatalogDraft)=>Boolean(draft&&(!draft.facets||draft.facets.v<catalogFacetsVersion));
/** The card (or its public copy) has no facets yet, or facets from an older derivation. */
export function catalogEntryNeedsFacets(entry:CatalogEntry){return staleFacets(entry.draft)||staleFacets(entry.published)}
/** Too little to filter by: no item type, or no "for whom" on clothes, shoes and accessories. */
export function poorCatalogFacets(facets:CatalogFacets){
  if(!facets.type)return true;
  return !facets.department&&['Обувь','Одежда','Аксессуары'].includes(categoryFromFacets(facets,''));
}
/** Which cards a run derives from stored data and which (eBay, too little data) it re-reads from the store first. */
export function planCatalogFacetBackfill(document:CatalogDocument,networkLimit=catalogFacetNetworkBatch,offlineLimit=catalogFacetOfflineBatch){
  const offline:string[]=[],network:string[]=[];
  for(const entry of document.entries){
    if(offline.length>=offlineLimit)break;
    if(!catalogEntryNeedsFacets(entry))continue;
    const poor=poorCatalogFacets(deriveCatalogFacets(catalogFacetInput(entry.published??entry.draft)));
    if(poor&&isEbaySource(entry.draft.sourceUrl)&&!entry.draft.aspects?.length){if(network.length<networkLimit)network.push(entry.id);continue}
    offline.push(entry.id);
  }
  return {offline,network};
}
type FacetSource={aspects?:{name:string;value:string}[];categoryPath?:string;category?:string};
/**
 * Facets for one stored snapshot; may also correct its category (unless the editor chose it or it is a bundled card) and
 * an estimated weight. Price, publication, rank, collections and every operator edit stay as they are.
 */
function backfilledSnapshot(draft:CatalogDraft,keepCategory:boolean,store?:FacetSource,derived=new Map<string,CatalogFacets>()):CatalogDraft{
  const aspects=draft.aspects??store?.aspects?.slice(0,24),categoryPath=draft.categoryPath??(store?.categoryPath?.slice(0,300)||undefined);
  // The public copy is usually the draft as published: derive once for both.
  const input=catalogFacetInput({...draft,aspects,categoryPath}),key=JSON.stringify(input);
  const facets=derived.get(key)??deriveCatalogFacets(input);derived.set(key,facets);
  const automatic=catalogCategoryIsAutomatic(draft),fixed=keepCategory||!automatic?draft.category:asCatalogCategory(categoryFromFacets(facets,facets.type?draft.category:asCatalogCategory(store?.category,draft.category)),draft.category);
  const typed=weightForFacets(facets),moved=fixed!==draft.category;
  const kg=draft.weightBasis==='estimate'?typed??(moved?estimateBoxedWeight(fixed,draft.name).kg:undefined):undefined;
  // An editor's category from before facets keeps its provenance once the card has facets.
  return {...draft,facets,category:fixed,...(automatic?{}:{categoryBasis:'operator' as const}),...(aspects?.length?{aspects}:{}),...(categoryPath?{categoryPath}:{}),...(kg!==undefined?{boxedWeight:kg}:{})};
}
/**
 * Apply one backfill run to a document in place: the planned cards get current facets (from the store answer when one
 * was read for them). Returns how many cards changed; the revision moves only when something did.
 */
export function applyCatalogFacetBackfill(document:CatalogDocument,ids:string[],store:Map<string,FacetSource>=new Map()){
  let changed=0;
  for(const id of ids){
    const entry=document.entries.find(item=>item.id===id);
    if(!entry||!catalogEntryNeedsFacets(entry))continue;
    const keepCategory=entry.origin==='bundled'||isBundledCatalogEntry(entry.id),source=store.get(id);
    const before=JSON.stringify([entry.draft,entry.published]),derived=new Map<string,CatalogFacets>();
    entry.draft=catalogDraftSchema.parse(backfilledSnapshot(entry.draft,keepCategory,source,derived));
    if(entry.published)entry.published=catalogDraftSchema.parse(backfilledSnapshot(entry.published,keepCategory,source,derived));
    if(JSON.stringify([entry.draft,entry.published])!==before)changed++;
  }
  if(changed)document.revision++;
  return changed;
}
