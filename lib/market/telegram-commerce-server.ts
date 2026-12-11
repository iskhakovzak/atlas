import {env} from 'cloudflare:workers';
import {constantTimeEqual, normalizeUzPhone, randomToken, sha256Hex} from '../auth/core.ts';
import {answerTelegramCallback, sendTelegram, telegramConsentSubject, telegramNoticesLive} from '../auth/server';
import {botLinks} from '../auth/telegram-bot.ts';
import {telegramPreference} from '../auth/telegram-preferences';
import {parseState} from './domain.ts';
import {ownerTelegram} from './import-monitor-server';
import {database, deferBackground, HttpError, rateLimit} from './server';
import {commerceCopy, orderInviteTtlMs, parseCommerceUpdate, responseTargetMs, validBotName, type CommerceUpdate, type TelegramPerson} from './telegram-commerce.ts';
import {handleProductLink, handleQuoteRequest, handleSupportMessage, orderAcceptedPayload, orderMenuButtons, sendStaffDigest, sendTelegramMenu, showTelegramHelp, staffOrderButtons, staffTicketAlert, supportReplyPayload, ticketReference} from './telegram-menu-server';
import {menuCopy, replyKeyboard} from './telegram-menu';
import {telegramCard} from './telegram-format';
import {intlLocale} from './uz-cyrl';
import {confirmedOrderChat, customerOrder, orderAcceptanceJob, telegramOperatorSubject, telegramRequestRecord, type TelegramRequest as OrderRequest} from './telegram-orders-server';
import {getTicket, listTickets, ticketMessages, upsertDialog} from './telegram-tickets-server';
import {pruneDrafts} from './ai-replies-server';
export {enqueueSupportReply} from './telegram-tickets-server';

const publicSite='https://atlasmarket.uz';
const allowedSubject=(subject:string)=>/^tg:\d{1,20}$/.test(subject);
type Invite=OrderRequest&{digest:string;verified_subject:string|null;verified_contact_at:number|null;state:string};
type DispatchTelegramJobs=(...ids:string[])=>void;

function dispatchCustomerConfirmation(order:OrderRequest,dispatch:DispatchTelegramJobs) {
  dispatch('confirmed:'+order.id,...(order.operator_confirmed_at===null?[]:[orderAcceptanceJob(order.id)]));
}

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

async function sendOrderButton(user:TelegramPerson,invite:Invite,token:string) {
  const copy=commerceCopy[user.lang], t=menuCopy[user.lang];
  await sendTelegram(user.subject,{...telegramCard(t.requestSaved+' · '+invite.order_id,copy.order),protect_content:true,
    reply_markup:{inline_keyboard:[[{text:copy.confirm,callback_data:'order:'+token}]]}});
}

const formatted=(text:string)=>{
  const [title,...sections]=text.split('\n\n');
  return telegramCard(title,...sections);
};

async function showConfirmedOrder(user:TelegramPerson,order:OrderRequest) {
  const t=menuCopy[user.lang];
  if (order.operator_confirmed_at!==null) {
    const ticket=await getTicket(order.id,user.subject);
    if (ticket) {
      const payload=orderAcceptedPayload({...ticket,locale:user.lang},order.order_id);
      await sendTelegram(user.subject,{...payload,...formatted(payload.text)});
      return;
    }
  }
  await sendTelegram(user.subject,{...telegramCard(t.buyerConfirmed+' · '+order.order_id,commerceCopy[user.lang].confirmed),
    protect_content:true,reply_markup:orderMenuButtons(user.lang,order.order_id)});
}

async function orderLinkError(user:TelegramPerson,text:string,removeKeyboard=false) {
  const t=menuCopy[user.lang];
  await sendTelegram(user.subject,{...telegramCard(t.requestLinkError,text),protect_content:true,
    // After the contact keyboard the menu keyboard comes back (it replaces the one-time "share my number").
    reply_markup:removeKeyboard?replyKeyboard(user.lang):{inline_keyboard:[
      [{text:t.browse,url:publicSite+'/orders'}],[{text:t.supportHeading,callback_data:'ab:help'}],
    ]}});
}

// An already attached Telegram is the only eligible chat. For Google-only accounts the bot verifies
// the customer's own Telegram contact against the account phone, without creating an authentication link.
async function orderAccess(user:TelegramPerson,invite:Invite) {
  const state=activeRequest(invite);
  if (!state) return 'denied';
  if (invite.confirmed_at!==null) {
    return invite.telegram_subject===user.subject&&await customerOrder(user.subject,invite.order_id) ? 'confirmed' : 'denied';
  }
  const attached=await telegramConsentSubject(invite.account_id);
  if (attached) return attached===user.subject ? 'ready' : 'denied';
  return 'contact';
}

async function enterOrder(user:Extract<CommerceUpdate,{kind:'order-start'|'order-confirm'}>,dispatch:DispatchTelegramJobs) {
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
            AND json_extract(o.value,'$.manualCheckout')=1 AND json_extract(o.value,'$.cancelled')=0)
          AND (?=COALESCE((SELECT user_id FROM market_auth_links WHERE subject=?),?))
          AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE user_id=market_order_requests.account_id
            AND subject LIKE 'tg:%' AND subject<>?)`).bind(now,user.subject,invite.id,invite.account_id,user.subject,user.subject,user.subject),
      ]);
    }
    const confirmed=invite && (access==='ready'||access==='confirmed') ? await orderRequest(invite.account_id,invite.batch_id) : null;
    if (confirmed?.telegram_subject!==user.subject) {
      await answerTelegramCallback(user.callbackId,menuCopy[user.lang].requestLinkError);
      await orderLinkError(user,copy.expired);
      return;
    }
    dispatchCustomerConfirmation(confirmed,dispatch);
    await answerTelegramCallback(user.callbackId,menuCopy[user.lang].buyerConfirmed);
    if (access==='ready' && confirmed.operator_confirmed_at===null) await showConfirmedOrder(user,confirmed);
    return;
  }
  if (!invite || access==='denied'){await orderLinkError(user,copy.expired);return}
  if (access==='confirmed'){await showConfirmedOrder(user,invite);return}
  if (access==='ready'){await sendOrderButton(user,invite,user.token);return}
  await db.batch([
    upsertDialog(db,user,now),
    db.prepare('UPDATE market_telegram_dialogs SET pending_invite=? WHERE subject=?').bind(digest,user.subject),
  ]);
  await sendTelegram(user.subject,{...telegramCard(menuCopy[user.lang].contactCheck,copy.contact),
    reply_markup:{keyboard:[[{text:copy.share,request_contact:true}]],one_time_keyboard:true,resize_keyboard:true}});
}

async function acceptContact(user:Extract<CommerceUpdate,{kind:'contact'}>,dispatch:DispatchTelegramJobs) {
  const db=database(), copy=commerceCopy[user.lang];
  const invite=await db.prepare(inviteSql+` JOIN market_telegram_dialogs d ON d.pending_invite=i.digest
    WHERE d.subject=? AND i.expires_at>?`).bind(user.subject,Date.now()).first<Invite>();
  if (!invite) return;
  const state=activeRequest(invite), phone=normalizeUzPhone(user.phone);
  const accountPhone=normalizeUzPhone(state?.launchContact?.phone??(invite.account_id.startsWith('phone:')?invite.account_id.slice(6):''));
  if (!phone || !accountPhone || !constantTimeEqual(phone,accountPhone)) {
    await orderLinkError(user,copy.mismatch,true);
    return;
  }
  const attached=await telegramConsentSubject(invite.account_id);
  if (attached && attached!==user.subject) {
    await orderLinkError(user,copy.expired,true);
    return;
  }
  // The proof applies only to this account and this saved version of its phone.
  const savedAt=state?.launchContact?.savedAt??0;
  const verified=await db.prepare('UPDATE market_telegram_invites SET verified_subject=?, verified_contact_at=? WHERE digest=? AND expires_at>?')
    .bind(user.subject,savedAt,invite.digest,Date.now()).run();
  if (!verified.meta.changes) return;
  const result=await db.batch([
    db.prepare(`UPDATE market_order_requests SET confirmed_at=?, telegram_subject=?,
      contact_proof_at=CASE WHEN NOT EXISTS (SELECT 1 FROM market_auth_links
        WHERE user_id=market_order_requests.account_id AND subject LIKE 'tg:%') THEN ? ELSE NULL END
      WHERE id=? AND confirmed_at IS NULL
      AND EXISTS (SELECT 1 FROM market_accounts a, json_each(a.state,'$.orders') o
        WHERE a.user_id=market_order_requests.account_id AND json_extract(o.value,'$.batchId')=market_order_requests.batch_id
        AND json_extract(o.value,'$.manualCheckout')=1 AND json_extract(o.value,'$.cancelled')=0
        AND COALESCE(json_extract(a.state,'$.launchContact.savedAt'),0)=?)
      AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE user_id=market_order_requests.account_id
        AND subject LIKE 'tg:%' AND subject<>?)
      AND (market_order_requests.account_id NOT LIKE 'tg:%' OR (market_order_requests.account_id=? AND
        NOT EXISTS (SELECT 1 FROM market_auth_links WHERE subject=?)))
      AND (SELECT verified_subject FROM market_telegram_invites WHERE digest=?)=?`)
      .bind(Date.now(),user.subject,savedAt,invite.id,savedAt,user.subject,user.subject,user.subject,invite.digest,user.subject),
    db.prepare('UPDATE market_telegram_dialogs SET pending_invite=NULL WHERE subject=? AND pending_invite=?').bind(user.subject,invite.digest),
  ]);
  const order=await orderRequest(invite.account_id,invite.batch_id);
  const acknowledged=result[0].meta.changes || order?.telegram_subject===user.subject;
  if (!acknowledged||!order){await orderLinkError(user,copy.expired,true);return}
  const t=menuCopy[user.lang];
  dispatch('confirmed:'+order.id);
  // Retire Telegram's contact keyboard before the next inline actions reach the chat.
  await sendTelegram(user.subject,{...telegramCard(t.buyerConfirmed+' · '+invite.order_id,
    ...(order.operator_confirmed_at===null?[copy.confirmed,t.orders+' · /orders']:[])),
    protect_content:true,reply_markup:replyKeyboard(user.lang)});
  if (order.operator_confirmed_at!==null) dispatch(orderAcceptanceJob(order.id));
}

export async function handleTelegramCommerce(request:Request,raw:unknown,afterNotice=false) {
  let user=parseCommerceUpdate(raw);
  if (!user || !telegramNoticesLive(request)) return false;
  if (user.kind==='menu' && user.plainStart && !afterNotice) return false;
  try {await rateLimit('telegram-commerce:'+user.subject,45,60_000)}
  catch(error){
    if (!(error instanceof HttpError)||error.status!==429) throw error;
    if ('callbackId' in user&&user.callbackId) await answerTelegramCallback(user.callbackId);
    return true;
  }
  const preference=await telegramPreference(database(),user.subject);
  if (preference) user={...user,lang:preference.language};
  const dispatch:DispatchTelegramJobs=(...ids)=>deferBackground(flushTelegramOutbox(Date.now(),ids),'Telegram queue delivery failed');
  switch(user.kind) {
    case 'order-start':
    case 'order-confirm': await enterOrder(user,dispatch); break;
    case 'contact': await acceptContact(user,dispatch); break;
    case 'message': await handleSupportMessage(user,user.subject===await telegramOperatorSubject(),dispatch); break;
    case 'link': await handleProductLink(user,user.subject===await telegramOperatorSubject(),dispatch); break;
    case 'quote': await handleQuoteRequest(user,dispatch); break;
    case 'menu': await sendTelegramMenu(user,user.subject===await telegramOperatorSubject(),preference,dispatch); break;
    case 'help': await showTelegramHelp(user); return true;
  }
  return true;
}

type Outgoing={id:string;kind:'order'|'confirmed'|'support'|'overdue'|'reply';request_id:string|null;subject:string|null;message_id:string|null;ticket_id:string|null;attempts:number};

export async function flushTelegramOutbox(now=Date.now(),jobIds?:readonly string[]) {
  const db=database();
  const counts={delivered:0,retry:0,failed:0};
  if (!env.TELEGRAM_BOT_TOKEN || env.ATLAS_TELEGRAM_NOTICES==='off' || jobIds?.length===0) return counts;
  const operator=await telegramOperatorSubject(), owner=operator??await ownerTelegram();
  // Give the operator time to respond before the three-minute target expires.
  if (!jobIds) await db.prepare(`INSERT OR IGNORE INTO market_telegram_outbox (id,kind,subject,ticket_id,due_at,queued_at)
    SELECT 'overdue:'||id||':'||waiting_since,'overdue',subject,id,?,? FROM market_telegram_tickets
    WHERE status='open' AND waiting_since<=? AND waiting_since>? ORDER BY waiting_since LIMIT 30`)
    .bind(now,now,now-responseTargetMs+60_000,now-48*60*60_000).run();
  const targeted=jobIds?`AND id IN (${jobIds.map(()=>'?').join(',')})`:'';
  const rows=await db.prepare(`SELECT id FROM market_telegram_outbox WHERE sent_at IS NULL AND failed_reason IS NULL AND due_at<=?
    AND (?=1 OR kind='reply') ${targeted}
    ORDER BY CASE WHEN kind IN ('reply','order','confirmed') THEN 0 ELSE 1 END,due_at,id LIMIT 8`)
    .bind(now,owner?1:0,...(jobIds??[])).all<{id:string}>();
  const ownerLanguage=operator&&rows.results.length?(await telegramPreference(db,operator))?.language??'ru':'ru';
  const ownerCopy=menuCopy[ownerLanguage], alerts=ownerCopy.alerts;
  await Promise.all(rows.results.map(async ({id})=>{
    const lease=crypto.randomUUID();
    const job=await db.prepare(`UPDATE market_telegram_outbox SET lease=?,due_at=?,attempts=attempts+1
      WHERE id=? AND sent_at IS NULL AND failed_reason IS NULL AND due_at<=? RETURNING *`)
      .bind(lease,now+30_000,id,now).first<Outgoing>();
    if(!job)return;
    const queued:Outgoing=job;
    const target=job.kind==='reply'?job.subject:owner;
    if(!target)return;
    const approval=job.request_id!==null && id===orderAcceptanceJob(job.request_id);
    const request=job.request_id ? await telegramRequestRecord(job.request_id) : null;
    const ticketId=job.ticket_id??(approval?job.request_id:null);
    const ticket=ticketId ? await getTicket(ticketId,job.subject) : null;
    const skip=async(reason:string)=>{
      await db.prepare('UPDATE market_telegram_outbox SET failed_reason=?,lease=NULL WHERE id=? AND lease=?').bind(reason,id,lease).run();
    };
    let payload:Record<string,unknown>;
    if (approval) {
      if (!request?.active || !ticket || target!==await confirmedOrderChat(request)) {
        await skip('order-unavailable');
        return;
      }
      payload=orderAcceptedPayload(ticket,request.order_id);
    } else if (job.kind==='reply') {
      const message=await db.prepare('SELECT text FROM market_telegram_messages WHERE id=? AND subject=?').bind(job.message_id,job.subject).first<{text:string}>();
      if (!message)return;
      if (ticket?.topic==='order' && ticket.order_id && !await customerOrder(target,ticket.order_id)) {
        await skip('order-unavailable');
        return;
      }
      payload=supportReplyPayload(ticket,message.text);
    } else {
      // A reminder the operator set ("snooze:…") fires unless the ticket was closed meanwhile.
      const reminder=id.startsWith('snooze:');
      if(reminder&&(!ticket||ticket.status==='closed'||ticket.status==='draft')){await skip('resolved');return}
      if(!reminder&&job.kind==='overdue'&&(!ticket?.waiting_since||now-ticket.waiting_since<responseTargetMs-60_000||
        (id.startsWith('overdue:'+ticket.id+':')&&id!=='overdue:'+ticket.id+':'+ticket.waiting_since))){
        await skip('resolved');
        return;
      }
      const thread=publicSite+'/admin?tab=support&dialog='+encodeURIComponent(job.subject??'')+(ticket?'&ticket='+ticket.id:'');
      const open=request?publicSite+'/operations#'+encodeURIComponent(request.order_id):thread;
      const heading=request
        ? job.kind==='confirmed'?alerts.confirmed:alerts.order
        : reminder?ownerCopy.snoozeTitle:job.kind==='overdue'?alerts.overdue:alerts.support;
      const buttons=[{text:request?alerts.orderWeb:ownerCopy.webTicket,url:open}];
      if(request&&job.subject)buttons.push({text:alerts.dialog,url:thread});
      // The operator's card for a ticket: who, contacts, the latest message and orders, reply by quoting it.
      if (!request&&ticket&&target===operator) {
        const card=await staffTicketAlert(ownerLanguage,ticket,heading);
        const sent=await sendTelegram(target,card);
        await settle(sent,card);
        return;
      }
      const native=ticket?{text:ownerCopy.viewTicket,callback_data:'ab:staff-ticket:'+ticket.id}:null;
      const quickReply=request?.telegram_subject && job.kind==='confirmed' && target===operator
        ? await getTicket(request.id,request.telegram_subject) : null;
      const rows=request&&target===operator
        ? staffOrderButtons(ownerLanguage,request,quickReply,true)
        : [...(native&&target===operator?[[native]]:[]),buttons];
      const context=request
        ? [ownerCopy.order+' '+request.order_id,
          job.kind==='confirmed'&&quickReply?ownerCopy.readyReply:target===operator&&request.active&&request.operator_confirmed_at===null?ownerCopy.nextReview:'']
        : ticket?[ticketReference(ticket,ownerLanguage),
          [ownerCopy.topics[ticket.topic],ticket.order_id,ticket.name.trim().replace(/\s+/g,' ').slice(0,100)].filter(Boolean).join(' · '),
          ...(ticket.waiting_since==null?[]:[new Intl.DateTimeFormat(intlLocale(ownerLanguage),{
            timeZone:'Asia/Tashkent',dateStyle:'short',timeStyle:'short',
          }).format(ticket.waiting_since)])]:[];
      payload={...telegramCard(heading,...context),protect_content:true,reply_markup:{inline_keyboard:rows}};
    }
    const sent=await sendTelegram(target,approval&&typeof payload.text==='string'?{...payload,...formatted(payload.text)}:payload);
    await settle(sent,payload);
    async function settle(sent:Awaited<ReturnType<typeof sendTelegram>>,payload:Record<string,unknown>) {
      if (sent.ok) {
        const at=Date.now();
        const statements=[db.prepare('UPDATE market_telegram_outbox SET sent_at=?,sent_to=?,telegram_message_id=?,lease=NULL WHERE id=? AND lease=?')
          .bind(at,target,sent.messageId??null,id,lease)];
        if (approval&&ticket) statements.push(
          db.prepare(`INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at,ticket_id)
            SELECT ?,subject,'bot',?,?,id FROM market_telegram_tickets WHERE id=? AND subject=? AND changes()=1`)
            .bind(id,payload.text,at,ticket.id,target),
          db.prepare(`UPDATE market_telegram_tickets SET status='answered',waiting_since=NULL,updated_at=MAX(updated_at,?)
            WHERE id=? AND status='open' AND changes()=1 AND NOT EXISTS (SELECT 1 FROM market_telegram_messages
              WHERE ticket_id=? AND author='customer' AND created_at>=market_telegram_tickets.waiting_since)`)
            .bind(at,ticket.id,ticket.id),
        );
        if (queued.kind==='reply' && queued.ticket_id) statements.push(db.prepare(`UPDATE market_telegram_tickets
          SET status='answered',waiting_since=NULL,updated_at=MAX(updated_at,?) WHERE id=? AND status<>'closed'
          AND changes()=1 AND NOT EXISTS (SELECT 1 FROM market_telegram_messages
            WHERE ticket_id=? AND author='customer' AND rowid>(SELECT rowid FROM market_telegram_messages WHERE id=?))`)
          .bind(at,queued.ticket_id,queued.ticket_id,queued.message_id));
        await db.batch(statements);
        counts.delivered++;
      } else {
        const type=sent.failure.kind;
        const final=type==='bad-request'||(queued.kind==='reply'&&(type==='blocked'||type==='not-started'))||queued.attempts>=14;
        const delay=Math.max(10_000,Math.min(3_600_000, (sent.failure.retryAfter??(5*2**Math.min(queued.attempts,8)))*1000));
        await db.prepare('UPDATE market_telegram_outbox SET due_at=?,failed_reason=?,lease=NULL WHERE id=? AND lease=?')
          .bind(now+delay,final?type:null,id,lease).run();
        if(final)counts.failed++;else counts.retry++;
      }
    }
  }));
  if (jobIds) return counts;
  await pruneDrafts(now).catch(()=>undefined);
  if (operator) await morningDigest(now,operator).catch(error=>console.error('Telegram digest failed',error instanceof Error?error.name:'unknown'));
  await db.prepare('DELETE FROM market_telegram_invites WHERE digest IN (SELECT digest FROM market_telegram_invites WHERE expires_at<? LIMIT 100)').bind(now).run();
  await db.prepare('DELETE FROM market_telegram_prompts WHERE rowid IN (SELECT rowid FROM market_telegram_prompts WHERE expires_at<? LIMIT 100)').bind(now).run();
  await db.prepare("DELETE FROM market_telegram_tickets WHERE id IN (SELECT id FROM market_telegram_tickets WHERE status='draft' AND created_at<? LIMIT 100)")
    .bind(now-49*60*60_000).run();
  return counts;
}
/** Tashkent is UTC+5 all year. The digest key is claimed in market_settings, so two timers never send it twice. */
const digestSetting='telegram-digest';
async function morningDigest(now:number,operator:string) {
  const local=new Date(now+5*60*60_000), day=local.toISOString().slice(0,10), hour=local.getUTCHours();
  if (hour<9||hour>=21) return;
  const db=database();
  const claimed=await db.prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,'telegram-bot')
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE market_settings.value<>excluded.value`)
    .bind(digestSetting,day,now).run();
  if (!claimed.meta.changes) return;
  await sendStaffDigest(operator,(await telegramPreference(db,operator))?.language??'ru',now);
}

export async function flushLiveTelegram(request:Request,jobIds?:readonly string[]) {
  if (telegramNoticesLive(request)) return flushTelegramOutbox(Date.now(),jobIds);
}

export async function flushCheckoutTelegram(request:Request,accountId:string,batchId:string) {
  if (!telegramNoticesLive(request)) return;
  const order=await orderRequest(accountId,batchId);
  if (order) return flushTelegramOutbox(Date.now(),['order:'+order.id]);
}

type Dialog={subject:string;name:string;username:string;locale:string;updated_at:number;pending_since:number|null};
const dialogContacts=`SELECT d.subject,COALESCE(NULLIF(c.name,''),d.name) AS name,
  CASE WHEN c.subject IS NULL THEN d.username ELSE COALESCE(c.username,'') END AS username,
  d.locale,d.updated_at,d.pending_since
  FROM market_telegram_dialogs d LEFT JOIN market_telegram_contacts c ON c.subject=d.subject`;

export async function telegramInbox(query:string) {
  const db=database(), clean=query.trim().slice(0,100);
  const subject=/^\d{1,20}$/.test(clean)?'tg:'+clean:clean;
  const [dialogRows,waiting,owner]=await Promise.all([
    db.prepare(`SELECT * FROM (${dialogContacts})
      WHERE ?='' OR instr(lower(name),lower(?))>0 OR instr(lower(username),lower(?))>0 OR subject=?
      ORDER BY pending_since IS NULL,pending_since,updated_at DESC LIMIT 120`).bind(clean,clean,clean.replace(/^@/,''),subject).all<Dialog>(),
    db.prepare('SELECT COUNT(*) AS count FROM market_telegram_outbox WHERE sent_at IS NULL AND failed_reason IS NULL').first<{count:number}>(),
    telegramOperatorSubject(),
  ]);
  return {dialogs:dialogRows.results,waiting:waiting?.count??0,ownerConnected:Boolean(owner)};
}

export async function telegramDialog(subject:string,ticketId:string|null=null,focusLatest=false) {
  if(!allowedSubject(subject))return null;
  const db=database();
  const tickets=await listTickets(subject,'all',0,120);
  const focused=ticketId??(focusLatest?tickets[0]?.id??null:null);
  const [dialog,messages,orders,linked,selected]=await Promise.all([
    db.prepare(dialogContacts+' WHERE d.subject=?').bind(subject).first<Dialog>(),
    ticketMessages(subject,focused,0,120),
    db.prepare(`SELECT r.order_id,r.account_id,r.confirmed_at,r.batch_id FROM market_order_requests r
      WHERE r.telegram_subject=? ORDER BY r.created_at DESC LIMIT 30`).bind(subject).all(),
    db.prepare(`SELECT COALESCE(
      (SELECT a.user_id FROM market_accounts a WHERE a.user_id=COALESCE(
        (SELECT user_id FROM market_auth_links WHERE subject=?),?)),
      (SELECT r.account_id FROM market_order_requests r JOIN market_accounts a ON a.user_id=r.account_id
       WHERE r.telegram_subject=? AND r.confirmed_at IS NOT NULL AND r.account_id NOT LIKE 'tg:%'
         AND r.contact_proof_at=COALESCE(json_extract(a.state,'$.launchContact.savedAt'),0)
         AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE subject=r.telegram_subject)
         AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE user_id=r.account_id AND subject LIKE 'tg:%')
       ORDER BY r.confirmed_at DESC,r.id DESC LIMIT 1)
    ) AS id`).bind(subject,subject,subject).first<{id:string|null}>(),
    focused?(tickets.find(ticket=>ticket.id===focused)??getTicket(focused,subject)):null,
  ]);
  return dialog && (!focused || selected&&selected.status!=='draft')
    ? {dialog,messages:messages.reverse(),orders:orders.results,accountId:linked?.id??null,tickets,selected} : null;
}

export async function customerTelegramDialogs(accountId:string) {
  const db=database(), attached=await telegramConsentSubject(accountId);
  const {results}=await db.prepare(`SELECT subject,name,username,pending_since FROM market_telegram_dialogs d
    WHERE d.subject=? OR EXISTS (
      SELECT 1 FROM market_order_requests r JOIN market_accounts a ON a.user_id=r.account_id
      WHERE r.account_id=? AND r.account_id NOT LIKE 'tg:%' AND r.telegram_subject=d.subject AND r.confirmed_at IS NOT NULL
        AND r.contact_proof_at=COALESCE(json_extract(a.state,'$.launchContact.savedAt'),0)
        AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE user_id=r.account_id AND subject LIKE 'tg:%')
        AND NOT EXISTS (SELECT 1 FROM market_auth_links WHERE subject=d.subject)
    ) ORDER BY updated_at DESC LIMIT 20`).bind(attached,accountId).all<Pick<Dialog,'subject'|'name'|'username'|'pending_since'>>();
  return results;
}
