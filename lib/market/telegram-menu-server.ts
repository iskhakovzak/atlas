import {operatorCustomerPath} from './operator-links';
import {botLang} from '../auth/telegram-bot';
import {telegramPublicProfile} from '../auth/telegram-contact';
import {answerTelegramCallback, copyTelegramAttachment, editTelegramScreen, sendTelegram, syncTelegramChatMenu, telegramAccountsOf} from '../auth/server';
import {saveTelegramLanguage, telegramMenuNeedsSync, telegramPreference, type TelegramPreference} from '../auth/telegram-preferences';
import {deliveredStage, parcelStageOf, parcelStages} from './domain';
import {localizedParcelStages} from './i18n';
import {orderCustomerTotal} from './order-groups';
import {database, deferBackground, HttpError} from './server';
import {commerceCopy, faqReply, quoteTtlMs, type CommerceUpdate, type TelegramPerson} from './telegram-commerce';
import {languageNames, menuCopy, replyKeyboard, snoozeMinutes, staffAction, type MenuLanguage} from './telegram-menu';
import {categoryLabels, fillTemplate, rankTemplates, searchTemplates, templateCategories, templateWords, type SupportTemplate, type TemplateCategory} from './telegram-templates';
import {countTemplateUse, templateLibrary, templateUsage, templateValues} from './telegram-templates-server';
import {aiAvailable, aiOnCustomerMessage, aiSettings, draftForTicket, readDraft, sendDraftToOperator, sendStoredDraft} from './ai-replies-server';
import {orderAttention, parcelPath} from './notice-panel';
import {telegramSettingsPath} from './telegram-notices';
import {escapeTelegramHtml, telegramCard} from './telegram-format';
import {telegramAccount, telegramOrderNoticeStatus} from './telegram-notices-server';
import {
  confirmOperatorOrder, customerOrder, customerOrders, orderAcceptanceJob, orderChatContact, pendingOperatorRequests,
  telegramRequest, telegramRequests, type TelegramOrder, type TelegramRequest,
} from './telegram-orders-server';
import {
  draftTicket, enqueueSupportReply, getPrompt, getTicket, listTickets, markTicket, orderTicket, receivedTelegramMessage,
  recordBotReply, recordCustomerMessage, replyTicket, savePrompt, ticketAttachment, ticketMessage, ticketMessages,
  type StaffTicket, type Ticket,
} from './telegram-tickets-server';
import {intlLocale} from './uz-cyrl';

type MenuUpdate=Extract<CommerceUpdate,{kind:'menu'}>;
type IncomingMessage=Extract<CommerceUpdate,{kind:'message'}>;
type IncomingLink=Extract<CommerceUpdate,{kind:'link'}>;
type IncomingQuote=Extract<CommerceUpdate,{kind:'quote'}>;
type Button={text:string;callback_data:string}|{text:string;url:string};
type Screen={text:string;rows:Button[][];structured?:boolean};
type DispatchTelegramJobs=(...ids:string[])=>void;

const site='https://atlasmarket.uz';
const pageSize=6;
const messagePageSize=5;
const button=(text:string,data:string):Button=>({text,callback_data:'ab:'+data});
const web=(text:string,path:string):Button=>({text,url:site+path});
const compact=(text:string,length:number)=>text.trim().replace(/\s+/g,' ').slice(0,length);
const home=(lang:MenuLanguage)=>[button(menuCopy[lang].home,'home')];
const pairs=(items:Button[])=>items.reduce<Button[][]>((rows,item,index)=>{if(index%2)rows[rows.length-1].push(item);else rows.push([item]);return rows},[]);
const money=(lang:MenuLanguage,value:number)=>new Intl.NumberFormat(intlLocale(lang),{style:'currency',currency:'UZS',maximumFractionDigits:0}).format(value);
/** ▰▰▰▱▱▱▱▱ for stage 3 of 8: readable at a glance on a phone. */
export const progressBar=(stage:number,total=parcelStages.length)=>'▰'.repeat(Math.min(total,stage+1))+'▱'.repeat(Math.max(0,total-stage-1));
/** "▰▰▰▰▰▱▱▱ Этап 5 из 8 · В пути" for an order on its way; nothing before the purchase or for a cancelled one. */
const stageLine=(record:TelegramOrder,lang:MenuLanguage)=>{
  const {order}=record, stage=parcelStageOf(order);
  return order.cancelled||(order.status===0&&order.payment?.status==='pending') ? '' : progressBar(stage)+' '+menuCopy[lang].stage(stage+1,parcelStages.length,localizedParcelStages(lang)[stage]);
};
const minutesSince=(at:number,now=Date.now())=>Math.max(1,Math.round((now-at)/60_000));
/** AI buttons appear only with a key and a mode other than "off". */
const aiOn=async()=>aiAvailable()&&(await aiSettings()).mode!=='off';
const inboxRoute=(ticket:Ticket)=>'/admin?tab=support&dialog='+encodeURIComponent(ticket.subject)+'&ticket='+ticket.id;
const queueRoute=(id:string)=>'/operations#'+encodeURIComponent(id);
const ticketLabel=(ticket:Ticket,lang:MenuLanguage)=>menuCopy[lang].topics[ticket.topic]+(ticket.order_id?' · '+ticket.order_id:'');
export const ticketReference=(ticket:Ticket,lang:MenuLanguage)=>menuCopy[lang].ticket+' #'+ticket.id.slice(-8).toUpperCase();
const ticketLink=(ticket:Ticket,lang:MenuLanguage,data:string)=>button(menuCopy[lang].viewTicket,data+':'+ticket.id);
const date=(at:number,lang:MenuLanguage)=>new Intl.DateTimeFormat(intlLocale(lang),{
  timeZone:'Asia/Tashkent',dateStyle:'short',timeStyle:'short',
}).format(at);

async function show(user:TelegramPerson,screen:Screen,messageId?:number) {
  const [heading,...sections]=screen.text.split('\n\n');
  const content=screen.structured?telegramCard(heading,...sections):{text:screen.text,link_preview_options:{is_disabled:true}};
  const payload={...content,reply_markup:{inline_keyboard:screen.rows}};
  if (messageId && await editTelegramScreen(user.subject,messageId,payload)) return;
  await sendTelegram(user.subject,{...payload,protect_content:true});
}

export function mainMenuScreen(lang:MenuLanguage,staff:boolean):Screen {
  const t=menuCopy[lang];
  return {text:t.intro,structured:true,rows:[
    [button('📦 '+t.orders,'orders'),button('🚚 '+t.parcels,'parcels')],
    [button('🔗 '+t.link,'link'),button('🛒 '+t.cart,'cart')],
    [button('💬 '+t.ask,'new'),button('🗂 '+t.tickets,'tickets')],
    [button('❓ '+t.faq,'faq'),button('⚙️ '+t.settings,'settings')],
    ...(staff?[[button('🛠 '+t.staffHome,'staff')]]:[]),
    [web('🌐 '+t.site,'/')],
  ]};
}

/** The first screen after choosing a language: what the bot does in three lines, and the three things to do first. */
export function onboardingScreen(lang:MenuLanguage):Screen {
  const t=menuCopy[lang];
  return {text:t.welcomeTitle+'\n\n'+t.welcomeLines,structured:true,rows:[
    [button(t.startLink,'link')],[button(t.startOrders,'orders')],[button(t.startAsk,'new')],[button(t.fullMenu,'home')],
  ]};
}

export function helpScreen(lang:MenuLanguage):Screen {
  const t=menuCopy[lang];
  return {text:t.supportHeading+'\n\n'+commerceCopy[lang].help,structured:true,rows:[[button(t.ask,'new')],[button(t.tickets,'tickets'),button(t.faq,'faq')],[button(t.changeLanguage,'language:help')],home(lang)]};
}

export async function showTelegramHelp(user:TelegramPerson) {
  await show(user,helpScreen(user.lang));
}

type LanguageScreen=Extract<NonNullable<MenuUpdate['action']>,{screen:'language'}>;
function languageScreen(lang:MenuLanguage,selected:MenuLanguage|null,back:LanguageScreen['back']):Screen {
  const picker=(choice:MenuLanguage)=>button((choice===selected?'✓ ':'')+languageNames[choice],'lang:'+choice+':'+back);
  return {
    text:selected?menuCopy[lang].chooseLanguage:'Tilni tanlang · Выберите язык · Choose a language',
    rows:[[picker('uz'),picker('oz')],[picker('ru'),picker('en')],
      ...(selected||back!=='home'?[[button(menuCopy[lang].previous,back)]]:[])],
  };
}

function settingsScreen(lang:MenuLanguage):Screen {
  const t=menuCopy[lang];
  return {text:t.settings+'\n\n'+t.language+' · '+languageNames[lang],structured:true,rows:[
    [button(t.changeLanguage,'language:settings')],[button(t.notices,'notices')],home(lang),
  ]};
}

async function noticesScreen(user:TelegramPerson):Promise<Screen> {
  const t=menuCopy[user.lang], status=await telegramOrderNoticeStatus(user.subject);
  return {text:t.notices+'\n\n'+t.noticeStatus[status],structured:true,rows:[[web(t.siteSettings,telegramSettingsPath)],[button(t.settings,'settings')]]};
}

function supportTopics(lang:MenuLanguage):Screen {
  const t=menuCopy[lang];
  return {text:t.chooseTopic,structured:true,rows:[
    [button(t.topics.order,'orders')],
    [button(t.topics.payment,'topic:payment'),button(t.topics.delivery,'topic:delivery')],
    [button(t.topics.general,'topic:general')],home(lang),
  ]};
}

function navigation(lang:MenuLanguage,data:string,page:number,more:boolean):Button[][] {
  const t=menuCopy[lang], row:Button[]=[];
  if (page>0) row.push(button(t.previous,data+':'+(page-1)));
  if (more && page<9999) row.push(button(t.next,data+':'+(page+1)));
  return row.length?[row]:[];
}

function orderStatus(record:TelegramOrder,lang:MenuLanguage) {
  const t=menuCopy[lang], {order,confirmedAt}=record;
  if (order.cancelled) return t.cancelled;
  if (order.status===0 && order.payment?.status==='pending') {
    return order.manualCheckout ? (confirmedAt===null?t.pending:record.operatorConfirmedAt===null?t.confirmed:t.orderAccepted) : t.due;
  }
  return localizedParcelStages(lang)[parcelStageOf(order)];
}

function orderLines(record:TelegramOrder,lang:MenuLanguage) {
  const t=menuCopy[lang], {order}=record, stage=stageLine(record,lang);
  return [
    compact(order.product.name,190),
    t.status+' · '+orderStatus(record,lang),
    ...(stage?[stage]:[]),
    t.variant+' · '+compact(order.variant,120),
    t.quantity+' · '+order.quantity,
    t.total+' · '+money(lang,orderCustomerTotal(order)),
  ];
}

async function ordersScreen(user:TelegramPerson,page:number):Promise<Screen> {
  const t=menuCopy[user.lang], rows=await customerOrders(user.subject,page*pageSize,pageSize+1);
  return {structured:true,text:rows.length?t.orders+'\n\n'+rows.slice(0,pageSize).map(({order},index)=>
    (index+1)+'. '+order.id+' · '+orderStatus(rows[index],user.lang)).join('\n'):(page?t.emptyPage:t.emptyOrders),
    rows:[
      ...rows.slice(0,pageSize).map(({order},index)=>[button((index+1)+'. '+compact(order.product.name,40),'order:'+order.id)]),
      ...navigation(user.lang,'orders',page,rows.length>pageSize),
      [web(t.browse,'/orders'),button(t.ask,'topic:general')],home(user.lang),
    ]};
}

async function orderScreen(user:TelegramPerson,id:string):Promise<Screen|null> {
  const record=await customerOrder(user.subject,id);
  if (!record) return null;
  const t=menuCopy[user.lang];
  const {order}=record, onSite='/orders#'+encodeURIComponent(id);
  // The one next step first (an answer or a payment), then the order on the site and a question about it.
  const next=order.cancelled?null:orderAttention(order)?{text:'⚡ '+t.actionNeeded,url:site+onSite}
    :orderStatus(record,user.lang)===t.due?{text:'💳 '+t.payNow,url:site+onSite}:null;
  const page=order.cancelled||order.status===0?onSite:parcelPath(id);
  return {structured:true,text:[t.order+' '+id,'',...orderLines(record,user.lang),t.updated+' · '+date(order.history.at(-1)?.at??order.createdAt,user.lang)].join('\n'),
    rows:[...(next?[[next]]:[]),[web('🌐 '+t.openOnSite,page),button('💬 '+t.orderQuestion,'order-question:'+id)],[button(t.orders,'orders'),button(t.home,'home')]]};
}

/** Parcels on their way: paid, not cancelled, not yet delivered, with their stage out of eight. */
async function parcelsScreen(user:TelegramPerson,page:number):Promise<Screen> {
  const t=menuCopy[user.lang];
  const all=(await customerOrders(user.subject,0,60)).filter(record=>stageLine(record,user.lang)&&parcelStageOf(record.order)<deliveredStage);
  const shown=all.slice(page*pageSize,(page+1)*pageSize);
  return {structured:true,
    text:shown.length?t.parcels+'\n\n'+shown.map((record,index)=>(index+1)+'. '+compact(record.order.product.name,70)+' · '+record.order.id+'\n    '+stageLine(record,user.lang)).join('\n\n'):(page?t.emptyPage:t.parcelsEmpty),
    rows:[
      ...shown.map((record,index)=>[button((index+1)+'. '+compact(record.order.product.name,40),'order:'+record.order.id)]),
      ...navigation(user.lang,'parcels',page,all.length>(page+1)*pageSize),
      [button(t.orders,'orders'),button(t.home,'home')],
    ]};
}

async function cartScreen(user:TelegramPerson):Promise<Screen> {
  const t=menuCopy[user.lang], account=await telegramAccount(user.subject).catch(()=>null);
  if (!account) return {structured:true,text:t.cart+'\n\n'+t.cartSignIn,rows:[[web(t.signIn,'/login?return_to=%2Fcart'),button(t.link,'link')],home(user.lang)]};
  const items=account.state.cart;
  if (!items.length) return {structured:true,text:t.cart+'\n\n'+t.cartEmpty,rows:[[button('🔗 '+t.link,'link'),web(t.site,'/')],home(user.lang)]};
  const names=items.slice(0,5).map((item,index)=>(index+1)+'. '+compact(item.product.name,70)+(item.quantity>1?' × '+item.quantity:''));
  return {structured:true,text:[t.cart,[t.cartItems(items.length),...names,...(items.length>5?['…']:[])].join('\n')].join('\n\n'),
    rows:[[web('🛒 '+t.openCart,'/cart')],[button('🔗 '+t.link,'link'),button(t.home,'home')]]};
}

function linkPromptScreen(lang:MenuLanguage):Screen {
  const t=menuCopy[lang];
  return {structured:true,text:t.link+'\n\n'+t.linkPrompt,rows:[[web('🔗 '+t.orderByLink,'/order-by-link')],[button(t.ask,'new'),button(t.home,'home')]]};
}

/** A pasted product link: the store, what the estimate holds, and the button that opens it with the link filled in. */
export function linkEstimateScreen(lang:MenuLanguage,url:string):Screen {
  const t=menuCopy[lang], host=new URL(url).hostname.replace(/^www\./i,'');
  const path='/order-by-link?url='+encodeURIComponent(url);
  return {structured:true,text:t.linkFrom(host)+'\n\n'+t.linkText,
    rows:[[web('🧮 '+t.calculate,path.length<=1800?path:'/order-by-link')],[button('💬 '+t.askOperator,'new'),button(t.home,'home')]]};
}

export async function handleProductLink(user:IncomingLink,staff:boolean,dispatch:DispatchTelegramJobs) {
  // Inside an open conversation the link is part of it: it goes to the operator like any other message.
  if (!staff && (await listTickets(user.subject,'active',0,1)).length) {
    return handleSupportMessage({...user,kind:'message'},false,dispatch);
  }
  await sendTelegram(user.subject,{action:'typing'},'sendChatAction');
  await show(user,linkEstimateScreen(user.lang,user.url));
}

/**
 * "Count it with an operator" from the site (app/api/import/quote/route.ts, owner 11.12.2026): the link the site could
 * not price reaches the operator as this customer's message, with no FAQ or AI auto-answer (neither can price it), and
 * the customer hears when to expect the answer. A stale or unknown id asks for the link instead.
 */
export async function handleQuoteRequest(user:IncomingQuote,dispatch:DispatchTelegramJobs) {
  const db=database();
  const row=await db.prepare("SELECT url,reason FROM market_import_outcomes WHERE id=? AND kind='quote' AND created_at>?")
    .bind(user.quote,Date.now()-quoteTtlMs).first<{url:string;reason:string|null}>();
  if (!row) return show(user,linkPromptScreen(user.lang));
  const copy=commerceCopy[user.lang], t=menuCopy[user.lang];
  // The same button pressed again: the operator already has the link.
  if (row.reason==='sent') return show(user,{text:copy.quoteReceived,rows:[[button(t.tickets,'tickets')],home(user.lang)]});
  // The address stays outside the copy: the Uzbek Cyrillic copy is transliterated, a link must not be.
  await handleSupportMessage({...user,kind:'message',messageId:user.messageId,text:copy.quoteRequest+'\n'+row.url},false,dispatch,{ack:copy.quoteReceived,auto:false,open:true});
  await db.prepare("UPDATE market_import_outcomes SET reason='sent' WHERE id=? AND kind='quote'").bind(user.quote).run();
}

/** What needs the operator: tickets waiting for a reply, requests not yet confirmed, messages Telegram refused today. */
export async function staffDigest(now=Date.now()) {
  const db=database();
  const [waiting,requests,failed]=await Promise.all([
    db.prepare("SELECT COUNT(*) AS count,MIN(waiting_since) AS oldest FROM market_telegram_tickets WHERE status='open'").first<{count:number;oldest:number|null}>(),
    pendingOperatorRequests(),
    db.prepare(`SELECT COUNT(*) AS count FROM market_telegram_outbox WHERE failed_reason IS NOT NULL
      AND failed_reason NOT IN ('resolved','order-unavailable') AND queued_at>?`).bind(now-24*60*60_000).first<{count:number}>(),
  ]);
  return {waiting:waiting?.count??0,oldest:waiting?.oldest??null,requests,failed:failed?.count??0};
}
type Digest=Awaited<ReturnType<typeof staffDigest>>;
const digestBusy=(digest:Digest)=>digest.waiting+digest.requests+digest.failed>0;

function digestText(lang:MenuLanguage,digest:Digest,now:number) {
  const t=menuCopy[lang];
  const lines=[
    ...(digest.waiting?[t.digestWaiting(digest.waiting,Math.max(1,Math.round((now-(digest.oldest??now))/60_000)))]:[]),
    ...(digest.requests?[t.digestRequests(digest.requests)]:[]),
    ...(digest.failed?[t.digestFailed(digest.failed)]:[]),
  ];
  return lines.length?lines.join('\n'):t.digestQuiet;
}

function operatorRows(lang:MenuLanguage,digest:Digest):Button[][] {
  const t=menuCopy[lang], count=(value:number)=>value?' · '+value:'';
  return [[button(t.queue+count(digest.waiting),'queue'),button(t.requests+count(digest.requests),'requests')],
    [button(t.all,'all'),web(t.operations,'/operations')],home(lang)];
}

async function operatorScreen(lang:MenuLanguage,now=Date.now()):Promise<Screen> {
  const digest=await staffDigest(now);
  return {text:menuCopy[lang].staffHome+'\n\n'+digestText(lang,digest,now),structured:true,rows:operatorRows(lang,digest)};
}

/** The morning digest (flushTelegramOutbox, once a day after 9:00 in Tashkent): only when something waits. */
export async function sendStaffDigest(operator:string,lang:MenuLanguage,now=Date.now()) {
  const digest=await staffDigest(now);
  if (!digestBusy(digest)) return false;
  const sent=await sendTelegram(operator,{...telegramCard(menuCopy[lang].digest,digestText(lang,digest,now)),protect_content:true,
    reply_markup:{inline_keyboard:operatorRows(lang,digest)}});
  return sent.ok;
}

async function requestList(lang:MenuLanguage,page:number):Promise<Screen> {
  const t=menuCopy[lang], rows=await telegramRequests(page*pageSize,pageSize+1);
  const shown=rows.slice(0,pageSize);
  return {structured:true,text:shown.length?t.requests+'\n\n'+shown.map(row=>row.order_id+' · '+(row.operator_confirmed_at!==null?t.orderAccepted:row.confirmed_at===null?t.pending:t.confirmed)).join('\n'):
      (page?t.emptyPage:t.noRequests),
    rows:[...shown.map(row=>[button(row.order_id,'request:'+row.id)]),...navigation(lang,'requests',page,rows.length>pageSize),[button(t.staffHome,'staff')]]};
}

export function staffOrderButtons(lang:MenuLanguage,request:TelegramRequest&{active:number},ticket:Ticket|null,fromAlert=false):Button[][] {
  const t=menuCopy[lang];
  const open=fromAlert?[button(t.overviewOrder,'request:'+request.id)]:[];
  const approve=request.active&&request.operator_confirmed_at===null
    ? [button(t.acceptOrder,'staff-confirm-order:'+request.id)] : [];
  const reply=ticket&&ticket.status!=='draft'
    ? ticket.status==='closed'?ticketLink(ticket,lang,'staff-ticket'):button(t.reply,'staff-write:'+ticket.id)
    : null;
  return [
    ...(open.length?[open]:[]),
    ...(reply?[[reply]]:[]),
    ...(approve.length?[approve]:[]),
    [web(t.customerCard,operatorCustomerPath(request.account_id)),web(t.alerts.orderWeb,queueRoute(request.order_id))],
  ];
}

async function requestScreen(lang:MenuLanguage,id:string):Promise<Screen|null> {
  const result=await telegramRequest(id,pageSize+1);
  if (!result?.orders.length) return null;
  const t=menuCopy[lang], {request,orders}=result;
  const contact=await orderChatContact(request);
  const ticket=contact?.confirmed?await getTicket(request.id,contact.subject):null;
  const username=contact?.profile?.username;
  const publicProfile=telegramPublicProfile(username);
  const customer=contact?.profile?.name ? compact(contact.profile.name,80) : '';
  const lines=orders.slice(0,pageSize).map(record=>[record.order.id,...orderLines(record,lang)].join('\n'));
  return {
    structured:true,
    text:[
      t.order+' '+request.order_id,'',
      date(request.created_at,lang),
      ...(request.operator_confirmed_at!==null?[t.orderAccepted+' · '+date(request.operator_confirmed_at,lang)]:[]),
      ...(customer?[customer+(publicProfile?' · @'+username:'')]:[]),
      ...(!ticket?[t.noConfirmedChat]:[]),
      '',...lines.map(line=>line+'\n'),...(orders.length>pageSize?['…']:[]),
    ].join('\n'),
    rows:[
      ...staffOrderButtons(lang,request,ticket),
      ...(publicProfile?[[{text:t.customerTelegram+' · @'+username,url:publicProfile}]]:[]),
      ...(ticket?[[ticketLink(ticket,lang,'staff-ticket')]]:[]),
      [button(t.requests,'requests')],
    ],
  };
}

async function ticketList(user:TelegramPerson,mode:'tickets'|'queue'|'all',page:number):Promise<Screen> {
  const t=menuCopy[user.lang], staff=mode!=='tickets', waiting=mode==='queue';
  const result=await listTickets(staff?null:user.subject,waiting?'waiting':'all',page*pageSize,pageSize+1);
  const rows=result.slice(0,pageSize);
  const wait=(ticket:Ticket)=>waiting&&ticket.waiting_since!=null?t.waitingFor(minutesSince(ticket.waiting_since)):'';
  const lines=rows.map((ticket,index)=>(index+1)+'. '+ticketLabel(ticket,user.lang)+' · #'+ticket.id.slice(-8).toUpperCase()
    +(staff?' · '+compact(ticket.name||ticket.username||ticket.subject,34):'')+'\n    '+(wait(ticket)||t.statuses[ticket.status]+' · '+date(ticket.waiting_since??ticket.updated_at,user.lang)));
  return {structured:true,text:rows.length?t[mode]+'\n\n'+lines.join('\n\n'):(page?t.emptyPage:waiting?t.noQueue:t.emptyTickets),
    rows:[
      ...rows.map((ticket,index)=>[button((index+1)+'. '+(wait(ticket)?wait(ticket)+' · ':'')+compact(ticket.name&&staff?ticket.name:ticketLabel(ticket,user.lang),30)+' #'+ticket.id.slice(-8).toUpperCase(),(staff?'staff-ticket:':'ticket:')+ticket.id)]),
      ...navigation(user.lang,mode,page,result.length>pageSize),
      ...(staff?[[button(t.staffHome,'staff')]]:[[button(t.ask,'new')],home(user.lang)]),
    ]};
}

async function ticketScreen(user:TelegramPerson,ticket:StaffTicket,staff:boolean,page=0):Promise<Screen|null> {
  if (ticket.status==='draft') return null;
  const t=menuCopy[user.lang], data=(staff?'staff-ticket:':'ticket:')+ticket.id;
  const history=await ticketMessages(ticket.subject,ticket.id,page*messagePageSize,messagePageSize+1,!staff);
  const shown=history.slice(0,messagePageSize).reverse();
  const lines=shown.map((message,index)=>{
    const author=message.author==='customer'?(staff?compact(ticket.name||ticket.username||ticket.subject,46):t.customer):
      message.author==='operator'?t.operator:t.automated;
    const delivery=staff&&message.delivery?' · '+t.deliveryState[message.delivery]:'';
    return (index+1)+'. '+author+' · '+date(message.at,user.lang)+delivery+'\n'+message.text.slice(0,480)+(message.text.length>480?'…':'');
  });
  const text=[
    ticketReference(ticket,user.lang),
    [ticketLabel(ticket,user.lang),t.status+' · '+t.statuses[ticket.status]].join('\n'),
    ...(lines.length?[t.history,...lines]:[]),
  ].join('\n\n');
  const action=ticket.status==='closed'
    ? button(t.reopen,(staff?'staff-reopen:':'reopen:')+ticket.id)
    : button(staff?t.reply:t.write,(staff?'staff-write:':'write:')+ticket.id);
  const close=ticket.status==='closed'?[]:[button(t.close,(staff?'staff-close:':'close:')+ticket.id)];
  const files=staff?shown.flatMap((message,index)=>message.attachmentMessageId===null?[]:[
    button(t.attachments+' · '+(index+1),'file:'+ticket.id+':'+message.attachmentMessageId),
  ]):[];
  const expanded=shown.flatMap((message,index)=>message.text.length<=480?[]:[
    [button(t.fullMessage+' · '+(index+1),'read:'+ticket.id+':'+message.number)],
  ]);
  const pages:Button[]=[];
  if (page>0) pages.push(button(t.newer,data+':'+(page-1)));
  if (history.length>messagePageSize && page<9999) pages.push(button(t.older,data+':'+(page+1)));
  return {text,structured:true,rows:[[action],...(files.length?[files]:[]),...expanded,...(pages.length?[pages]:[]),
    ...(staff?[...(ticket.status==='closed'?[]:[[button('⚡ '+t.templates,'staff-tpl:'+ticket.id),button('📦 '+t.customerOrders,'staff-orders:'+ticket.id)],
      [...(await aiOn()?[button(t.aiDraft,'staff-ai:'+ticket.id)]:[]),button(t.snooze,'staff-snz:'+ticket.id)]]),
      [web(t.webTicket,inboxRoute(ticket)),...close],[button(t.queue,'queue')]]:
      [[button(t.tickets,'tickets'),...close],home(user.lang)]),
  ]};
}

/** Topics two a row, the four most used on top, and how to search (operator only). */
async function templatesScreen(lang:MenuLanguage,ticket:StaffTicket):Promise<Screen> {
  const t=menuCopy[lang], customer=botLang(ticket.locale);
  const [library,usage]=await Promise.all([templateLibrary(),templateUsage()]);
  const top=rankTemplates(library,usage).filter(item=>(usage[item.id]??0)>0).slice(0,4);
  const used=new Set(library.map(item=>item.category));
  return {structured:true,text:[ticketReference(ticket,lang),t.templatesFor(languageNames[customer]),t.searchHint].join('\n\n'),rows:[
    ...(top.length?pairs(top.map(item=>button('★ '+templateWords(item.label,lang),'staff-tpv:'+ticket.id+':'+item.id))):[]),
    ...pairs(templateCategories.filter(category=>used.has(category)).map(category=>button(templateWords(categoryLabels[category],lang),'staff-tpc:'+ticket.id+':'+category))),
    [button(t.back,'staff-ticket:'+ticket.id)],
  ]};
}

function templateList(lang:MenuLanguage,ticket:StaffTicket,heading:string,items:readonly SupportTemplate[],back:string):Screen {
  const t=menuCopy[lang];
  return {structured:true,text:ticketReference(ticket,lang)+'\n\n'+heading,rows:[
    ...pairs(items.slice(0,12).map(item=>button(templateWords(item.label,lang),'staff-tpv:'+ticket.id+':'+item.id))),
    [button(t.back,back)],
  ]};
}

async function categoryScreen(lang:MenuLanguage,ticket:StaffTicket,category:TemplateCategory):Promise<Screen> {
  const [library,usage]=await Promise.all([templateLibrary(),templateUsage()]);
  return templateList(lang,ticket,templateWords(categoryLabels[category],lang),rankTemplates(library.filter(item=>item.category===category),usage),'staff-tpl:'+ticket.id);
}

/** The template in the customer's language with the order filled in. */
async function filledTemplate(ticket:StaffTicket,key:string) {
  const template=(await templateLibrary()).find(item=>item.id===key);
  if (!template) return null;
  const customer=botLang(ticket.locale);
  return {template,...fillTemplate(templateWords(template.text,customer),await templateValues(ticket,customer))};
}

async function templatePreview(lang:MenuLanguage,ticket:StaffTicket,key:string):Promise<Screen|null> {
  const t=menuCopy[lang], filled=await filledTemplate(ticket,key);
  if (!filled) return null;
  return {structured:true,text:[t.previewHeading,ticketReference(ticket,lang)+' · '+languageNames[botLang(ticket.locale)],filled.text,...(filled.missing.length?[t.missingData]:[])].join('\n\n'),
    rows:[[button('✅ '+t.sendTemplate,'staff-tps:'+ticket.id+':'+key),button(t.editTemplate,'staff-tpe:'+ticket.id+':'+key)],
      [button(t.cancel,'staff-ticket:'+ticket.id)]]};
}

/** "Изменить": the text as tap-to-copy code in a force-reply prompt; the operator's answer goes to this ticket. */
async function editPrompt(user:TelegramPerson,ticket:StaffTicket,text:string) {
  const t=menuCopy[user.lang];
  const sent=await sendTelegram(user.subject,{
    text:'<b>'+escapeTelegramHtml(ticketReference(ticket,user.lang))+'</b>\n\n<code>'+escapeTelegramHtml(text)+'</code>\n\n'+escapeTelegramHtml(t.editPrompt),
    parse_mode:'HTML',link_preview_options:{is_disabled:true},protect_content:true,
    reply_markup:{force_reply:true,input_field_placeholder:t.reply},
  });
  if (sent.ok&&sent.messageId) await savePrompt(user.subject,sent.messageId,ticket.id,'operator');
}

function snoozeScreen(lang:MenuLanguage,ticket:StaffTicket):Screen {
  const t=menuCopy[lang];
  return {structured:true,text:ticketReference(ticket,lang)+'\n\n'+t.snoozeAsk,rows:[
    ...pairs(snoozeMinutes.map(minutes=>button(t.snoozeOptions[minutes],'staff-snz:'+ticket.id+':'+minutes))),
    [button(t.back,'staff-ticket:'+ticket.id)],
  ]};
}

/** A reminder is an outbox row due later (kind "overdue", id "snooze:…"); it is skipped if the ticket is closed by then. */
async function snooze(ticketId:string,minutes:number,now=Date.now()) {
  const due=now+minutes*60_000;
  const result=await database().prepare(`INSERT OR IGNORE INTO market_telegram_outbox (id,kind,subject,ticket_id,due_at,queued_at)
    SELECT 'snooze:'||id||':'||CAST(? AS INTEGER),'overdue',subject,id,?,? FROM market_telegram_tickets WHERE id=? AND status IN ('open','answered')`)
    .bind(due,due,now,ticketId).run();
  return Boolean(result.meta.changes);
}

/** The customer's 1–5 after "Решено": kept with the conversation, visible to the operator in the inbox. */
async function rateTicket(subject:string,ticketId:string,score:number) {
  const result=await database().prepare(`INSERT INTO market_telegram_messages (id,subject,author,text,created_at,ticket_id)
    SELECT 'rating:'||id,subject,'customer',?,?,id FROM market_telegram_tickets WHERE id=? AND subject=? AND status<>'draft'
    ON CONFLICT(id) DO UPDATE SET text=excluded.text,created_at=excluded.created_at`)
    .bind('⭐'.repeat(score)+' '+score+'/5',Date.now(),ticketId,subject).run();
  return Boolean(result.meta.changes);
}

const ratingRow=(ticketId:string)=>[1,2,3,4,5].map(score=>button(score+'⭐','rate:'+ticketId+':'+score));
function ratingScreen(lang:MenuLanguage,ticket:Ticket):Screen {
  const t=menuCopy[lang];
  return {structured:true,text:ticketReference(ticket,lang)+'\n\n'+t.rateAsk,rows:[ratingRow(ticket.id),[button(t.notSolved,'reopen:'+ticket.id),button(t.home,'home')]]};
}

/** After the operator closes a ticket the customer is asked whether it is solved, with the same rating. */
async function askCustomerAfterClose(ticket:StaffTicket) {
  const lang=botLang(ticket.locale), t=menuCopy[lang];
  await sendTelegram(ticket.subject,{...telegramCard(ticketReference(ticket,lang),t.closedAsk),protect_content:true,
    reply_markup:{inline_keyboard:[ratingRow(ticket.id),[button(t.notSolved,'reopen:'+ticket.id),button(t.home,'home')]]}});
}

/** The account a Telegram leads to and how to reach that customer, for the operator only. */
async function customerContact(subject:string) {
  const [accountId]=await telegramAccountsOf(subject).catch(()=>[] as string[]);
  if (!accountId) return null;
  const row=await database().prepare(`SELECT name,json_extract(state,'$.launchContact.phone') AS phone FROM market_accounts WHERE user_id=?`)
    .bind(accountId).first<{name:string|null;phone:string|null}>();
  const email=accountId.startsWith('email:')?accountId.slice(6):'';
  const phone=row?.phone??(accountId.startsWith('phone:')?accountId.slice(6):'');
  return {accountId,name:row?.name??'',contacts:[phone,email].filter(Boolean).join(' · ')};
}

async function customerOrdersScreen(lang:MenuLanguage,ticket:StaffTicket):Promise<Screen> {
  const t=menuCopy[lang];
  const [orders,contact]=await Promise.all([customerOrders(ticket.subject,0,pageSize),customerContact(ticket.subject)]);
  const lines=orders.map((record,index)=>(index+1)+'. '+record.order.id+' · '+compact(record.order.product.name,60)+'\n    '+orderStatus(record,lang)+' · '+money(lang,orderCustomerTotal(record.order)));
  return {structured:true,text:[t.customerOrders+' · '+compact(ticket.name||ticket.username||ticket.subject,60),lines.length?lines.join('\n\n'):t.noCustomerOrders].join('\n\n'),
    rows:[
      ...pairs(orders.map(record=>web(record.order.id,queueRoute(record.order.id)))),
      ...(contact?[[web(t.customerCard,operatorCustomerPath(contact.accountId))]]:[]),
      [button(t.back,'staff-ticket:'+ticket.id)],
    ]};
}

/**
 * The operator's card for a new or overdue ticket (owner, 29.11.2026): who wrote, how to reach them, what they wrote and
 * where their latest orders are; replying to this very message reaches the customer (replyTicket in the outbox).
 */
export async function staffTicketAlert(lang:MenuLanguage,ticket:StaffTicket,heading:string) {
  const t=menuCopy[lang];
  const [contact,orders,last]=await Promise.all([
    customerContact(ticket.subject),
    customerOrders(ticket.subject,0,2),
    database().prepare("SELECT text FROM market_telegram_messages WHERE ticket_id=? AND author='customer' ORDER BY created_at DESC,rowid DESC LIMIT 1")
      .bind(ticket.id).first<{text:string}>(),
  ]);
  const name=compact(ticket.name||contact?.name||ticket.subject,80);
  const profile=telegramPublicProfile(ticket.username)?' · @'+ticket.username:'';
  const sections=[
    ticketReference(ticket,lang)+' · '+ticketLabel(ticket,lang),
    [name+profile,contact?.contacts||(!contact?t.guest:''),languageNames[botLang(ticket.locale)]+(ticket.waiting_since==null?'':' · '+date(ticket.waiting_since,lang))].filter(Boolean).join('\n'),
    ...(last?[t.lastMessage+':\n'+last.text.slice(0,600)+(last.text.length>600?'…':'')]:[]),
    ...(orders.length?[orders.map(record=>record.order.id+' · '+orderStatus(record,lang)).join('\n')]:[]),
    t.replyHint,
  ];
  return {...telegramCard(heading,...sections),protect_content:true,reply_markup:{inline_keyboard:[
    [button('✍️ '+t.reply,'staff-write:'+ticket.id),button('⚡ '+t.templates,'staff-tpl:'+ticket.id)],
    [button('📂 '+t.viewTicket,'staff-ticket:'+ticket.id),button('📦 '+t.customerOrders,'staff-orders:'+ticket.id)],
    [...(await aiOn()?[button(t.aiDraft,'staff-ai:'+ticket.id)]:[]),button(t.snooze,'staff-snz:'+ticket.id)],
    [web('🌐 '+t.inAdmin,inboxRoute(ticket)),button('✅ '+t.close,'staff-close:'+ticket.id)],
  ]}};
}

async function compose(user:TelegramPerson,ticket:Ticket,staff:boolean) {
  const t=menuCopy[user.lang];
  const sent=await sendTelegram(user.subject,{
    ...telegramCard(ticketReference(ticket,user.lang),ticketLabel(ticket,user.lang),staff?t.staffPrompt:t.prompt),
    protect_content:true,reply_markup:{force_reply:true,input_field_placeholder:staff?t.reply:t.write},
  });
  if (sent.ok&&sent.messageId) await savePrompt(user.subject,sent.messageId,ticket.id,staff?'operator':'customer');
}

export async function sendTelegramMenu(user:MenuUpdate,staff:boolean,preference:TelegramPreference|null,dispatch:DispatchTelegramJobs) {
  const t=menuCopy[user.lang], action=user.action;
  const denied=action&&staffAction(action)&&!staff;
  const approved=staff&&action?.screen==='staff-confirm-order'?await confirmOperatorOrder(user.subject,action.id):null;
  if (approved?.confirmed_at!=null) dispatch(orderAcceptanceJob(approved.id));
  // Taps that do something are done before the tap is answered, so the toast says whether it worked.
  let toast:string|undefined=denied?t.notStaff:approved?t.orderAccepted:undefined;
  if (!denied&&action) toast=await actBeforeAnswer(user,action,staff,dispatch)??toast;
  if (user.callbackId) await answerTelegramCallback(user.callbackId,toast);
  if (!action||denied) {
    if (!user.callbackId) await show(user,{text:t.notStaff,rows:[home(user.lang)]});
    return;
  }
  let screen:Screen|null=null;
  if (preference&&telegramMenuNeedsSync(preference)&&(action.screen==='home'||action.screen==='settings')) {
    deferBackground(syncTelegramChatMenu(user.subject),'Telegram menu language update failed');
  }
  const keyboard=async(lang:MenuLanguage)=>{
    await sendTelegram(user.subject,{text:menuCopy[lang].keyboardReady,reply_markup:replyKeyboard(lang),disable_notification:true,protect_content:true});
  };
  switch (action.screen) {
    case 'home': {
      if (!preference) {screen=languageScreen(user.lang,null,'home');break}
      // The keyboard goes out once per language or keyboard version (telegramMenuNeedsSync), before the menu itself.
      if (telegramMenuNeedsSync(preference)) await keyboard(user.lang);
      screen=mainMenuScreen(user.lang,staff);
      break;
    }
    case 'parcels': screen=await parcelsScreen(user,action.page);break;
    case 'cart': screen=await cartScreen(user);break;
    case 'link': screen=linkPromptScreen(user.lang);break;
    case 'settings': screen=settingsScreen(user.lang);break;
    case 'notices': screen=await noticesScreen(user);break;
    case 'language': screen=languageScreen(user.lang,preference?.language??null,action.back);break;
    case 'lang': {
      const first=!preference&&action.back==='home';
      await saveTelegramLanguage(database(),user.subject,action.language);
      deferBackground(syncTelegramChatMenu(user.subject),'Telegram menu language update failed');
      const lang=(await telegramPreference(database(),user.subject))?.language??action.language;
      await keyboard(lang);
      screen=first?onboardingScreen(lang):action.back==='help'?helpScreen(lang):action.back==='settings'?settingsScreen(lang):mainMenuScreen(lang,staff);
      break;
    }
    case 'help': screen=helpScreen(user.lang);break;
    case 'orders': screen=await ordersScreen(user,action.page);break;
    case 'order': screen=await orderScreen(user,action.id);break;
    case 'new': screen=supportTopics(user.lang);break;
    case 'topic': await compose(user,await draftTicket(user,action.topic),false);return;
    case 'order-question': {
      if (!await customerOrder(user.subject,action.id)) break;
      const ticket=await orderTicket(user.subject,action.id);
      if (!ticket) {
        await compose(user,await draftTicket(user,'order',action.id),false);
        return;
      }
      const detail=await getTicket(ticket.id,user.subject);
      if (detail) screen=await ticketScreen(user,detail,false);
      break;
    }
    case 'faq': screen={text:t.faq+'\n\n'+t.helpIntro,structured:true,rows:[
      ...(['price','pay','shipping'] as const).map(topic=>[button(t.questions[topic],'answer:'+topic)]),[button(t.ask,'new')],home(user.lang),
    ]};break;
    case 'answer': screen={text:t.questions[action.topic]+'\n\n'+commerceCopy[user.lang][action.topic],structured:true,
      rows:[[button(t.ask,'new')],[button(t.faq,'faq')],home(user.lang)]};break;
    case 'staff': screen=await operatorScreen(user.lang);break;
    case 'staff-tpl': case 'staff-tpc': case 'staff-tpv': case 'staff-orders': {
      const ticket=await getTicket(action.id,null);
      if (!ticket||ticket.status==='draft') break;
      screen=action.screen==='staff-orders'?await customerOrdersScreen(user.lang,ticket)
        :ticket.status==='closed'?await ticketScreen(user,ticket,true)
        :action.screen==='staff-tpc'?await categoryScreen(user.lang,ticket,action.category)
        :action.screen==='staff-tpv'?await templatePreview(user.lang,ticket,action.template):await templatesScreen(user.lang,ticket);
      break;
    }
    case 'staff-tpe': {
      const ticket=await getTicket(action.id,null), filled=ticket?await filledTemplate(ticket,action.template):null;
      if (ticket&&filled&&ticket.status!=='closed'&&ticket.status!=='draft') {await editPrompt(user,ticket,filled.text);return}
      break;
    }
    case 'staff-aie': {
      const [ticket,draft]=await Promise.all([getTicket(action.id,null),readDraft(action.id)]);
      if (ticket&&draft&&ticket.status!=='closed'&&ticket.status!=='draft') {await editPrompt(user,ticket,draft.text);return}
      if (ticket) screen=await ticketScreen(user,ticket,true);
      break;
    }
    case 'staff-snz': {
      const ticket=await getTicket(action.id,null);
      if (!ticket||ticket.status==='draft') break;
      screen=action.minutes===null&&ticket.status!=='closed'?snoozeScreen(user.lang,ticket):await ticketScreen(user,ticket,true);
      break;
    }
    case 'staff-tps': case 'staff-ais': case 'staff-ai': {
      const ticket=await getTicket(action.id,null);
      if (ticket) screen=await ticketScreen(user,ticket,true);
      break;
    }
    case 'solved': {
      const ticket=await markTicket(action.id,user.subject,'close');
      if (ticket) screen=ratingScreen(user.lang,ticket);
      break;
    }
    case 'rate': {
      const ticket=await getTicket(action.id,user.subject);
      if (ticket) screen={structured:true,text:ticketReference(ticket,user.lang)+'\n\n'+t.rated,rows:[[button(t.ask,'new'),button(t.home,'home')]]};
      break;
    }
    case 'requests': screen=await requestList(user.lang,action.page);break;
    case 'request': screen=await requestScreen(user.lang,action.id);break;
    case 'staff-confirm-order': {
      screen=approved?await requestScreen(user.lang,action.id):{text:t.orderUnavailable,rows:[[button(t.requests,'requests')]]};
      break;
    }
    case 'tickets': case 'queue': case 'all': screen=await ticketList(user,action.screen,action.page);break;
    case 'ticket': case 'staff-ticket': {
      const operator=action.screen==='staff-ticket', ticket=await getTicket(action.id,operator?null:user.subject);
      if (ticket) screen=await ticketScreen(user,ticket,operator,action.page);
      break;
    }
    case 'write': case 'staff-write': {
      const operator=action.screen==='staff-write', ticket=await getTicket(action.id,operator?null:user.subject);
      if (ticket && (ticket.status==='open'||ticket.status==='answered')) {await compose(user,ticket,operator);return}
      if (ticket?.status==='closed') screen=await ticketScreen(user,ticket,operator);
      break;
    }
    case 'close': case 'staff-close': case 'reopen': case 'staff-reopen': {
      const operator=action.screen.startsWith('staff-');
      const before=operator?await getTicket(action.id,null):null;
      const ticket=await markTicket(action.id,operator?null:user.subject,action.screen.endsWith('close')?'close':'reopen',!operator);
      if (action.screen==='reopen'&&ticket?.waiting_since!=null) dispatch('support:'+ticket.id+':'+ticket.waiting_since);
      // Closed by the operator just now: the customer is asked whether it is solved (and may rate or reopen).
      if (action.screen==='staff-close'&&ticket?.status==='closed'&&before&&before.status!=='closed') deferBackground(askCustomerAfterClose(ticket),'Telegram solved question failed');
      if (ticket) screen=await ticketScreen(user,ticket,operator);
      break;
    }
    case 'file': {
      const attachment=await ticketAttachment(action.id,action.messageId);
      if (!attachment || !await copyTelegramAttachment(user.subject,attachment.subject,action.messageId)) {
        await show(user,{text:t.attachmentUnavailable,rows:[[button(t.viewTicket,'staff-ticket:'+action.id)]]});
      }
      return;
    }
    case 'read': {
      const ticket=await getTicket(action.id,staff?null:user.subject);
      if (!ticket||ticket.status==='draft') break;
      const message=await ticketMessage(ticket.id,action.messageId,!staff);
      if (message) screen={text:message.text,rows:[[ticketLink(ticket,user.lang,staff?'staff-ticket':'ticket')]]};
      break;
    }
  }
  // Keep quoted alerts and delivered replies attached to the original conversation.
  const quoted=user.screenMessageId?await replyTicket(user.subject,user.screenMessageId):null;
  await show(user,screen??{text:t.unavailable,rows:[staff&&staffAction(action)?[button(t.staffHome,'staff')]:home(user.lang)]},quoted?undefined:user.screenMessageId);
}

/**
 * `ack`: the reply instead of the usual "received"; `auto: false`: no FAQ or AI auto-answer; `open`: a second active
 * conversation is no reason to ask which one (a quote request then opens its own).
 */
export async function handleSupportMessage(user:IncomingMessage,staff:boolean,dispatch:DispatchTelegramJobs,options:{ack?:string;auto?:boolean;open?:boolean}={}) {
  const t=menuCopy[user.lang];
  if (staff) {
    if (!user.replyTo || user.attachment) return show(user,{text:t.ownerHint,rows:[[button(t.staffHome,'staff')]]});
    const prompt=await getPrompt(user.subject,user.replyTo,'operator');
    const alert=prompt?null:await replyTicket(user.subject,user.replyTo);
    const id=prompt?.ticket_id??alert?.ticket_id;
    if (!id) return show(user,{text:alert&&!alert.subject?t.noConfirmedChat:t.expiredPrompt,rows:[[button(t.staffHome,'staff')]]});
    const ticket=await getTicket(id,null);
    if (!ticket) return;
    const search=/^\/t(?:@\w+)?\s+(.+)$/i.exec(user.text)?.[1];
    if (search) {
      const found=searchTemplates(await templateLibrary(),search);
      return show(user,found.length?templateList(user.lang,ticket,t.templateResults(found.length),found,'staff-tpl:'+ticket.id)
        :{text:t.noTemplates,rows:[[button('⚡ '+t.templates,'staff-tpl:'+ticket.id)]]});
    }
    const rows=[[ticketLink(ticket,user.lang,'staff-ticket')]];
    try {
      const job=await enqueueSupportReply(ticket.subject,user.text,'tg-'+user.subject+'-'+user.messageId,ticket.id);
      dispatch(job);
      await show(user,{text:ticketReference(ticket,user.lang)+'\n\n'+t.queued,structured:true,rows});
    }catch(error){
      if (!(error instanceof HttpError)||error.status!==409) throw error;
      await show(user,{text:t.closedPrompt,rows});
    }
    return;
  }
  if (user.attachment) {
    user={...user,text:(commerceCopy[user.lang].attachment+(user.text?'\n'+user.text:'')).slice(0,3800)};
  }
  if (await receivedTelegramMessage(user)) return;
  let ticket:Ticket|null;
  if (user.replyTo) {
    const prompt=await getPrompt(user.subject,user.replyTo,'customer');
    const reply=prompt?null:await replyTicket(user.subject,user.replyTo);
    const id=prompt?.ticket_id??reply?.ticket_id;
    ticket=id?await getTicket(id,user.subject):null;
    if (!ticket) return show(user,{text:t.expiredPrompt,rows:[[button(t.tickets,'tickets'),button(t.ask,'new')]]});
  } else {
    const active=await listTickets(user.subject,'active',0,2);
    if (active.length>1 && !options.open) return show(user,{text:t.pickTicket,rows:[[button(t.tickets,'tickets'),button(t.ask,'new')]]});
    ticket=(active.length===1?active[0]:undefined)??await draftTicket(user,'general');
  }
  const result=await recordCustomerMessage(user,ticket.id);
  if (!result.created) {
    if (!await receivedTelegramMessage(user)) await show(user,{text:t.closedPrompt,rows:[[ticketLink(ticket,user.lang,'ticket')]]});
    return;
  }
  if (result.alertId) dispatch(result.alertId);
  const answer=options.auto===false?undefined:faqReply(user.text,user.lang);
  // AI (when connected): a draft for the operator or an automated answer, prepared after the webhook has answered.
  if (options.auto!==false&&!answer&&!user.attachment&&aiAvailable()) deferBackground(aiOnCustomerMessage(ticket.id,user.text,result.id,dispatch),'AI reply failed');
  if (answer || result.alertId || ticket.status==='draft') {
    const text=answer??options.ack??commerceCopy[user.lang].received;
    const sent=await sendTelegram(user.subject,{...telegramCard(t.sentToSupport,ticketReference(ticket,user.lang)+' · '+ticketLabel(ticket,user.lang),text),
      protect_content:true,reply_markup:{inline_keyboard:[[ticketLink(ticket,user.lang,'ticket')],[button(t.home,'home')]]}});
    if (sent.ok) await recordBotReply(ticket,'ack:'+result.id,text);
  }
}

/**
 * Taps that change something, done before the callback is answered: the template or AI draft goes out, a reminder is
 * set, a rating is kept, an AI draft is requested. Returns the toast. Staff taps reach here only for the operator.
 */
async function actBeforeAnswer(user:MenuUpdate,action:NonNullable<MenuUpdate['action']>,staff:boolean,dispatch:DispatchTelegramJobs):Promise<string|undefined> {
  const t=menuCopy[user.lang];
  if (action.screen==='rate') return await rateTicket(user.subject,action.id,action.score)?t.rated:undefined;
  if (!staff) return undefined;
  switch (action.screen) {
    case 'staff-tps': {
      const ticket=await getTicket(action.id,null), filled=ticket?await filledTemplate(ticket,action.template):null;
      if (!ticket||!filled||!user.callbackId) return t.unavailable;
      if (ticket.status!=='open'&&ticket.status!=='answered') return t.closedPrompt;
      try {
        // Telegram's retry of the same tap carries the same callback id: the same key queues nothing new.
        dispatch(await enqueueSupportReply(ticket.subject,filled.text,'tpl-'+filled.template.id+'-'+user.callbackId.slice(0,40),ticket.id));
      } catch(error) {
        if (error instanceof HttpError&&error.status===409) return t.closedPrompt;
        throw error;
      }
      await countTemplateUse(filled.template.id);
      return t.templateSent;
    }
    case 'staff-ais':
      return user.callbackId&&await sendStoredDraft(action.id,user.callbackId,dispatch)?t.aiSent:t.aiUnavailable;
    case 'staff-ai': {
      if (!await aiOn()) return t.aiUnavailable;
      deferBackground((async()=>{
        const outcome=await draftForTicket(action.id);
        const ticket=await getTicket(action.id,null);
        if ('draft' in outcome&&ticket) await sendDraftToOperator(ticket,outcome.draft);
        else await sendTelegram(user.subject,{text:t.aiUnavailable,protect_content:true});
      })(),'AI draft failed');
      return t.aiPreparing;
    }
    case 'staff-snz':
      return action.minutes!==null&&await snooze(action.id,action.minutes)?t.snoozed+' · '+t.snoozeOptions[action.minutes]:undefined;
    default: return undefined;
  }
}

export function supportReplyPayload(ticket:StaffTicket|null,text:string) {
  const lang=botLang(ticket?.locale), t=menuCopy[lang];
  return ticket ? {...telegramCard(t.outgoing,ticketReference(ticket,lang)+' · '+ticketLabel(ticket,lang),text),protect_content:true,
    reply_markup:{inline_keyboard:[[button(t.moreQuestion,'write:'+ticket.id),button(t.solved,'solved:'+ticket.id)],[ticketLink(ticket,lang,'ticket')]]}} : {text,protect_content:true};
}

export function orderAcceptedPayload(ticket:StaffTicket,orderId:string) {
  const lang=botLang(ticket.locale),t=menuCopy[lang];
  return {text:t.order+' '+orderId+' · '+t.orderAccepted+'\n\n'+t.acceptanceText,protect_content:true,
    reply_markup:{inline_keyboard:[[button(t.overviewOrder,'order:'+orderId)],[button(t.orderQuestion,'write:'+ticket.id)]]}};
}

export function orderMenuButtons(lang:MenuLanguage,id:string) {
  const t=menuCopy[lang];
  return {inline_keyboard:[[button(t.overviewOrder,'order:'+id)],[button(t.orderQuestion,'order-question:'+id),button(t.orders,'orders')]]};
}
