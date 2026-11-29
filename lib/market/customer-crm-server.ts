import {telegramConsentSubject} from '../auth/server';
import {telegramPublicProfile,verifiedTelegramProfile} from '../auth/telegram-contact';
import {validateManualSourceUrl} from '../importer/fetch';
import {variantSourceUrl} from '../importer/link-selection';
import type {Product} from './domain';
import {loadPublicCatalog} from './public-catalog-server';
import {database} from './server';

const lookbackMs=30*24*60*60*1000;
const catalogHref=(id:string)=>'/catalog/p/'+encodeURIComponent(id);

function merchantUrl(value:string|null|undefined) {
  if (!value||value.length>3000) return null;
  try {return validateManualSourceUrl(value).href} catch {return null}
}

export function crmMerchantItemUrl(product:Pick<Product,'sourceUrl'|'sourceVariantId'|'sourceVariants'>,variant:string) {
  const source=merchantUrl(product.sourceUrl);
  if (!source) return null;
  const options=product.sourceVariants??[];
  const matches=options.filter(option=>product.sourceVariantId?option.id===product.sourceVariantId:option.label===variant);
  const option=matches.length===1 ? matches[0] : product.sourceVariantId ? {id:product.sourceVariantId} : undefined;
  return merchantUrl(variantSourceUrl(source,option))??source;
}

export async function customerOrderApprovals(accountId:string) {
  const rows=(await database().prepare('SELECT batch_id,operator_confirmed_at FROM market_order_requests WHERE account_id=?')
    .bind(accountId).all<{batch_id:string;operator_confirmed_at:number|null}>()).results;
  return new Map(rows.map(row=>[row.batch_id,row.operator_confirmed_at]));
}

async function verifiedCheckoutSubject(accountId:string) {
  const row=await database().prepare(`SELECT r.telegram_subject AS subject
    FROM market_order_requests r JOIN market_accounts a ON a.user_id=r.account_id
    WHERE r.account_id=? AND r.confirmed_at IS NOT NULL AND r.telegram_subject IS NOT NULL
      AND r.contact_proof_at=COALESCE(json_extract(a.state,'$.launchContact.savedAt'),0)
      AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE subject=r.telegram_subject)
      AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE user_id=r.account_id AND subject LIKE 'tg:%')
    ORDER BY r.confirmed_at DESC,r.id DESC LIMIT 1`).bind(accountId).first<{subject:string}>();
  return row?.subject??null;
}

export async function customerTelegramContact(accountId:string) {
  const subject=await telegramConsentSubject(accountId)??(!accountId.startsWith('tg:')?await verifiedCheckoutSubject(accountId):null);
  if (!subject||!/^tg:\d{1,20}$/.test(subject)) return null;
  const profile=await verifiedTelegramProfile(database(),subject);
  return {subject,name:profile?.name??null,username:profile?.username??null,url:telegramPublicProfile(profile?.username)};
}

export async function crmCatalogProductLookup() {
  // Same publication rules as the public product page.
  try {return (await loadPublicCatalog({backfill:false})).catalog.product} catch {return ()=>undefined}
}

export function crmCatalogItemUrl(id:string,lookup:Awaited<ReturnType<typeof crmCatalogProductLookup>>) {
  return lookup(id)?catalogHref(id):null;
}

export function crmEngagementProducts(items:readonly {id:string;count:number}[],lookup:Awaited<ReturnType<typeof crmCatalogProductLookup>>) {
  return items.map(item=>{
    const product=lookup(item.id);
    return {id:item.id,count:item.count,name:product?.name??item.id,url:product?catalogHref(item.id):null};
  });
}

export async function customerCartActivity(accountId:string,now=Date.now()) {
  const row=await database().prepare(`SELECT COUNT(*) FILTER (WHERE kind='cart-add') AS adds,MAX(created_at) AS lastAt
    FROM market_customer_activity WHERE account_id=? AND created_at BETWEEN ? AND ?`)
    .bind(accountId,now-lookbackMs,now).first<{adds:number;lastAt:number|null}>();
  return {cartAdds:row?.adds??0,lastAt:row?.lastAt??null};
}

const recentOrders=`WITH lines AS (
  SELECT a.user_id AS account_id,
    COALESCE(NULLIF(json_extract(o.value,'$.batchId'),''),json_extract(o.value,'$.id')) AS batch_id,
    json_extract(o.value,'$.product.id') AS product_id,
    json_extract(o.value,'$.product.name') AS name,
    json_extract(o.value,'$.product.sourceUrl') AS source,
    COALESCE(json_extract(o.value,'$.quantity'),1) AS quantity,
    COALESCE(json_extract(o.value,'$.checkoutSnapshot.total'),json_extract(o.value,'$.quote.total')) AS total,
    COALESCE(json_extract(o.value,'$.checkoutSnapshot.goods'),json_extract(o.value,'$.quote.merchandise')) AS goods
  FROM market_accounts a,json_each(CASE WHEN json_valid(a.state) THEN a.state ELSE '{}' END,'$.orders') o
  WHERE a.updated_at>=? AND json_extract(o.value,'$.createdAt') BETWEEN ? AND ?
    AND COALESCE(json_extract(o.value,'$.cancelled'),0)=0
)`;

export async function storefrontCommerce(now=Date.now()) {
  const db=database(), since=now-lookbackMs;
  const [ordered,baskets,products]=await Promise.all([
    db.prepare(recentOrders+`, batches AS (
      SELECT SUM(quantity) AS units,SUM(total) AS amount,SUM(goods) AS goods,
        SUM(CASE WHEN goods IS NOT NULL THEN quantity ELSE 0 END) AS priced_units
      FROM lines GROUP BY account_id,batch_id
    ) SELECT COUNT(*) AS orders,COALESCE(SUM(units),0) AS units,AVG(amount) AS averageOrderTotal,
      1.0*SUM(goods)/NULLIF(SUM(priced_units),0) AS averageItemPrice FROM batches`)
      .bind(since,since,now).first<{orders:number;units:number;averageOrderTotal:number|null;averageItemPrice:number|null}>(),
    db.prepare(`SELECT COUNT(*) AS openCarts,AVG(total) AS averageCartTotal FROM (
      SELECT SUM(json_extract(line.value,'$.quote.total')) AS total
      FROM market_accounts a,json_each(CASE WHEN json_valid(a.state) THEN a.state ELSE '{}' END,'$.cart') line
      WHERE COALESCE(json_extract(line.value,'$.selected'),1)=1 GROUP BY a.user_id
    )`).first<{openCarts:number;averageCartTotal:number|null}>(),
    db.prepare(recentOrders+` SELECT product_id AS id,MIN(name) AS name,MIN(source) AS source,SUM(quantity) AS units
      FROM lines WHERE product_id IS NOT NULL GROUP BY product_id ORDER BY units DESC,product_id LIMIT 12`)
      .bind(since,since,now).all<{id:string;name:string;source:string|null;units:number}>(),
  ]);
  return {
    orders:ordered?.orders??0,units:ordered?.units??0,
    averageOrderTotal:ordered?.averageOrderTotal==null?null:Math.round(ordered.averageOrderTotal),
    averageItemPrice:ordered?.averageItemPrice==null?null:Math.round(ordered.averageItemPrice),
    openCarts:baskets?.openCarts??0,averageCartTotal:baskets?.averageCartTotal==null?null:Math.round(baskets.averageCartTotal),
    products:products.results.map(product=>({id:product.id,name:product.name??product.id,url:merchantUrl(product.source),units:product.units})),
  };
}
