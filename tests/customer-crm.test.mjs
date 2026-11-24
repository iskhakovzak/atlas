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


test('a completed sign-in appears in the live customer list before the buyer opens the account page',async()=>{
  const h=routeHarness();
  const [auth,operations]=await Promise.all([h.route('lib/auth/server.ts'),h.route('app/api/operations/route.ts')]);
  const staff=h.signIn(owner);
  const verified={userId:customer,email:'customer@atlas.test',method:'google',displayName:'New customer',contact:'customer@atlas.test'};
  const cookie=(await auth.createSession(verified)).split(';',1)[0];
  const list=(authCookie)=>h.call(operations.GET,{url:'/?customers=list',cookie:authCookie});
  assert.equal((await list(cookie)).status,403);
  const refreshed=await list(staff);
  assert.equal(refreshed.headers.get('cache-control'),'no-store');
  const {accounts}=await refreshed.json();
  assert.equal(accounts.find(account=>account.id===customer)?.name,'New customer');
  assert.equal((await h.call(operations.GET,{url:'/?customer='+encodeURIComponent(customer),cookie:staff})).status,200);
  await auth.createSession({...verified,displayName:'New provider name'});
  await h.settle();
  assert.equal(h.db.sqlite.prepare('SELECT name FROM market_accounts WHERE user_id=?').get(customer).name,'New customer');
});

test('Telegram support finds current verified usernames and keeps guest IDs usable',async()=>{
  const h=routeHarness();
  const telegram=await h.route('app/api/operations/telegram/route.ts');
  const staff=h.signIn(owner),guest='tg:123457';
  seed(h,customer,blank());
  const db=h.db.sqlite;
  db.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,'telegram','Fixture',?)").run(buyer,customer,now);
  const createDialog=db.prepare("INSERT INTO market_telegram_dialogs (subject,name,username,locale,updated_at) VALUES (?,?,?,'ru',?)");
  createDialog.run(buyer,'Telegram customer','old_handle',now);
  createDialog.run(guest,'Guest customer','',now);
  db.prepare("UPDATE market_telegram_contacts SET username='current_handle',updated_at=? WHERE subject=?").run(now+1,buyer);
  const read=(query)=>h.call(telegram.GET,{url:'/?'+new URLSearchParams(query),cookie:staff});
  const linked=await (await read({dialog:buyer})).json();
  assert.equal(linked.dialog.username,'current_handle');
  assert.equal(linked.accountId,customer);
  const match=await (await read({q:'@current_handle'})).json();
  assert.equal(match.dialogs[0]?.subject,buyer);
  const matchId=await (await read({q:'123457'})).json();
  assert.equal(matchId.dialogs[0]?.subject,guest);
  const unlinked=await (await read({dialog:guest})).json();
  assert.equal(unlinked.dialog.subject,guest);
  assert.equal(unlinked.dialog.username,'');
  assert.equal(unlinked.accountId,null);
});


test('a signed-in import notice opens the canonical Atlas customer and an anonymous notice has no customer link',async t=>{
  const h=routeHarness({ATLAS_IMPORT_MONITOR:'on',TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_BOT_USERNAME:'atlas_test_bot',ATLAS_MONITOR_TELEGRAM:'112200'});
  const sent=[];
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.equal(new URL(String(url)).hostname,'api.telegram.org');
    const payload=JSON.parse(init.body);
    assert.equal(String(payload.chat_id),'112200');
    sent.push(payload.text);
    return Response.json({ok:true,result:{message_id:9200+sent.length}});
  });
  const importer=await h.route('app/api/import/route.ts');
  seed(h,customer,blank());
  const cookie=h.signIn({userId:customer,email:'customer@atlas.test',displayName:'Fixture buyer'});
  h.db.sqlite.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,'telegram','Fixture',?)")
    .run(buyer,customer,now);
  h.db.sqlite.prepare("INSERT INTO market_telegram_contacts (subject,name,username,updated_at) VALUES (?,?,?,?)")
    .run(buyer,'Fixture buyer','verified_buyer',now);

  const attempt=async authCookie=>{
    const response=await h.call(importer.POST,{method:'POST',cookie:authCookie,body:{url:'https://example.com/example-product'}});
    assert.equal((await response.json()).manualEntryAvailable,true);
    await h.settle();
  };
  await attempt(cookie);
  await attempt(undefined);
  assert.equal(sent.length,2);
  assert.ok(sent[0].includes('https://atlasmarket.uz/admin?tab=customers&amp;customer=email%3Acustomer%40atlas.test'));
  assert.ok(sent[0].includes('https://t.me/verified_buyer'));
  assert.match(sent[1],/Покупатель: не вошёл в аккаунт/);
  assert.doesNotMatch(sent[1],/tab=customers/);
});
