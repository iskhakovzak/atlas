import {env} from 'cloudflare:workers';
import {sendTelegram} from '../auth/server';
import {botLang} from '../auth/telegram-bot';
import {telegramPreference} from '../auth/telegram-preferences';
import {aiModel, aiRequestBody, aiSettingsSchema, autoAllowed, costMicros, defaultAiSettings, parseAiResponse, type AiResult, type AiSettings, type AiTicketContext, type AiUsage} from './ai-replies';
import {parcelStageOf} from './domain';
import {localizedParcelStages} from './i18n';
import {orderCustomerTotal} from './order-groups';
import {database, HttpError, rateLimit} from './server';
import {telegramCard} from './telegram-format';
import {telegramAccount} from './telegram-notices-server';
import {customerOrders, telegramOperatorSubject} from './telegram-orders-server';
import {enqueueSupportReply, getTicket, savePrompt, ticketMessages, type StaffTicket} from './telegram-tickets-server';
import {intlLocale, withCyrillic} from './uz-cyrl';

// AI drafts and automated answers for support (owner, 30.11.2026). Settings, the daily spend counter and each ticket's
// latest draft live in market_settings. The Messages API is called by fetch: the shared node_modules have no
// @anthropic-ai/sdk, and installing packages is not allowed in this workspace (switch to the SDK once it is added).
const settingsKey='ai-replies', usagePrefix='ai-usage:', draftPrefix='ai-draft:';
const apiUrl='https://api.anthropic.com/v1/messages';
const timeoutMs=20_000;
type Dispatch=(...ids:string[])=>void;
export type AiDraft={text:string;category:AiResult['category'];confidence:number;needsHuman:boolean;at:number;auto:boolean};
export type AiOutcome={draft:AiDraft}|{error:'unavailable'|'off'|'capped'|'limited'|'failed'|'unknown'};

export const aiAvailable=()=>Boolean(env.ANTHROPIC_API_KEY?.trim());
const model=()=>aiModel(env.ATLAS_AI_MODEL);
/** The day in Tashkent (UTC+5 all year): the cap resets at local midnight. */
const day=(now:number)=>new Date(now+5*60*60_000).toISOString().slice(0,10);

async function setting(key:string) {
  const row=await database().prepare('SELECT value FROM market_settings WHERE key=?').bind(key).first<{value:string}>().catch(()=>null);
  try {return row?JSON.parse(row.value) as unknown:null} catch {return null}
}
async function put(key:string,value:unknown,by='telegram-bot') {
  await database().prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
    .bind(key,JSON.stringify(value),Date.now(),by.slice(0,160)).run();
}

export async function aiSettings():Promise<AiSettings> {
  const parsed=aiSettingsSchema.safeParse(await setting(settingsKey));
  return parsed.success?parsed.data:defaultAiSettings;
}
export async function saveAiSettings(value:unknown,by:string) {
  const next=aiSettingsSchema.parse(value);
  await put(settingsKey,next,by);
  return next;
}

export type AiDayUsage={requests:number;failures:number;skipped:number;inputTokens:number;outputTokens:number;cacheReadTokens:number;cacheWriteTokens:number;costMicros:number};
const emptyUsage:AiDayUsage={requests:0,failures:0,skipped:0,inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheWriteTokens:0,costMicros:0};
export async function aiUsage(now=Date.now()):Promise<AiDayUsage> {
  const value=await setting(usagePrefix+day(now));
  return value&&typeof value==='object'?{...emptyUsage,...value as Partial<AiDayUsage>}:emptyUsage;
}
/** Adds one call to today's counter in a single statement, so concurrent calls never lose a count. */
async function recordUsage(now:number,usage:AiUsage|null,cost:number,outcome:'ok'|'failed'|'skipped') {
  const n=(value:number|undefined)=>Math.max(0,Math.round(value??0));
  const field=(name:string)=>`'$.${name}',COALESCE(json_extract(value,'$.${name}'),0)+?`;
  await database().prepare(`INSERT INTO market_settings (key,value,updated_at,updated_by) VALUES (?,?,?,'ai')
    ON CONFLICT(key) DO UPDATE SET value=json_set(value,${['requests','failures','skipped','inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','costMicros'].map(field).join(',')}),updated_at=excluded.updated_at`)
    .bind(usagePrefix+day(now),JSON.stringify({...emptyUsage,requests:outcome==='ok'?1:0,failures:outcome==='failed'?1:0,skipped:outcome==='skipped'?1:0,
      inputTokens:n(usage?.input_tokens),outputTokens:n(usage?.output_tokens),cacheReadTokens:n(usage?.cache_read_input_tokens),cacheWriteTokens:n(usage?.cache_creation_input_tokens),costMicros:cost}),now,
      outcome==='ok'?1:0,outcome==='failed'?1:0,outcome==='skipped'?1:0,n(usage?.input_tokens),n(usage?.output_tokens),n(usage?.cache_read_input_tokens),n(usage?.cache_creation_input_tokens),cost).run();
}

/** For the admin: whether AI can be turned on, the model, the mode and what today cost. */
export async function aiStatus(now=Date.now()) {
  const available=aiAvailable();
  return {available,model:available?model():null,settings:await aiSettings(),today:await aiUsage(now)};
}

export async function readDraft(ticketId:string):Promise<AiDraft|null> {
  const value=await setting(draftPrefix+ticketId) as AiDraft|null;
  return value&&typeof value.text==='string'?value:null;
}
export async function deleteDraft(ticketId:string) {
  await database().prepare('DELETE FROM market_settings WHERE key=?').bind(draftPrefix+ticketId).run();
}
export async function pruneDrafts(now=Date.now()) {
  await database().prepare(`DELETE FROM market_settings WHERE key IN (SELECT key FROM market_settings
    WHERE (key LIKE 'ai-draft:%' AND updated_at<?) OR (key LIKE 'ai-usage:%' AND updated_at<?) LIMIT 100)`)
    .bind(now-3*24*60*60_000,now-120*24*60*60_000).run();
}

/** What the model sees: first name, language, topic, latest orders and the conversation. Masked in aiUserPrompt. */
async function ticketContext(ticket:StaffTicket):Promise<AiTicketContext> {
  const language=botLang(ticket.locale);
  const [records,account,history]=await Promise.all([
    customerOrders(ticket.subject,0,3),
    telegramAccount(ticket.subject).catch(()=>null),
    ticketMessages(ticket.subject,ticket.id,0,10),
  ]);
  const money=(value:number)=>new Intl.NumberFormat(intlLocale(language),{style:'currency',currency:'UZS',maximumFractionDigits:0}).format(value);
  return {
    language, firstName:ticket.name.trim().split(/\s+/)[0]??'', topic:ticket.topic, orderId:ticket.order_id,
    orders:records.map(({order})=>({id:order.id,product:order.product.name,
      stage:order.cancelled?'cancelled':order.status===0&&order.payment?.status==='pending'?'awaiting payment':localizedParcelStages('en')[parcelStageOf(order)],
      total:money(orderCustomerTotal(order))})),
    cartItems:account?account.state.cart.length:null,
    messages:history.reverse().map(message=>({author:message.author,text:message.text})),
  };
}

async function callClaude(context:AiTicketContext,now:number):Promise<AiResult|null> {
  const name=model();
  let data:{stop_reason?:string;content?:{type?:string;text?:string}[];usage?:AiUsage};
  try {
    const response=await fetch(apiUrl,{method:'POST',signal:AbortSignal.timeout(timeoutMs),headers:{
      'content-type':'application/json','x-api-key':env.ANTHROPIC_API_KEY!.trim(),'anthropic-version':'2026-10-21',
      'anthropic-beta':'server-side-fallback-2026-07-01',
    },body:JSON.stringify(aiRequestBody(name,context))});
    data=await response.json().catch(()=>({})) as typeof data;
    if (!response.ok) {
      // The status only: the body may echo the request.
      console.error('AI draft request failed',response.status);
      await recordUsage(now,null,0,'failed');
      return null;
    }
  } catch(error) {
    console.error('AI draft request failed',error instanceof Error?error.name:'unknown');
    await recordUsage(now,null,0,'failed');
    return null;
  }
  const result=parseAiResponse(data);
  await recordUsage(now,data.usage??null,costMicros(name,data.usage??{}),result?'ok':'failed');
  return result;
}

/**
 * A draft for a ticket: limits first (6 an hour per ticket, 400 a day in all, the dollar cap), then one Messages API call.
 * `manual` — the operator asked (bot button or the web), allowed in every mode except off.
 */
export async function draftForTicket(ticketId:string,options:{auto?:boolean;now?:number}={}):Promise<AiOutcome> {
  const now=options.now??Date.now();
  if (!aiAvailable()) return {error:'unavailable'};
  const settings=await aiSettings();
  if (settings.mode==='off') return {error:'off'};
  const ticket=await getTicket(ticketId,null);
  if (!ticket||ticket.status==='draft') return {error:'unknown'};
  if ((await aiUsage(now)).costMicros>=settings.dailyCapUsd*1_000_000) {
    await recordUsage(now,null,0,'skipped');
    return {error:'capped'};
  }
  try {
    await rateLimit('ai:ticket:'+ticketId,6,60*60_000);
    await rateLimit('ai:global',400,24*60*60_000);
  } catch(error) {
    if (error instanceof HttpError&&error.status===429) {await recordUsage(now,null,0,'skipped');return {error:'limited'}}
    throw error;
  }
  const result=await callClaude(await ticketContext(ticket),now);
  if (!result) return {error:'failed'};
  const draft:AiDraft={text:result.reply,category:result.category,confidence:result.confidence,needsHuman:result.needs_human,at:Date.now(),auto:Boolean(options.auto)};
  await put(draftPrefix+ticketId,draft);
  return {draft};
}

const aiCopy=withCyrillic({
  ru:{draft:'🤖 Черновик ИИ',auto:'🤖 Ассистент ответил сам',send:'✅ Отправить',edit:'✏️ Изменить',own:'✍️ Своими словами',ticket:'📂 Обращение',
    hint:'Проверьте текст. Можно ответить на это сообщение своим вариантом.',autoHint:'Клиент видит пометку «Ассистент Atlas». Ответьте на это сообщение, чтобы дополнить.',
    human:'Нужен оператор',label:'Ассистент Atlas · автоответ'},
  uz:{draft:'🤖 SI qoralamasi',auto:'🤖 Yordamchi o‘zi javob berdi',send:'✅ Yuborish',edit:'✏️ Tahrirlash',own:'✍️ O‘z so‘zlarim bilan',ticket:'📂 Murojaat',
    hint:'Matnni tekshiring. Shu xabarga o‘z variantingiz bilan javob berish mumkin.',autoHint:'Mijoz «Atlas yordamchisi» belgisini ko‘radi. To‘ldirish uchun shu xabarga javob bering.',
    human:'Operator kerak',label:'Atlas yordamchisi · avtojavob'},
  en:{draft:'🤖 AI draft',auto:'🤖 The assistant replied',send:'✅ Send',edit:'✏️ Edit',own:'✍️ My own words',ticket:'📂 Ticket',
    hint:'Check the text. You can reply to this message with your own version.',autoHint:'The customer sees the “Atlas assistant” label. Reply to this message to add to it.',
    human:'Needs an operator',label:'Atlas assistant · automated reply'},
});
export const aiLabel=(lang:string)=>aiCopy[botLang(lang)].label;
const reference=(ticket:StaffTicket)=>'#'+ticket.id.slice(-8).toUpperCase();
const callback=(text:string,data:string)=>({text,callback_data:'ab:'+data});

/** The draft card for the operator; a Telegram reply to it reaches the ticket like a reply to the ticket card. */
export async function sendDraftToOperator(ticket:StaffTicket,draft:AiDraft,sentAutomatically=false) {
  const operator=await telegramOperatorSubject();
  if (!operator) return false;
  const lang=(await telegramPreference(database(),operator))?.language??'ru', t=aiCopy[lang];
  const meta=[reference(ticket),ticket.name.trim().slice(0,60),draft.needsHuman?t.human:'',Math.round(draft.confidence*100)+'%'].filter(Boolean).join(' · ');
  const rows=sentAutomatically
    ? [[callback(t.own,'staff-write:'+ticket.id),callback(t.ticket,'staff-ticket:'+ticket.id)]]
    : [[callback(t.send,'staff-ais:'+ticket.id),callback(t.edit,'staff-aie:'+ticket.id)],[callback(t.own,'staff-write:'+ticket.id),callback(t.ticket,'staff-ticket:'+ticket.id)]];
  const sent=await sendTelegram(operator,{...telegramCard(sentAutomatically?t.auto:t.draft,meta,draft.text,sentAutomatically?t.autoHint:t.hint),protect_content:true,reply_markup:{inline_keyboard:rows}});
  if (sent.ok&&sent.messageId) await savePrompt(operator,sent.messageId,ticket.id,'operator');
  return sent.ok;
}

/** Queues the stored draft as the operator's reply (bot "Отправить"); the draft is used once. */
export async function sendStoredDraft(ticketId:string,key:string,dispatch:Dispatch) {
  const [draft,ticket]=await Promise.all([readDraft(ticketId),getTicket(ticketId,null)]);
  if (!draft||!ticket||(ticket.status!=='open'&&ticket.status!=='answered')) return false;
  try {dispatch(await enqueueSupportReply(ticket.subject,draft.text,'ai-'+key.slice(0,40),ticket.id))}
  catch(error) {if (error instanceof HttpError&&error.status===409) return false;throw error}
  await deleteDraft(ticketId);
  return true;
}

/**
 * After a customer's message (in the background, never in the webhook's way): draft mode prepares a draft for the
 * operator; auto mode answers simple questions itself and hands everything else to the operator with the draft.
 */
export async function aiOnCustomerMessage(ticketId:string,customerText:string,messageKey:string,dispatch:Dispatch) {
  if (!aiAvailable()) return;
  const settings=await aiSettings();
  if (settings.mode==='off') return;
  const outcome=await draftForTicket(ticketId,{auto:settings.mode==='auto'});
  if (!('draft' in outcome)) return;
  const ticket=await getTicket(ticketId,null);
  if (!ticket) return;
  if (settings.mode==='auto'&&autoAllowed({reply:outcome.draft.text,category:outcome.draft.category,confidence:outcome.draft.confidence,needs_human:outcome.draft.needsHuman},customerText)) {
    const text=aiLabel(ticket.locale)+'\n\n'+outcome.draft.text;
    try {dispatch(await enqueueSupportReply(ticket.subject,text,'ai-'+messageKey.slice(0,60),ticket.id,'bot'))}
    catch(error) {if (!(error instanceof HttpError&&error.status===409)) throw error;return}
    await deleteDraft(ticketId);
    await sendDraftToOperator(ticket,outcome.draft,true);
    return;
  }
  await sendDraftToOperator(ticket,outcome.draft);
}
