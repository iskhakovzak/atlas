import test from 'node:test';
import assert from 'node:assert/strict';
import {routeHarness} from './support/route-harness.mjs';
import {createImportFlights, freshRetryGapMs} from '../lib/importer/import-flight.ts';
import {ManualEntryFallbackError} from '../lib/importer/fetch.ts';
import {EbayListingUnavailableError} from '../lib/importer/ebay.ts';

const importPath = 'app/api/import/route.ts';
const shopperImport = (h, POST, body) => h.call(POST, {method: 'POST', url: '/api/import', body});

function mockMerchant(t, link) {
  const source = new URL(link);
  const handle = source.pathname.split('/').at(-1);
  const page = '<html><head><meta property="og:title" content="Import reliability fixture"><script src="https://cdn.shopify.com/s/files/theme.js"></script><script>Shopify.shop = "hoka-us.myshopify.com"; Shopify.currency = {"active":"USD","rate":"1.0"};</script></head></html>';
  const requested = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = input instanceof Request ? input.url : String(input);
    requested.push(url);
    if (url === link + '.js') {
      return Response.json({
        handle,
        title: 'Import reliability fixture',
        vendor: 'HOKA',
        options: [{name: 'Size'}],
        images: ['//cdn.shopify.com/example.jpg'],
        variants: [{id: 1, title: '8', option1: '8', price: 4200, available: true}],
      });
    }
    assert.equal(url, link);
    return new Response(page, {headers: {'Content-Type': 'text/html'}});
  });
  return requested;
}

test('a valid live merchant snapshot still reaches the customer if its cache write fails', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  t.mock.method(console, 'error', () => {});
  const url = 'https://www.hoka.com/products/cache-write-regression';
  const requested = mockMerchant(t, url);
  h.db.sqlite.exec(`CREATE TRIGGER reject_import_cache_write BEFORE INSERT ON market_import_cache
    BEGIN SELECT RAISE(ABORT, 'fixture cache unavailable'); END;`);

  const response = await shopperImport(h, POST, {url, fresh: true});
  assert.equal(response.status, 200);
  const product = await response.json();
  assert.equal(product.title, 'Import reliability fixture');
  assert.equal(product.price, 42);
  assert.equal(product.cached, false);
  assert.match(response.headers.get('server-timing') ?? '', /merchant;dur=\d+/);
  assert.equal(h.db.sqlite.prepare('SELECT count(*) AS count FROM market_import_cache').get().count, 0);
  assert.deepEqual(requested, [url, url + '.js']);
  await h.settle();
});

test('an unavailable cache is a miss for previews and ordinary imports', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  t.mock.method(console, 'error', () => {});
  const url = 'https://www.hoka.com/products/cache-read-regression';
  const requested = mockMerchant(t, url);
  h.db.sqlite.exec('DROP TABLE market_import_cache');

  const preview = await shopperImport(h, POST, {url, cacheOnly: true});
  assert.equal(preview.status, 204);
  assert.deepEqual(requested, []);

  const response = await shopperImport(h, POST, {url});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).cached, false);
  assert.deepEqual(requested, [url, url + '.js']);
  await h.settle();
});

test('cache cleanup cannot delay a verified response or its cart snapshot', {timeout: 3000}, async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const url = 'https://www.hoka.com/products/cache-cleanup-regression';
  mockMerchant(t, url);
  const originalPrepare = h.db.prepare;
  let release, notifyStarted, cleanupStarted = false;
  const cleanup = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { notifyStarted = resolve; });
  h.db.prepare = sql => {
    const statement = originalPrepare(sql);
    if (!/^DELETE FROM market_import_cache/.test(sql)) return statement;
    const bind = statement.bind;
    return {...statement, bind: (...args) => {
      const bound = bind(...args);
      return {...bound, run: async () => {
        cleanupStarted = true;
        notifyStarted();
        await cleanup;
        return bound.run();
      }};
    }};
  };
  try {
    const result = await shopperImport(h, POST, {url, fresh: true});
    assert.equal(result.status, 200);
    assert.equal(cleanupStarted, false, 'the slow cleanup begins after the response');
    const cached = h.db.sqlite.prepare('SELECT payload FROM market_import_cache WHERE url=?').get(url);
    assert.equal(JSON.parse(cached.payload).price, 42);
    await started;
  } finally {
    release();
    await h.settle();
  }
});

test('a completed warm check speeds up an automatic open, while retry and old results are rechecked', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const url = 'https://www.hoka.com/products/warm-open-regression';
  const calls = mockMerchant(t, url);

  const warm = await (await shopperImport(h, POST, {url, warm: true})).json();
  assert.equal(warm.fetchedAt, now);
  assert.deepEqual(calls, [url, url + '.js']);

  const preview = await (await shopperImport(h, POST, {url, cacheOnly: true})).json();
  assert.deepEqual(preview, {
    title: warm.title, brand: warm.brand, images: ['https://cdn.shopify.com/example.jpg'], cached: true,
  });
  now += 10_000;
  const opened = await (await shopperImport(h, POST, {url: url + '?utm_source=shop', fresh: true, reuseRecent: true})).json();
  assert.equal(opened.cached, true);
  assert.equal(opened.fetchedAt, warm.fetchedAt);
  assert.equal(opened.variants[0].price, 42);
  assert.equal(calls.length, 2);

  const retry = await (await shopperImport(h, POST, {url, fresh: true})).json();
  assert.equal(retry.cached, false);
  assert.equal(retry.fetchedAt, now);
  assert.equal(calls.length, 4);

  now += 15_001;
  const expired = await (await shopperImport(h, POST, {url, fresh: true, reuseRecent: true})).json();
  assert.equal(expired.cached, false);
  assert.equal(expired.fetchedAt, now);
  assert.equal(calls.length, 6);
  await h.settle();
});

test('a follower waits for the verified snapshot and receives the same check time', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const url = 'https://www.hoka.com/products/cache-followers-regression';
  const calls = mockMerchant(t, url);
  const originalPrepare = h.db.prepare;
  let releaseCache, notifyStore, notifyFollower;
  let cacheWrites = 0, rateChecks = 0, followerDone = false;
  const gate = new Promise(resolve => { releaseCache = resolve; });
  const cacheStarted = new Promise(resolve => { notifyStore = resolve; });
  const followerCharged = new Promise(resolve => { notifyFollower = resolve; });
  h.db.prepare = sql => {
    const stmt = originalPrepare(sql);
    if (/^INSERT INTO market_import_cache/.test(sql)) return {...stmt, bind: (...args) => {
      const bound = stmt.bind(...args);
      return {...bound, run: async () => { cacheWrites++; notifyStore(); await gate; return bound.run(); }};
    }};
    if (/^INSERT INTO market_rate_limits/.test(sql)) return {...stmt, bind: (...args) => {
      const bound = stmt.bind(...args);
      return {...bound, first: async () => {
        const row = await bound.first();
        if (++rateChecks === 4) notifyFollower();
        return row;
      }};
    }};
    return stmt;
  };
  const warm = shopperImport(h, POST, {url, warm: true});
  await cacheStarted;
  const opened = shopperImport(h, POST, {url, fresh: true, reuseRecent: true}).then(result => {
    followerDone = true;
    return result;
  });
  try {
    await followerCharged;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(followerDone, false);
    assert.equal(calls.length, 2);
  } finally {
    releaseCache();
    await h.settle();
  }
  const [first, second] = await Promise.all([warm, opened]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const pair = await Promise.all([first.json(), second.json()]);
  assert.deepEqual(pair[0], pair[1]);
  assert.equal(h.db.sqlite.prepare('SELECT updated_at FROM market_import_cache WHERE url=?').get(url).updated_at, pair[0].fetchedAt);
  assert.equal(cacheWrites, 1);
  await h.settle();
});

test('a successful fresh import clears the wall and a superseded failure cannot restore it', async () => {
  let now = 1000;
  const flights = createImportFlights({clock: () => now});
  const blocked = () => new ManualEntryFallbackError(undefined, undefined, 'blocked');
  const loadProduct = async () => ({sourceUrl: 'page', price: 42, warnings: []});
  await flights.run('page', async () => { throw blocked(); });
  now += freshRetryGapMs;
  assert.equal(flights.recentFailure('page')?.reason, 'blocked');
  assert.equal(flights.recentFailure('page', freshRetryGapMs), undefined);
  await flights.run('page', loadProduct);
  assert.equal(flights.recentFailure('page'), undefined);

  let rejectDelayed;
  const delayed = flights.run('page', () => new Promise((_resolve, reject) => { rejectDelayed = reject; }));
  now += 26_000;
  await flights.run('page', loadProduct);
  rejectDelayed(blocked());
  await delayed;
  assert.equal(flights.recentFailure('page'), undefined);
});

test('a superseded fetch cannot write an older observation after its replacement', async () => {
  let now = 1000;
  const flights = createImportFlights({clock: () => now, followerWaitMs: 10});
  const saved = [];
  const save = async ({outcome, checkedAt}) => saved.push({price: outcome.data.price, checkedAt});
  let release;
  const slow = flights.run('page', () => new Promise(resolve => { release = resolve; }), save);
  now += 10;
  await flights.run('page', async () => ({sourceUrl: 'page', price: 60, warnings: []}), save);
  now += 10;
  release({sourceUrl: 'page', price: 50, warnings: []});
  await slow;
  assert.deepEqual(saved, [{price: 60, checkedAt: 1010}]);
});

test('simultaneous imports share the store answer for an unavailable eBay listing', async () => {
  const flights = createImportFlights();
  const unavailable = new EbayListingUnavailableError(undefined, 'item_data', 404);
  let calls = 0;
  const load = async () => { calls++; throw unavailable; };
  const answers = await Promise.all([flights.run('listing', load), flights.run('listing', load)]);
  assert.equal(calls, 1);
  assert.deepEqual(answers.map(answer => answer.leader), [true, false]);
  assert.deepEqual(answers.map(answer => answer.outcome), [
    {ok: false, error: unavailable},
    {ok: false, error: unavailable},
  ]);
});

test('Adidas QR links give product-page guidance to guests and signed-in customers', async t => {
  const h = routeHarness({
    ATLAS_IMPORT_MONITOR: 'on',
    ATLAS_MONITOR_TELEGRAM: '112200',
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_BOT_USERNAME: 'atlas_test_bot',
  }), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const sourceUrl = 'https://www.adidas.com/us/go/scan/default';
  const url = sourceUrl + '?productId=FX9911&campaign=fixture&lat=0&lon=0';
  const cookie = h.signIn({userId: 'email:adidas-shopper@example.com', email: 'adidas-shopper@example.com'});
  const merchantRequests = [], alerts = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const requestUrl = new URL(input instanceof Request ? input.url : String(input));
    if (requestUrl.hostname === 'api.telegram.org') {
      assert.equal(requestUrl.pathname, '/bottest-token/sendMessage');
      alerts.push(JSON.parse(init.body).text);
      return Response.json({ok: true, result: {message_id: 1}});
    }
    merchantRequests.push(requestUrl.pathname);
    return new Response('No product found', {status: 404});
  });

  assert.equal((await shopperImport(h, POST, {url, cacheOnly: true})).status, 204);
  const warm = await shopperImport(h, POST, {url, warm: true});
  assert.equal(warm.status, 422);
  assert.equal((await warm.json()).errorKind, 'product-page-required');
  await h.settle();
  assert.deepEqual(alerts, []);

  for (const [language, session, expected] of [
    ['ru', undefined, /Откройте карточку товара/],
    ['en', cookie, /Open the product page/],
  ]) {
    const result = await h.call(POST, {
      method: 'POST', url: '/api/import', cookie: session, headers: {'accept-language': language}, body: {url},
    });
    assert.equal(result.status, 422);
    const data = await result.json();
    assert.equal(data.errorKind, 'product-page-required');
    assert.equal(data.manualEntryAvailable, false);
    assert.equal(data.sourceUrl, sourceUrl);
    assert.match(data.error, expected);
  }
  await h.settle();

  assert.deepEqual(merchantRequests, []);
  assert.equal(alerts.length, 2);
  assert.match(alerts[0], /Покупатель: не вошёл в аккаунт/);
  assert.match(alerts[1], /Открыть карточку клиента/);
  for (const alert of alerts) {
    assert.match(alert, /Ссылка не на товар/);
    assert.match(alert, /Покупателю показана подсказка/);
    assert.doesNotMatch(alert, /ручная форма|campaign=|lat=|lon=/);
  }
  const outcomes = h.db.sqlite.prepare('SELECT kind,reason,url FROM market_import_outcomes').all();
  assert.equal(outcomes.length, 2);
  for (const outcome of outcomes) {
    assert.equal(outcome.kind, 'link');
    assert.equal(outcome.reason, 'product-page-required');
    assert.equal(outcome.url, sourceUrl);
  }
});

test('Adidas storefront and search links ask the shopper for a direct product link', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const merchant = t.mock.method(globalThis, 'fetch', async () => new Response('No product found', {status: 404}));

  for (const url of ['https://adidas.com/', 'https://www.adidas.com/us', 'https://www.adidas.com/us/search?q=fixture']) {
    const result = await shopperImport(h, POST, {url});
    assert.equal(result.status, 422);
    assert.equal((await result.json()).errorKind, 'product-page-required');
  }
  assert.equal(merchant.mock.callCount(), 0);
  await h.settle();
});

test('a direct Adidas product link imports live for guests and signed-in customers', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const cookie = h.signIn({userId: 'email:adidas-shopper@example.com', email: 'adidas-shopper@example.com'});
  const merchant = t.mock.method(globalThis, 'fetch', async input => {
    const endpoint = new URL(String(input));
    assert.equal(endpoint.hostname, 'www.adidas.com');
    if (endpoint.pathname === '/api/search/product/FX9911') {
      return Response.json({id: 'FX9911', name: 'Fixture Adidas Shoes', category: 'Shoes', price: 65, color: 'Black', image: {src: 'https://assets.adidas.com/fixture.jpg'}});
    }
    assert.equal(endpoint.pathname, '/api/plp/content-engine');
    return Response.json({raw: {itemList: {items: [{productId: 'FX9911', price: 65, orderable: 1, availableSizes: ['5', '7']}]}}});
  });
  const url = 'https://www.adidas.com/us/fixture-shoes/FX9911.html';
  for (const session of [undefined, cookie]) {
    const result = await h.call(POST, {method: 'POST', url: '/api/import', cookie: session, body: {url, fresh: true}});
    assert.equal(result.status, 200);
    const product = await result.json();
    assert.equal(product.cached, false);
    assert.equal(product.title, 'Fixture Adidas Shoes');
    assert.equal(product.price, 65);
    assert.deepEqual(product.variants.map(variant => variant.size), ['5', '7']);
  }
  assert.equal(merchant.mock.callCount(), 4, 'both requests reach Adidas');
  await h.settle();
});

test('store homepages, searches and category URLs ask for a direct product link', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const merchant = t.mock.method(globalThis, 'fetch', async () => new Response('No product found', {status: 404}));
  const urls = [
    'https://www.nike.com/?utm_source=fixture', 'https://www.nike.com/w/mens-shoes-nik1zy7ok',
    'https://www.amazon.co.uk/s?k=shoes', 'https://www.ebay.com/sch/i.html?_nkw=shoes',
    'https://www.walmart.com/browse/clothing', 'https://www.target.com/s?searchTerm=shoes',
    'https://www.zara.com/us/en/woman-shoes-l1251.html', 'https://www2.hm.com/en_us/index.html',
    'https://shop.simon.com/collections/all', 'https://www.bestbuy.com/', 'https://example.com/',
  ];

  for (const [index, url] of urls.entries()) {
    const result = await h.call(POST, {
      method: 'POST', url: '/api/import', body: {url}, headers: {'cf-connecting-ip': '203.0.113.' + (10 + index)},
    });
    assert.equal(result.status, 422, url);
    const data = await result.json();
    assert.equal(data.errorKind, 'product-page-required', url);
    assert.equal(data.manualEntryAvailable, false, url);
    assert.equal(data.sourceUrl, new URL(url).origin + new URL(url).pathname, url);
  }
  assert.equal(merchant.mock.callCount(), 0);
  await h.settle();
});

test('a short link or a same-store redirect to a collection asks for a direct product link', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const short = 'https://a.co/d/fixture';
  const moved = 'https://www.nike.com/t/fixture-shoes/FX9911';
  const locations = new Map([
    [short, 'https://www.amazon.com/s?k=fixture'],
    [moved, 'https://www.nike.com/w/mens-shoes-nik1zy7ok'],
  ]);
  const merchant = t.mock.method(globalThis, 'fetch', async input => {
    const location = locations.get(String(input));
    return location ? new Response(null, {status: 302, headers: {location}}) : new Response('Unexpected request', {status: 404});
  });

  for (const url of locations.keys()) {
    const result = await shopperImport(h, POST, {url});
    assert.equal((await result.json()).errorKind, 'product-page-required', url);
  }
  assert.deepEqual(merchant.mock.calls.map(call => String(call.arguments[0])), [short, moved]);
  await h.settle();
});

test('a declared collection cannot import one of its other items', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const url = 'https://www.hoka.com/seasonal-picks?group=fixture';
  const collection = {
    '@type': 'CollectionPage',
    url,
    mainEntity: {'@type': 'ItemList', itemListElement: [
      {'@type': 'Product', '@id': '#featured', name: 'Other shoe', offers: {'@type': 'Offer', price: 90, priceCurrency: 'USD'}},
    ]},
  };
  t.mock.method(globalThis, 'fetch', async input => {
    assert.equal(String(input), url);
    return new Response('<script type="application/ld+json">' + JSON.stringify(collection) + '</script>', {
      headers: {'Content-Type': 'text/html'},
    });
  });
  const result = await shopperImport(h, POST, {url});
  assert.equal(result.status, 422);
  const data = await result.json();
  assert.equal(data.errorKind, 'product-page-required');
  assert.equal(data.manualEntryAvailable, false);
  assert.equal(data.sourceUrl, 'https://www.hoka.com/seasonal-picks');
  assert.equal(h.db.sqlite.prepare('SELECT count(*) AS count FROM market_import_cache').get().count, 0);
  await h.settle();
});

test('a product selected through the query and an unlisted product URL keep their import paths', async t => {
  const h = routeHarness(), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const url = 'https://www.hoka.com/?productId=314159';
  const product = {'@type': 'Product', name: 'Fixture shoe', url, offers: {'@type': 'Offer', price: 42, priceCurrency: 'USD'}};
  const merchant = t.mock.method(globalThis, 'fetch', async input => {
    assert.equal(String(input), url);
    return new Response('<script type="application/ld+json">' + JSON.stringify(product) + '</script>', {
      headers: {'Content-Type': 'text/html'},
    });
  });
  const imported = await shopperImport(h, POST, {url});
  assert.equal(imported.status, 200);
  assert.equal((await imported.json()).price, 42);

  const manual = await shopperImport(h, POST, {url: 'https://example.com/product/fixture'});
  assert.equal(manual.status, 422);
  assert.equal((await manual.json()).manualEntryAvailable, true);
  assert.equal(merchant.mock.callCount(), 1);
  await h.settle();
});

test('an authenticated shopper gets their own notice when a guest warm-up shares a blocked import', async t => {
  const h = routeHarness({
    ATLAS_IMPORT_MONITOR: 'on',
    ATLAS_MONITOR_TELEGRAM: '112200',
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_BOT_USERNAME: 'atlas_test_bot',
  }), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const subject = 'tg:12345678';
  const cookie = h.signIn({userId: subject, displayName: 'Fixture buyer'});
  h.db.sqlite.prepare('INSERT INTO market_telegram_contacts (subject,name,username,updated_at) VALUES (?,?,?,?)')
    .run(subject, 'Fixture buyer', 'fixture_buyer', Date.now());
  const url = 'https://www.hoka.com/products/blocked-shared-attempt';
  const alerts = [];
  let requested, release;
  let merchantCalls = 0;
  const started = new Promise(resolve => { requested = resolve; });
  const delayed = new Promise(resolve => { release = resolve; });
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    if (new URL(String(input)).hostname === 'api.telegram.org') {
      alerts.push(JSON.parse(init.body).text);
      return Response.json({ok: true});
    }
    assert.equal(String(input), url);
    merchantCalls++;
    requested();
    await delayed;
    return new Response('Access denied', {status: 403});
  });

  let shopperRated;
  const rated = new Promise(resolve => { shopperRated = resolve; });
  const prepare = h.db.prepare;
  h.db.prepare = sql => {
    const statement = prepare(sql);
    if (!sql.startsWith('INSERT INTO market_rate_limits')) return statement;
    return {...statement, bind: (...args) => {
      const bound = statement.bind(...args);
      return {...bound, first: async () => {
        const row = await bound.first();
        if (String(args[0]).startsWith(subject + ':import:')) shopperRated();
        return row;
      }};
    }};
  };

  const warm = shopperImport(h, POST, {url, warm: true});
  await started;
  const shopper = h.call(POST, {method: 'POST', url: '/api/import', cookie, body: {url}});
  await rated;
  await new Promise(resolve => setImmediate(resolve));
  release();
  assert.deepEqual((await Promise.all([warm, shopper])).map(response => response.status), [422, 422]);
  await h.settle();

  assert.equal(merchantCalls, 1);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /Покупатель: Fixture buyer/);
  assert.ok(alerts[0].includes('tab=customers&amp;customer=tg%3A12345678'));
  assert.ok(alerts[0].includes('https://t.me/fixture_buyer'));
  assert.equal(h.db.sqlite.prepare('SELECT count(*) AS count FROM market_import_outcomes').get().count, 1);
});

test('the US VPS reads Target prices directly before asking a configured proxy', async t => {
  const h = routeHarness({
    ATLAS_TARGET_US_VPS_DIRECT: '1',
    ATLAS_TASHKENT_PROXY_URL: 'https://gateway.example.com/v1/fetch',
    ATLAS_TASHKENT_PROXY_SECRET: 'fixture-secret'.padEnd(32, 'x'),
  }), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());
  const calls = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(String(input));
    calls.push(url.hostname);
    assert.equal(url.hostname, 'redsky.target.com');
    assert.equal(url.searchParams.get('tcin'), '79616438');
    return Response.json({data: {product: {
      tcin: '79616438',
      item: {
        product_description: {title: 'Fixture mug'},
        enrichment: {image_info: {primary_image: {url: 'https://target.scene7.com/mug.jpg'}}},
      },
      price: {current_retail: 8},
    }}});
  });

  const url = 'https://www.target.com/p/fixture-mug/-/A-79616438';
  const response = await shopperImport(h, POST, {url, fresh: true});
  assert.equal(response.status, 200);
  const product = await response.json();
  assert.equal(product.price, 8);
  assert.equal(product.currency, 'USD');
  assert.deepEqual(calls, ['redsky.target.com']);
  await h.settle();
});

test('a Chanel US product uses the configured browser gateway on its first attempt', async t => {
  const gateway = 'https://gateway.example.com/v1/fetch';
  const h = routeHarness({
    ATLAS_TASHKENT_PROXY_URL: gateway,
    ATLAS_TASHKENT_PROXY_SECRET: 'fixture-secret'.padEnd(32, 'x'),
    ATLAS_IMPORT_PROXY_URL: 'https://egress.example.com/v1/fetch',
    ATLAS_IMPORT_PROXY_SECRET: 'fixture-secret'.padEnd(32, 'x'),
  }), {POST} = await h.route(importPath);
  t.after(() => h.db.sqlite.close());

  const url = 'https://www.chanel.com/us/makeup/p/132210/fixture-powder/';
  const data = {
    '@context': 'https://schema.org', '@type': 'Product', url, sku: '132210',
    name: 'Fixture powder', image: 'https://www.chanel.com/images/fixture.jpg',
    offers: {'@type': 'Offer', price: '61', priceCurrency: 'USD', availability: 'https://schema.org/InStock'},
  };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    calls.push(String(input));
    const request = JSON.parse(init.body);
    assert.equal(request.url, url);
    assert.equal(request.engine, 'browser');
    // The gateway is the only route for a browser store (30.11.2026): it keeps its own 13 s, no shorter turn.
    assert.equal(request.deadlineMs, undefined);
    const html = '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
    return Response.json({
      version: 1, status: 200, headers: {contentType: 'text/html'}, engine: 'browser',
      body: Buffer.from(html).toString('base64'),
    });
  });

  const response = await shopperImport(h, POST, {url, fresh: true});
  assert.equal(response.status, 200);
  const product = await response.json();
  assert.equal(product.title, 'Fixture powder');
  assert.equal(product.price, 61);
  assert.equal(product.currency, 'USD');
  assert.deepEqual(calls, [gateway]);
  await h.settle();
});
