import test from 'node:test';
import assert from 'node:assert/strict';
import {extractProduct} from '../lib/importer/extract.ts';
import {mergeLoadedVariants, priceLoadable} from '../lib/importer/link-selection.ts';
import {displayProcessorName} from '../lib/market/variant-axes.ts';

const asins = {'4|Black': 'B0AAAAAAA1', '5|Black': 'B0AAAAAAA2', '4|Red\/White': 'B0AAAAAAA3', '5|Red\/White': 'B0AAAAAAA4'};
const display = Object.fromEntries(Object.entries(asins).map(([key, asin]) => [asin, key.split('|')]));
const page = (current) => `<html><div id="bylineInfo_feature_div" data-csa-c-content-id="bylineInfo"><style>.premium-logoByLine-brand-logo { max-height: 36px; }</style><a id="brandLogoBylineLink" href="/stores/adidas"><img alt="adidas" class="premium-logoByLine-brand-logo" id="brandLogoHiResByline" title="Visit the adidas Store"/></a></div><span id="productTitle">adidas Men's Slide</span>
<div id="corePrice_feature_div"><span class="a-offscreen">$60.00</span></div>
<div id="availability">In Stock</div>
<script>var data = {"currentAsin" : "${current}", "parentAsin" : "B0PARENT01",
 "variationValues" : {"size_name":["4","5"],"color_name":["Black","Red\/White"]},
 "dimensions" : ["size_name","color_name"],
 "dimensionValuesDisplayData" : ${JSON.stringify(display)}};</script>
<ul><li data-asin="B0AAAAAAA1" data-initiallyUnavailable="false" class="x"></li><li data-asin="B0AAAAAAA2" data-initiallyUnavailable="true" class="x"></li></ul>
<script>P.when('A').register('ImageBlockATF', function(A){ var data = {"landingAsinColor":"Black","colorImages":{"Black":[{"hiRes":"https://m.media-amazon.com/images/I/black1._AC_SL1500_.jpg","large":"https://m.media-amazon.com/images/I/black1._AC_.jpg"}],"Red\/White":[{"hiRes":null,"large":"https://m.media-amazon.com/images/I/red1._AC_.jpg"}]}}; });</script></html>`;

test('Amazon twister: every child ASIN as an option, the open one priced, the rest loadable', async () => {
  const result = await extractProduct(page('B0AAAAAAA1'), 'https://www.amazon.com/dp/B0AAAAAAA1?th=1&psc=1');
  assert.equal(result.variantScope, 'group');
  assert.equal(result.brand, 'adidas');
  assert.equal(result.selectedVariantId, 'B0AAAAAAA1');
  assert.equal(result.selectedVariantColor, 'Black');
  assert.deepEqual(result.variants.map(v => v.label), ['4 · Black', '5 · Black', '4 · Red/White', '5 · Red/White']);
  const [open, sold, other] = result.variants;
  assert.equal(open.price, 60);
  assert.equal(open.id, 'B0AAAAAAA1');
  assert.equal(sold.available, false);
  assert.equal(sold.availabilityKnown, true);
  assert.equal(other.price, undefined);
  assert.equal(other.availabilityKnown, false);
  assert.equal(other.sourceUrl, 'https://www.amazon.com/dp/B0AAAAAAA3?th=1&psc=1');
  assert.equal(other.color, 'Red/White');
  assert.ok(priceLoadable(other, 'https://www.amazon.com/dp/B0AAAAAAA1'));
  assert.ok(!priceLoadable(open));
  assert.deepEqual(result.colorwayImages.map(g => g.color), ['Black', 'Red/White']);
  assert.match(other.image, /red1/);
});

test('A sibling page fills in the price it knows and never forgets a known one', async () => {
  const first = await extractProduct(page('B0AAAAAAA1'), 'https://www.amazon.com/dp/B0AAAAAAA1?th=1&psc=1');
  const second = await extractProduct(page('B0AAAAAAA3'), 'https://www.amazon.com/dp/B0AAAAAAA3?th=1&psc=1');
  const merged = mergeLoadedVariants(first.variants, second.variants);
  assert.equal(merged.length, 4);
  assert.equal(merged.find(v => v.id === 'B0AAAAAAA3').price, 60);
  assert.equal(merged.find(v => v.id === 'B0AAAAAAA1').price, 60);
  // The second page did not see B0AAAAAAA2's swatch: the known "sold out" stays.
  assert.equal(merged.find(v => v.id === 'B0AAAAAAA2').available, false);
  const added = mergeLoadedVariants(first.variants.slice(0, 3), second.variants);
  assert.deepEqual(added.map(v => v.label), ['4 · Black', '5 · Black', '4 · Red/White', '5 · Red/White']);
});

test('Amazon laptop configurations use the declared visual dimensions and keep RAM separate from screen size', () => {
  const display = {
    B0BXFKXG6N: ['Intel Core 7-240H', '16 GB', '16 inches', 'RTX 5050'],
    B0HPGX6JWQ: ['Intel Core 7-240H', '24 GB', '16 inches', 'RTX 5050'],
    B0FBHXJG7K: ['Intel Core 7-240H', '16 GB', '16 inches', 'RTX 5060'],
    B0GTZJ6YM6: ['Intel Core 9-270H', '32 GB', '16 inches', 'RTX 5070'],
  };
  const photos = Object.fromEntries(['5050','5060'].map(gpu => [`Intel Core 7-240H 16 inches RTX ${gpu}`, [{large: `https://m.media-amazon.com/images/I/${gpu}._AC_.jpg`}]]));
  const html = `<span id="productTitle">Alienware 16 Aurora Gaming Laptop, RTX 5050, Intel Core 7 240H</span>
  <div id="corePrice_feature_div"><span class="a-offscreen">$1197.99</span></div><div id="availability">In Stock</div>
  <ul><li data-asin="B0GTZJ6YM6" data-initiallyUnavailable="true"></li></ul>
  <script>var options=${JSON.stringify({currentAsin:'B0BXFKXG6N',dimensions:['processor_description','computer_memory_size','size_name','style_name'],dimensionValuesDisplayData:display})};</script>
  <script>var gallery=${JSON.stringify({landingAsinColor:'Intel Core 7-240H 16 inches RTX 5050',colorImages:photos,visualDimensions:['processor_description','size_name','style_name']})};</script>`;
  const result = extractProduct(html, 'https://www.amazon.com/dp/B0BXFKXG6N');
  assert.equal(result.title, 'Alienware 16 Aurora Gaming Laptop');
  assert.deepEqual(result.colorwayImages.map(g => [g.color, g.images[0].match(/(?:5050|5060)/)[0]]), [['RTX 5050','5050'], ['RTX 5060','5060']]);
  const other = result.variants.find(v => v.id === 'B0FBHXJG7K');
  assert.equal(other.size, undefined);
  assert.equal(other.price, undefined, 'the configuration still loads its own price');
  assert.match(other.image, /5060/);
  assert.deepEqual(other.options.map(item => item.name), ['Processor','RAM','Screen','Graphics']);
  assert.equal(other.label, 'Intel Core 7-240H · 16 GB · 16 inches · RTX 5060', 'saved choices keep the same label');
  assert.deepEqual(result.variants.filter(v => v.color === 'RTX 5050').map(v => v.options.find(item => item.name === 'RAM').value), ['16 GB','24 GB']);
  const core9 = result.variants.find(v => v.id === 'B0GTZJ6YM6');
  assert.equal(core9.available, true, 'the other processor remains selectable for its own check');
  assert.equal(core9.availabilityKnown, false);
  assert.equal(core9.price, undefined);
  assert.equal(displayProcessorName(core9.options.find(o => o.name === 'Processor').value), 'Intel Core 9 270H');
  assert.equal(displayProcessorName('Intel Core 7-240H'), 'Intel Core 7 240H');
  assert.equal(displayProcessorName('Intel Core i7-13620H'), 'Intel Core i7-13620H');
});

test('another Amazon ASIN cannot mark an existing laptop configuration unavailable', () => {
  const memory24 = {id:'B0HPGX6JWQ',label:'RTX 5050 · 24 GB',available:true,availabilityKnown:true};
  const graphics5060 = {id:'B0FBHXJG7K',label:'RTX 5060 · 16 GB',available:true,availabilityKnown:true};
  const result = mergeLoadedVariants([memory24, graphics5060], [
    {...memory24,available:false}, {...graphics5060,price:1339.99},
  ], {checkedId: graphics5060.id});
  assert.equal(result[0].available, true);
  assert.equal(result[1].price, 1339.99);
  const rechecked = mergeLoadedVariants(result, [{...memory24,available:false}], {checkedId: memory24.id});
  assert.equal(rechecked[0].available, false, 'its own page can confirm a real stock change');
});
