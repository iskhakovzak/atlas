import test from 'node:test';
import assert from 'node:assert/strict';
import { products, tariff, price, productSchema, blank } from '../lib/market/domain.ts';
import { merchantFinds, findOrderUrl } from '../lib/market/catalog.ts';
import { applyAction } from '../lib/market/actions.ts';
import { allowedUrl } from '../lib/importer/fetch.ts';
import { safeImage, extractProduct } from '../lib/importer/extract.ts';
import { cheapestUsd, catalogQuoteSpeed, dealQuote, filterDeals, defaultDealFilters, hasActiveDealFilters } from '../lib/market/deals.ts';

test('merchant records retain unique identity, safe sources and unconfirmed shipping reserves', () => {
  assert.equal(new Set(merchantFinds.map(p => p.id)).size, merchantFinds.length);
  for (const p of merchantFinds) {
    assert(productSchema.safeParse(p).success);
    assert(allowedUrl(p.sourceUrl));
    assert.equal(safeImage(p.image, p.sourceUrl), p.image);
    assert.equal(p.sourcePrice, p.usd);
    assert.equal(p.shippingKnown, false);
    assert.equal(p.sourceShippingEstimated, true);
    assert.equal(p.sourceShippingUsd, 10);
    assert.equal(p.weight, Math.max(1, Math.ceil((p.boxedWeight + 0.3) * 100 - 1e-8) / 100));
    assert.equal(new URL(findOrderUrl(p), 'https://atlas.test').searchParams.get('url'), p.sourceUrl);
    assert.equal(new URL(findOrderUrl(p), 'https://atlas.test').searchParams.get('catalog'), p.id);
    assert.throws(() => applyAction(blank(), {type:'cart-add',product:p,variant:p.variants[0]}, false), /доставку магазина/);
  }
});
// Nike's own delivery to the warehouse (lib/market/store-shipping.ts, 15.12.2026): $5 under $50, the catalog's finds are Nike.
const nikeStoreUsd = (usd) => usd < 50 ? 5 : 0;
// With the guarantee a new parcel starts with (8.12.2026): 3.9 % of the goods and delivery, at least 25 000 soum.
function retailCosts(usd, weight, pricing, speed) {
  const net = price(usd, weight, 1, nikeStoreUsd(usd), pricing, speed);
  const guarantee = Math.max(25_000, Math.round((net.merchandise + net.shipping + net.deliveryMargin + net.sourceShipping) * 0.039));
  const vat = Math.round((net.total + guarantee) * 0.12);
  return { ...net, guarantee, vat, total: net.total + guarantee + vat };
}
test('merchant totals match checkout pricing and source-only discounts', () => {
  const p = merchantFinds.find(p => p.referenceUsd);
  const deal = dealQuote(p, tariff);
  assert.equal(dealQuote({ ...p, usd: 100 }, tariff).costs.sourceShipping, 0);
  // The storefront quotes the delivery a new cart starts with, express (owner, 29.11.2026), so the card is the cart.
  assert.deepEqual(deal.costs, retailCosts(p.usd, p.weight, tariff, 'express'));
  assert.ok(deal.costs.total > retailCosts(p.usd, p.weight, tariff, 'standard').total);
  assert.equal(dealQuote({ ...p, usd: 20 }, tariff).costs.sourceShipping, Math.ceil(5 * tariff.fx));
  assert.equal(deal.savingsUsd, p.referenceUsd - p.usd);
  assert.equal(deal.discount, Math.round((p.referenceUsd - p.usd) / p.referenceUsd * 100));
  assert.equal(deal.costs.total, deal.costs.merchandise + deal.costs.service + deal.costs.sourceShipping + deal.costs.shipping + deal.costs.reserve + deal.costs.guarantee + deal.costs.vat);
  assert.equal(dealQuote(p, {...tariff, fx:14000}).discount, deal.discount);
});
test('stale catalog snapshots still get a clearly unconfirmed server-rate estimate',()=>{
  const p={...merchantFinds[0],usd:1,sourcePrice:24,sourceCurrency:'EUR',priceNeedsConfirmation:true,referenceUsd:999};
  const config={...tariff,rates:{...tariff.rates,EUR:1.1}};
  const deal=dealQuote(p,config);
  assert.deepEqual(deal.costs,retailCosts(26.4,p.weight,config,'express'));
  assert.equal(deal.discount,0);assert.equal(deal.referenceUsd,undefined);
});
test('reference prices never leak to legacy, changed or unrelated listings', () => {
  for (const p of products) assert.equal(dealQuote(p, tariff).discount, 0);
  const p = merchantFinds.find(p => p.referenceUsd);
  for (const changed of [{...p,usd:p.usd+1},{...p,sourceUrl:'https://nike.com/t/another'},{...p,id:'another'}])
    assert.equal(dealQuote(changed, tariff).referenceUsd, undefined);
});
test('merchant filters combine search, category, country and full delivered budget', () => {
  const p = merchantFinds.find(p => p.name === 'Nike Gato LV8');
  const quote = dealQuote(p, tariff);
  const filters = {...defaultDealFilters, search:' GATO ', category:'Обувь', country:'США', maxTotal:quote.costs.total};
  assert.deepEqual(filterDeals(merchantFinds, tariff, filters).map(x => x.product.id), [p.id]);
  assert.equal(filterDeals(merchantFinds, tariff, {...filters,maxTotal:quote.costs.total-1}).length, 0);
  assert.equal(filterDeals(merchantFinds, tariff, {...filters,country:'Испания'}).length, 0);
  const ascending = filterDeals(merchantFinds, tariff, {...defaultDealFilters,sort:'total-asc'});
  assert.deepEqual(ascending.map(x=>x.costs.total), ascending.map(x=>x.costs.total).sort((a,b)=>a-b));
});
test('catalog reset affordance recognizes sort-only and collection-only state', () => {
  assert.equal(hasActiveDealFilters(defaultDealFilters), false);
  assert.equal(hasActiveDealFilters({...defaultDealFilters,sort:'total-asc'}), true);
  assert.equal(hasActiveDealFilters(defaultDealFilters,'autumn-edit'), true);
  assert.equal(hasActiveDealFilters({...defaultDealFilters,search:'  shoes  '}), true);
});
test('ProductGroup retains linked colour metadata and each size price without quoting an unselected size', () => {
  const url='https://www.nike.com/t/shoe/BLUE';
  const child=(color,size,price,availability)=>({'@type':'Product',url:'https://www.nike.com/t/shoe/'+color,name:'Shoe '+color,color,size,image:'https://static.nike.com/'+color+'.jpg',offers:{url:'https://www.nike.com/t/shoe/'+color,price,priceCurrency:'USD',availability}});
  const html='<script type="application/ld+json">'+JSON.stringify({'@type':'ProductGroup',name:'Other default',brand:{name:'Nike'},hasVariant:[child('RED','8',10,'InStock'),child('BLUE','8',70,'InStock'),child('BLUE','9',75,'OutOfStock')]})+'</script>';
  const result=extractProduct(html,url);
  assert.equal(result.price,undefined); assert.equal(result.currency,'USD'); assert.equal(result.title,'Shoe BLUE'); assert.equal(result.brand,'Nike');assert.equal(result.selectedVariantColor,'BLUE');
  assert.deepEqual(result.variants.map(v=>[v.label,v.price,v.available]),[['RED · 8',10,true],['BLUE · 8',70,true],['BLUE · 9',75,false]]);
  assert.equal(extractProduct(html,'https://www.nike.com/t/shoe/GREEN').price,undefined);
});

test('the storefront quotes the cheapest option the store still sells, and express delivery unless the cart ships otherwise', () => {
  const p = { ...merchantFinds.find(p => p.referenceUsd), usd: 43, sourceCurrency: 'USD', priceNeedsConfirmation: false, sourceVariants: [
    { label: '5', available: true, price: 43 },
    { label: '5.5', available: true, price: 27 },
    { label: '6', available: false, price: 19 },
    { label: '7', available: true, price: 12, quantity: 0 },
  ] };
  assert.equal(cheapestUsd(p, tariff), 27, 'sold-out and zero-stock options do not count');
  assert.deepEqual(dealQuote(p, tariff).costs, retailCosts(27, p.weight, tariff, 'express'));
  assert.equal(cheapestUsd({ ...p, sourceVariants: [{ label: '5', available: true, price: 60 }] }, tariff), 43, 'never above the product price');
  assert.equal(catalogQuoteSpeed([]), 'express');
  assert.equal(catalogQuoteSpeed([{ deliverySpeed: 'standard' }]), 'standard');
});
