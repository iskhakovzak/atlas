import test from 'node:test';
import assert from 'node:assert/strict';
import {addToCart,blank,cartSignature,checkoutCart,products} from '../lib/market/domain.ts';
import {customsVersion} from '../lib/market/world.ts';
import {routeHarness} from './support/route-harness.mjs';

const owner={userId:'email:owner@atlas.test',email:'owner@atlas.test',method:'google'};
const customer='email:customer@atlas.test';
const helper='admin@atlas.test';
const buyer='tg:123456';
const now=Date.now();
const fixtureItems=products.filter(item=>!item.sourceUrl&&item.variants.length).slice(0,2);
const address={recipient:'Customer',region:'Ташкент',city:'Ташкент',address:'Fixture street',phone:'+998901234567',postalCode:'100001',comment:''};
function seed(h,id,state) {
  h.db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,0,?,?)')
    .run(id,'Fixture',JSON.stringify(state),now,now);
}

test('CRM shows variant links and the signed Telegram profile while isolating personal shopping analytics',async()=>{
  const h=routeHarness();
  const [operations,overview]=await Promise.all([
    h.route('app/api/operations/route.ts'),h.route('app/api/operations/customers/engagement/route.ts'),
  ]);
  const ownerCookie=h.signIn(owner), buyerCookie=h.signIn({userId:customer,email:'customer@atlas.test'});
  const delegated=h.signIn({userId:'email:'+helper,email:helper});
  const db=h.db.sqlite;
  db.prepare("INSERT INTO market_staff_directory (id,email,display_name,role,status,created_at,updated_at) VALUES ('delegated',?,?,'admin','active',?,?)")
    .run(helper,'Delegated admin',now,now);
  const cart=addToCart(blank(),fixtureItems[0],fixtureItems[0].variants[0],now);
  const ordered=checkoutCart(cart,'crm-launch',cartSignature(cart.cart),false,now,customsVersion,address,undefined,undefined,undefined,undefined,undefined,undefined,undefined,true);
  const variantProduct={...cart.cart[0].product,sourceUrl:'https://www.ebay.com/itm/157751149633?var=111',sourceVariantId:'459304625551'};
  const state={...ordered,orders:ordered.orders.map(order=>({...order,product:variantProduct})),
    cart:[{...cart.cart[0],product:variantProduct}],
    launchContact:{phone:address.phone,telegramUsername:'entered_by_customer',savedAt:now}};
  seed(h,customer,state);
  db.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,'telegram','Fixture',?)").run(buyer,customer,now);
  db.prepare('INSERT INTO market_telegram_contacts (subject,name,username,updated_at) VALUES (?,?,?,?)').run(buyer,'Telegram customer','verified_buyer',now);
  db.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at) VALUES (?,?,?,?,?)')
    .run('f'.repeat(32),customer,'crm-launch',state.orders[0].id,now);
  const read=cookie=>h.call(operations.GET,{cookie,url:'/?customer='+encodeURIComponent(customer)});
  assert.equal((await read(buyerCookie)).status,403);
  const response=await read(ownerCookie);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const card=await response.json();
  const source='https://www.ebay.com/itm/157751149633?var=459304625551';
  assert.equal(card.cart[0].sourceUrl,source);
  assert.equal(card.orders[0].sourceUrl,source);
  assert.equal(card.orders[0].operatorConfirmedAt,null);
  assert.deepEqual(card.telegram,{subject:buyer,name:'Telegram customer',username:'verified_buyer',url:'https://t.me/verified_buyer'});
  assert.equal(card.telegramUsername,'entered_by_customer');
  assert.equal(card.engagement.days,30);
  assert.equal((await (await read(delegated)).json()).engagement,null);
  assert.equal((await h.call(overview.GET,{cookie:delegated})).status,403);
  assert.equal((await h.call(overview.GET,{cookie:ownerCookie})).status,200);
});

test('the commerce overview groups order lines by checkout and reports basket and merchandise totals in soum',async()=>{
  const h=routeHarness();
  const {crmMerchantItemUrl,storefrontCommerce}=await h.route('lib/market/customer-crm-server.ts');
  let basket=blank();
  for(const item of fixtureItems) basket=addToCart(basket,item,item.variants[0],now);
  const checkout=checkoutCart(basket,'two-lines',cartSignature(basket.cart),false,now,customsVersion,address);
  const excluded={...checkout.orders[0],id:'AT-CANCELLED',batchId:'cancelled',cancelled:true};
  const deferred={...basket.cart[1],selected:false};
  seed(h,customer,{...checkout,orders:[...checkout.orders,excluded],cart:[basket.cart[0],deferred]});
  const stats=await storefrontCommerce(now);
  assert.equal(stats.orders,1);
  assert.equal(stats.units,2);
  assert.equal(stats.openCarts,1);
  assert.equal(stats.averageCartTotal,basket.cart[0].quote.total);
  assert.equal(stats.averageOrderTotal,checkout.orders.reduce((sum,item)=>sum+item.checkoutSnapshot.total,0));
  assert.equal(stats.averageItemPrice,Math.round(checkout.orders.reduce((sum,item)=>sum+item.checkoutSnapshot.goods,0)/2));
  assert.equal(stats.products.length,2);
  assert.equal(crmMerchantItemUrl({sourceUrl:'http://127.0.0.1/private'},'x'),null);
  assert.equal(crmMerchantItemUrl({sourceUrl:'https://shop.example:444/cart'},'x'),null);
});
