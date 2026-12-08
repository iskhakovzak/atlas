import test from 'node:test';
import assert from 'node:assert/strict';
import { importerEngineHints, isBrowserStoreHost, isSupportedStoreHost, storeFamilyRoot, supportedStoreHosts } from '../lib/importer/stores.ts';
import { storefrontRegion, pathRegion } from '../lib/importer/storefront-region.ts';
import { inferStorefrontCountry } from '../lib/importer/extract.ts';
import { merchantProfileForUrl } from '../lib/importer/merchant-profiles.ts';
import { canonicalProductUrl, sameMerchantRedirect, sourceProductIds } from '../lib/importer/source-identity.ts';
import { brandForHost, storefrontLabel } from '../lib/market/store-brands.ts';

// Owner, 8.12.2026: one store, every regional form customers paste — country domains, country subdomains and region
// paths. Each row: the link as pasted, then the country the tariff uses, the storefront's currency and the link Atlas
// keeps (region kept, tracking dropped). Rows marked live were read from a real product page on 8.12.2026.
const cases = [
  // [pasted link, country, currency, normalised link]
  ['https://www.zalando.nl/nike-air-max-90-ni112o0j8-a11.html?utm_source=ig&utm_medium=x', 'Нидерланды', 'EUR', 'https://www.zalando.nl/nike-air-max-90-ni112o0j8-a11.html'],
  ['https://www.zalando.pl/nike-air-max-90-ni112o0j8-a11.html', 'Польша', 'PLN', 'https://www.zalando.pl/nike-air-max-90-ni112o0j8-a11.html'],
  ['https://www.zalando.ch/nike-air-max-90-ni112o0j8-a11.html?_rfl=fr', 'Швейцария', 'CHF', 'https://www.zalando.ch/nike-air-max-90-ni112o0j8-a11.html?_rfl=fr'],
  ['https://www.zalando.se/nike-air-max-90-ni112o0j8-a11.html', 'Швеция', 'SEK', 'https://www.zalando.se/nike-air-max-90-ni112o0j8-a11.html'],
  ['https://www.zalando.dk/nike-air-max-90-ni112o0j8-a11.html', 'Дания', 'DKK', 'https://www.zalando.dk/nike-air-max-90-ni112o0j8-a11.html'],
  ['https://en.zalando.de/nike-air-max-90-ni112o0j8-a11.html', 'Германия', 'EUR', 'https://en.zalando.de/nike-air-max-90-ni112o0j8-a11.html'],
  // live: de.tommy.com
  ['https://de.tommy.com/logo-hoodie-aus-flex-fleece-mw0mw10752501?gclid=abc', 'Германия', 'EUR', 'https://de.tommy.com/logo-hoodie-aus-flex-fleece-mw0mw10752501'],
  ['https://uk.tommy.com/logo-hoodie-mw0mw10752501', 'Великобритания', 'GBP', 'https://uk.tommy.com/logo-hoodie-mw0mw10752501'],
  ['https://fr.tommy.com/sweat-a-capuche-mw0mw10752501', 'Франция', 'EUR', 'https://fr.tommy.com/sweat-a-capuche-mw0mw10752501'],
  // live: de.ecco.com, gb.ecco.com
  ['https://de.ecco.com/produkt/ecco-soft-7/430004/01001', 'Германия', 'EUR', 'https://de.ecco.com/produkt/ecco-soft-7/430004/01001'],
  ['https://gb.ecco.com/product/ecco-soft-7/430004/01001?utm_campaign=x', 'Великобритания', 'GBP', 'https://gb.ecco.com/product/ecco-soft-7/430004/01001'],
  ['https://ch.ecco.com/produkt/ecco-soft-7/430004/01001', 'Швейцария', 'CHF', 'https://ch.ecco.com/produkt/ecco-soft-7/430004/01001'],
  // live: eu.puma.com /de/de and /fr/fr, uk.puma.com
  ['https://eu.puma.com/de/de/pd/suede-classic-sneakers-unisex/399781?srsltid=AY6E', 'Германия', 'EUR', 'https://eu.puma.com/de/de/pd/suede-classic-sneakers-unisex/399781'],
  ['https://eu.puma.com/fr/fr/pd/suede-classic-sneakers-unisex/399781', 'Франция', 'EUR', 'https://eu.puma.com/fr/fr/pd/suede-classic-sneakers-unisex/399781'],
  ['https://uk.puma.com/uk/en/pd/suede-classic-sneakers/399781', 'Великобритания', 'GBP', 'https://uk.puma.com/uk/en/pd/suede-classic-sneakers/399781'],
  ['https://us.puma.com/us/en/pd/suede-classic-sneakers/399781', 'США', 'USD', 'https://us.puma.com/us/en/pd/suede-classic-sneakers/399781'],
  // live: geox /de-DE/ and /fr-FR/
  ['https://www.geox.com/de-DE/langer_parka-nachtblau-aerantis_herr-M6628WT3211F1624.html?utm_source=chatgpt.com', 'Германия', 'EUR', 'https://www.geox.com/de-DE/langer_parka-nachtblau-aerantis_herr-M6628WT3211F1624.html'],
  ['https://www.geox.com/fr-FR/parka_long-bleu_nuit-aerantis_homme-M6628WT3211F1624.html', 'Франция', 'EUR', 'https://www.geox.com/fr-FR/parka_long-bleu_nuit-aerantis_homme-M6628WT3211F1624.html'],
  ['https://www.geox.com/en-GB/long_parka-M6628WT3211F1624.html', 'Великобритания', 'GBP', 'https://www.geox.com/en-GB/long_parka-M6628WT3211F1624.html'],
  // live: hugoboss /de/ and /uk/
  ['https://www.hugoboss.com/de/regular-fit-pullover-aus-baumwoll-mix/hbeu50485822_021.html', 'Германия', 'EUR', 'https://www.hugoboss.com/de/regular-fit-pullover-aus-baumwoll-mix/hbeu50485822_021.html'],
  ['https://www.hugoboss.com/uk/regular-fit-sweater-in-a-cotton-blend/hbeu50485822_021.html', 'Великобритания', 'GBP', 'https://www.hugoboss.com/uk/regular-fit-sweater-in-a-cotton-blend/hbeu50485822_021.html'],
  ['https://www.hugoboss.com/ch/de/pullover/hbeu50485822_021.html', 'Швейцария', 'CHF', 'https://www.hugoboss.com/ch/de/pullover/hbeu50485822_021.html'],
  // live: snipes /de-de/ and /fr-fr/
  ['https://www.snipes.com/de-de/p/adidas-originals-handball-spezial-braun-30303', 'Германия', 'EUR', 'https://www.snipes.com/de-de/p/adidas-originals-handball-spezial-braun-30303'],
  ['https://www.snipes.com/fr-fr/p/adidas-originals-handball-spezial-braun-30303', 'Франция', 'EUR', 'https://www.snipes.com/fr-fr/p/adidas-originals-handball-spezial-braun-30303'],
  // live: boozt /de/de
  ['https://www.boozt.com/de/de/grunt/grask-jacket_33085718/232301891', 'Германия', 'EUR', 'https://www.boozt.com/de/de/grunt/grask-jacket_33085718/232301891'],
  ['https://www.boozt.com/se/sv/grunt/grask-jacket_33085718/232301891', 'Швеция', 'SEK', 'https://www.boozt.com/se/sv/grunt/grask-jacket_33085718/232301891'],
  ['https://www.boozt.com/dk/da/grunt/grask-jacket_33085718/232301891', 'Дания', 'DKK', 'https://www.boozt.com/dk/da/grunt/grask-jacket_33085718/232301891'],
  // Path regions of stores already on the list (live: nike /de/, ikea /de/de/, lacoste /de/).
  ['https://www.nike.com/de/t/air-monarch-iv-workout-schuh-fur-herren-extraweit-7SDr8H/416355-101', 'Германия', 'EUR', 'https://www.nike.com/de/t/air-monarch-iv-workout-schuh-fur-herren-extraweit-7SDr8H/416355-101'],
  ['https://www.nike.com/gb/t/air-monarch-iv-7SDr8H/416355-101', 'Великобритания', 'GBP', 'https://www.nike.com/gb/t/air-monarch-iv-7SDr8H/416355-101'],
  ['https://www.ikea.com/de/de/p/glostad-3er-sofa-knisa-dunkelgrau-40573285/', 'Германия', 'EUR', 'https://www.ikea.com/de/de/p/glostad-3er-sofa-knisa-dunkelgrau-40573285/'],
  ['https://www.ikea.com/pl/pl/p/glostad-sofa-40573285/', 'Польша', 'PLN', 'https://www.ikea.com/pl/pl/p/glostad-sofa-40573285/'],
  ['https://www.lacoste.com/de/lacoste/herren/bekleidung/poloshirts/kurze-aermel/L1212-00.html', 'Германия', 'EUR', 'https://www.lacoste.com/de/lacoste/herren/bekleidung/poloshirts/kurze-aermel/L1212-00.html'],
  ['https://www.lacoste.com/gb/lacoste/men/clothing/polos/L1212-00.html?color=166&fbclid=x', 'Великобритания', 'GBP', 'https://www.lacoste.com/gb/lacoste/men/clothing/polos/L1212-00.html?color=166'],
  ['https://www2.hm.com/de_de/productpage.1234567001.html', 'Германия', 'EUR', 'https://www2.hm.com/de_de/productpage.1234567001.html'],
  ['https://www2.hm.com/en_gb/productpage.1234567001.html', 'Великобритания', 'GBP', 'https://www2.hm.com/en_gb/productpage.1234567001.html'],
  ['https://www2.hm.com/pl_pl/productpage.1234567001.html', 'Польша', 'PLN', 'https://www2.hm.com/pl_pl/productpage.1234567001.html'],
  ['https://www.zara.com/de/de/hose-p01234567.html?v1=111', 'Германия', 'EUR', 'https://www.zara.com/de/de/hose-p01234567.html?v1=111'],
  ['https://www.zara.com/ch/fr/pantalon-p01234567.html', 'Швейцария', 'CHF', 'https://www.zara.com/ch/fr/pantalon-p01234567.html'],
  ['https://www.zara.com/tr/en/trousers-p01234567.html', 'Турция', 'TRY', 'https://www.zara.com/tr/en/trousers-p01234567.html'],
  ['https://shop.mango.com/de/de/p/herren/hemden/hemd_37047934', 'Германия', 'EUR', 'https://shop.mango.com/de/de/p/herren/hemden/hemd_37047934'],
  ['https://www.asos.com/de/asos-design/hemd/prd/123456789?clr=blau', 'Германия', 'EUR', 'https://www.asos.com/de/asos-design/hemd/prd/123456789?clr=blau'],
  ['https://www.asos.com/fr/asos-design/chemise/prd/123456789', 'Франция', 'EUR', 'https://www.asos.com/fr/asos-design/chemise/prd/123456789'],
  ['https://www.bershka.com/de/hose-c0p123456789.html', 'Германия', 'EUR', 'https://www.bershka.com/de/hose-c0p123456789.html'],
  ['https://www.massimodutti.com/it/pantaloni-l01234567', 'Италия', 'EUR', 'https://www.massimodutti.com/it/pantaloni-l01234567'],
  ['https://www.cos.com/de-de/men/product.knit.1234567001.html', 'Германия', 'EUR', 'https://www.cos.com/de-de/men/product.knit.1234567001.html'],
  ['https://www.arket.com/en-gb/product.jacket.1234567001.html', 'Великобритания', 'GBP', 'https://www.arket.com/en-gb/product.jacket.1234567001.html'],
  ['https://www.apple.com/de/shop/buy-iphone/iphone-17', 'Германия', 'EUR', 'https://www.apple.com/de/shop/buy-iphone/iphone-17'],
  ['https://www.samsung.com/uk/smartphones/galaxy-s26/buy/', 'Великобритания', 'GBP', 'https://www.samsung.com/uk/smartphones/galaxy-s26/buy/'],
  ['https://www.uniqlo.com/de/de/products/E482177-000/00', 'Германия', 'EUR', 'https://www.uniqlo.com/de/de/products/E482177-000/00'],
  // Country domains (live: calvinklein.de, footlocker.de, footlocker.co.uk).
  ['https://www.calvinklein.de/ck-nyc-grafik-t-shirt-mit-rundhalsausschnitt-lv04re834g8mn', 'Германия', 'EUR', 'https://www.calvinklein.de/ck-nyc-grafik-t-shirt-mit-rundhalsausschnitt-lv04re834g8mn'],
  ['https://www.calvinklein.co.uk/ck-nyc-graphic-t-shirt-lv04re834g8mn', 'Великобритания', 'GBP', 'https://www.calvinklein.co.uk/ck-nyc-graphic-t-shirt-lv04re834g8mn'],
  ['https://www.footlocker.de/de/product/~/314220018304.html', 'Германия', 'EUR', 'https://www.footlocker.de/de/product/~/314220018304.html'],
  ['https://www.footlocker.co.uk/en/product/nike-air-max-tuned-1-spider-web-men-shoes/314205971204.html', 'Великобритания', 'GBP', 'https://www.footlocker.co.uk/en/product/nike-air-max-tuned-1-spider-web-men-shoes/314205971204.html'],
  ['https://www.aboutyou.ch/p/nike/sneaker-123', 'Швейцария', 'CHF', 'https://www.aboutyou.ch/p/nike/sneaker-123'],
  ['https://www.douglas.at/de/p/3000047020', 'Австрия', 'EUR', 'https://www.douglas.at/de/p/3000047020'],
  ['https://www.notino.pl/dior/sauvage-woda-toaletowa-dla-mezczyzn/', 'Польша', 'PLN', 'https://www.notino.pl/dior/sauvage-woda-toaletowa-dla-mezczyzn/'],
  ['https://www.lookfantastic.de/p/12345678/', 'Германия', 'EUR', 'https://www.lookfantastic.de/p/12345678/'],
  ['https://www.peek-cloppenburg.at/de/p/jacke-1727111', 'Австрия', 'EUR', 'https://www.peek-cloppenburg.at/de/p/jacke-1727111'],
  ['https://www.decathlon.co.uk/p/running-shoes/_/R-p-123456', 'Великобритания', 'GBP', 'https://www.decathlon.co.uk/p/running-shoes/_/R-p-123456'],
  ['https://www.amazon.com.tr/dp/B0CHX1W1XY', 'Турция', 'TRY', 'https://www.amazon.com.tr/dp/B0CHX1W1XY'],
  // A store whose link names no region: the store's own country (merchant profile); live: solebox /en-int/, koton.
  ['https://www.solebox.com/en-int/p/jordan-air-jordan-4-retro-bred-black-105671', 'Германия', undefined, 'https://www.solebox.com/en-int/p/jordan-air-jordan-4-retro-bred-black-105671'],
  ['https://www.koton.com/dik-yaka-kislik-sisme-mont-siyah-4143322/?utm_source=x', 'Турция', undefined, 'https://www.koton.com/dik-yaka-kislik-sisme-mont-siyah-4143322/'],
  ['https://www.43einhalb.com/p/adidas-handball-spezial-w-auburn-off-white-1516593', 'Германия', undefined, 'https://www.43einhalb.com/p/adidas-handball-spezial-w-auburn-off-white-1516593'],
  ['https://www.notebooksbilliger.de/acer+aspire+lite+15+al15+47p+r2pv+924002', 'Германия', 'EUR', 'https://www.notebooksbilliger.de/acer+aspire+lite+15+al15+47p+r2pv+924002'],
];

test('every regional form of a store is supported, priced in its country and kept with its region', () => {
  for (const [pasted, country, currency, normalised] of cases) {
    const url = new URL(pasted);
    assert.ok(isSupportedStoreHost(url.hostname), `${url.hostname} is on the list`);
    assert.equal(inferStorefrontCountry(pasted) ?? merchantProfileForUrl(pasted)?.defaultCountry, country, pasted);
    assert.equal(storefrontRegion(pasted)?.currency, currency, pasted);
    assert.equal(canonicalProductUrl(pasted), normalised, pasted);
  }
});

test('regions are read from domain first, then a country subdomain, then the path', () => {
  assert.equal(storefrontRegion('https://www.ralphlauren.de/en/men/polo')?.code, 'de', 'a .de domain with an English path is German');
  assert.equal(storefrontRegion('https://gomez.com.de/de/product/x')?.code, 'de');
  assert.equal(storefrontRegion('https://usa.tommy.com/x')?.code, 'us');
  assert.equal(storefrontRegion('https://www.usa.philips.com/x')?.code, 'us');
  assert.equal(storefrontRegion('https://es.victoriassecret.com/x')?.code, 'es');
  assert.equal(pathRegion('/en-int/p/x'), undefined, 'an international path has no country');
  assert.equal(pathRegion('/eu_en/x'), undefined);
  assert.equal(pathRegion('/en/de/x'), 'de', 'language first, then the country');
  assert.equal(pathRegion('/gb-en/x'), 'uk', 'country first when the second part is a language');
  assert.equal(pathRegion('/fr_be/x'), 'be');
  assert.equal(pathRegion('/go/scan'), undefined);
  assert.equal(storefrontRegion('https://www.geox.com/'), undefined, 'a generic domain without a region names no country');
});

test('only the brand’s own country subdomains are allowed, never a wildcard', () => {
  for (const host of ['de.tommy.com', 'uk.tommy.com', 'de.ecco.com', 'gb.ecco.com', 'eu.puma.com', 'uk.puma.com']) {
    assert.ok(isSupportedStoreHost(host), host);
    assert.ok(supportedStoreHosts.includes(host), `${host} is exported to the gateway`);
  }
  for (const host of ['evil.tommy.com', 'de.tommy.com.evil.test', 'xx.ecco.com', 'eu.tommy.com', 'tommy.com.de', 'gomez.com.de', 'www.adidas.de', 'www.sephora.fr']) {
    assert.equal(isSupportedStoreHost(host), false, host);
  }
  assert.equal(storeFamilyRoot('de.tommy.com'), 'tommy.com');
  assert.equal(storeFamilyRoot('xx.ecco.com'), 'xx.ecco.com', 'only listed subdomains map to the brand');
  assert.equal(storeFamilyRoot('evil.tommy.com'), 'evil.tommy.com');
});

test('a redirect to another region is never followed; the same region on another subdomain is', () => {
  const same = (a, b) => sameMerchantRedirect(new URL(a), new URL(b));
  assert.equal(same('https://de.tommy.com/x', 'https://uk.tommy.com/x'), false);
  assert.equal(same('https://de.tommy.com/x', 'https://de.tommy.com/y'), true);
  assert.equal(same('https://www2.hm.com/de_de/productpage.1234567001.html', 'https://www2.hm.com/en_gb/productpage.1234567001.html'), false);
  assert.equal(same('https://www.hugoboss.com/uk/a/hbeu50485822_021.html', 'https://www.hugoboss.com/uk/b/hbeu50485822_021.html'), true);
  assert.equal(same('https://eu.puma.com/de/de/pd/x/399781', 'https://eu.puma.com/fr/fr/pd/x/399781'), false);
  assert.equal(same('https://us.puma.com/us/en/pd/x/399781', 'https://eu.puma.com/de/de/pd/x/399781'), false);
  assert.equal(same('https://www.zalando.nl/a-ni112o0j8-a11.html', 'https://www.zalando.de/a-ni112o0j8-a11.html'), false);
  assert.equal(same('https://www.geox.com/de-DE/a-M6628WT3211F1624.html', 'https://www.geox.com/de-DE/b-M6628WT3211F1624.html'), true);
});

test('regional storefronts share one brand card and its importer hints', () => {
  for (const [host, key, country] of [['de.tommy.com', 'tommy', 'Германия'], ['gb.ecco.com', 'ecco', 'Великобритания'], ['www.zalando.nl', 'zalando', 'Нидерланды'], ['www.calvinklein.co.uk', 'calvinklein', 'Великобритания'], ['www.footlocker.de', 'footlocker', 'Германия']]) {
    assert.equal(brandForHost(host)?.key, key, host);
    assert.match(storefrontLabel(host, 'ru'), new RegExp(country), host);
  }
  assert.equal(brandForHost('eu.puma.com')?.key, 'puma');
  const hints = importerEngineHints();
  assert.equal(hints['www.43einhalb.com'], 'browser');
  assert.equal(hints['www.notebooksbilliger.de'], 'browser');
  assert.equal(hints['de.ecco.com'], 'impersonate');
  assert.equal(hints['www.peek-cloppenburg.de'], 'impersonate');
  assert.ok(isBrowserStoreHost('www.decathlon.co.uk'));
  assert.ok(sourceProductIds('https://www.zalando.pl/a-ni112o0j8-a11.html').has('ni112o0j8-a11'), 'a Zalando article id on every country domain');
});
