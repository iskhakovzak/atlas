import {database, HttpError} from './server';
import type {CommerceUpdate, TelegramPerson} from './telegram-commerce';
import type {TicketStatus, TicketTopic} from './telegram-menu';

export type Ticket = {
  id:string; subject:string; topic:TicketTopic; order_id:string|null; status:TicketStatus;
  created_at:number; updated_at:number; waiting_since:number|null;
};
export type StaffTicket = Ticket & {name:string;username:string;locale:string};
export type TicketMessage = {
  id:string; number:number; author:'customer'|'operator'|'bot'; text:string; at:number;
  attachmentMessageId:number|null; delivery:'sent'|'queued'|'failed'|null;
};
type IncomingMessage = Extract<CommerceUpdate,{kind:'message'}>;
type PromptRole = 'customer'|'operator';

export function upsertDialog(db:D1Database,user:TelegramPerson,at:number) {
  return db.prepare(`INSERT INTO market_telegram_dialogs (subject,name,username,locale,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(subject) DO UPDATE SET name=excluded.name, username=excluded.username, locale=excluded.locale,
      updated_at=MAX(updated_at,excluded.updated_at)`).bind(user.subject,user.name,user.username,user.lang,at);
}

export async function getTicket(id:string,subject:string|null) {
  return database().prepare(`SELECT t.*,d.name,d.username,COALESCE(p.language,d.locale) AS locale FROM market_telegram_tickets t
    JOIN market_telegram_dialogs d ON d.subject=t.subject LEFT JOIN market_telegram_preferences p ON p.subject=d.subject
    WHERE t.id=? AND (? IS NULL OR t.subject=?)`)
    .bind(id,subject,subject).first<StaffTicket>();
}

export async function draftTicket(user:TelegramPerson,topic:TicketTopic,orderId:string|null=null) {
  const db=database(), at=Date.now(), id=crypto.randomUUID().replaceAll('-','');
  await db.batch([
    upsertDialog(db,user,at),
    db.prepare("INSERT INTO market_telegram_tickets (id,subject,topic,order_id,status,created_at,updated_at) VALUES (?,?,?,?,'draft',?,?)")
      .bind(id,user.subject,topic,orderId,at,at),
  ]);
  return {id,subject:user.subject,topic,order_id:orderId,status:'draft',created_at:at,updated_at:at,waiting_since:null} satisfies Ticket;
}

export async function listTickets(subject:string|null,view:'active'|'waiting'|'all',offset:number,limit:number) {
  const where=view==='waiting'?"t.status='open'":view==='active'?"t.status IN ('open','answered')":"t.status<>'draft'";
  const sort=view==='waiting'?'t.waiting_since ASC,t.id ASC':'t.updated_at DESC,t.id DESC';
  return (await database().prepare(`SELECT t.*,d.name,d.username,d.locale FROM market_telegram_tickets t
    JOIN market_telegram_dialogs d ON d.subject=t.subject WHERE `+where+
    (subject===null?'':' AND t.subject=?')+' ORDER BY '+sort+' LIMIT ? OFFSET ?')
    .bind(...(subject===null?[]:[subject]),limit,offset).all<StaffTicket>()).results;
}

export async function orderTicket(subject:string,orderId:string) {
  return database().prepare(`SELECT * FROM market_telegram_tickets WHERE subject=? AND order_id=? AND status<>'draft'
    ORDER BY status='closed',updated_at DESC,id DESC LIMIT 1`).bind(subject,orderId).first<Ticket>();
}

export async function ticketMessages(subject:string,ticketId:string|null,offset:number,limit:number,customerView=false) {
  return (await database().prepare(`SELECT m.id,m.rowid AS number,m.author,m.text,m.created_at AS at,m.attachment_message_id AS attachmentMessageId,
    CASE WHEN o.failed_reason IS NOT NULL THEN 'failed' WHEN o.sent_at IS NOT NULL THEN 'sent'
      WHEN o.id IS NOT NULL THEN 'queued' ELSE NULL END AS delivery
    FROM market_telegram_messages m LEFT JOIN market_telegram_outbox o ON o.id=m.id
    WHERE m.subject=? AND (? IS NULL OR m.ticket_id=?) AND (?=0 OR m.author<>'operator' OR o.sent_at IS NOT NULL)
    ORDER BY m.created_at DESC,m.rowid DESC LIMIT ? OFFSET ?`)
    .bind(subject,ticketId,ticketId,customerView?1:0,limit,offset).all<TicketMessage>()).results;
}

export async function ticketMessage(ticketId:string,number:number,customerView:boolean) {
  return database().prepare(`SELECT m.text FROM market_telegram_messages m LEFT JOIN market_telegram_outbox o ON o.id=m.id
    WHERE m.ticket_id=? AND m.rowid=? AND (?=0 OR m.author<>'operator' OR o.sent_at IS NOT NULL)`)
    .bind(ticketId,number,customerView?1:0).first<{text:string}>();
}

export async function ticketAttachment(ticketId:string,messageId:number) {
  return database().prepare(`SELECT subject FROM market_telegram_messages WHERE ticket_id=?
    AND author='customer' AND attachment_message_id=? LIMIT 1`).bind(ticketId,messageId).first<{subject:string}>();
}

export async function savePrompt(subject:string,promptId:number,ticketId:string,role:PromptRole) {
  await database().prepare(`INSERT OR IGNORE INTO market_telegram_prompts (subject,prompt_id,ticket_id,role,expires_at)
    SELECT ?,?,id,?,? FROM market_telegram_tickets WHERE id=?`)
    .bind(subject,promptId,role,Date.now()+48*60*60_000,ticketId).run();
}

export async function getPrompt(subject:string,promptId:number,role:PromptRole) {
  return database().prepare(`SELECT ticket_id FROM market_telegram_prompts
    WHERE subject=? AND prompt_id=? AND role=? AND expires_at>?`).bind(subject,promptId,role,Date.now()).first<{ticket_id:string}>();
}

export async function receivedTelegramMessage(user:IncomingMessage) {
  return Boolean(await database().prepare('SELECT 1 FROM market_telegram_messages WHERE id=?').bind(user.subject+':'+user.messageId).first());
}

export async function recordCustomerMessage(user:IncomingMessage,ticketId:string) {
  const db=database(), at=Date.now(), id=user.subject+':'+user.messageId;
  const [,inserted,,alert]=await db.batch([
    upsertDialog(db,user,at),
    db.prepare(`INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at,ticket_id,attachment_message_id)
      SELECT ?,subject,'customer',?,?,id,? FROM market_telegram_tickets WHERE id=? AND subject=? AND status<>'closed'`)
      .bind(id,user.text,at,user.attachment?user.messageId:null,ticketId,user.subject),
    db.prepare(`UPDATE market_telegram_tickets SET status='open',waiting_since=COALESCE(waiting_since,?),updated_at=MAX(updated_at,?)
      WHERE id=? AND changes()=1`).bind(at,at,ticketId),
    enqueueTicketAlert(db,ticketId,at,id),
  ]);
  return {id,created:Boolean(inserted.meta.changes),alertId:alert.meta.changes ? 'support:'+ticketId+':'+at : null};
}

function enqueueTicketAlert(db:D1Database,ticketId:string,at:number,customerMessageId:string|null=null) {
  return db.prepare(`INSERT OR IGNORE INTO market_telegram_outbox (id,kind,subject,ticket_id,due_at,queued_at)
    SELECT 'support:'||id||':'||CAST(? AS INTEGER),'support',subject,id,?,? FROM market_telegram_tickets
    WHERE id=? AND waiting_since IS NOT NULL AND changes()=1
      AND (waiting_since=? OR (topic='order' AND ? IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM market_telegram_messages m WHERE m.ticket_id=market_telegram_tickets.id
          AND m.author='customer' AND m.id<>? AND m.created_at>=market_telegram_tickets.waiting_since)))`)
    .bind(at,at,at,ticketId,at,customerMessageId,customerMessageId);
}

export async function recordBotReply(ticket:Ticket,id:string,text:string) {
  await database().prepare(`INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at,ticket_id)
    SELECT ?,subject,'bot',?,?,id FROM market_telegram_tickets WHERE id=? AND subject=?`)
    .bind(id,text,Date.now(),ticket.id,ticket.subject).run();
}

/** `bot` marks the assistant's automated answer (ai-replies-server.ts), delivered and shown like an operator reply. */
export async function enqueueSupportReply(subject:string,text:string,key:string,ticketId?:string,author:'operator'|'bot'='operator') {
  const db=database(), at=Date.now(), id='reply:'+subject+':'+key;
  const previous=await db.prepare('SELECT ticket_id FROM market_telegram_messages WHERE id=? AND subject=?').bind(id,subject).first<{ticket_id:string|null}>();
  if (previous) {
    if (ticketId && previous.ticket_id!==ticketId) throw new HttpError(409,'err_16');
    return id;
  }
  const candidates=ticketId ? [] : await listTickets(subject,'active',0,2);
  if (!ticketId && candidates.length>1) throw new HttpError(409,'err_16');
  const target=ticketId??candidates[0]?.id;
  if (!target) throw new HttpError(404,'err_6');
  const [created]=await db.batch([
    db.prepare(`INSERT OR IGNORE INTO market_telegram_messages (id,subject,author,text,created_at,ticket_id)
      SELECT ?,subject,?,?,?,id FROM market_telegram_tickets WHERE id=? AND subject=? AND status IN ('open','answered')`)
      .bind(id,author,text,at,target,subject),
    db.prepare(`INSERT OR IGNORE INTO market_telegram_outbox (id,kind,subject,ticket_id,message_id,due_at,queued_at)
      SELECT id,'reply',subject,ticket_id,id,?,? FROM market_telegram_messages WHERE id=? AND changes()=1`).bind(at,at,id),
    db.prepare('UPDATE market_telegram_tickets SET updated_at=MAX(updated_at,?) WHERE id=? AND changes()=1').bind(at,target),
  ]);
  if (!created.meta.changes) {
    const same=await db.prepare('SELECT 1 FROM market_telegram_messages WHERE id=? AND ticket_id=?').bind(id,target).first();
    if (!same) throw new HttpError(409,'err_16');
  }
  return id;
}

export async function markTicket(id:string,subject:string|null,action:'close'|'reopen',notifyOnReopen=false) {
  const db=database(), at=Date.now(), closing=action==='close';
  const statements=[
    db.prepare(`UPDATE market_telegram_tickets SET status=?,waiting_since=?,updated_at=MAX(updated_at,?)
      WHERE id=? AND (? IS NULL OR subject=?) AND status IN (`+
      (closing?"'open','answered'":"'closed'")+')')
      .bind(closing?'closed':'open',closing?null:at,at,id,subject,subject),
  ];
  if (!closing && notifyOnReopen) statements.push(enqueueTicketAlert(db,id,at));
  await db.batch(statements);
  const ticket=await getTicket(id,subject);
  return ticket?.status==='draft'?null:ticket;
}

export async function replyTicket(subject:string,messageId:number) {
  return database().prepare(`SELECT o.id AS outbox_id,
    COALESCE(o.ticket_id,t.id) AS ticket_id, COALESCE(o.subject,r.telegram_subject) AS subject
    FROM market_telegram_outbox o LEFT JOIN market_order_requests r ON r.id=o.request_id
    LEFT JOIN market_telegram_tickets t ON t.id=r.id
    WHERE o.sent_to=? AND o.telegram_message_id=? LIMIT 1`)
    .bind(subject,messageId).first<{outbox_id:string;ticket_id:string|null;subject:string|null}>();
}
