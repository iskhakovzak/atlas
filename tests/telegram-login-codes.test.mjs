import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {routeHarness} from './support/route-harness.mjs';

// Security audit 8.12.2026: a bot sign-in link forwarded to someone else must not let their tap sign the sender in.
// The page shows a code, the bot offers four, only the page's code confirms; a wrong tap spends the token; 3 minutes.
// The Bot API is stubbed: nothing reaches Telegram.
const victim=424242, owner=515151;
const botToken='fixture-token';
const chat=id=>({id,type:'private'});
const sender=id=>({id,first_name:id===victim?'Victim':'Owner',language_code:'ru'});
const buttons=body=>body.reply_markup?.inline_keyboard?.flat().map(button=>button.callback_data).filter(Boolean)??[];
const windowsChrome='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function fixture(t){
  const h=routeHarness({TELEGRAM_BOT_TOKEN:botToken,TELEGRAM_BOT_USERNAME:'atlas_test_bot'});
  t.after(()=>h.db.sqlite.close());
  const calls=[];
  let messageId=500, inputId=100;
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const endpoint=new URL(String(url));
    assert.equal(endpoint.hostname,'api.telegram.org');
    calls.push({method:endpoint.pathname.split('/').at(-1),body:JSON.parse(init.body)});
    return Response.json({ok:true,result:{message_id:++messageId}});
  });
  const [login,webhook]=await Promise.all([h.route('app/api/auth/telegram/bot/route.ts'),h.route('app/api/auth/telegram/webhook/route.ts')]);
  const secret=createHash('sha256').update('telegram-webhook:'+h.env.ATLAS_AUTH_SECRET+':'+botToken).digest('hex').slice(0,48);
  const post=async body=>{
    const response=await h.call(webhook.POST,{method:'POST',headers:{'x-telegram-bot-api-secret-token':secret},body});
    assert.equal(response.status,200);
    await h.settle();
  };
  /** The browser that starts: its cookie, the token and the code its page shows. */
  const start=async({cookie,link=false,headers={'user-agent':windowsChrome,'cf-ipcity':'Tashkent','cf-ipcountry':'UZ'}}={})=>{
    const response=await h.call(login.POST,{method:'POST',cookie,headers,body:{step:'start',...(link?{link:true}:{})}});
    assert.equal(response.status,200);
    const data=await response.json();
    const tgCookie=response.headers.get('set-cookie').split(';')[0];
    return {...data,cookie:[cookie,tgCookie].filter(Boolean).join('; ')};
  };
  const check=async(browser)=>{
    const response=await h.call(login.POST,{method:'POST',cookie:browser.cookie,body:{step:'check',token:browser.token}});
    return {status:response.status,body:await response.json(),setCookie:response.headers.get('set-cookie')};
  };
  const open=(id,token)=>post({message:{message_id:++inputId,chat:chat(id),from:sender(id),text:'/start '+token}});
  const tap=(id,data)=>post({callback_query:{id:'tap-'+(++inputId),from:sender(id),data,message:{message_id:7,chat:chat(id),animation:{file_id:'welcome'},caption:'…'}}});
  const last=(id,method)=>calls.findLast(call=>String(call.body.chat_id)===String(id)&&(!method||call.method===method));
  const toast=()=>calls.findLast(call=>call.method==='answerCallbackQuery')?.body.text;
  const sessions=userId=>h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_auth_sessions WHERE user_id=?').get(userId).n;
  const challenges=()=>h.db.sqlite.prepare("SELECT COUNT(*) AS n FROM market_auth_challenges WHERE kind IN ('telegram-bot','telegram-link')").get().n;
  return {h,calls,start,check,open,tap,last,toast,sessions,challenges};
}

test('a forwarded sign-in link: the stranger sees four codes, a wrong tap cancels it and nobody is signed in', async t=>{
  const f=await fixture(t);
  const attacker=await f.start();
  assert.match(attacker.code,/^\d{2}$/);
  assert.ok(attacker.expiresAt-Date.now()<=3*60_000&&attacker.expiresAt-Date.now()>2*60_000,'the token lives 3 minutes');
  // The victim opens the link the attacker sent "as a promo".
  await f.open(victim,attacker.token);
  const question=f.last(victim);
  const options=buttons(question.body);
  assert.equal(options.length,4);
  assert.ok(options.includes(`ok:${attacker.token}:${attacker.code}`));
  const text=question.body.caption??question.body.text;
  // The time and the device; a CF-IPCity header the visitor sent is not a place the bot repeats (no request.cf here).
  assert.match(text,/Запрос: \d\d:\d\d · Chrome, Windows\n/);
  assert.doesNotMatch(text,/Tashkent/);
  assert.match(text,/код вам прислали в сообщении — ничего не нажимайте/);
  assert.doesNotMatch(text,/203\.0\.113\.7/,'the IP is never shown');
  assert.doesNotMatch(JSON.stringify(f.h.db.sqlite.prepare('SELECT return_to FROM market_auth_challenges').all()),/203\.0\.113/,'nor stored');
  // Without the page the victim can only guess: a wrong code spends the token.
  const wrong=options.find(data=>!data.endsWith(':'+attacker.code));
  await f.tap(victim,wrong);
  assert.equal(f.toast(),'Код не совпал');
  assert.match(f.last(victim,'editMessageCaption').body.caption,/Код не совпал — вход отменён/);
  assert.equal(f.challenges(),0);
  const after=await f.check(attacker);
  assert.deepEqual(after.body,{status:'expired'});
  assert.equal(f.sessions('tg:'+victim),0);
  // A second guess, even the right one, finds nothing left.
  await f.tap(victim,`ok:${attacker.token}:${attacker.code}`);
  assert.deepEqual((await f.check(attacker)).body,{status:'expired'});
  assert.equal(f.sessions('tg:'+victim),0);
  assert.equal(f.h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM market_accounts WHERE user_id=?').get('tg:'+victim).n,0);
});

test('the code shown on the page confirms; the browser that started signs in once', async t=>{
  const f=await fixture(t);
  const browser=await f.start();
  await f.open(owner,browser.token);
  assert.deepEqual((await f.check(browser)).body,{status:'pending'});
  await f.tap(owner,`ok:${browser.token}:${browser.code}`);
  assert.equal(f.toast(),'Вход подтверждён');
  const done=await f.check(browser);
  assert.equal(done.body.status,'done');
  assert.match(done.setCookie,/__Host-atlas_session=/);
  assert.equal(f.sessions('tg:'+owner),1);
  assert.deepEqual((await f.check(browser)).body,{status:'expired'},'used once');
  // Another browser cannot claim a confirmed token: the cookie secret still binds it to the page that started.
  const other=await f.start();
  await f.open(owner,other.token);
  await f.tap(owner,`ok:${other.token}:${other.code}`);
  const stranger=await f.check({...other,cookie:'__Host-atlas_tg='+'x'.repeat(43)});
  assert.equal(stranger.status,403);
});

test('attaching Telegram: a forwarded link with a wrong code attaches nothing; the page code attaches', async t=>{
  const f=await fixture(t);
  const account='email:attacker@atlas.test';
  const session=f.h.signIn({userId:account,email:'attacker@atlas.test',method:'email'});
  const links=()=>f.h.db.sqlite.prepare('SELECT subject FROM market_auth_links WHERE user_id=?').all(account).map(row=>row.subject);
  const forwarded=await f.start({cookie:session,link:true});
  await f.open(victim,forwarded.token);
  assert.match(f.last(victim).body.caption??f.last(victim).body.text,/Привязка Telegram к кабинету Atlas/);
  const wrong=buttons(f.last(victim).body).find(data=>!data.endsWith(':'+forwarded.code));
  await f.tap(victim,wrong);
  assert.deepEqual((await f.check(forwarded)).body,{status:'expired'});
  assert.deepEqual(links(),[]);
  const own=await f.start({cookie:session,link:true});
  await f.open(owner,own.token);
  await f.tap(owner,`ok:${own.token}:${own.code}`);
  assert.deepEqual((await f.check(own)).body,{status:'linked'});
  assert.deepEqual(links(),['tg:'+owner]);
});

test('after 3 minutes, or with a button from before the codes, the token no longer confirms', async t=>{
  const f=await fixture(t);
  const late=await f.start({headers:{}});
  await f.open(owner,late.token);
  // No device or place in the request: the line still names the time, never "undefined".
  assert.doesNotMatch(f.last(owner).body.caption??f.last(owner).body.text,/undefined/);
  f.h.db.sqlite.prepare('UPDATE market_auth_challenges SET expires_at=?').run(Date.now()-1);
  await f.tap(owner,`ok:${late.token}:${late.code}`);
  assert.match(f.last(owner,'editMessageCaption').body.caption,/Ссылка для входа устарела/);
  assert.deepEqual((await f.check(late)).body,{status:'expired'});
  assert.equal(f.sessions('tg:'+owner),0);
  // /start on an expired token says so instead of asking.
  const stale=await f.start();
  f.h.db.sqlite.prepare('UPDATE market_auth_challenges SET expires_at=?').run(Date.now()-1);
  await f.open(owner,stale.token);
  assert.match(f.last(owner,'sendMessage').body.text,/Ссылка для входа устарела/);
  // The single "ok:<token>" button of a message sent before the codes never confirms.
  const legacy=await f.start();
  await f.open(owner,legacy.token);
  await f.tap(owner,'ok:'+legacy.token);
  assert.deepEqual((await f.check(legacy)).body,{status:'expired'});
  assert.equal(f.sessions('tg:'+owner),0);
});
