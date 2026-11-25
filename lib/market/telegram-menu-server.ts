import {operatorCustomerPath} from './operator-links';
import {botLang} from '../auth/telegram-bot';
import {telegramPublicProfile} from '../auth/telegram-contact';
import {answerTelegramCallback, copyTelegramAttachment, editTelegramScreen, sendTelegram, syncTelegramChatMenu} from '../auth/server';
import {saveTelegramLanguage, telegramMenuNeedsSync, telegramPreference, type TelegramPreference} from '../auth/telegram-preferences';
import {parcelStageOf} from './domain';
import {localizedParcelStages} from './i18n';
import {orderCustomerTotal} from './order-groups';
import {database, deferBackground, HttpError} from './server';
import {commerceCopy, faqReply, type CommerceUpdate, type TelegramPerson} from './telegram-commerce';
import {languageNames, menuCopy, staffAction, type MenuLanguage} from './telegram-menu';
import {telegramSettingsPath} from './telegram-notices';
import {telegramCard} from './telegram-format';
import {telegramOrderNoticeStatus} from './telegram-notices-server';
import {
  confirmOperatorOrder, customerOrder, customerOrders, orderAcceptanceJob, orderChatContact,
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
    [button(t.orders,'orders'),button(t.tickets,'tickets')],
    [button(t.ask,'new'),button(t.faq,'faq')],
    ...(staff?[[button(t.staffHome,'staff')]]:[]),
    [web(t.orderByLink,'/login?return_to=%2Forder-by-link')],
    [button(t.settings,'settings'),web(t.site,'/')],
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
  const t=menuCopy[lang], {order}=record;
  return [
    compact(order.product.name,190),
    t.status+' · '+orderStatus(record,lang),
    t.variant+' · '+compact(order.variant,120),
    t.quantity+' · '+order.quantity,
    t.total+' · '+new Intl.NumberFormat(intlLocale(lang),{style:'currency',currency:'UZS',maximumFractionDigits:0}).format(orderCustomerTotal(order)),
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
  return {structured:true,text:[t.order+' '+id,'',...orderLines(record,user.lang),t.updated+' · '+date(record.order.history.at(-1)?.at??record.order.createdAt,user.lang)].join('\n'),
    rows:[[button(t.orderQuestion,'order-question:'+id)],[web(t.browse,'/orders#'+encodeURIComponent(id)),button(t.orders,'orders')],home(user.lang)]};
}

function operatorScreen(lang:MenuLanguage):Screen {
  const t=menuCopy[lang];
  return {text:t.staffHome,structured:true,rows:[[button(t.queue,'queue')],[button(t.requests,'requests'),button(t.all,'all')],
    [web(t.viewOrder,'/operations')],home(lang)]};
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
  const lines=rows.map((ticket,index)=>(index+1)+'. '+ticketLabel(ticket,user.lang)+' · #'+ticket.id.slice(-8).toUpperCase()
    +(staff?' · '+compact(ticket.name||ticket.username||ticket.subject,34):'')+'\n    '+t.statuses[ticket.status]+' · '+date(ticket.waiting_since??ticket.updated_at,user.lang));
  return {structured:true,text:rows.length?t[mode]+'\n\n'+lines.join('\n\n'):(page?t.emptyPage:waiting?t.noQueue:t.emptyTickets),
    rows:[
      ...rows.map((ticket,index)=>[button((index+1)+'. '+compact(ticketLabel(ticket,user.lang),37)+' #'+ticket.id.slice(-8).toUpperCase(),(staff?'staff-ticket:':'ticket:')+ticket.id)]),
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
    ...(staff?[[web(t.webTicket,inboxRoute(ticket))],[button(t.queue,'queue'),...close]]:
      [[button(t.tickets,'tickets'),...close],home(user.lang)]),
  ]};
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
  if (user.callbackId) await answerTelegramCallback(user.callbackId,denied?t.notStaff:approved?t.orderAccepted:undefined);
  if (!action||denied) {
    if (!user.callbackId) await show(user,{text:t.notStaff,rows:[home(user.lang)]});
    return;
  }
  let screen:Screen|null=null;
  if (preference&&telegramMenuNeedsSync(preference)&&(action.screen==='home'||action.screen==='settings')) {
    deferBackground(syncTelegramChatMenu(user.subject),'Telegram menu language update failed');
  }
  switch (action.screen) {
    case 'home': screen=preference?mainMenuScreen(user.lang,staff):languageScreen(user.lang,null,'home');break;
    case 'settings': screen=settingsScreen(user.lang);break;
    case 'notices': screen=await noticesScreen(user);break;
    case 'language': screen=languageScreen(user.lang,preference?.language??null,action.back);break;
    case 'lang': {
      await saveTelegramLanguage(database(),user.subject,action.language);
      deferBackground(syncTelegramChatMenu(user.subject),'Telegram menu language update failed');
      const lang=(await telegramPreference(database(),user.subject))?.language??action.language;
      screen=action.back==='help'?helpScreen(lang):action.back==='settings'?settingsScreen(lang):mainMenuScreen(lang,staff);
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
    case 'staff': screen=operatorScreen(user.lang);break;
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
      const ticket=await markTicket(action.id,operator?null:user.subject,action.screen.endsWith('close')?'close':'reopen',!operator);
      if (action.screen==='reopen'&&ticket?.waiting_since!=null) dispatch('support:'+ticket.id+':'+ticket.waiting_since);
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

export async function handleSupportMessage(user:IncomingMessage,staff:boolean,dispatch:DispatchTelegramJobs) {
  const t=menuCopy[user.lang];
  if (staff) {
    if (!user.replyTo || user.attachment) return show(user,{text:t.ownerHint,rows:[[button(t.staffHome,'staff')]]});
    const prompt=await getPrompt(user.subject,user.replyTo,'operator');
    const alert=prompt?null:await replyTicket(user.subject,user.replyTo);
    const id=prompt?.ticket_id??alert?.ticket_id;
    if (!id) return show(user,{text:alert&&!alert.subject?t.noConfirmedChat:t.expiredPrompt,rows:[[button(t.staffHome,'staff')]]});
    const ticket=await getTicket(id,null);
    if (!ticket) return;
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
    if (active.length>1) return show(user,{text:t.pickTicket,rows:[[button(t.tickets,'tickets'),button(t.ask,'new')]]});
    ticket=active[0]??await draftTicket(user,'general');
  }
  const result=await recordCustomerMessage(user,ticket.id);
  if (!result.created) {
    if (!await receivedTelegramMessage(user)) await show(user,{text:t.closedPrompt,rows:[[ticketLink(ticket,user.lang,'ticket')]]});
    return;
  }
  if (result.alertId) dispatch(result.alertId);
  const answer=faqReply(user.text,user.lang);
  if (answer || result.alertId || ticket.status==='draft') {
    const text=answer??commerceCopy[user.lang].received;
    const sent=await sendTelegram(user.subject,{...telegramCard(t.sentToSupport,ticketReference(ticket,user.lang)+' · '+ticketLabel(ticket,user.lang),text),
      protect_content:true,reply_markup:{inline_keyboard:[[ticketLink(ticket,user.lang,'ticket')],[button(t.home,'home')]]}});
    if (sent.ok) await recordBotReply(ticket,'ack:'+result.id,text);
  }
}

export function supportReplyPayload(ticket:StaffTicket|null,text:string) {
  const lang=botLang(ticket?.locale), t=menuCopy[lang];
  return ticket ? {...telegramCard(t.outgoing,ticketReference(ticket,lang)+' · '+ticketLabel(ticket,lang),text),protect_content:true,
    reply_markup:{inline_keyboard:[[button(t.replyToAtlas,'write:'+ticket.id)],[ticketLink(ticket,lang,'ticket')]]}} : {text,protect_content:true};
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
