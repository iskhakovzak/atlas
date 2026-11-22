import {env} from 'cloudflare:workers';
import {constantTimeEqual, normalizeUzPhone, randomToken, sha256Hex} from '../auth/core.ts';
import {answerTelegramCallback, sendTelegram, telegramConsentSubject, telegramNoticesLive} from '../auth/server';
import {botLinks} from '../auth/telegram-bot.ts';
import {parseState} from './domain.ts';
import {ownerTelegram} from './import-monitor-server';
import {database, deferBackground, HttpError, rateLimit} from './server';
import {commerceCopy, faqReply, orderInviteTtlMs, parseCommerceUpdate, responseTargetMs, validBotName, type CommerceUpdate, type TelegramPerson} from './telegram-commerce.ts';

const publicSite='https://atlasmarket.uz';
const allowedSubject=(subject:string)=>/^tg:\d{1,20}$/.test(subject);
type OrderRequest={id:string;account_id:string;batch_id:string;order_id:string;created_at:number;confirmed_at:number|null;telegram_subject:string|null};
type Invite=OrderRequest&{digest:string;verified_subject:string|null;verified_contact_at:number|null;state:string};

function activeRequest(invite:Pick<Invite,'batch_id'|'state'>) {
  const state=parseState(invite.state);
  return state.orders.some(order=>order.batchId===invite.batch_id && order.manualCheckout && !order.cancelled) ? state : null;
}
export async function orderRequest(accountId:string,batchId:string) {
  return database().prepare('SELECT * FROM market_order_requests WHERE account_id=? AND batch_id=?').bind(accountId,batchId).first<OrderRequest>();
}
export async function makeOrderInvite(accountId:string,batchId:string) {
  const bot=validBotName(env.TELEGRAM_BOT_USERNAME);
  if (!bot || !env.TELEGRAM_BOT_TOKEN) throw new HttpError(503,'err_101');
  const db=database();
  const request=await db.prepare(`SELECT r.*, a.state FROM market_order_requests r
    JOIN market_accounts a ON a.user_id=r.account_id WHERE r.account_id=? AND r.batch_id=?`).bind(accountId,batchId).first<OrderRequest&{state:string}>();
  if (!request || !activeRequest(request)) throw new HttpError(404,'err_6');
  if (request.confirmed_at!==null) return {url:'https://t.me/'+bot,confirmedAt:request.confirmed_at};
  const token=randomToken(24);
  await db.prepare('INSERT INTO market_telegram_invites (digest,request_id,expires_at) VALUES (?,?,?)')
    .bind(await sha256Hex(token),request.id,Date.now()+orderInviteTtlMs).run();
  return {url:botLinks(bot,'o_'+token).web, confirmedAt:null};
}

const inviteSql=`SELECT r.*, i.digest, i.verified_subject, i.verified_contact_at, a.state
  FROM market_telegram_invites i JOIN market_order_requests r ON r.id=i.request_id
  JOIN market_accounts a ON a.user_id=r.account_id`;
const inviteByDigest=(digest:string)=>database().prepare(inviteSql+' WHERE i.digest=? AND i.expires_at>?').bind(digest,Date.now()).first<Invite>();

function upsertDialog(db:D1Database,user:TelegramPerson,at:number) {
  return db.prepare(`INSERT INTO market_telegram_dialogs (subject,name,username,locale,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(subject) DO UPDATE SET name=excluded.name, username=excluded.username, locale=excluded.locale,
      updated_at=MAX(updated_at,excluded.updated_at)`).bind(user.subject,user.name,user.username,user.lang,at);
}

async function sendOrderButton(user:TelegramPerson,invite:Invite,token:string) {
  const copy=commerceCopy[user.lang];
  await sendTelegram(user.subject,{text:copy.order.replace('%s',invite.order_id),
    reply_markup:{inline_keyboard:[[{text:copy.confirm,callback_data:'order:'+token}]]}});
}

// An already attached Telegram is the only eligible chat. For Google-only accounts the bot verifies
// the customer's own Telegram contact against the account phone, without creating an authentication link.
async function orderAccess(user:TelegramPerson,invite:Invite) {
  const state=activeRequest(invite);
  if (!state) return 'denied';
  if (invite.confirmed_at!==null) return invite.telegram_subject===user.subject ? 'confirmed' : 'denied';
  const attached=await telegramConsentSubject(invite.account_id);
  if (attached) return attached===user.subject ? 'ready' : 'denied';
  const savedAt=state.launchContact?.savedAt??0;
  if (invite.verified_subject===user.subject && invite.verified_contact_at===savedAt) return 'ready';
  return 'contact';
}

async function enterOrder(user:Extract<CommerceUpdate,{kind:'order-start'|'order-confirm'}>) {
  const db=database(), now=Date.now(), copy=commerceCopy[user.lang], digest=await sha256Hex(user.token);
  const invite=await inviteByDigest(digest);
  const access=invite ? await orderAccess(user,invite) : 'denied';
  if (user.kind==='order-confirm') {
    if (invite && access==='ready') {
      await db.batch([
        upsertDialog(db,user,now),
        db.prepare(`UPDATE market_order_requests SET confirmed_at=?, telegram_subject=? WHERE id=? AND confirmed_at IS NULL
          AND EXISTS (SELECT 1 FROM market_accounts a, json_each(a.state,'$.orders') o
            WHERE a.user_id=market_order_requests.account_id AND json_extract(o.value,'$.batchId')=market_order_requests.batch_id
            AND json_extract(o.value,'$.manualCheckout')=1 AND json_extract(o.value,'$.cancelled')=0)`).bind(now,user.subject,invite.id),
        db.prepare(`UPDATE market_telegram_dialogs SET pending_since=COALESCE(pending_since,?), updated_at=MAX(updated_at,?)
          WHERE subject=? AND changes()=1`).bind(now,now,user.subject),
      ]);
    }
    const confirmed=invite && (access==='ready'||access==='confirmed') ? await orderRequest(invite.account_id,invite.batch_id) : null;
    if (confirmed?.telegram_subject!==user.subject) {
      await answerTelegramCallback(user.callbackId,copy.expired);
      return;
    }
    await answerTelegramCallback(user.callbackId,copy.confirm);
    if (access==='ready') await sendTelegram(user.subject,{text:copy.confirmed.replace('%s',confirmed.order_id)});
    return;
  }
  if (!invite || access==='denied'){await sendTelegram(user.subject,{text:copy.expired});return}
  if (access==='confirmed'){await sendTelegram(user.subject,{text:copy.confirmed.replace('%s',invite.order_id)});return}
  if (access==='ready'){await sendOrderButton(user,invite,user.token);return}
  await db.batch([
    upsertDialog(db,user,now),
    db.prepare('UPDATE market_telegram_dialogs SET pending_invite=? WHERE subject=?').bind(digest,user.subject),
  ]);
  await sendTelegram(user.subject,{text:copy.contact,reply_markup:{keyboard:[[{text:copy.share,request_contact:true}]],one_time_keyboard:true,resize_keyboard:true}});
}

async function acceptContact(user:Extract<CommerceUpdate,{kind:'contact'}>) {
  const db=database(), copy=commerceCopy[user.lang];
  const invite=await db.prepare(inviteSql+` JOIN market_telegram_dialogs d ON d.pending_invite=i.digest
    WHERE d.subject=? AND i.expires_at>?`).bind(user.subject,Date.now()).first<Invite>();
  if (!invite) return;
  const state=activeRequest(invite), phone=normalizeUzPhone(user.phone);
  const accountPhone=normalizeUzPhone(state?.launchContact?.phone??(invite.account_id.startsWith('phone:')?invite.account_id.slice(6):''));
  if (!phone || !accountPhone || !constantTimeEqual(phone,accountPhone)) {
    await sendTelegram(user.subject,{text:copy.mismatch,reply_markup:{remove_keyboard:true}});
    return;
  }
  const attached=await telegramConsentSubject(invite.account_id);
  if (attached && attached!==user.subject) {
    await sendTelegram(user.subject,{text:copy.expired,reply_markup:{remove_keyboard:true}});
    return;
  }
  // The proof applies only to this account and this saved version of its phone.
  const verified=await db.prepare('UPDATE market_telegram_invites SET verified_subject=?, verified_contact_at=? WHERE digest=? AND expires_at>?')
    .bind(user.subject,state?.launchContact?.savedAt??0,invite.digest,Date.now()).run();
  if (!verified.meta.changes) return;
  const result=await db.batch([
    db.prepare(`UPDATE market_order_requests SET confirmed_at=?, telegram_subject=? WHERE id=? AND confirmed_at IS NULL
      AND EXISTS (SELECT 1 FROM market_accounts a, json_each(a.state,'$.orders') o
        WHERE a.user_id=market_order_requests.account_id AND json_extract(o.value,'$.batchId')=market_order_requests.batch_id
        AND json_extract(o.value,'$.manualCheckout')=1 AND json_extract(o.value,'$.cancelled')=0)
      AND (SELECT verified_subject FROM market_telegram_invites WHERE digest=?)=?`).bind(Date.now(),user.subject,invite.id,invite.digest,user.subject),
    db.prepare(`UPDATE market_telegram_dialogs SET pending_since=COALESCE(pending_since,?), updated_at=MAX(updated_at,?)
      WHERE subject=? AND changes()=1`).bind(Date.now(),Date.now(),user.subject),
    db.prepare('UPDATE market_telegram_dialogs SET pending_invite=NULL WHERE subject=? AND pending_invite=?').bind(user.subject,invite.digest),
  ]);
  const order=await orderRequest(invite.account_id,invite.batch_id);
  const acknowledged=result[0].meta.changes || order?.telegram_subject===user.subject;
  await sendTelegram(user.subject,{text:acknowledged?copy.confirmed.replace('%s',invite.order_id):copy.expired,reply_markup:{remove_keyboard:true}});
}

async function inbound(user:Extract<CommerceUpdate,{kind:'message'}>) {
  const db=database(), at=Date.now(), id=user.subject+':'+user.messageId;
  const [,created]=await db.batch([
    upsertDialog(db,user,at),
    db.prepare('INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at) VALUES (?,?,\'customer\',?,?)')
      .bind(id,user.subject,user.text,at),
    db.prepare('UPDATE market_telegram_dialogs SET pending_since=COALESCE(pending_since,?) WHERE subject=? AND changes()=1')
      .bind(at,user.subject),
    db.prepare(`INSERT OR IGNORE INTO market_telegram_outbox (id,kind,subject,due_at,queued_at)
      SELECT ?,'support',subject,?,? FROM market_telegram_dialogs WHERE subject=? AND pending_since=? AND changes()=1`)
      .bind('support:'+id,at,at,user.subject,at),
  ]);
  if (!created.meta.changes) return;
  const answer=faqReply(user.text,user.lang);
  const first=await db.prepare('SELECT 1 FROM market_telegram_outbox WHERE id=?').bind('support:'+id).first();
  if (answer || first) await botReply(user,answer??commerceCopy[user.lang].received,'ack:'+id);
}

async function botReply(user:TelegramPerson,text:string,id:string) {
  const sent=await sendTelegram(user.subject,{text});
  if (sent.ok) await database().prepare("INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at) VALUES (?,?,'bot',?,?)")
    .bind(id,user.subject,text,Date.now()).run();
}

export async function enqueueSupportReply(subject:string,text:string,key:string) {
  const db=database(),at=Date.now(),id='reply:'+subject+':'+key;
  if (!allowedSubject(subject) || !await db.prepare('SELECT 1 FROM market_telegram_dialogs WHERE subject=?').bind(subject).first()) throw new HttpError(404,'err_6');
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at) VALUES (?,?,'operator',?,?)").bind(id,subject,text,at),
    db.prepare("INSERT OR IGNORE INTO market_telegram_outbox (id,kind,subject,message_id,due_at,queued_at) VALUES (?,'reply',?,?,?,?)").bind(id,subject,id,at,at),
    db.prepare('UPDATE market_telegram_dialogs SET updated_at=MAX(updated_at,?) WHERE subject=?').bind(at,subject),
  ]);
  return id;
}

async function handleOwnerReply(user:Extract<CommerceUpdate,{kind:'message'}>) {
  if (!user.replyTo || user.subject!==await ownerTelegram()) return false;
  const row=await database().prepare(`SELECT COALESCE(o.subject,r.telegram_subject) AS subject
    FROM market_telegram_outbox o LEFT JOIN market_order_requests r ON r.id=o.request_id
    WHERE o.sent_to=? AND o.telegram_message_id=? AND o.kind<>'reply' LIMIT 1`)
    .bind(user.subject,user.replyTo).first<{subject:string|null}>();
  if (!row) return false;
  if (!row.subject) await sendTelegram(user.subject,{text:'Клиент ещё не подтвердил заявку в боте. Откройте её в очереди Atlas.'});
  else await enqueueSupportReply(row.subject,user.text,'tg-'+user.messageId);
  return true;
}

export async function handleTelegramCommerce(request:Request,raw:unknown) {
  const user=parseCommerceUpdate(raw);
  if (!user || !telegramNoticesLive(request)) return false;
  try {await rateLimit('telegram-commerce:'+user.subject,45,60_000)}
  catch(error){if(error instanceof HttpError&&error.status===429)return true;throw error}
  switch(user.kind) {
    case 'order-start':
    case 'order-confirm': await enterOrder(user); break;
    case 'contact': await acceptContact(user); break;
    case 'message': if (!await handleOwnerReply(user)) await inbound(user); break;
    case 'help': {
      const db=database(), at=Date.now(), id='help:'+user.subject+':'+user.messageId;
      await upsertDialog(db,user,at).run();
      const {meta}=await db.prepare("INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at) VALUES (?,?,'bot',?,?)")
        .bind(id,user.subject,commerceCopy[user.lang].help,at).run();
      if(meta.changes)await sendTelegram(user.subject,{text:commerceCopy[user.lang].help});
      break;
    }
  }
  deferBackground(flushLiveTelegram(request),'Telegram queue delivery failed');
  return true;
}

type Outgoing={id:string;kind:'order'|'confirmed'|'support'|'overdue'|'reply';request_id:string|null;subject:string|null;message_id:string|null;queued_at:number;attempts:number};

export async function flushTelegramOutbox(now=Date.now()) {
  const db=database();
  if (!env.TELEGRAM_BOT_TOKEN || env.ATLAS_TELEGRAM_NOTICES==='off') return {delivered:0,retry:0,failed:0};
  const owner=await ownerTelegram();
  // Give the operator time to respond before the three-minute target expires.
  await db.prepare(`INSERT OR IGNORE INTO market_telegram_outbox (id,kind,subject,due_at,queued_at)
    SELECT 'overdue:'||subject||':'||pending_since,'overdue',subject,?,? FROM market_telegram_dialogs
    WHERE pending_since<=? AND pending_since>? ORDER BY pending_since LIMIT 30`).bind(now,now,now-responseTargetMs+60_000,now-48*60*60_000).run();
  const rows=await db.prepare(`SELECT id FROM market_telegram_outbox WHERE sent_at IS NULL AND failed_reason IS NULL AND due_at<=?
    AND (?=1 OR kind='reply')
    ORDER BY CASE WHEN kind IN ('reply','order','confirmed') THEN 0 ELSE 1 END,due_at,id LIMIT 8`)
    .bind(now,owner?1:0).all<{id:string}>();
  const counts={delivered:0,retry:0,failed:0};
  await Promise.all(rows.results.map(async ({id})=>{
    const lease=crypto.randomUUID();
    const job=await db.prepare(`UPDATE market_telegram_outbox SET lease=?,due_at=?,attempts=attempts+1
      WHERE id=? AND sent_at IS NULL AND failed_reason IS NULL AND due_at<=? RETURNING *`)
      .bind(lease,now+30_000,id,now).first<Outgoing>();
    if(!job)return;
    const target=job.kind==='reply'?job.subject:owner;
    if(!target)return;
    let payload:Record<string,unknown>;
    if (job.kind==='reply') {
      const message=await db.prepare('SELECT text FROM market_telegram_messages WHERE id=? AND subject=?').bind(job.message_id,job.subject).first<{text:string}>();
      if (!message)return;
      payload={text:message.text};
    } else {
      const request=job.request_id ? await db.prepare('SELECT order_id FROM market_order_requests WHERE id=?').bind(job.request_id).first<{order_id:string}>() : null;
      const dialog=job.subject ? await db.prepare('SELECT pending_since FROM market_telegram_dialogs WHERE subject=?').bind(job.subject).first<{pending_since:number|null}>():null;
      if(job.kind==='overdue'&&(!dialog?.pending_since||now-dialog.pending_since<responseTargetMs-60_000)){
        await db.prepare("UPDATE market_telegram_outbox SET failed_reason='resolved',lease=NULL WHERE id=? AND lease=?").bind(id,lease).run();
        return;
      }
      const open=request?publicSite+'/operations#'+encodeURIComponent(request.order_id):publicSite+'/admin?tab=support&dialog='+encodeURIComponent(job.subject??'');
      const text=request
        ? (job.kind==='confirmed'?'Клиент подтвердил заявку в Telegram: ':'Новая заявка Atlas: ')+request.order_id
        : job.kind==='overdue'?'Клиент ещё ждёт ответа в Telegram.':'Новое сообщение в Telegram Atlas.';
      const buttons=[{text:request?'Открыть заказ':'Открыть диалог',url:open}];
      if(request&&job.subject)buttons.push({text:'Диалог',url:publicSite+'/admin?tab=support&dialog='+encodeURIComponent(job.subject)});
      payload={text,reply_markup:{inline_keyboard:[buttons]}};
    }
    const sent=await sendTelegram(target,payload);
    if (sent.ok) {
      const at=Date.now();
      const statements=[db.prepare('UPDATE market_telegram_outbox SET sent_at=?,sent_to=?,telegram_message_id=?,lease=NULL WHERE id=? AND lease=?')
        .bind(at,target,sent.messageId??null,id,lease)];
      if (job.kind==='reply') statements.push(db.prepare(`UPDATE market_telegram_dialogs SET pending_since=NULL,updated_at=MAX(updated_at,?)
        WHERE subject=? AND changes()=1 AND NOT EXISTS (SELECT 1 FROM market_telegram_messages
          WHERE subject=? AND author='customer' AND created_at>?) AND NOT EXISTS (SELECT 1 FROM market_order_requests
          WHERE telegram_subject=? AND confirmed_at>?)`).bind(at,job.subject,job.subject,job.queued_at,job.subject,job.queued_at));
      await db.batch(statements);
      counts.delivered++;
    } else {
      const type=sent.failure.kind;
      const final=type==='bad-request'||(job.kind==='reply'&&(type==='blocked'||type==='not-started'))||job.attempts>=14;
      const delay=Math.max(10_000,Math.min(3_600_000, (sent.failure.retryAfter??(5*2**Math.min(job.attempts,8)))*1000));
      await db.prepare('UPDATE market_telegram_outbox SET due_at=?,failed_reason=?,lease=NULL WHERE id=? AND lease=?')
        .bind(now+delay,final?type:null,id,lease).run();
      if(final)counts.failed++;else counts.retry++;
    }
  }));
  await db.prepare('DELETE FROM market_telegram_invites WHERE digest IN (SELECT digest FROM market_telegram_invites WHERE expires_at<? LIMIT 100)').bind(now).run();
  return counts;
}
export async function flushLiveTelegram(request:Request) {
  if (telegramNoticesLive(request)) return flushTelegramOutbox();
}

type Dialog={subject:string;name:string;username:string;locale:string;updated_at:number;pending_since:number|null};
export async function telegramInbox(query:string) {
  const db=database(), clean=query.trim().slice(0,100);
  const [dialogRows,waiting,owner]=await Promise.all([
    db.prepare(`SELECT subject,name,username,locale,updated_at,pending_since FROM market_telegram_dialogs
      WHERE ?='' OR instr(lower(name),lower(?))>0 OR instr(lower(username),lower(?))>0 OR subject=?
      ORDER BY pending_since IS NULL,pending_since,updated_at DESC LIMIT 120`).bind(clean,clean,clean.replace(/^@/,''),clean).all<Dialog>(),
    db.prepare('SELECT COUNT(*) AS count FROM market_telegram_outbox WHERE sent_at IS NULL AND failed_reason IS NULL').first<{count:number}>(),
    ownerTelegram(),
  ]);
  return {dialogs:dialogRows.results,waiting:waiting?.count??0,ownerConnected:Boolean(owner)};
}

export async function telegramDialog(subject:string) {
  if(!allowedSubject(subject))return null;
  const db=database();
  const [dialog,messages,orders,linked]=await Promise.all([
    db.prepare('SELECT subject,name,username,locale,updated_at,pending_since FROM market_telegram_dialogs WHERE subject=?').bind(subject).first<Dialog>(),
    db.prepare(`SELECT m.id,m.author,m.text,m.created_at AS at,CASE
      WHEN o.failed_reason IS NOT NULL THEN 'failed' WHEN o.sent_at IS NOT NULL THEN 'sent'
      WHEN o.id IS NOT NULL THEN 'queued' ELSE NULL END AS delivery
      FROM market_telegram_messages m LEFT JOIN market_telegram_outbox o ON o.id=m.id
      WHERE m.subject=? ORDER BY m.created_at DESC,m.id DESC LIMIT 120`).bind(subject).all(),
    db.prepare(`SELECT r.order_id,r.account_id,r.confirmed_at,r.batch_id FROM market_order_requests r
      WHERE r.telegram_subject=? ORDER BY r.created_at DESC LIMIT 30`).bind(subject).all(),
    db.prepare(`SELECT a.user_id AS id FROM market_accounts a WHERE a.user_id=COALESCE(
      (SELECT user_id FROM market_auth_links WHERE subject=?),?) LIMIT 1`).bind(subject,subject).first<{id:string}>(),
  ]);
  return dialog ? {dialog,messages:messages.results.reverse(),orders:orders.results,accountId:linked?.id??null} : null;
}

export async function customerTelegramDialogs(accountId:string) {
  const db=database();
  const {results}=await db.prepare(`SELECT subject,name,username,pending_since FROM market_telegram_dialogs d
    WHERE subject=? OR EXISTS(SELECT 1 FROM market_auth_links WHERE user_id=? AND subject=d.subject)
    OR EXISTS(SELECT 1 FROM market_order_requests WHERE account_id=? AND telegram_subject=d.subject)
    ORDER BY updated_at DESC LIMIT 20`).bind(accountId,accountId,accountId).all<Pick<Dialog,'subject'|'name'|'username'|'pending_since'>>();
  return results;
}
