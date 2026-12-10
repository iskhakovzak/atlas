import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {routeHarness} from './support/route-harness.mjs';
import {addToCart,blank,cartSignature,checkoutCart,confirmDemoPayment,products,tariff} from '../lib/market/domain.ts';
import {customsVersion} from '../lib/market/world.ts';
import {commerceCopy, faqReply, parseCommerceUpdate} from '../lib/market/telegram-commerce.ts';

const buyerId='email:buyer@atlas.test';
const phone='+998901234567';
const article=products.find(item=>!item.sourceUrl&&item.variants.length);
const delivery={recipient:'Atlas fixture',phone,region:'Ташкент',city:'Ташкент',address:'Тестовая улица 10',postalCode:'100001',comment:''};
const tg=(id,fields)=>({message:{message_id:580,chat:{id,type:'private'},from:{id,first_name:'Fixture',language_code:'ru'},...fields}});
const owner={userId:'email:owner@atlas.test',email:'owner@atlas.test',method:'google'};
const seed=(h,id,state)=>h.db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,0,?,?)').run(id,'Fixture',JSON.stringify(state),Date.now(),Date.now());

test('a Google checkout requires a phone, persists an unpaid request once, and hands it off only to a matching Telegram contact',async t=>{
  const h=routeHarness({TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_BOT_USERNAME:'atlas_test_bot',ATLAS_TELEGRAM_NOTICES:'on',ATLAS_MONITOR_TELEGRAM:'112200'});
  const sent=[];
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const endpoint=new URL(String(url));
    if(endpoint.hostname==='cbu.uz')return Response.json([{Ccy:'USD',Rate:'12500.00',Date:'22.11.2026'}]);
    assert.equal(endpoint.hostname,'api.telegram.org');
    const body=JSON.parse(init.body);
    sent.push({method:endpoint.pathname.split('/').at(-1),body});
    return Response.json({ok:true,result:{message_id:9000+sent.length}});
  });
  const [actions,handoff,webhook,operator,crm]=await Promise.all([
    h.route('app/api/actions/route.ts'),h.route('app/api/checkout/telegram/route.ts'),h.route('app/api/auth/telegram/webhook/route.ts'),
    h.route('app/api/operations/route.ts'),h.route('app/api/operations/telegram/route.ts'),
  ]);
  const buyer=h.signIn({userId:buyerId,email:'buyer@atlas.test',method:'google'}),staff=h.signIn(owner);
  const fixed={...tariff,fxSource:'manual'};
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,'test')").run(JSON.stringify(fixed),Date.now());
  const cart=addToCart(blank(),article,article.variants[0],Date.now(),fixed);
  seed(h,buyerId,cart);
  const actor=(cookie,action,revision)=>h.call(actions.POST,{method:'POST',cookie,body:{action,revision}});
  const checkout={type:'checkout',key:'launch-fixture-1',signature:cartSignature(cart.cart),useBalance:false,expectedCredit:0,consentVersion:customsVersion,delivery};
  const denied=await actor(buyer,checkout,0);
  assert.equal(denied.status,400);
  assert.equal((await denied.json()).errorCode,'err_100');
  assert.equal((await actor(buyer,{type:'contact-profile',value:{phone:'invalid'}},0)).status,400);
  const saved=await actor(buyer,{type:'contact-profile',value:{phone,telegramUsername:'@fixture'}},0);
  assert.equal(saved.status,200);
  assert.equal((await saved.json()).state.launchContact.telegramUsername,'fixture');
  const placed=await actor(buyer,checkout,1);
  assert.equal(placed.status,200,JSON.stringify(await placed.clone().json()));
  const result=await placed.json();
  const order=result.state.orders[0];
  assert.equal(order.payment.status,'pending');
  assert.equal(order.manualCheckout,true);
  assert.deepEqual(order.delivery,delivery);
  assert.equal(result.state.cart.length,0);
  const paused=await h.call(operator.POST,{method:'POST',cookie:staff,body:{kind:'checkout-intake',paused:true,expectedUpdatedAt:0}});
  assert.equal(paused.status,200);
  assert.equal((await actor(buyer,checkout,1)).status,200);
  await h.settle();
  assert.equal(h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_order_requests').get().n,1);
  assert.equal(sent.filter(row=>row.body.chat_id==='112200'&&row.body.text.includes('Новая заявка')).length,1);
  assert.equal(sent.some(row=>row.body.text.includes(phone)||row.body.text.includes(delivery.address)),false);
  const fakePay=await actor(buyer,{type:'payment-demo-batch',batchId:checkout.key,amount:order.payment.amount},2);
  assert.equal(fakePay.status,400);
  assert.equal((await fakePay.json()).errorCode,'err_101');
  const mark={kind:'action',accountId:buyerId,revision:2,action:{type:'manual-payment-record',id:order.id,batchId:checkout.key,amount:order.payment.amount}};
  assert.equal((await h.call(operator.POST,{method:'POST',cookie:staff,body:mark})).status,409);
  assert.equal((await h.call(crm.GET,{cookie:buyer})).status,403);
  const stranger=h.signIn({userId:'email:other@atlas.test',email:'other@atlas.test',method:'google'});
  const invite=async(cookie)=>h.call(handoff.POST,{method:'POST',cookie,body:{batchId:checkout.key}});
  assert.equal((await invite(stranger)).status,404);
  const offered=await invite(buyer);
  assert.equal(offered.status,200);
  const token=new URL((await offered.json()).url).searchParams.get('start');
  assert.match(token,/^o_[A-Za-z0-9_-]{32}$/);
  const secret=createHash('sha256').update('telegram-webhook:'+h.env.ATLAS_AUTH_SECRET+':fake').digest('hex').slice(0,48);
  const post=(body,key=secret)=>h.call(webhook.POST,{method:'POST',headers:{'x-telegram-bot-api-secret-token':key},body});
  assert.equal((await post(tg(222333,{text:'/start '+token}),'bad')).status,403);
  await post(tg(222333,{text:'/start '+token}));
  await post(tg(222333,{contact:{user_id:555666,phone_number:phone}}));
  await post(tg(222333,{contact:{user_id:222333,phone_number:'+998909999999'}}));
  assert.equal(h.db.sqlite.prepare('SELECT confirmed_at FROM market_order_requests').get().confirmed_at,null);
  assert.equal(sent.some(row=>row.body.chat_id==='222333' && row.body.text.includes(order.id)),false);
  await post(tg(555666,{text:'/start '+token}));
  await post(tg(555666,{contact:{user_id:555666,phone_number:phone}}));
  await post(tg(555666,{contact:{user_id:555666,phone_number:phone}}));
  await h.settle();
  const request=h.db.sqlite.prepare('SELECT telegram_subject,confirmed_at FROM market_order_requests').get();
  assert.equal(request.telegram_subject,'tg:555666');
  assert.ok(request.confirmed_at);
  assert.equal(sent.filter(row=>row.body.chat_id==='112200'&&row.body.text.includes('Клиент подтвердил')).length,1);
  const second=await invite(buyer);
  assert.equal((await second.json()).confirmedAt,request.confirmed_at);
  const marked=await h.call(operator.POST,{method:'POST',cookie:staff,body:mark});
  assert.equal(marked.status,200,JSON.stringify(await marked.clone().json()));
  assert.equal((await marked.json()).account.state.orders[0].payment.status,'paid');
  const card=await h.call(operator.GET,{url:'/?customer='+encodeURIComponent(buyerId),cookie:staff});
  assert.equal(card.status,200);
  const profile=await card.json();
  assert.deepEqual(profile.activity.filter(event=>event.reference===order.id).map(event=>event.kind).sort(),['checkout','telegram-confirmed']);
  assert.equal(profile.dialogs[0].subject,'tg:555666');
  assert.equal(profile.orders[0].variant,article.variants[0]);
  assert.equal(profile.orders[0].quantity,1);
  await h.settle();
});

test('only the primary administrator can pause new requests; customers can still edit the cart and check out after resuming',async()=>{
  const h=routeHarness();
  const [actions,operations,status]=await Promise.all([
    h.route('app/api/actions/route.ts'),
    h.route('app/api/operations/route.ts'),
    h.route('app/api/checkout/status/route.ts'),
  ]);
  const fixed={...tariff,fxSource:'manual'},now=Date.now();
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,'test')").run(JSON.stringify(fixed),now);
  h.db.sqlite.prepare("INSERT INTO market_staff_directory (id,email,display_name,role,status,created_at,updated_at) VALUES ('support','support@atlas.test','Support','support','active',?,?)").run(now,now);
  const admin=h.signIn(owner);
  const support=h.signIn({userId:'email:support@atlas.test',email:'support@atlas.test',method:'email'});
  h.db.sqlite.prepare("INSERT INTO market_staff_directory (id,email,display_name,role,status,created_at,updated_at) VALUES ('other-admin','admin@atlas.test','Other admin','admin','active',?,?)").run(now,now);
  const otherAdmin=h.signIn({userId:'email:admin@atlas.test',email:'admin@atlas.test',method:'email'});
  const buyer=h.signIn({userId:buyerId,email:'buyer@atlas.test',method:'email'});
  const cart=addToCart(blank(),article,article.variants[0],now,fixed);
  seed(h,buyerId,cart);
  const act=(action,revision)=>h.call(actions.POST,{method:'POST',cookie:buyer,body:{action,revision},headers:{'accept-language':'en'}});
  const change=(cookie,paused,expectedUpdatedAt,origin)=>h.call(operations.POST,{method:'POST',cookie,origin,body:{kind:'checkout-intake',paused,expectedUpdatedAt}});
  const publicStatus=()=>h.call(status.GET,{url:'/api/checkout/status'});
  assert.deepEqual(await (await publicStatus()).json(),{paused:false});
  assert.equal((await change(undefined,true,0)).status,401);
  assert.equal((await change(buyer,true,0)).status,403);
  assert.equal((await change(support,true,0)).status,403);
  assert.equal((await change(otherAdmin,true,0)).status,403);
  assert.equal((await change(admin,true,0,'https://unrelated.example')).status,403);
  const paused=await change(admin,true,0);
  assert.equal(paused.status,200);
  const {orderIntake}=await paused.json();
  assert.equal(orderIntake.paused,true);
  const publicPaused=await publicStatus();
  assert.deepEqual(await publicPaused.json(),{paused:true});
  assert.equal(publicPaused.headers.get('cache-control'),'no-store');
  assert.equal((await h.call(operations.GET,{cookie:support,url:'/?system=1'})).status,403);
  assert.deepEqual((await (await h.call(operations.GET,{cookie:admin,url:'/?system=1'})).json()).system.orderIntake,orderIntake);

  const checkout={type:'checkout',key:'manual-pause',signature:cartSignature(cart.cart),useBalance:false,expectedCredit:0,consentVersion:customsVersion,delivery};
  const refused=await act(checkout,0);
  assert.equal(refused.status,409);
  assert.deepEqual(await refused.json(),{errorCode:'err_104',error:'New orders are temporarily paused. Your items will stay in your cart.'});
  const blocked=h.db.sqlite.prepare('SELECT revision,state FROM market_accounts WHERE user_id=?').get(buyerId);
  assert.equal(blocked.revision,0);
  assert.equal(blocked.state,JSON.stringify(cart));
  const changed=await act({type:'cart-quantity',id:cart.cart[0].id,quantity:2},0);
  assert.equal(changed.status,200);
  const edited=await changed.json();
  assert.equal(edited.state.cart[0].quantity,2);
  assert.equal((await change(admin,false,0)).status,409);
  assert.equal((await change(admin,false,orderIntake.updatedAt)).status,200);
  assert.deepEqual(await (await publicStatus()).json(),{paused:false});

  const placed=await act({...checkout,signature:cartSignature(edited.state.cart)},edited.revision);
  assert.equal(placed.status,200,JSON.stringify(await placed.clone().json()));
  assert.equal((await placed.json()).state.orders[0].quantity,2);
  await h.settle();
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_audit_events WHERE action='checkout.intake'").get().n,2);
});

test('only the appropriate staff can accept a request and agree to payment on receipt without booking funds',async()=>{
  const h=routeHarness();
  const [actions,operations]=await Promise.all([
    h.route('app/api/actions/route.ts'),h.route('app/api/operations/route.ts'),
  ]);
  const fixed={...tariff,fxSource:'manual'};
  const now=Date.now();
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,'test')").run(JSON.stringify(fixed),now);
  const staffRole=(role)=>{
    const email=role+'@atlas.test';
    h.db.sqlite.prepare("INSERT INTO market_staff_directory (id,email,display_name,role,status,created_at,updated_at) VALUES (?,?,?,?,'active',?,?)")
      .run(role,email,role,role,now,now);
    return h.signIn({userId:'email:'+email,email,method:'google'});
  };
  const admin=h.signIn(owner),finance=staffRole('finance'),procurement=staffRole('procurement'),warehouse=staffRole('warehouse');
  const buyer=h.signIn({userId:buyerId,email:'buyer@atlas.test',method:'google'});
  const cart=addToCart(blank(),article,article.variants[0],now,fixed);
  seed(h,buyerId,cart);
  const act=(revision,action)=>h.call(actions.POST,{method:'POST',cookie:buyer,body:{revision,action}});
  const checkout={type:'checkout',key:'receipt-fixture',signature:cartSignature(cart.cart),useBalance:false,expectedCredit:0,consentVersion:customsVersion,delivery};
  assert.equal((await act(0,{type:'contact-profile',value:{phone}})).status,200);
  const placed=await act(1,checkout);
  assert.equal(placed.status,200,JSON.stringify(await placed.clone().json()));
  const order=(await placed.json()).state.orders[0];
  const accept={kind:'order-request-accept',accountId:buyerId,revision:2,orderId:order.id,batchId:checkout.key};
  const terms={type:'manual-payment-on-receipt',id:order.id,batchId:checkout.key,amount:order.payment.amount};
  const write=(cookie,body)=>h.call(operations.POST,{method:'POST',cookie,body});
  const update=(cookie,action,revision=2)=>write(cookie,{kind:'action',accountId:buyerId,revision,action});
  assert.equal((await write(warehouse,accept)).status,403);
  assert.equal((await write(finance,accept)).status,403);
  assert.equal((await update(finance,terms)).status,403);
  assert.equal((await update(admin,terms)).status,409);
  assert.equal((await write(procurement,{...accept,revision:1})).status,409);
  const accepted=await write(procurement,accept);
  assert.equal(accepted.status,200,JSON.stringify(await accepted.clone().json()));
  const review=(await accepted.json()).request;
  assert.equal(review.confirmedAt,null);
  assert.ok(review.operatorConfirmedAt);
  const retry=await write(procurement,accept);
  assert.deepEqual((await retry.json()).request,review);
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_audit_events WHERE action='order.request-accept'").get().n,1);
  assert.equal((await update(procurement,terms)).status,403);
  assert.equal((await update(admin,{...terms,amount:terms.amount+1})).status,400);
  const enabled=await update(admin,terms);
  assert.equal(enabled.status,200,JSON.stringify(await enabled.clone().json()));
  const current=(await enabled.json()).account;
  assert.equal(current.state.orders[0].payment.status,'pending');
  assert.equal(current.state.orders[0].payment.onReceipt,true);
  assert.equal(current.state.entries.some(entry=>entry.id==='manual-payment:'+order.id),false);
  assert.equal((await update(finance,{...terms,type:'manual-payment-record'},current.revision)).status,400);
  assert.equal((await act(current.revision,{type:'payment-demo-batch',batchId:checkout.key,amount:terms.amount})).status,400);
  const restored=await update(admin,{...terms,enabled:false},current.revision);
  assert.equal(restored.status,200);
  const reverted=(await restored.json()).account;
  assert.equal(reverted.state.orders[0].payment.onReceipt,undefined);
  const prepaid=await update(finance,{...terms,type:'manual-payment-record'},reverted.revision);
  assert.equal(prepaid.status,200);
  const paid=(await prepaid.json()).account;
  assert.equal(paid.state.orders[0].payment.status,'paid');
  const cancelled=await act(paid.revision,{type:'cancel',id:order.id});
  assert.equal(cancelled.status,200);
  const cancelledState=(await cancelled.json()).state;
  assert.equal(cancelledState.orders[0].cancelled,true);
  assert.equal(cancelledState.orders[0].payment.status,'paid');
  assert.equal(cancelledState.orders[0].issueCase.status,'refund-review');
  // The refund the operators review is their case note: the customer's answer shows the case status only, and the
  // stored order keeps the amount for staff (lib/market/customer-state.ts, 11.12.2026).
  assert.equal(cancelledState.orders[0].issueCase.proposedRefund,undefined);
  const storedOrder=JSON.parse(h.db.sqlite.prepare('SELECT state FROM market_accounts WHERE user_id=?').get(buyerId).state).orders[0];
  assert.equal(storedOrder.issueCase.proposedRefund,terms.amount);
  assert.equal(cancelledState.entries.some(entry=>entry.id==='cancel:'+order.id),false);
  await h.settle();
});

test('order milestones stay ordered for the linked customer while a previous send is slow', { timeout: 8_000 }, async t => {
  const h = routeHarness({ TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_BOT_USERNAME: 'atlas_test_bot', ATLAS_TELEGRAM_NOTICES: 'on' });
  const sent = [], started = [];
  const purchaseStarted = Promise.withResolvers(), releasePurchase = Promise.withResolvers();
  t.after(() => releasePurchase.resolve());
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(String(url)).pathname, '/botfake/sendMessage');
    const message = JSON.parse(init.body);
    started.push(message.text);
    if (message.text.startsWith('<b>Выкуп подтверждён</b>')) {
      purchaseStarted.resolve();
      await releasePurchase.promise;
    }
    sent.push(message);
    return Response.json({ ok: true, result: { message_id: sent.length } });
  });
  const [actions, operations] = await Promise.all([h.route('app/api/actions/route.ts'), h.route('app/api/operations/route.ts')]);
  const fixed = { ...tariff, fxSource: 'manual' }, now = Date.now();
  h.db.sqlite.prepare("INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES ('pricing',?,?,'test')").run(JSON.stringify(fixed), now);
  h.db.sqlite.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?,'telegram','',?)")
    .run('tg:445566', buyerId, now - 1000);
  const cart = addToCart(blank(), article, article.variants[0], now, fixed);
  cart.communication = { ...cart.communication, telegramEnabled: true, telegramSince: now };
  seed(h, buyerId, cart);
  const staff = h.signIn(owner), buyer = h.signIn({ userId: buyerId, email: 'buyer@atlas.test', method: 'google' });
  const act = (revision, action) => h.call(actions.POST, { method: 'POST', cookie: buyer, body: { revision, action } });
  assert.equal((await act(0, { type: 'contact-profile', value: { phone } })).status, 200);
  const batchId = 'notice-fixture';
  const checkout = await act(1, { type: 'checkout', key: batchId, signature: cartSignature(cart.cart), useBalance: false, expectedCredit: 0, consentVersion: customsVersion, delivery });
  assert.equal(checkout.status, 200);
  const order = (await checkout.json()).state.orders[0];
  const ops = (body, cookie = staff) => h.call(operations.POST, { method: 'POST', cookie, body: { accountId: buyerId, ...body } });
  assert.equal((await ops({ kind: 'order-request-accept', revision: 2, orderId: order.id, batchId })).status, 200);
  await h.settle();
  sent.length = started.length = 0;
  let revision = 2;
  const update = async (type, extra = {}, wait = true) => {
    const response = await ops({ kind: 'action', revision, action: { id: order.id, type, ...extra } });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    const { account } = await response.json();
    revision = account.revision;
    if (wait) await h.settle();
    return account.state;
  };

  const payment = await update('manual-payment-record', { batchId, amount: order.payment.amount });
  assert.equal(payment.orders[0].payment.status, 'paid');
  assert.match(sent[0].text, /Оплата подтверждена Atlas[\s\S]*notice-fixture/);
  assert.equal((await ops({ kind: 'action', revision, action: { type: 'pickup-ready', id: order.id } })).status, 400);
  await update('advance', { expected: 0 }, false);
  await purchaseStarted.promise;
  const tracking = { carrier: 'Atlas & Test', trackingNumber: 'TRACK-123456', warehouseCode: 'Private warehouse' };
  await update('parcel-set', tracking, false);
  await update('parcel-set', tracking, false);
  await update('parcel-set', { ...tracking, warehouseCode: 'New private warehouse' }, false);
  assert.equal(sent.length, 1);

  // Reuse a saved, bought order to exercise the last leg without introducing a carrier or real parcel.
  const latest = h.db.sqlite.prepare('SELECT state FROM market_accounts WHERE user_id=?').get(buyerId);
  const atPickup = JSON.parse(latest.state);
  Object.assign(atPickup.orders[0], { status: 4, transitStage: 'tashkent' });
  h.db.sqlite.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify(atPickup), buyerId);
  const action = { type: 'pickup-ready', id: order.id };
  assert.equal((await ops({ kind: 'action', revision, action }, buyer)).status, 403);
  assert.equal((await act(revision, action)).status, 400);
  const ready = await update(action.type, {}, false);
  assert.ok(ready.orders[0].pickupReadyAt);
  assert.equal(ready.orders[0].status, 4);
  await update('pickup-ready', {}, false);
  const queue = () => h.db.sqlite.prepare('SELECT revision FROM market_telegram_order_notice_queue WHERE account_id=? ORDER BY revision').all(buyerId).map(item => item.revision);
  assert.deepEqual(queue(), [4, 5, 7]);
  const { flushTelegramOrderNotices } = await h.route('lib/market/telegram-notices-server.ts');
  assert.deepEqual(await flushTelegramOrderNotices(), { delivered: 0, retry: 0, failed: 0 });
  assert.equal(started.length, 2);
  releasePurchase.resolve();
  await h.settle();
  assert.deepEqual(queue(), []);
  assert.equal(sent.length, 4);
  assert.match(sent[1].text, /<b>Выкуп подтверждён<\/b>/);
  assert.match(sent[2].text, /Atlas &amp; Test · <code>TRACK-123456<\/code>/);
  assert.match(sent[3].text, /<b>Готов к выдаче<\/b>/);
  assert.match(sent[3].reply_markup.inline_keyboard[0][0].url, /\/account\/parcels\//);
  for (const message of sent) {
    assert.equal(String(message.chat_id), '445566');
    assert.doesNotMatch(message.text, /Private warehouse|Тестовая улица|998901234567/);
  }
});

test('support messages are deduplicated, stay visible to staff, and delivered replies are recorded together with the dialog',async t=>{
  const h=routeHarness({TELEGRAM_BOT_TOKEN:'fake',TELEGRAM_BOT_USERNAME:'atlas_test_bot',ATLAS_TELEGRAM_NOTICES:'on',ATLAS_MONITOR_TELEGRAM:'112200'});
  h.db.sqlite.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?, 'telegram','',?)")
    .run('tg:112200',owner.userId,Date.now());
  const sent=[];
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.match(String(url),/^https:\/\/api\.telegram\.org\//);
    const body=JSON.parse(init.body);
    sent.push(body);
    return Response.json({ok:true,result:{message_id:8000+sent.length}});
  });
  const webhook=await h.route('app/api/auth/telegram/webhook/route.ts');
  const crm=await h.route('app/api/operations/telegram/route.ts');
  const key=createHash('sha256').update('telegram-webhook:'+h.env.ATLAS_AUTH_SECRET+':fake').digest('hex').slice(0,48);
  const post=(body)=>h.call(webhook.POST,{method:'POST',headers:{'x-telegram-bot-api-secret-token':key},body});
  await post(tg(555666,{text:'Цены актуальные?'}));
  await post(tg(555666,{text:'Цены актуальные?'}));
  await h.settle();
  assert.equal(h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_messages WHERE author='customer'").get().n,1);
  assert.equal(sent.filter(body=>body.chat_id==='555666').length,1);
  assert.equal(sent.filter(body=>body.chat_id==='112200').length,1);
  const cookie=h.signIn(owner),reply={subject:'tg:555666',text:'Сумму сверим перед оплатой.',key:crypto.randomUUID()};
  assert.equal((await h.call(crm.POST,{method:'POST',cookie,origin:'https://another.test',body:reply})).status,403);
  const response=await h.call(crm.POST,{method:'POST',cookie,body:reply});
  assert.equal(response.status,200);
  const thread=await response.json();
  assert.equal(thread.messages.find(message=>message.author==='operator').delivery,'sent');
  assert.equal(thread.dialog.pending_since,null);
  await h.call(crm.POST,{method:'POST',cookie,body:reply});
  assert.equal(sent.filter(body=>body.text?.endsWith('\n\n'+reply.text)).length,1);
  const alertId=8000+sent.findIndex(body=>body.chat_id==='112200')+1;
  await post(tg(112200,{message_id:581,text:'Отвечаю из Telegram',reply_to_message:{message_id:alertId}}));
  await h.settle();
  assert.equal(sent.filter(body=>body.text?.endsWith('\n\nОтвечаю из Telegram')&&body.chat_id==='555666').length,1);
});

test('the price FAQ answers the shopper’s question about price accuracy',()=>{
  assert.equal(faqReply('Здравствуйте. Цены точные?','ru'),commerceCopy.ru.price);
  assert.equal(faqReply('Цена актуальна?','ru'),commerceCopy.ru.price);
  assert.equal(faqReply('Мой заказ едет?','ru'),null);
});

test('launch parser ignores group chats, foreign contacts, and the legacy login and notification commands',()=>{
  assert.equal(parseCommerceUpdate(tg(123,{text:'/start '+'x'.repeat(32)})),null);
  assert.equal(parseCommerceUpdate(tg(123,{text:'/start notify'})),null);
  assert.equal(parseCommerceUpdate(tg(123,{text:'/stop'})),null);
  assert.equal(parseCommerceUpdate(tg(123,{text:'Hello',chat:{id:45,type:'group'}})),null);
  assert.equal(parseCommerceUpdate(tg(123,{contact:{user_id:555,phone_number:phone}})),null);
  assert.equal(parseCommerceUpdate(tg(123,{text:'/start help_en'})).lang,'en');
});

test('only the primary operator can delete a customer, and neither an active paid order nor the primary account can be removed',async()=>{
  const h=routeHarness(), handler=await h.route('app/api/operations/customers/delete/route.ts');
  const staff=h.signIn(owner),customer=h.signIn({userId:buyerId,email:'buyer@atlas.test'});
  seed(h,buyerId,blank());
  seed(h,owner.userId,blank());
  const fundedId='email:paid@atlas.test';
  const cart=addToCart(blank(),article,article.variants[0],Date.now());
  const placed=checkoutCart(cart,'paid-fixture',cartSignature(cart.cart),false,Date.now(),customsVersion,delivery);
  seed(h,fundedId,confirmDemoPayment(placed,placed.orders[0].id));
  const remove=(cookie,accountId)=>h.call(handler.POST,{method:'POST',cookie,body:{accountId,revision:0,confirm:true,acknowledgeBalance:false}});
  assert.equal((await remove(customer,buyerId)).status,403);
  assert.equal((await remove(staff,owner.userId)).status,403);
  assert.equal((await remove(staff,fundedId)).status,409);
  assert.equal((await remove(staff,buyerId)).status,200);
  assert.equal(h.db.sqlite.prepare('SELECT 1 FROM market_accounts WHERE user_id=?').get(buyerId),undefined);
  assert.ok(h.db.sqlite.prepare('SELECT 1 FROM market_accounts WHERE user_id=?').get(owner.userId));
});
