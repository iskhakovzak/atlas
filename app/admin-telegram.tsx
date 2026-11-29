"use client";

import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUpRight,MessageCircle,Send,Sparkles} from 'lucide-react';
import Link from '@/components/site-link';
import {withCyrillic,intlLocale} from '@/lib/market/uz-cyrl';
import type {Locale} from '@/lib/market/i18n';
import {responseTargetMs} from '@/lib/market/telegram-commerce';
import {menuCopy, type TicketStatus, type TicketTopic} from '@/lib/market/telegram-menu';
import {categoryLabels, templateCategories, templateWords, type TemplateCategory} from '@/lib/market/telegram-templates';
import {operatorCustomerPath} from '@/lib/market/operator-links';
import {AdminTelegramContact} from './admin-telegram-contact';

type Dialog={subject:string;name:string;username:string;pending_since:number|null};
type Inbox={dialogs:Dialog[];waiting:number;ownerConnected:boolean};
type Ticket={id:string;topic:TicketTopic;order_id:string|null;status:TicketStatus;locale?:string};
type Assist={templates:Array<{id:string;category:TemplateCategory;label:Record<'ru'|'uz'|'en',string>;text:string;missing:string[]}>;ai:boolean};
type Thread={assist?:Assist;dialog:Dialog;messages:Array<{id:string;author:'customer'|'operator'|'bot';text:string;at:number;delivery:'sent'|'queued'|'failed'|null}>;orders:Array<{order_id:string;account_id:string}>;accountId:string|null;tickets:Ticket[];selected:Ticket|null};

const ticketCopy=withCyrillic({
  ru:{topics:menuCopy.ru.topics,status:menuCopy.ru.statuses,label:'Обращение',close:'Закрыть',reopen:'Открыть снова',closed:'Откройте обращение снова, чтобы ответить.'},
  uz:{topics:menuCopy.uz.topics,status:menuCopy.uz.statuses,label:'Murojaat',close:'Yopish',reopen:'Qayta ochish',closed:'Javob berish uchun murojaatni qayta oching.'},
  en:{topics:menuCopy.en.topics,status:menuCopy.en.statuses,label:'Ticket',close:'Close',reopen:'Reopen',closed:'Reopen the ticket to reply.'},
});

const copy=withCyrillic({
  ru:{title:'Диалоги Telegram',guest:'Гость Telegram',search:'Найти диалог',empty:'Диалоги появятся, когда клиенты напишут в бот.',unbound:'Привяжите свой Telegram к аккаунту администратора, чтобы получать уведомления о заявках и сообщениях.',settings:'Настройки входа',choose:'Выберите диалог',waiting:(sec:number)=>'Ждёт '+sec+' с',expired:'Целевое время ответа прошло',open:'Открыть клиента',orders:'Заявки клиента',send:'Отправить',sending:'Отправляем…',reply:'Ответ в Telegram',customer:'Клиент',operator:'Оператор',bot:'Автоответ',queued:'В очереди',failed:'Не доставлено',sent:'Доставлено',failure:'Не удалось обновить Telegram.',messages:'Сообщения',noMessages:'В этой переписке пока только заявка.',cards:'Предоплата',receipt:'При получении',aiDraft:'Черновик ИИ',aiBusy:'Готовим черновик…',aiFailed:'Черновик не получился: ИИ выключен, лимит исчерпан или сервис не ответил.',aiNote:'Черновик ИИ — проверьте перед отправкой.',templates:'Шаблоны',top:'Чаще всего',missing:'Часть данных заказа не найдена («…») — поправьте текст.',cardText:'По этой заявке нужна предоплата. Перед оплатой я подтвержу итоговую сумму и передам реквизиты.',receiptText:'По этой заявке доступна оплата при получении. Я сверю итоговую сумму и напишу условия.'},
  uz:{title:'Telegram yozishmalari',guest:'Telegram mehmoni',search:'Yozishmani qidirish',empty:'Mijozlar botga yozganda yozishmalar shu yerda chiqadi.',unbound:'Ariza va xabar bildirishnomalari uchun Telegramni administrator hisobiga bog‘lang.',settings:'Kirish sozlamalari',choose:'Yozishmani tanlang',waiting:(sec:number)=>sec+' soniya kutmoqda',expired:'Javob vaqti o‘tdi',open:'Mijozni ochish',orders:'Mijoz arizalari',send:'Yuborish',sending:'Yuborilmoqda…',reply:'Telegramda javob',customer:'Mijoz',operator:'Operator',bot:'Avtojavob',queued:'Navbatda',failed:'Yetkazilmadi',sent:'Yetkazildi',failure:'Telegram yangilanmadi.',messages:'Xabarlar',noMessages:'Hozircha bu yozishmada faqat ariza bor.',cards:'Oldindan to‘lov',receipt:'Qabul qilganda',aiDraft:'SI qoralamasi',aiBusy:'Qoralama tayyorlanmoqda…',aiFailed:'Qoralama chiqmadi: SI o‘chirilgan, limit tugagan yoki xizmat javob bermadi.',aiNote:'SI qoralamasi — yuborishdan oldin tekshiring.',templates:'Shablonlar',top:'Ko‘p ishlatiladi',missing:'Buyurtma ma’lumotining bir qismi topilmadi («…») — matnni tuzating.',cardText:'Bu ariza uchun oldindan to‘lov kerak. Jamini tekshirib, to‘lov ma’lumotlarini yuboraman.',receiptText:'Bu arizani qabul qilganda to‘lash mumkin. Jami summa va shartlarni tekshirib yozaman.'},
  en:{title:'Telegram conversations',guest:'Telegram guest',search:'Find a conversation',empty:'Conversations appear when customers message the bot.',unbound:'Attach your Telegram to the administrator account to receive and reply to order and support alerts.',settings:'Sign-in settings',choose:'Choose a conversation',waiting:(sec:number)=>'Waiting '+sec+'s',expired:'Response target missed',open:'Open customer',orders:'Customer requests',send:'Send',sending:'Sending…',reply:'Reply in Telegram',customer:'Customer',operator:'Operator',bot:'Automated reply',queued:'Queued',failed:'Delivery failed',sent:'Delivered',failure:'Could not refresh Telegram.',messages:'Messages',noMessages:'This conversation currently contains an order request only.',cards:'Prepayment',receipt:'Pay on delivery',aiDraft:'AI draft',aiBusy:'Preparing a draft…',aiFailed:'No draft: AI is off, the limit is used up or the service did not answer.',aiNote:'AI draft — check it before sending.',templates:'Templates',top:'Most used',missing:'Some order details were not found (“…”) — fix the text.',cardText:'This request requires prepayment. I will verify the total and provide payment details before you pay.',receiptText:'You can pay on delivery for this request. I will confirm the total and terms.'},
});

const nameOf=(dialog:Dialog)=>dialog.name||(dialog.username?'@'+dialog.username:dialog.subject);
async function readTelegram<T>(params:URLSearchParams,signal?:AbortSignal):Promise<T> {
  const response=await fetch('/api/operations/telegram?'+params,{cache:'no-store',signal});
  if(!response.ok)throw new Error();
  return response.json();
}

export function AdminTelegram({locale,initialDialog,initialTicket,canSetup,canOpenCustomer}:{locale:Locale;initialDialog?:string;initialTicket?:string;canSetup:boolean;canOpenCustomer:boolean}) {
  const t=copy[locale];
  const labels=ticketCopy[locale];
  const [filter,setFilter]=useState(''),[inbox,setInbox]=useState<Inbox|null>(null);
  const [chosen,setChosen]=useState(initialDialog??''), [thread,setThread]=useState<Thread|null>(null);
  const [chosenTicket,setChosenTicket]=useState(initialTicket??'');
  const [text,setText]=useState(''),[sending,setSending]=useState(false),[failed,setFailed]=useState(false),[now,setNow]=useState(()=>Date.now());
  const [seen,setSeen]=useState({dialog:initialDialog,ticket:initialTicket});
  if(initialDialog!==seen.dialog||initialTicket!==seen.ticket){
    setSeen({dialog:initialDialog,ticket:initialTicket});
    if(initialDialog){setChosen(initialDialog);setChosenTicket(initialTicket??'');setText('')}
  }
  const active=thread?.dialog.subject===chosen&&(!chosenTicket||thread.selected?.id===chosenTicket)?thread:null;
  const selected=active?.selected;
  const lastReply=useRef<{subject:string;ticket:string;text:string;key:string}|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const messages=useRef<HTMLOListElement>(null);

  const reload=useCallback(async(signal:AbortSignal)=>{
    const list=readTelegram<Inbox>(new URLSearchParams({q:filter}),signal);
    const detail=chosen?readTelegram<Thread>(new URLSearchParams({dialog:chosen,view:'ticket',...(chosenTicket?{ticket:chosenTicket}:{})}),signal):null;
    try{
      const results=await Promise.all([list,detail]);
      if(signal.aborted)return;
      setInbox(results[0]);setThread(results[1]);setNow(Date.now());setFailed(false);
      if(!chosenTicket&&results[1]?.selected)setChosenTicket(results[1].selected.id);
    }catch{if(!signal.aborted)setFailed(true)}
  },[chosen,chosenTicket,filter]);

  useEffect(()=>{
    const controller=new AbortController();
    const initial=window.setTimeout(()=>void reload(controller.signal),160);
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void reload(controller.signal)},8_000);
    return()=>{controller.abort();window.clearTimeout(initial);window.clearInterval(timer)};
  },[reload]);
  const last=active?.messages.at(-1)?.id;
  useEffect(()=>{const list=messages.current;if(list)list.scrollTop=list.scrollHeight},[last]);

  function choose(subject:string,ticket=''){
    setChosen(subject);setChosenTicket(ticket);setText('');setFailed(false);
    const params=new URLSearchParams(window.location.search);params.set('tab','support');params.set('dialog',subject);
    if(ticket)params.set('ticket',ticket);else params.delete('ticket');
    window.history.replaceState(window.history.state,'','/admin?'+params.toString());
    requestAnimationFrame(()=>heading.current?.focus());
  }
  async function save(body:object){
    setSending(true);setFailed(false);
    try{
      const response=await fetch('/api/operations/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if(!response.ok)throw new Error();
      setThread(await response.json() as Thread);setNow(Date.now());
      return true;
    }catch{setFailed(true);return false}finally{setSending(false)}
  }
  async function reply(){
    const clean=text.trim();
    if(!selected||selected.status==='closed'||!clean||sending)return;
    if(lastReply.current?.subject!==chosen||lastReply.current.ticket!==selected.id||lastReply.current.text!==clean){
      lastReply.current={subject:chosen,ticket:selected.id,text:clean,key:crypto.randomUUID()};
    }
    if(await save(lastReply.current)){lastReply.current=null;setText('')}
  }
  const [drafting,setDrafting]=useState(false),[note,setNote]=useState('');
  const label=(words:Record<'ru'|'uz'|'en',string>)=>templateWords(words,locale);
  function pick(item:Assist['templates'][number]){setText(item.text);setNote(item.missing.length?t.missing:'')}
  async function aiDraft(){
    if(!selected||drafting)return;
    setDrafting(true);setNote('');
    try{
      const response=await fetch('/api/operations/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subject:chosen,ticket:selected.id,action:'ai-draft'})});
      const body=await response.json() as {draft?:{text:string}};
      if(!response.ok||!body.draft)throw new Error();
      setText(body.draft.text);setNote(t.aiNote);
    }catch{setNote(t.aiFailed)}finally{setDrafting(false)}
  }
  const timestamp=(at:number)=>new Intl.DateTimeFormat(intlLocale(locale),{timeZone:'Asia/Tashkent',dateStyle:'short',timeStyle:'medium'}).format(at);
  return <section className="surface admin-section admin-telegram" aria-labelledby="admin-telegram-title">
    <div className="admin-section-head"><h2 id="admin-telegram-title"><MessageCircle size={20} aria-hidden="true"/> {t.title}</h2></div>
    {inbox&&!inbox.ownerConnected&&canSetup&&<p className="notice"><span>{t.unbound}</span> <Link href="/account/settings">{t.settings}</Link></p>}
    {failed&&<p className="notice error" role="alert">{t.failure}</p>}
    <div className="admin-telegram-grid">
      <div className="admin-telegram-list">
        <label className="field"><span>{t.search}</span><input type="search" value={filter} onChange={event=>setFilter(event.target.value)}/></label>
        {inbox?.dialogs.length? <ul>{inbox.dialogs.map(dialog=>{
          const elapsed=dialog.pending_since===null?null:Math.max(0,now-dialog.pending_since);
          return <li key={dialog.subject}><button type="button" aria-pressed={dialog.subject===chosen} disabled={sending} onClick={()=>choose(dialog.subject)}>
            <b>{nameOf(dialog)}</b><small>{dialog.username?'@'+dialog.username:''}</small>
            {elapsed!==null&&<span className={elapsed>=responseTargetMs?'admin-telegram-late':'micro'}>{elapsed>=responseTargetMs?t.expired:t.waiting(Math.floor(elapsed/1000))}</span>}
          </button></li>;
        })}</ul> : inbox&&<p className="micro">{t.empty}</p>}
      </div>
      <div className="admin-telegram-thread">
        <h3 ref={heading} tabIndex={-1}>{active?nameOf(active.dialog):t.choose}</h3>
        {active&&<>
          <AdminTelegramContact subject={active.dialog.subject} username={active.dialog.username} locale={locale}/>
          {!active.accountId&&<p className="micro">{t.guest}</p>}
          {((canOpenCustomer&&active.accountId)||active.orders.length>0)&&<div className="admin-telegram-references">
            {canOpenCustomer&&active.accountId&&<Link href={operatorCustomerPath(active.accountId)}>{t.open}<ArrowUpRight size={14} aria-hidden="true"/></Link>}
            {active.orders.map(order=><Link key={order.order_id} href={'/operations#'+encodeURIComponent(order.order_id)} aria-label={t.orders+' '+order.order_id}>{order.order_id}</Link>)}
          </div>}
          {selected&&<div className="admin-telegram-references">
            <label className="field"><span>{labels.label}</span><select value={selected.id} disabled={sending} onChange={event=>choose(chosen,event.target.value)}>
              {active.tickets.map(ticket=><option key={ticket.id} value={ticket.id}>
                {labels.topics[ticket.topic]}{ticket.order_id?' · '+ticket.order_id:''} · {labels.status[ticket.status]}
              </option>)}
            </select></label>
            <button className="btn secondary" type="button" disabled={sending} onClick={()=>void save({
              subject:chosen,ticket:selected.id,action:selected.status==='closed'?'reopen':'close',
            })}>{selected.status==='closed'?labels.reopen:labels.close}</button>
          </div>}
          {active.messages.length?<ol className="admin-telegram-messages" aria-label={t.messages} ref={messages}>{active.messages.map(message=><li key={message.id} data-author={message.author}>
            <div><b>{t[message.author]}</b><time dateTime={new Date(message.at).toISOString()}>{timestamp(message.at)}</time></div>
            <p>{message.text}</p>{message.delivery&&<small>{t[message.delivery]}</small>}
          </li>)}</ol>:<p className="micro">{t.noMessages}</p>}
          {selected?.status==='closed'&&<p className="micro">{labels.closed}</p>}
          {selected&&selected.status!=='closed'&&<form onSubmit={event=>{event.preventDefault();void reply()}}>
            {/* The bot's template library (lib/market/telegram-templates.ts), filled and in the customer's language. */}
            <div className="admin-telegram-templates">
              {active.assist?.ai&&<button type="button" className="btn secondary" disabled={drafting||sending} onClick={()=>void aiDraft()}><Sparkles size={16} aria-hidden="true"/>{drafting?t.aiBusy:t.aiDraft}</button>}
              {active.assist?.templates.slice(0,4).map(item=><button key={item.id} type="button" className="btn secondary" onClick={()=>pick(item)}>{label(item.label)}</button>)}
              {!!active.assist?.templates.length&&<select aria-label={t.templates} value="" onChange={event=>{const item=active.assist?.templates.find(entry=>entry.id===event.target.value);if(item)pick(item)}}>
                <option value="">{t.templates}…</option>
                {templateCategories.map(category=>{const items=active.assist!.templates.filter(item=>item.category===category);return items.length?<optgroup key={category} label={label(categoryLabels[category])}>
                  {items.map(item=><option key={item.id} value={item.id}>{label(item.label)}</option>)}
                </optgroup>:null})}
              </select>}
              {active.orders.length>0&&<>
                <button type="button" className="btn secondary" onClick={()=>setText(t.cardText)}>{t.cards}</button>
                <button type="button" className="btn secondary" onClick={()=>setText(t.receiptText)}>{t.receipt}</button>
              </>}
            </div>
            {note&&<p className="micro">{note}</p>}
            <label className="field"><span>{t.reply}</span><textarea maxLength={3800} rows={3} value={text} onChange={event=>setText(event.target.value)} required/></label>
            <button type="submit" className="btn primary" disabled={!text.trim()||sending}>{sending?t.sending:t.send}<Send size={16} aria-hidden="true"/></button>
          </form>}
        </>}
      </div>
    </div>
  </section>;
}
