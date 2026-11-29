import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {routeHarness} from './support/route-harness.mjs';
import {addToCart,blank,cartSignature,checkoutCart,products} from '../lib/market/domain.ts';
import {customsVersion} from '../lib/market/world.ts';
import {keyboardAction,keyboardCopy,parseMenuAction,productLink,replyKeyboard,menuCopy} from '../lib/market/telegram-menu.ts';
import {defaultTemplates,templateWords} from '../lib/market/telegram-templates.ts';
const passportText=lang=>templateWords(defaultTemplates.find(item=>item.id==='passport').text,lang);
import {parseCommerceUpdate} from '../lib/market/telegram-commerce.ts';
import {formatTelegramNotices,welcomeMessage} from '../lib/market/telegram-notices.ts';

// The bot for customers and the operator (owner, 29.11.2026). Every Bot API call is stubbed: nothing reaches Telegram.
const owner=112200, buyer=123456, stranger=888222;
const email='email:owner@atlas.test';
const token='fixture-token';
const privateChat=id=>({id,type:'private'});
const sender=(id,language='ru')=>({id,first_name:id===buyer?'Покупатель':'Fixture',language_code:language,...(id===buyer?{username:'atlas_shopper'}:{})});
const replyTo=messageId=>({reply_to_message:{message_id:messageId}});
const markup=body=>body.reply_markup?.inline_keyboard?.flat().map(button=>button.callback_data).filter(Boolean)??[];
const urls=body=>body.reply_markup?.inline_keyboard?.flat().map(button=>button.url).filter(Boolean)??[];
const origin='https://atlasmarket.uz';

async function fixture(t) {
  const h=routeHarness({TELEGRAM_BOT_TOKEN:token,TELEGRAM_BOT_USERNAME:'atlas_test_bot',ATLAS_TELEGRAM_NOTICES:'on',ATLAS_MONITOR_TELEGRAM:String(stranger)});
  const calls=[];
  let messageId=10000, inputId=100;
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const endpoint=new URL(String(url));
    assert.equal(endpoint.hostname,'api.telegram.org');
    const body=JSON.parse(init.body);
    const id=++messageId;
    calls.push({method:endpoint.pathname.split('/').at(-1),body,id});
    return Response.json({ok:true,result:{message_id:id}});
  });
  const [webhook,crm]=await Promise.all([h.route('app/api/auth/telegram/webhook/route.ts'),h.route('app/api/operations/telegram/route.ts')]);
  const key=createHash('sha256').update('telegram-webhook:'+h.env.ATLAS_AUTH_SECRET+':'+token).digest('hex').slice(0,48);
  async function post(body,secret=key) {
    const result=await h.call(webhook.POST,{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body});
    await h.settle();
    return result;
  }
  const say=async(id,text,fields={},language)=>assert.equal((await post({message:{message_id:++inputId,chat:privateChat(id),from:sender(id,language),text,...fields}})).status,200);
  const tap=async(id,data,screenMessageId=10001,callbackId='tap-'+(++inputId))=>
    assert.equal((await post({callback_query:{id:callbackId,from:sender(id),data,message:{message_id:screenMessageId,chat:privateChat(id)}}})).status,200);
  const to=(id,method)=>calls.filter(call=>String(call.body.chat_id)===String(id)&&(!method||call.method===method));
  const last=(id,method)=>to(id,method).at(-1);
  const link=(id,userId)=>h.db.sqlite.prepare("INSERT INTO market_auth_links (subject,user_id,method,contact,created_at) VALUES (?,?, 'telegram','',?)")
    .run('tg:'+id,userId,Date.now());
  const cookie=h.signIn({userId:email,email:'owner@atlas.test',method:'google'});
  const language=(id,value)=>h.db.sqlite.prepare("INSERT INTO market_telegram_preferences (subject,language,menu_language,menu_version) VALUES (?,?,?,2) ON CONFLICT(subject) DO UPDATE SET language=excluded.language,menu_language=excluded.menu_language,menu_version=2").run('tg:'+id,value,value);
  return {h,crm,cookie,calls,post,say,tap,to,last,link,language,key};
}

function seed(h,id,state) {
  h.db.sqlite.prepare('INSERT INTO market_accounts (user_id,name,state,revision,created_at,updated_at) VALUES (?,?,?,0,?,?)')
    .run(id,'Покупатель',JSON.stringify(state),Date.now(),Date.now());
}
const article=()=>products.find(item=>!item.sourceUrl&&item.variants.length);
function orderState(batch) {
  const item=article();
  const cart=addToCart(blank(),item,item.variants[0],Date.now());
  const delivery={recipient:'Private recipient name',phone:'+998901234567',region:'Ташкент',city:'Ташкент',address:'Private street 8',postalCode:'100001',comment:''};
  return checkoutCart(cart,batch,cartSignature(cart.cart),false,Date.now(),customsVersion,delivery);
}

test('the persistent keyboard: once per language, two buttons a row, every label opens its screen',async t=>{
  const f=await fixture(t);
  await f.say(buyer,'/start');
  await f.tap(buyer,'ab:lang:ru:home');
  const keyboards=()=>f.to(buyer,'sendMessage').filter(call=>call.body.reply_markup?.keyboard);
  assert.equal(keyboards().length,1);
  const board=keyboards()[0].body.reply_markup;
  assert.equal(board.is_persistent,true);
  assert.deepEqual(board.keyboard.map(row=>row.length),[2,2,2]);
  assert.deepEqual(board.keyboard.flat().map(item=>item.text),Object.values(keyboardCopy.ru));
  // The menu itself comes after the keyboard, as the last message, with the new screens.
  assert.ok(markup(f.last(buyer).body).includes('ab:link'));
  for (const row of f.last(buyer).body.reply_markup.inline_keyboard) assert.ok(row.length<=2);
  await f.h.settle();
  await f.say(buyer,'/start');
  assert.equal(keyboards().length,1,'not again once the chat menu is in sync');

  await f.say(buyer,keyboardCopy.ru.orders);
  assert.match(f.last(buyer).body.text,/Мои заказы|пока нет доступных заказов/);
  await f.say(buyer,keyboardCopy.ru.parcels);
  assert.match(f.last(buyer).body.text,/Активных посылок нет/);
  await f.say(buyer,keyboardCopy.ru.cart);
  assert.match(f.last(buyer).body.text,/Войдите на сайте/);
  await f.say(buyer,keyboardCopy.ru.link);
  assert.ok(urls(f.last(buyer).body).includes(origin+'/order-by-link'));
  await f.say(buyer,keyboardCopy.ru.help);
  assert.ok(markup(f.last(buyer).body).includes('ab:new'));
  // A label from another language still works (the keyboard may be older than a language change).
  await f.say(buyer,keyboardCopy.en.language);
  assert.ok(f.last(buyer).body.reply_markup.inline_keyboard.flat().some(item=>item.text==='✓ Русский'));
  // Deep links open the same screens.
  await f.say(buyer,'/start parcels');
  assert.match(f.last(buyer).body.text,/Активных посылок нет/);
  await f.say(buyer,'/cart');
  assert.match(f.last(buyer).body.text,/Корзина/);
});

test('choosing a language replaces the keyboard and the menu in that language; Uzbek Cyrillic is transliterated',async t=>{
  const f=await fixture(t);
  await f.say(buyer,'/start');
  await f.tap(buyer,'ab:lang:uz:home');
  const pref=()=>f.h.db.sqlite.prepare('SELECT language FROM market_telegram_preferences WHERE subject=?').get('tg:'+buyer);
  assert.equal(pref().language,'uz');
  const uz=f.to(buyer,'sendMessage').findLast(call=>call.body.reply_markup?.keyboard);
  assert.deepEqual(uz.body.reply_markup.keyboard.flat().map(item=>item.text),Object.values(keyboardCopy.uz));
  assert.match(f.last(buyer).body.text,/Atlasga xush kelibsiz/);
  await f.tap(buyer,'ab:lang:oz:settings');
  const oz=f.to(buyer,'sendMessage').findLast(call=>call.body.reply_markup?.keyboard);
  assert.match(oz.body.reply_markup.keyboard[0][0].text,/Буюртмаларим/);
  assert.equal(pref().language,'oz');
  // Every language has the six keyboard actions and the six quick replies.
  for (const lang of ['ru','uz','oz','en']) {
    assert.equal(replyKeyboard(lang).keyboard.flat().length,6);
    for (const item of defaultTemplates) assert.ok(templateWords(item.text,lang).length>20 && templateWords(item.label,lang).length<=24, lang+' '+item.id);
    for (const label of Object.values(keyboardCopy[lang])) assert.ok(keyboardAction(label),label);
  }
});

test('a pasted product link gets the estimate button; a question or an open conversation stays with support',async t=>{
  const f=await fixture(t);
  f.language(buyer,'ru');
  await f.say(buyer,'https://www.nike.com/t/air-zoom-pegasus-41?color=black');
  const card=f.last(buyer).body;
  assert.match(card.text,/Товар из nike\.com/);
  assert.ok(urls(card).includes(origin+'/order-by-link?url='+encodeURIComponent('https://www.nike.com/t/air-zoom-pegasus-41?color=black')));
  assert.ok(markup(card).includes('ab:new'));
  assert.equal(f.h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_telegram_tickets').get().n,0);

  assert.equal(productLink('Почему не открывается https://www.zara.com/uz/item ?'),null);
  assert.equal(productLink('https://atlasmarket.uz/catalog'),null);
  assert.equal(productLink('javascript:alert(1)'),null);
  assert.equal(productLink('смотрите https://user:pass@shop.example.com/x'),null);
  await f.say(buyer,'Почему не открывается https://www.zara.com/uz/item ?');
  assert.equal(f.h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_tickets WHERE status='open'").get().n,1);
  // Inside the open conversation a bare link is part of it.
  await f.say(buyer,'https://www.zara.com/uz/item-2');
  assert.equal(f.h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_messages WHERE author='customer'").get().n,2);
  assert.doesNotMatch(f.last(buyer).body.text??'',/Товар из zara/);
});

test('the operator card: who wrote, contacts, the message and orders; a Telegram reply to the card reaches the customer and the web inbox',async t=>{
  const f=await fixture(t);
  f.link(owner,email);
  const state=orderState('card-batch');
  state.launchContact={phone:'+998901112233',savedAt:Date.now()};
  seed(f.h,'tg:'+buyer,state);
  f.language(buyer,'en');
  await f.say(buyer,'Where is my parcel?');
  const card=f.to(owner,'sendMessage').find(call=>call.body.text.startsWith('<b>Новое обращение'));
  assert.ok(card,'the operator got the card');
  assert.match(card.body.text,/Покупатель · @atlas_shopper/);
  assert.match(card.body.text,/\+998901112233/);
  assert.match(card.body.text,/Where is my parcel\?/);
  assert.match(card.body.text,new RegExp(state.orders[0].id));
  assert.match(card.body.text,/English/);
  assert.match(card.body.text,/Ответьте на это сообщение/);
  const {id}=f.h.db.sqlite.prepare('SELECT id FROM market_telegram_tickets').get();
  assert.deepEqual(markup(card.body),['ab:staff-write:'+id,'ab:staff-tpl:'+id,'ab:staff-ticket:'+id,'ab:staff-orders:'+id,'ab:staff-snz:'+id,'ab:staff-close:'+id]);
  for (const row of card.body.reply_markup.inline_keyboard) assert.ok(row.length<=2);
  assert.ok(urls(card.body).some(url=>url.includes('/admin?tab=support&dialog=tg%3A'+buyer)));
  // The monitor's Telegram is not the operator: no card there.
  assert.equal(f.to(stranger,'sendMessage').length,0);

  await f.say(owner,'It is at our warehouse, leaving on Monday.',replyTo(card.id));
  assert.match(f.last(buyer).body.text,/^<b>Atlas reply to your ticket<\/b>/);
  assert.match(f.last(buyer).body.text,/leaving on Monday\.$/);
  const thread=await (await f.h.call(f.crm.GET,{cookie:f.cookie,url:'/?dialog=tg:'+buyer+'&ticket='+id})).json();
  assert.deepEqual(thread.messages.filter(message=>message.author!=='bot').map(message=>message.text),['Where is my parcel?','It is at our warehouse, leaving on Monday.']);
  assert.equal(thread.selected.status,'answered');

  await f.tap(owner,'ab:staff-orders:'+id,card.id);
  assert.match(f.last(owner).body.text,/Заказы клиента/);
  assert.ok(urls(f.last(owner).body).some(url=>url.endsWith('/operations#'+encodeURIComponent(state.orders[0].id))));
});

test('quick replies: preview in the customer language, one message per tap, a retried tap sends nothing new',async t=>{
  const f=await fixture(t);
  f.link(owner,email);
  f.language(buyer,'en');
  await f.say(buyer,'Hello, I need help');
  const {id}=f.h.db.sqlite.prepare('SELECT id FROM market_telegram_tickets').get();
  await f.tap(owner,'ab:staff-tpl:'+id);
  const list=f.last(owner).body;
  assert.match(list.text,/язык клиента: English/);
  assert.ok(markup(list).includes('ab:staff-tpc:'+id+':passport'));
  for (const row of list.reply_markup.inline_keyboard) assert.ok(row.length<=2);
  await f.tap(owner,'ab:staff-tpv:'+id+':passport');
  assert.ok(f.last(owner).body.text.includes(passportText('en')));
  assert.equal(f.to(buyer,'sendMessage').filter(call=>call.body.text?.includes('passport')).length,0,'a preview sends nothing');

  await f.tap(owner,'ab:staff-tps:'+id+':passport',10001,'retry-me');
  const toast=f.calls.findLast(call=>call.method==='answerCallbackQuery'&&call.body.callback_query_id==='retry-me');
  assert.equal(toast.body.text,menuCopy.ru.templateSent);
  await f.tap(owner,'ab:staff-tps:'+id+':passport',10001,'retry-me');
  const sent=f.to(buyer,'sendMessage').filter(call=>call.body.text?.includes('Profile → Documents'));
  assert.equal(sent.length,1);
  assert.equal(f.h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_messages WHERE author='operator'").get().n,1);
  // Closed: the quick reply is refused with a toast, nothing queued.
  await f.tap(owner,'ab:staff-close:'+id);
  await f.tap(owner,'ab:staff-tps:'+id+':done',10001,'after-close');
  assert.equal(f.calls.findLast(call=>call.body.callback_query_id==='after-close').body.text,menuCopy.ru.closedPrompt);
  assert.equal(f.h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_messages WHERE author='operator'").get().n,1);
});

test('forged operator callbacks are refused: identity is checked on every tap, data is parsed against a whitelist',async t=>{
  const f=await fixture(t);
  f.link(owner,email);
  await f.say(buyer,'Помогите с заказом');
  const {id}=f.h.db.sqlite.prepare('SELECT id FROM market_telegram_tickets').get();
  for (const data of ['ab:staff-tps:'+id+':checking','ab:staff-tpl:'+id,'ab:staff-orders:'+id,'ab:staff-tpv:'+id+':price','ab:staff-close:'+id]) {
    await f.tap(stranger,data,10001,'forged-'+data.length);
    assert.equal(f.calls.findLast(call=>call.method==='answerCallbackQuery').body.text,menuCopy.ru.notStaff,data);
  }
  // The customer cannot use them on their own ticket either.
  await f.tap(buyer,'ab:staff-tps:'+id+':checking',10001,'buyer-forged');
  assert.equal(f.calls.findLast(call=>call.body.callback_query_id==='buyer-forged').body.text,menuCopy.ru.notStaff);
  assert.equal(f.h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_telegram_messages WHERE author='operator'").get().n,0);
  assert.equal(f.h.db.sqlite.prepare('SELECT status FROM market_telegram_tickets WHERE id=?').get(id).status,'open');
  assert.equal(parseMenuAction('ab:staff-tps:'+id+':Evil!'),null);
  // A well-formed id that is not in the library sends nothing, even for the operator.
  await f.tap(owner,'ab:staff-tps:'+id+':no-such',10001,'unknown-template');
  assert.equal(f.calls.findLast(call=>call.body.callback_query_id==='unknown-template').body.text,menuCopy.ru.unavailable);
  assert.equal(parseMenuAction('ab:staff-tps:'+id+':done:x'),null);
  assert.equal(parseMenuAction('ab:staff-tpl:not-a-ticket'),null);
  for (const item of defaultTemplates) assert.ok(Buffer.byteLength('ab:staff-tps:'+id+':'+item.id)<=64);
  // A webhook call without Telegram's secret is not read at all.
  const response=await f.post({callback_query:{id:'x',from:sender(owner),data:'ab:staff-tps:'+id+':done',message:{message_id:1,chat:privateChat(owner)}}},'wrong-secret');
  assert.equal(response.status,403);
});

test('parcels and the cart from the account; an order shows its stage and its next step',async t=>{
  const f=await fixture(t);
  f.language(buyer,'ru');
  const state=orderState('parcel-batch');
  state.orders[0]={...state.orders[0],status:4,transitStage:'customs',payment:{...state.orders[0].payment,status:'paid'}};
  const item=article();
  state.cart=addToCart(blank(),item,item.variants[0],Date.now()).cart;
  seed(f.h,'tg:'+buyer,state);
  await f.say(buyer,'/parcels');
  assert.match(f.last(buyer).body.text,/Этап 6 из 8 · Таможня/);
  assert.ok(markup(f.last(buyer).body).includes('ab:order:'+state.orders[0].id));
  await f.tap(buyer,'ab:order:'+state.orders[0].id);
  assert.match(f.last(buyer).body.text,/Этап 6 из 8/);
  assert.ok(urls(f.last(buyer).body).includes(origin+'/account/parcels/'+encodeURIComponent(state.orders[0].id)));
  assert.ok(markup(f.last(buyer).body).includes('ab:order-question:'+state.orders[0].id));
  await f.say(buyer,keyboardCopy.ru.cart);
  assert.match(f.last(buyer).body.text,/Товаров в корзине: 1/);
  assert.ok(urls(f.last(buyer).body).includes(origin+'/cart'));
});

test('the operator home and the morning digest say what waits; the digest goes once a day',async t=>{
  const f=await fixture(t);
  f.link(owner,email);
  await f.say(buyer,'Нужна помощь');
  await f.say(owner,'/admin');
  assert.match(f.last(owner).body.text,/Ждут ответа: 1/);
  assert.ok(f.last(owner).body.reply_markup.inline_keyboard.flat().some(item=>item.text==='Ждут ответа · 1'));
  const outbox=await f.h.route('lib/market/telegram-commerce-server.ts');
  const morning=Date.UTC(2026,10,30,5,30); // 10:30 in Tashkent
  const digests=()=>f.to(owner,'sendMessage').filter(call=>call.body.text.startsWith('<b>Сводка Atlas</b>'));
  await outbox.flushTelegramOutbox(Date.UTC(2026,10,30,2,0)); // 7:00: too early
  assert.equal(digests().length,0);
  await outbox.flushTelegramOutbox(morning);
  await outbox.flushTelegramOutbox(morning+60_000);
  assert.equal(digests().length,1);
  assert.ok(markup(digests()[0].body).includes('ab:queue'));
});

test('notices carry the next step: stage of the parcel, the bot buttons two in a row, the menu after "on"',()=>{
  const at=Date.UTC(2026,10,29,9);
  const order={id:'AT-STAGE1',product:{name:'Кроссовки'},status:4,transitStage:'tashkent'};
  const stage=formatTelegramNotices([{id:'s1',at,title:'Посылка в Ташкенте',message:'Скоро доставим',read:false,orderId:'AT-STAGE1',code:'parcel-stage'}],[order],'ru',origin,at);
  assert.match(stage.text,/Этап 7 из 8 · В Ташкенте/);
  assert.equal(stage.reply_markup.inline_keyboard[0][0].text,'Открыть посылку');
  assert.deepEqual(stage.reply_markup.inline_keyboard[1].map(item=>item.callback_data),['ab:order-question:AT-STAGE1','ab:orders']);
  const extra=formatTelegramNotices([{id:'e1',at,title:'Доплата',message:'Магазин поднял цену',read:false,orderId:'AT-STAGE1',code:'extra-charge-requested',params:{amount:1000,reason:'x'}}],[order],'en',origin,at);
  assert.equal(extra.reply_markup.inline_keyboard[0][0].text,'Open the extra charge');
  assert.doesNotMatch(extra.text,/Stage /,'no stage on a non-parcel notice');
  assert.deepEqual(markup(welcomeMessage('ru',origin)),['ab:orders','ab:home']);
  assert.equal(welcomeMessage('ru','http://localhost:5173').reply_markup,undefined);
  assert.equal(formatTelegramNotices([{id:'x',at,title:'T',message:'M',read:false,orderId:'AT-1'}],[],'ru','http://localhost:5173',at).reply_markup,undefined);
  // The parser: keyboard labels, deep links and links are read before the support fallback.
  const update=text=>({message:{message_id:5,chat:privateChat(buyer),from:sender(buyer),text}});
  assert.deepEqual(parseCommerceUpdate(update(keyboardCopy.uz.parcels)).action,{screen:'parcels',page:0});
  assert.equal(parseCommerceUpdate(update('/start orders')).plainStart,true);
  assert.equal(parseCommerceUpdate(update('https://shop.example.com/item/1')).kind,'link');
  assert.equal(parseCommerceUpdate({message:{...update('https://shop.example.com/item/1').message,...replyTo(3)}}).kind,'message');
});
