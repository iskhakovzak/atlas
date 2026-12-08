import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {routeHarness} from './support/route-harness.mjs';
import {addToCart,blank,cartSignature,checkoutCart,products} from '../lib/market/domain.ts';
import {customsVersion} from '../lib/market/world.ts';
import {menuCopy,parseMenuAction} from '../lib/market/telegram-menu.ts';

const owner=112200, buyer=123456, stranger=888222;
const email='email:owner@atlas.test';
const customer='email:customer@atlas.test';
const token='fixture-token';
const privateChat=id=>({id,type:'private'});
const sender=id=>({id,first_name:'Fixture',language_code:'ru',...(id===buyer?{username:'atlas_shopper'}:{})});
const replyTo=messageId=>({reply_to_message:{message_id:messageId}});
const markup=body=>body.reply_markup?.inline_keyboard?.flat().map(button=>button.callback_data).filter(Boolean)??[];

async function fixture(t,options={}) {
  const h=routeHarness({TELEGRAM_BOT_TOKEN:token,TELEGRAM_BOT_USERNAME:'atlas_test_bot',ATLAS_TELEGRAM_NOTICES:'on',ATLAS_MONITOR_TELEGRAM:String(stranger)});
  const calls=[];
  let messageId=10000, inputId=100;
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const endpoint=new URL(String(url));
    assert.equal(endpoint.hostname,'api.telegram.org');
    const body=JSON.parse(init.body);
    const id=++messageId;
    const method=endpoint.pathname.split('/').at(-1);
    calls.push({method,body,id});
    if (method==='setMyCommands'&&options.failMenu?.()) return Response.json({ok:false},{status:503});
    return Response.json({ok:true,result:{message_id:id}});
  });
  const [webhook,crm]=await Promise.all([h.route('app/api/auth/telegram/webhook/route.ts'),h.route('app/api/operations/telegram/route.ts')]);
  const key=createHash('sha256').update('telegram-webhook:'+h.env.ATLAS_AUTH_SECRET+':'+token).digest('hex').slice(0,48);
  async function post(body) {
    const result=await h.call(webhook.POST,{method:'POST',headers:{'x-telegram-bot-api-secret-token':key},body});
    assert.equal(result.status,200,await result.text());
    await h.settle();
  }
  const say=(id,text,fields={})=>post({message:{message_id:++inputId,chat:privateChat(id),from:sender(id),text,...fields}});
  const tap=(id,data,screenMessageId=10001)=>post({callback_query:{id:'tap-'+(++inputId),from:sender(id),data,message:{message_id:screenMessageId,chat:privateChat(id)}}});
  const last=(id,method)=>calls.findLast(call=>String(call.body.chat_id)===String(id)&&(!method||call.method===method));
  const link=(id,userId)=>h.db.sqlite.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?, 'telegram','',?)")
    .run('tg:'+id,userId,Date.now());
  const cookie=h.signIn({userId:email,email:'owner@atlas.test',method:'google'});
  return {h,crm,cookie,calls,say,tap,last,link};
}

function seed(h,id,state) {
  h.db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,0,?,?)')
    .run(id,'Fixture',JSON.stringify(state),Date.now(),Date.now());
}

function orderState(batch,manual=false) {
  const article=products.find(item=>!item.sourceUrl&&item.variants.length);
  const cart=addToCart(blank(),article,article.variants[0],Date.now());
  const delivery={recipient:'Private recipient name',phone:'+998901234567',region:'Ташкент',city:'Ташкент',address:'Private street 8',postalCode:'100001',comment:''};
  return checkoutCart(cart,batch,cartSignature(cart.cart),false,Date.now(),customsVersion,delivery,undefined,undefined,undefined,undefined,undefined,undefined,undefined,manual);
}

function placeManualOrder(f,accountId,batch) {
  const db=f.h.db.sqlite;
  const state=orderState(batch,true);
  seed(f.h,accountId,blank());
  db.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify(state),accountId);
  const request=db.prepare('SELECT * FROM market_order_requests WHERE account_id=? AND batch_id=?').get(accountId,batch);
  return {request,state};
}

async function confirmBuyer(f,accountId,batch) {
  const endpoint=await f.h.route('app/api/checkout/telegram/route.ts');
  const cookie=f.h.signIn({userId:accountId});
  const invite=await f.h.call(endpoint.POST,{method:'POST',cookie,body:{batchId:batch}});
  assert.equal(invite.status,200);
  const link=new URL((await invite.json()).url);
  const code=link.searchParams.get('start');
  await f.say(buyer,'/start '+code);
  const data=markup(f.last(buyer).body).find(value=>value.startsWith('order:'));
  assert.ok(data);
  await f.tap(buyer,data);
  return code;
}

test('dispatch after checkout targets the new order even when the timer queue already contains older alerts',async t=>{
  const f=await fixture(t), db=f.h.db.sqlite;
  f.link(owner,email);
  const old='email:earlier@atlas.test', now=Date.now();
  seed(f.h,old,blank());
  const record=db.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at) VALUES (?,?,?,?,?)');
  for(let i=0;i<10;i++)record.run(String(i+1).padStart(32,'0'),old,'older-'+i,'AT-OLD-'+i,now-60_000);
  const accountId='tg:'+buyer,batch='new-placed-order';
  const {request}=placeManualOrder(f,accountId,batch);
  const dispatch=await f.h.route('lib/market/telegram-commerce-server.ts');
  const http=new Request('https://atlasmarket.uz/api/actions');
  await Promise.all([dispatch.flushCheckoutTelegram(http,accountId,batch),dispatch.flushCheckoutTelegram(http,accountId,batch)]);
  const alerts=f.calls.filter(call=>call.method==='sendMessage'&&String(call.body.chat_id)===String(owner));
  assert.equal(alerts.length,1);
  assert.ok(alerts[0].body.text.includes(request.order_id));
  assert.ok(markup(alerts[0].body).includes('ab:staff-confirm-order:'+request.id));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM market_telegram_outbox WHERE sent_at IS NULL').get().n,10);
});

test('only the linked operator can confirm an active request and the two confirmations deliver once in either order',async t=>{
  for (const operatorFirst of [true,false]) {
    await t.test(operatorFirst?'operator first':'buyer first',async inner=>{
      const f=await fixture(inner);
      f.link(owner,email);
      const accountId='tg:'+buyer, batch='operator-approval-fixture';
      const db=f.h.db.sqlite;
      const {request}=placeManualOrder(f,accountId,batch);
      const approval='ab:staff-confirm-order:'+request.id;
      const receipt=()=>f.calls.filter(call=>call.method==='sendMessage'&&String(call.body.chat_id)===String(buyer)&&call.body.text.includes('Подтверждена оператором'));
      const current=()=>db.prepare('SELECT confirmed_at,operator_confirmed_at FROM market_order_requests WHERE id=?').get(request.id);
      let linkCode;

      await f.tap(stranger,approval);
      assert.equal(current().operator_confirmed_at,null);
      if (operatorFirst) {
        await Promise.all([f.tap(owner,approval),f.tap(owner,approval)]);
        assert.ok(current().operator_confirmed_at);
        assert.equal(current().confirmed_at,null);
        assert.equal(receipt().length,0);
        linkCode=await confirmBuyer(f,accountId,batch);
      } else {
        linkCode=await confirmBuyer(f,accountId,batch);
        assert.ok(current().confirmed_at);
        assert.equal(receipt().length,0);
        await Promise.all([f.tap(owner,approval),f.tap(owner,approval)]);
      }
      assert.ok(current().confirmed_at);
      assert.ok(current().operator_confirmed_at);
      assert.equal(receipt().length,1);
      assert.equal(db.prepare("SELECT COUNT(*) n FROM market_customer_activity WHERE kind='operator-confirmed'").get().n,1);
      const order=db.prepare("SELECT json_extract(state,'$.orders[0].payment.status') AS status FROM market_accounts WHERE user_id=?").get(accountId);
      assert.equal(order.status,'pending');
      const delivered=receipt()[0];
      assert.match(delivered.body.text,/^<b>Заказ AT-.*Подтверждена оператором<\/b>\n\n/);
      assert.equal(delivered.body.parse_mode,'HTML');
      assert.equal(db.prepare("SELECT text FROM market_telegram_messages WHERE id=?").get('approved:'+request.id).text.includes('<b>'),false);
      assert.ok(markup(delivered.body).includes('ab:write:'+request.id));
      await f.say(buyer,'Уточню срок отгрузки',replyTo(delivered.id));
      assert.equal(db.prepare("SELECT ticket_id FROM market_telegram_messages WHERE text='Уточню срок отгрузки'").get().ticket_id,request.id);
      const prompt='ab:staff-write:'+request.id;
      await f.tap(owner,'ab:request:'+request.id);
      const card=f.last(owner);
      assert.ok(markup(card.body).includes(prompt));
      const urls=card.body.reply_markup.inline_keyboard.flat().map(button=>button.url).filter(Boolean);
      assert.ok(urls.includes('https://t.me/atlas_shopper'));
      assert.ok(urls.some(url=>url.includes('tab=customers&customer=tg%3A'+buyer)));
      assert.doesNotMatch(card.body.text,/Private recipient|Private street/);
      await f.tap(owner,prompt);
      await f.say(owner,'Уточнили сроки у магазина',replyTo(f.last(owner).id));
      assert.ok(f.calls.some(call=>call.method==='sendMessage'&&String(call.body.chat_id)===String(buyer)&&call.body.text.includes('Уточнили сроки у магазина')));
      await f.say(buyer,'/start '+linkCode);
      assert.match(f.last(buyer).body.text,/Подтверждена оператором/);
      assert.ok(markup(f.last(buyer).body).includes('ab:write:'+request.id));
    });
  }
});

test('cancelled orders cannot be approved and a detached Telegram cannot receive acceptance',async t=>{
  const f=await fixture(t);
  f.link(owner,email);
  f.link(buyer,customer);
  const batch='verified-chat-expiry-fixture';
  const db=f.h.db.sqlite;
  const {request,state}=placeManualOrder(f,customer,batch);
  await confirmBuyer(f,customer,batch);
  db.prepare('DELETE FROM market_auth_links WHERE subject=?').run('tg:'+buyer);
  await f.tap(owner,'ab:staff-confirm-order:'+request.id);
  assert.equal(db.prepare('SELECT failed_reason FROM market_telegram_outbox WHERE id=?').get('approved:'+request.id).failed_reason,'order-unavailable');
  assert.equal(f.calls.some(call=>call.method==='sendMessage'&&String(call.body.chat_id)===String(buyer)&&call.body.text.includes('Подтверждена оператором')),false);

  const other='email:cancelled@atlas.test';
  const placed=placeManualOrder(f,other,'cancelled-order-fixture');
  placed.state.orders[0].cancelled=true;
  db.prepare('UPDATE market_accounts SET state=? WHERE user_id=?').run(JSON.stringify(placed.state),other);
  await f.tap(owner,'ab:staff-confirm-order:'+placed.request.id);
  assert.equal(db.prepare('SELECT operator_confirmed_at FROM market_order_requests WHERE id=?').get(placed.request.id).operator_confirmed_at,null);
  assert.equal(state.orders[0].manualCheckout,true);
});

test('first Start selects a language, Settings changes it, and personal Telegram commands retry after a provider error',async t=>{
  let fail=true;
  const f=await fixture(t,{failMenu:()=>fail});
  const db=f.h.db.sqlite;
  const pref=id=>db.prepare('SELECT language,menu_language FROM market_telegram_preferences WHERE subject=?').get('tg:'+id);
  await f.say(buyer,'/start');
  assert.deepEqual(markup(f.last(buyer).body),['ab:lang:uz:home','ab:lang:oz:home','ab:lang:ru:home','ab:lang:en:home']);
  assert.equal(pref(buyer),undefined);
  await f.tap(buyer,'ab:lang:de:home');
  assert.equal(pref(buyer),undefined);
  await f.tap(buyer,'ab:lang:en:home');
  // The first choice opens the three-line welcome with its three actions (30.11.2026).
  assert.match(f.last(buyer).body.text,/Welcome to Atlas/);
  assert.ok(markup(f.last(buyer).body).includes('ab:link'));
  assert.equal(pref(buyer).language,'en');
  assert.equal(pref(buyer).menu_language,null);
  fail=false;
  await f.say(buyer,'/start');
  assert.equal(pref(buyer).menu_language,'en');
  const english=f.calls.findLast(call=>call.method==='setMyCommands');
  assert.deepEqual(english.body.scope,{type:'chat',chat_id:buyer});
  assert.equal(english.body.language_code,undefined);
  assert.equal(english.body.commands.find(item=>item.command==='settings').description,'Settings');
  await f.say(buyer,'/orders');
  assert.match(f.last(buyer).body.text,/no orders available/);
  await f.say(buyer,'/settings');
  assert.match(f.last(buyer).body.text,/Language · English/);
  await f.tap(buyer,'ab:notices');
  assert.match(f.last(buyer).body.text,/link this chat/);
  assert.ok(f.last(buyer).body.reply_markup.inline_keyboard.flat().some(item=>item.url.endsWith('/account/settings#telegram-notices')));
  await f.say(buyer,'/language');
  assert.ok(f.last(buyer).body.reply_markup.inline_keyboard.flat().some(item=>item.text==='✓ English'));
  await f.tap(buyer,'ab:lang:oz:settings');
  assert.equal(pref(buyer).menu_language,'oz');
  assert.match(f.last(buyer).body.text,/Ўзбекча/);
  assert.ok(f.last(buyer).body.text.startsWith('<b>'+menuCopy.oz.settings+'</b>'));
  await f.say(buyer,'/start help_ru');
  assert.match(f.last(buyer).body.text,/Ассалому/);
  assert.ok(markup(f.last(buyer).body).includes('ab:language:help'));
  await f.tap(buyer,'ab:lang:en:help');
  assert.match(f.last(buyer).body.text,/Send your question here/);
  await f.say(stranger,'/settings');
  assert.match(f.last(stranger).body.text,/Настройки/);
  assert.equal(pref(stranger),undefined);
});

test('first sign-in through Telegram registers an account and keeps order notification prompts working',async t=>{
  const f=await fixture(t);
  const login=await f.h.route('app/api/auth/telegram/bot/route.ts');
  const buyerId='tg:'+buyer;
  const findBuyer=()=>f.h.db.sqlite.prepare('SELECT user_id FROM market_accounts WHERE user_id=?').get(buyerId);
  assert.equal(findBuyer(),undefined);
  const next=await f.h.call(login.POST,{method:'POST',body:{step:'start'}});
  assert.equal(next.status,200);
  const {token:code,code:shown}=await next.json();
  const browserCookie=next.headers.get('set-cookie').split(';')[0];
  await f.say(buyer,'/start '+code);
  assert.ok(markup(f.last(buyer).body).includes(`ok:${code}:${shown}`));
  await f.tap(buyer,`ok:${code}:${shown}`);
  const signedIn=await f.h.call(login.POST,{method:'POST',cookie:browserCookie,body:{step:'check',token:code}});
  assert.equal(signedIn.status,200);
  assert.equal((await signedIn.json()).status,'done');
  assert.equal(findBuyer()?.user_id,buyerId);
  const operations=await f.h.route('app/api/operations/route.ts');
  const session=signedIn.headers.get('set-cookie').split(';')[0];
  assert.equal((await f.h.call(operations.GET,{cookie:session,url:'/api/operations?customers=list'})).status,403);

  const account=blank();
  account.communication={...account.communication,telegramEnabled:false,telegramPendingAt:Date.now()};
  seed(f.h,'tg:'+stranger,account);
  await f.say(stranger,'/start');
  const saved=f.h.db.sqlite.prepare('SELECT state FROM market_accounts WHERE user_id=?').get('tg:'+stranger);
  assert.equal(JSON.parse(saved.state).communication.telegramEnabled,true);
  assert.equal(markup(f.last(stranger).body).some(data=>data.startsWith('ab:lang:')),false);
  await f.say(stranger,'/settings');
  await f.tap(stranger,'ab:notices');
  assert.match(f.last(stranger).body.text,/Уведомления включены/);
});

test('support alerts and subsequent ticket replies pick up each chat’s saved language',async t=>{
  const f=await fixture(t);
  f.link(owner,email);
  await f.tap(owner,'ab:lang:en:settings');
  await f.say(buyer,'Мне нужна помощь');
  assert.match(f.last(owner).body.text,/New support ticket/);
  const {id}=f.h.db.sqlite.prepare('SELECT id FROM market_telegram_tickets').get();
  await f.tap(buyer,'ab:lang:en:settings');
  await f.tap(owner,'ab:staff-write:'+id);
  const reply='Your order is being checked. <b>Size</b> & colour';
  await f.say(owner,reply,replyTo(f.last(owner).id));
  assert.match(f.last(buyer).body.text,/^<b>Atlas reply to your ticket<\/b>\n\nTicket #[0-9A-F]{8}/);
  assert.match(f.last(buyer).body.text,/&lt;b&gt;Size&lt;\/b&gt; &amp; colour$/);
  assert.equal(markup(f.last(buyer).body)[0],'ab:write:'+id);
  assert.equal(f.h.db.sqlite.prepare("SELECT text FROM market_telegram_messages WHERE ticket_id=? AND author='operator'").get(id).text,reply);
});

test('the bot shows owned orders and only exposes the single batch independently proved with a Telegram phone',async t=>{
  const f=await fixture(t);
  const own=orderState('direct');
  const other=orderState('other');
  const allowed=orderState('confirmed');
  const linkedOnly=orderState('attachment-only');
  const now=Date.now();
  seed(f.h,'tg:'+buyer,own);
  seed(f.h,'tg:'+stranger,other);
  seed(f.h,customer,{...blank(),orders:[...allowed.orders,...linkedOnly.orders],launchContact:{phone:'+998901234567',savedAt:now}});
  f.h.db.sqlite.prepare("INSERT INTO market_telegram_dialogs (subject,name,username,locale,updated_at) VALUES (?,?,'','ru',?)")
    .run('tg:'+buyer,'Fixture',now);
  const [confirmed,attachmentOnly]=[allowed.orders[0],linkedOnly.orders[0]];
  const request=f.h.db.sqlite.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at,telegram_subject,confirmed_at,contact_proof_at) VALUES (?,?,?,?,?,?,?,?)');
  request.run('1'.repeat(32),customer,'confirmed',confirmed.id,now,'tg:'+buyer,now,now);
  request.run('2'.repeat(32),customer,'attachment-only',attachmentOnly.id,now,'tg:'+buyer,now,null);

  await f.say(buyer,'/start');
  await f.tap(buyer,'ab:lang:ru:home');
  assert.deepEqual(markup(f.last(buyer).body),['ab:link','ab:orders','ab:new','ab:home']);
  await f.tap(buyer,'ab:home');
  assert.deepEqual(markup(f.last(buyer).body),['ab:orders','ab:parcels','ab:link','ab:cart','ab:new','ab:tickets','ab:faq','ab:settings']);
  await f.tap(buyer,'ab:orders');
  const orderButtons=markup(f.last(buyer).body);
  assert.ok(orderButtons.includes('ab:order:'+own.orders[0].id));
  assert.ok(orderButtons.includes('ab:order:'+confirmed.id));
  assert.ok(!orderButtons.includes('ab:order:'+attachmentOnly.id));
  assert.ok(!orderButtons.includes('ab:order:'+other.orders[0].id));

  await f.tap(buyer,'ab:order:'+confirmed.id);
  assert.match(f.last(buyer).body.text,/Текущий итог/);
  assert.doesNotMatch(f.last(buyer).body.text,/Private|998901234567/);
  assert.ok(markup(f.last(buyer).body).includes('ab:order-question:'+confirmed.id));
  await f.tap(buyer,'ab:order:'+other.orders[0].id);
  assert.match(f.last(buyer).body.text,/недоступна/);
  await f.tap(buyer,'ab:order-question:'+other.orders[0].id);
  assert.match(f.last(buyer).body.text,/недоступна/);

  f.h.db.sqlite.prepare("UPDATE market_accounts SET state=json_set(state,'$.launchContact.savedAt',?) WHERE user_id=?").run(now+1,customer);
  await f.tap(buyer,'ab:order:'+confirmed.id);
  assert.match(f.last(buyer).body.text,/недоступна/);
  f.link(buyer,customer);
  await f.say(buyer,'/orders');
  const linked=markup(f.last(buyer).body);
  assert.ok(linked.includes('ab:order:'+attachmentOnly.id));
  assert.ok(!linked.includes('ab:order:'+own.orders[0].id));
  f.h.db.sqlite.prepare('DELETE FROM market_auth_links WHERE subject=?').run('tg:'+buyer);
  await f.tap(buyer,'ab:order:'+attachmentOnly.id);
  assert.match(f.last(buyer).body.text,/недоступна/);
});

test('customer and operator replies stay with the selected tickets across Telegram and the web inbox',async t=>{
  const f=await fixture(t);
  f.link(owner,email);
  await f.say(owner,'/admin');
  assert.ok(markup(f.last(owner).body).includes('ab:queue'));
  await f.say(stranger,'/admin');
  assert.match(f.last(stranger).body.text,/привязанном/);
  await f.tap(stranger,'ab:queue');
  assert.match(f.calls.at(-1).body.text,/привязанном/);
  await f.tap(buyer,'ab:topic:payment');
  const paymentPrompt=f.last(buyer,'sendMessage');
  await f.tap(buyer,'ab:topic:delivery');
  const shippingPrompt=f.last(buyer,'sendMessage');
  assert.equal(shippingPrompt.body.reply_markup.force_reply,true);
  await f.say(buyer,'Вопрос о предоплате',replyTo(paymentPrompt.id));
  await f.say(buyer,undefined,{...replyTo(shippingPrompt.id),photo:[{file_id:'fixture-file'}],caption:'Вопрос о доставке'});
  const sqlite=f.h.db.sqlite;
  const {id:payment}=sqlite.prepare("SELECT id FROM market_telegram_tickets WHERE topic='payment'").get();
  const {id:shipping}=sqlite.prepare("SELECT id FROM market_telegram_tickets WHERE topic='delivery'").get();
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM market_telegram_tickets WHERE status='open'").get().count,2);
  const ownerAlerts=f.calls.filter(call=>call.method==='sendMessage'&&call.body.chat_id===String(owner)&&call.body.text.startsWith('<b>Новое обращение'));
  assert.equal(ownerAlerts.length,2);
  assert.ok(markup(ownerAlerts[0].body).includes('ab:staff-ticket:'+payment));
  assert.ok(!f.calls.some(call=>call.body.chat_id===String(stranger)&&call.body.text?.includes('Новое обращение')));
  await f.tap(owner,'ab:staff-ticket:'+payment,ownerAlerts[0].id);
  assert.equal(f.last(owner).method,'sendMessage');

  await f.tap(stranger,'ab:ticket:'+shipping);
  assert.match(f.last(stranger).body.text,/недоступна/);
  await f.tap(stranger,'ab:staff-ticket:'+shipping);
  assert.doesNotMatch(f.calls.at(-1).body.text,/Вопрос о доставке/);

  await f.tap(owner,'ab:staff-ticket:'+shipping);
  const attachment=markup(f.last(owner).body).find(data=>data.startsWith('ab:file:'));
  assert.ok(attachment);
  await f.tap(stranger,attachment);
  assert.equal(f.calls.some(call=>call.method==='copyMessage'),false);
  await f.tap(owner,attachment);
  assert.equal(f.last(owner).method,'copyMessage');
  assert.equal(f.last(owner).body.from_chat_id,String(buyer));
  assert.equal(f.last(owner).body.protect_content,true);

  await f.tap(owner,'ab:staff-write:'+payment);
  const toPayment=f.last(owner,'sendMessage');
  await f.tap(owner,'ab:staff-write:'+shipping);
  const toShipping=f.last(owner,'sendMessage');
  const replay={...replyTo(toPayment.id),message_id:9182};
  await f.say(stranger,'Чужой ответ',replay);
  await f.say(owner,'Отвечаю по оплате',replay);
  const shippingReply='Отвечаю по доставке. '+'Согласовано. '.repeat(70);
  await f.say(owner,shippingReply,replyTo(toShipping.id));
  await f.say(owner,'Отвечаю по оплате',replay);
  const stored=sqlite.prepare("SELECT ticket_id,text FROM market_telegram_messages WHERE author='operator' ORDER BY rowid").all();
  assert.deepEqual(stored.map(row=>[row.ticket_id,row.text]),[[payment,'Отвечаю по оплате'],[shipping,shippingReply.trim()]]);
  assert.equal(f.calls.filter(call=>call.body.chat_id===String(buyer)&&call.body.text?.endsWith('\n\nОтвечаю по оплате')).length,1);
  const get=async id=>(await f.h.call(f.crm.GET,{cookie:f.cookie,url:'/?dialog=tg:'+buyer+'&ticket='+id})).json();
  const paid=await get(payment);
  assert.equal(paid.selected.status,'answered');
  assert.equal(paid.dialog.pending_since,null);
  assert.deepEqual(paid.messages.filter(message=>message.author!=='bot').map(message=>message.text),['Вопрос о предоплате','Отвечаю по оплате']);
  assert.match((await get(shipping)).messages[0].text,/Вопрос о доставке/);
  await f.tap(buyer,'ab:ticket:'+shipping);
  const fullText=markup(f.last(buyer).body).find(data=>data.startsWith('ab:read:'));
  assert.ok(fullText);
  await f.tap(buyer,fullText);
  assert.equal(f.last(buyer).body.text,shippingReply.trim());
  await f.tap(stranger,fullText);
  assert.doesNotMatch(f.last(stranger).body.text,/Согласовано/);

  await f.tap(owner,'ab:staff-close:'+payment);
  assert.equal((await get(payment)).selected.status,'closed');
  await f.say(buyer,'Уточнение после закрытия',replyTo(paymentPrompt.id));
  assert.match(f.last(buyer).body.text,/закрыто/);
  await f.tap(buyer,'ab:reopen:'+payment);
  assert.equal((await get(payment)).selected.status,'open');
  assert.equal((await get(shipping)).selected.status,'answered');
  const webClose=await f.h.call(f.crm.POST,{method:'POST',cookie:f.cookie,body:{subject:'tg:'+buyer,ticket:payment,action:'close'}});
  assert.equal(webClose.status,200);
  assert.equal((await webClose.json()).selected.status,'closed');
  await f.say(buyer,'/tickets');
  assert.ok(markup(f.last(buyer).body).includes('ab:ticket:'+payment));
});

test('migrating old Telegram conversations keeps replies and does not mark old orders as waiting again',()=>{
  const directory=new URL('../drizzle/',import.meta.url);
  const db=new DatabaseSync(':memory:');
  const files=readdirSync(directory).filter(name=>name.endsWith('.sql')).sort();
  for(const file of files.filter(name=>name<'0022')) db.exec(readFileSync(new URL(file,directory),'utf8'));
  try{
    const subject='tg:'+buyer, now=Date.now();
    seed({db:{sqlite:db}},customer,blank());
    db.prepare("INSERT INTO market_telegram_dialogs (subject,name,username,locale,updated_at,pending_since) VALUES (?,?,'','ru',?,?)")
      .run(subject,'Fixture',now,now);
    db.prepare("INSERT INTO market_telegram_messages (id,subject,author,text,created_at) VALUES ('legacy-message',?,'customer','Existing question',?)")
      .run(subject,now);
    db.prepare("INSERT INTO market_telegram_outbox (id,kind,subject,due_at,queued_at) VALUES ('legacy-alert','support',?,?,?)")
      .run(subject,now,now);
    db.prepare('INSERT INTO market_order_requests (id,account_id,batch_id,order_id,created_at,telegram_subject,confirmed_at) VALUES (?,?,?,?,?,?,?)')
      .run('8'.repeat(32),customer,'history-batch','AT-OLD',now-10_000,subject,now-9000);
    db.exec(readFileSync(new URL('0022_telegram_tickets.sql',directory),'utf8'));
    const historical=db.prepare("SELECT status FROM market_telegram_tickets WHERE topic='order'").get();
    assert.equal(historical.status,'answered');
    const ticket=db.prepare('SELECT id,waiting_since FROM market_telegram_tickets WHERE topic=?').get('general');
    assert.equal(ticket.waiting_since,now);
    assert.equal(db.prepare('SELECT ticket_id FROM market_telegram_messages WHERE id=?').get('legacy-message').ticket_id,ticket.id);
    assert.equal(db.prepare('SELECT ticket_id FROM market_telegram_outbox WHERE id=?').get('legacy-alert').ticket_id,ticket.id);
  }finally{db.close()}
});

test('overlong or malformed menu buttons are ignored and command callbacks fit Telegram limits',()=>{
  assert.deepEqual(parseMenuAction('ab:orders:2'),{screen:'orders',page:2});
  assert.equal(parseMenuAction('ab:home::'),null);
  assert.equal(parseMenuAction('ab:order-question:'+'X'.repeat(60)),null);
  assert.equal(parseMenuAction('ab:staff-ticket:not-a-ticket'),null);
  const file='ab:file:'+'f'.repeat(32)+':123456789012';
  assert.ok(Buffer.byteLength(file)<=64);
  assert.equal(parseMenuAction(file).messageId,123456789012);
});
