import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {routeHarness} from './support/route-harness.mjs';
import {cookieConsentVersion} from '../lib/market/cookie-consent.ts';
import {
 emptyEngagement,engagementActiveMs,engagementPathProduct,engagementRetentionMs,engagementSearchTerm,
 recordShoppingProduct,recordShoppingSearch,shoppingEngagementPath,subscribeShoppingEngagement,
} from '../lib/market/customer-engagement.ts';

const owner='email:engagement@example.test';
const other='email:other-engagement@example.test';

function addAccount(db,id,cookieConsent){
 db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?, ?, ?, 0, 0, 0)')
  .run(id,'Engagement test',JSON.stringify({cookieConsent}));
}

function setConsent(db,id,cookieConsent){
 db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify({cookieConsent}),id);
}

function optIn(version=cookieConsentVersion){
 return {version,analytics:true,partners:false,at:Date.now()};
}

function batch(overrides={}){
 return {...emptyEngagement(),id:randomUUID(),sessionId:randomUUID(),activeMs:7542,clicks:3,views:2,...overrides};
}

test('shopping analytics only samples active foreground time and publishes sanitized terms and product ids',()=>{
 assert.equal(engagementActiveMs(55_000,70_000,0,true),5000);
 assert.equal(engagementActiveMs(30_000,65_000,25_000,false),0);
 assert.equal(engagementActiveMs(62_000,65_000,1000,true),0);
 assert.equal(engagementActiveMs(1000,600_000,0,true),59_000);
 assert.equal(shoppingEngagementPath('/orders'),false);
 assert.equal(shoppingEngagementPath('/cart/checkout'),false);
 assert.equal(shoppingEngagementPath('/order-by-link'),true);
 assert.equal(shoppingEngagementPath('/catalog/p/find-1'),true);
 assert.equal(engagementPathProduct('/catalog/p/find-1'),'find-1');
 assert.equal(engagementPathProduct('/catalog/p/private?name=1'),null);
 assert.equal(engagementSearchTerm('  NIKE   Air Max 90 '),'nike air max 90');
 for(const value of ['+998 90 123 45 67','buyer@example.test','https://example.test/a','пароль atlas','private token','sk-demoABCDEFGHIJKL','0000001','test 8600 1234 5678 9010']){
  assert.equal(engagementSearchTerm(value),null,value);
 }
 const signals=[];
 recordShoppingSearch('without tracker');
 const unbind=subscribeShoppingEngagement(signal=>signals.push(signal));
 recordShoppingSearch(' NIKE Air Max 90 ');
 recordShoppingSearch('someone@example.test');
 recordShoppingProduct('find-1');
 recordShoppingProduct('https://atlasmarket.uz');
 unbind();
 recordShoppingSearch('after withdraw');
 assert.deepEqual(signals,[{kind:'search',value:'nike air max 90'},{kind:'product',value:'find-1'}]);
});

test('analytics POST accepts only the signed-in account with current saved consent and deduplicates retries',async()=>{
 const h=routeHarness();
 const route=await h.route('app/api/customer-engagement/route.ts');
 const server=await h.route('lib/market/customer-engagement-server.ts');
 const {initialCatalog}=await h.route('lib/market/catalog-editor.ts');
 const entry=initialCatalog().entries.find(row=>row.published);
 assert.ok(entry?.id);
 h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('catalog',?,0,'test')")
  .run(JSON.stringify({revision:0,entries:[entry],collections:[],bundledSyncDisabled:true}));
 addAccount(h.db,owner,optIn('2026-11-02'));
 addAccount(h.db,other,optIn());
 const first=h.signIn({userId:owner}),second=h.signIn({userId:other});
 const send=(body,opts={})=>h.call(route.POST,{method:'POST',url:'/api/customer-engagement',body,...opts});
 const base=batch({searches:[' Nike  Air Max 90 ','buyer@example.test'],products:[entry.id,'not-a-published-id']});
 assert.equal((await send(base)).status,401);
 assert.equal((await send(base,{cookie:first,origin:'https://other.example'})).status,403);
 assert.equal((await send({...base,accountId:other},{cookie:first})).status,400);
 assert.equal((await send({...base,activeMs:60_001},{cookie:first})).status,400);
 assert.equal((await send(base,{cookie:first})).status,204);
 assert.equal((await server.customerEngagement(owner)).sessions,0);
 setConsent(h.db,owner,optIn());
 assert.equal((await send(base,{cookie:first})).status,204);
 const replay=await send(base,{cookie:first});
 assert.equal(replay.status,204);
 assert.equal(replay.headers.get('cache-control'),'no-store');
 assert.equal((await send(batch({sessionId:base.sessionId,activeMs:2600,clicks:1,views:0,searches:['nike air max 90']}),{cookie:first})).status,204);
 assert.equal((await send(batch(),{cookie:second})).status,204);
 const result=await server.customerEngagement(owner);
 assert.deepEqual([result.customers,result.sessions,result.activeSeconds,result.clicks,result.views],[1,1,10,4,2]);
 assert.deepEqual(result.searches.map(({term,count})=>[term,count]),[['nike air max 90',2]]);
 assert.deepEqual(result.products.map(({id,count})=>[id,count]),[[entry.id,1]]);
 const total=await server.storefrontEngagement();
 assert.deepEqual([total.customers,total.sessions,total.activeSeconds,total.clicks,total.views],[2,2,17,7,4]);
 setConsent(h.db,owner,{...optIn(),analytics:false});
 assert.equal((await send(batch(),{cookie:first})).status,204);
 assert.deepEqual(await server.customerEngagement(owner),result);
});

test('shop activity expires after thirty days and account deletion removes remaining rows',async()=>{
 const h=routeHarness();
 const server=await h.route('lib/market/customer-engagement-server.ts');
 addAccount(h.db,owner,optIn());
 const now=Date.now();
 await server.recordCustomerEngagement(owner,batch({searches:['winter shoes']}),now-engagementRetentionMs-1);
 await server.recordCustomerEngagement(owner,batch({searches:['winter hat']}),now);
 assert.deepEqual((await server.customerEngagement(owner,now)).searches.map(row=>row.term),['winter hat']);
 await server.pruneCustomerEngagement(now);
 assert.equal(h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_customer_engagement').get().n,1);
 h.db.sqlite.prepare('DELETE FROM market_accounts WHERE user_id=?').run(owner);
 assert.equal(h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_customer_engagement').get().n,0);
});
