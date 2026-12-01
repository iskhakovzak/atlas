"use client";
// The admin shell: loads GET /api/operations, keeps the tab in ?tab=, and renders the tab components (app/admin-*.tsx).

import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {useSearchParams} from "next/navigation";
import {AccountingView} from "./accounting-view";
import {BarChart3,ClipboardList,Database,FileText,History,MessageSquare,Package,Percent,Settings2,ShieldCheck,Tag,TrendingUp,UsersRound,WalletCards} from "lucide-react";
import { toast } from "@/lib/market/toast";
import {useMarket} from "@/lib/market/store";
import {policySchema} from "@/lib/market/policy";
import {pricingSchema} from "@/lib/market/domain";
import {summarizeSavedQuotes} from "@/lib/market/admin-finance";
import {adminTabPermissions,hasPermission,hasStaffAccess,staffRoles,type Permission} from "@/lib/market/access";
import {adminTabIds,searchWithTab,tabFromSearch,type AdminTabId} from "@/lib/market/admin-dashboard";
import {Empty,PageHeading} from "./market-ui";
import {Modal} from "./modal";
import {CatalogAdmin} from "./catalog-admin";
import {SiteContentAdmin} from "./site-content-admin";
import {PricingManager} from "./order-workspace";
import {AdminOverview} from "./admin-overview";
import type {AttentionItem} from "@/lib/market/admin-dashboard";
import {AdminCustomers} from "./admin-customers";
import {AdminTelegram} from "./admin-telegram";
import {AdminTelegramSettings} from "./admin-telegram-settings";
import {AdminTeam} from "./admin-team";
import {AdminAudit} from "./admin-audit";
import {AdminPromo} from "./admin-promo";
import {AdminRules} from "./admin-rules";
import {AdminSystem} from "./admin-system";
import {AdminInvestor} from "./admin-investor";
import {PricingSummary} from "./admin-pricing-summary";
import {getOperations,money,postOperations,roleLabelsFor,type AdminData,type CustomerStatus} from "./admin-shared";
import {intlLocale,pickLocale} from '@/lib/market/uz-cyrl';
import {agoLocalized} from '@/lib/market/relative-time';
import {operatorCustomerPath} from '@/lib/market/operator-links';
import Link from '@/components/site-link';

const orderQueueLabel={ru:"Очередь заказов",uz:"Buyurtmalar navbati",en:"Order queue"};

const catalogLeaveCopy = {
 ru: 'В каталоге есть несохранённые изменения. Перейти в другой раздел и потерять их?',
 uz: 'Katalogda saqlanmagan o‘zgarishlar bor. Ularni yo‘qotib, boshqa bo‘limga o‘tilsinmi?',
 en: 'There are unsaved catalog changes. Leave this section and discard them?',
};

type Tab=AdminTabId;
const tabIcons:Record<Tab,typeof BarChart3>={overview:BarChart3,catalog:Package,content:FileText,customers:UsersRound,support:MessageSquare,finance:WalletCards,investor:TrendingUp,pricing:Percent,promo:Tag,staff:ShieldCheck,rules:Settings2,system:Database,audit:History};

export function AdminView(){
 const {user,state}=useMarket(),[data,setData]=useState<AdminData|null>(null),[tab,setTab]=useState<Tab>("overview"),[busy,setBusy]=useState(false),[loadError,setLoadError]=useState(""),[pricingDirty,setPricingDirty]=useState(false),[customerParam,setCustomerParam]=useState<string|undefined>(undefined);
 const [catalogDirty,setCatalogDirty]=useState(false);
 const [overviewBusy,setOverviewBusy]=useState(false),[overviewError,setOverviewError]=useState(false);
 const overviewRequest=useRef<AbortController|null>(null),overviewWrite=useRef(false);
 const [financePeriod,setFinancePeriod]=useState<'all'|'month'>('month');
 const searchParams=useSearchParams();
 const catalogItem=searchParams.get("catalogItem")??undefined;
 const c=pickLocale({ru:{tabs:['Обзор','Каталог','Контент сайта','Клиенты','Поддержка','Финансы','Для инвестора','Тарифы и услуги','Промокоды','Команда','Правила','Система','Журнал'],system:'Система и резервная копия',sync:'Синхронизировать всё',backup:'Скачать защищённый экспорт',errors:'Ошибки сервера',clear:'Ошибок не зарегистрировано',unsavedPricing:'Есть несохранённые изменения тарифов. Перейти в другой раздел и потерять их?',noAccessTitle:'Доступ только сотрудникам Atlas',noAccessText:'Управление открывается сотрудникам с активной ролью из справочника команды. Войдите по коду на email или через Google с рабочим адресом.',cabinet:'Личный кабинет',sectionsLabel:'Разделы админки',accessNotice:'Доступ к разделам задаёт роль сотрудника из вкладки «Команда». Вход для сотрудников — по коду на email или через Google с адресом из справочника; телефон и Telegram прав не дают.',yourRole:'Ваша роль',staffIntro:'Сотрудник получает доступ сразу после сохранения со статусом «Активен». Права задаёт роль; администратор видит всё.',rolesTitle:'Роль → что может',statusHint:'«Активен» — доступ включён. «Приглашён» и «Отключён» — входа в управление нет; карточка хранится для истории.',signInWarning:'Сотрудник входит только по коду на email или через Google с этим адресом. Вход по телефону или Telegram прав не даёт, даже если это тот же человек.',primaryNote:'Основной администратор из настроек хостинга всегда остаётся активным администратором — изменить его роль или статус здесь нельзя.'},uz:{tabs:['Umumiy','Katalog','Sayt kontenti','Mijozlar','Yordam','Moliya','Investor uchun','Tariflar va xizmatlar','Promokodlar','Jamoa','Qoidalar','Tizim','Jurnal'],system:'Tizim va zaxira nusxasi',sync:'Barchasini sinxronlash',backup:'Himoyalangan eksportni yuklash',errors:'Server xatolari',clear:'Xatolar qayd etilmagan',unsavedPricing:'Saqlanmagan tarif o‘zgarishlari bor. Boshqa bo‘limga o‘tsangiz, ular yo‘qoladi. Davom etilsinmi?',noAccessTitle:'Faqat Atlas xodimlari uchun',noAccessText:'Boshqaruv jamoa ro‘yxatidagi faol rolga ega xodimlarga ochiladi. Ish manzilingiz bilan email kodi yoki Google orqali kiring.',cabinet:'Shaxsiy kabinet',sectionsLabel:'Admin bo‘limlari',accessNotice:'Bo‘limlarga ruxsatni «Jamoa» bo‘limidagi xodim roli belgilaydi. Xodimlar email kodi yoki Google orqali ro‘yxatdagi manzil bilan kiradi; telefon va Telegram huquq bermaydi.',yourRole:'Sizning rolingiz',staffIntro:'Xodim «Faol» holatida saqlangandan so‘ng darhol ruxsat oladi. Huquqlarni rol belgilaydi; administrator hammasini ko‘radi.',rolesTitle:'Rol → nima qila oladi',statusHint:'«Faol» — ruxsat yoqilgan. «Taklif qilingan» va «O‘chirilgan» — boshqaruvga kirish yo‘q; karta tarix uchun saqlanadi.',signInWarning:'Xodim faqat shu manzil bilan email kodi yoki Google orqali kiradi. Telefon yoki Telegram orqali kirish huquq bermaydi, hatto bu o‘sha odam bo‘lsa ham.',primaryNote:'Hosting sozlamalaridagi asosiy administrator doim faol administrator bo‘lib qoladi — uning roli yoki holatini bu yerda o‘zgartirib bo‘lmaydi.'},en:{tabs:['Overview','Catalog','Site content','Customers','Support','Finance','For investors','Tariffs and services','Promo codes','Team','Rules','System','Audit'],system:'System and backup',sync:'Synchronize all',backup:'Download protected export',errors:'Server errors',clear:'No errors recorded',unsavedPricing:'There are unsaved tariff changes. Leave this section and discard them?',noAccessTitle:'Atlas staff only',noAccessText:'Management opens for staff with an active role in the team directory. Sign in with an email code or Google using your work address.',cabinet:'Account',sectionsLabel:'Admin sections',accessNotice:'A staff member’s role from the Team tab decides which sections open. Staff sign in with an email code or Google using the listed address; phone and Telegram grant nothing.',yourRole:'Your role',staffIntro:'A staff member gets access as soon as the card is saved with status “Active”. The role sets the rights; the administrator sees everything.',rolesTitle:'Role → what it can do',statusHint:'“Active” — access on. “Invited” and “Disabled” — no access to management; the card stays for history.',signInWarning:'A staff member signs in only with an email code or Google using this address. Phone or Telegram sign-in grants nothing, even for the same person.',primaryNote:'The primary administrator from the hosting settings always stays an active administrator — their role or status cannot be changed here.'}}, state.communication.language);
 const replyCopy=pickLocale({ru:{title:'Ответ клиенту',label:'Сообщение',saving:'Сохраняем…',send:'Отправить ответ'},uz:{title:'Mijozga javob',label:'Xabar',saving:'Saqlanmoqda…',send:'Javob yuborish'},en:{title:'Reply to customer',label:'Message',saving:'Saving…',send:'Send reply'}}, state.communication.language);
 const lang=state.communication.language;
 // The shell around the tabs (heading, loading, retry, toasts) and the support queue, in the screen language.
 const shell=pickLocale({ru:{over:'ОПЕРАЦИОННЫЙ ЦЕНТР',title:'Управление Atlas.',intro:'Заказы, команда, тарифы, ограничения и контроль действий в одном защищённом разделе.',loading:'Загружаем операционный центр…',retry:'Повторить',loadFailed:'Не удалось загрузить админку.',statusFailed:'Не удалось изменить статус.',statusSaved:'Доступ клиента обновлён и записан в журнал.',replyFailed:'Не удалось отправить ответ.',replySaved:'Ответ добавлен в историю обращения.'},uz:{over:'OPERATSION MARKAZ',title:'Atlasni boshqarish.',intro:'Buyurtmalar, jamoa, tariflar, cheklovlar va amallar nazorati — bitta himoyalangan bo‘limda.',loading:'Operatsion markaz yuklanmoqda…',retry:'Qayta urinish',loadFailed:'Boshqaruv panelini yuklab bo‘lmadi.',statusFailed:'Holatni o‘zgartirib bo‘lmadi.',statusSaved:'Mijozning kirish huquqi yangilandi va jurnalga yozildi.',replyFailed:'Javobni yuborib bo‘lmadi.',replySaved:'Javob murojaat tarixiga qo‘shildi.'},en:{over:'OPERATIONS CENTER',title:'Run Atlas.',intro:'Orders, team, tariffs, limits and action control in one protected section.',loading:'Loading the operations center…',retry:'Try again',loadFailed:'Could not load the admin.',statusFailed:'Could not change the status.',statusSaved:'Customer access updated and logged.',replyFailed:'Could not send the reply.',replySaved:'Reply added to the request history.'}},lang);
 const sp=pickLocale({ru:{title:'Очередь поддержки',intro:'Все обращения и сообщения привязаны к профилю клиента.',open:(n:number)=>`${n} открыто`,messages:(n:number)=>`${n} ${n%10===1&&n%100!==11?'сообщение':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'сообщения':'сообщений'}`,status:{open:'Ждёт ответа',answered:'Отвечено',closed:'Закрыто'},reply:'Ответить',empty:'Обращений пока нет.',thread:'Переписка',customer:'Клиент',support:'Поддержка Atlas'},uz:{title:'Yordam navbati',intro:'Barcha murojaat va xabarlar mijoz profiliga bog‘langan.',open:(n:number)=>`${n} ta ochiq`,messages:(n:number)=>`${n} ta xabar`,status:{open:'Javob kutmoqda',answered:'Javob berilgan',closed:'Yopilgan'},reply:'Javob berish',empty:'Hozircha murojaatlar yo‘q.',thread:'Yozishma',customer:'Mijoz',support:'Atlas yordam xizmati'},en:{title:'Support queue',intro:'Every request and message is linked to the customer profile.',open:(n:number)=>`${n} open`,messages:(n:number)=>`${n} ${n===1?'message':'messages'}`,status:{open:'Awaiting reply',answered:'Answered',closed:'Closed'},reply:'Reply',empty:'No requests yet.',thread:'Conversation',customer:'Customer',support:'Atlas support'}},lang);
 const [replyTarget,setReplyTarget]=useState<{account:{id:string;revision:number};ticketId:string;subject:string}|null>(null),[replyText,setReplyText]=useState("");
 // A stable ref: the thread jumps to the latest message when the dialog opens, not on every keystroke in the reply.
 const scrollThreadEnd=useCallback((element:HTMLOListElement|null)=>{if(element)element.scrollTop=element.scrollHeight},[]);
 const access={operator:!!user?.operator,permissions:user?.permissions??[]},can=(permission:Permission)=>hasPermission(access,permission),staffAccess=hasStaffAccess(access);
 // A stable key for effects: the permissions array is a fresh object on every account read.
 const accessKey=[user?.email??'',access.operator?'admin':'',...access.permissions].join('|');
 const tabs=adminTabIds.map((id,index)=>({id,label:c.tabs[index]})).filter(item=>{const required=adminTabPermissions[item.id];return !required||can(required)});
 const activeTab:Tab=tabs.some(item=>item.id===tab)?tab:'overview';
 const needsOperations=activeTab!=='catalog';
 const canOpenCustomers=can('customers.manage'),hasData=data!==null;
 const customerCardLabel=pickLocale({ru:'Карточка клиента',uz:'Mijoz kartasi',en:'Customer card'},lang);
 const roleLabels=roleLabelsFor(lang),roleBadge=user?.operator?roleLabels.admin:user?.role&&(staffRoles as readonly string[]).includes(user.role)?roleLabels[user.role as keyof typeof roleLabels]:c.yourRole;
 const operationsLoadError=shell.loadFailed;
 const load=useCallback(async(signal?:AbortSignal)=>{
  if(signal?.aborted)return;
  setLoadError("");
  try{
   const response=await fetch('/api/operations',{cache:'no-store',signal});
   const next=await response.json() as AdminData&{error?:string};
   const parsedPricing=pricingSchema.safeParse(next.pricing),parsedPolicy=policySchema.safeParse(next.policy);
   if(!response.ok||!next.accounts||!next.staff||!next.audit||!next.health||!next.customerStatuses||!next.errors||!parsedPricing.success||!parsedPolicy.success)throw Error(next.error??operationsLoadError);
   if(!signal?.aborted)setData({...next,pricing:parsedPricing.data,policy:parsedPolicy.data});
  }catch(error){
   if(signal?.aborted)return;
   setData(null);
   setLoadError((error as Error).message);
  }
 },[operationsLoadError]);
 // The tab lives in ?tab= (and ?customer= opens a card): links from the overview and reloads land on the right section.
 const search=searchParams.toString(),[seenSearch,setSeenSearch]=useState<string|null>(null);
 if(search!==seenSearch){setSeenSearch(search);setTab(tabFromSearch(search?`?${search}`:''));setCustomerParam(searchParams.get('customer')??undefined)}
 const selectTab=(next:Tab)=>{
  if(next===tab)return;
  if(tab==='pricing'&&pricingDirty&&!window.confirm(c.unsavedPricing))return;
  if(tab==='catalog'&&catalogDirty&&!window.confirm(pickLocale(catalogLeaveCopy,lang)))return;
  setPricingDirty(false);
  setCatalogDirty(false);
  setTab(next);
  setCustomerParam(undefined);
  window.history.replaceState(window.history.state,'',window.location.pathname+searchWithTab(window.location.search,next));
 };
 useEffect(()=>{
  if(!needsOperations||!staffAccess)return;
  const controller=new AbortController();
  queueMicrotask(()=>void load(controller.signal));
  return ()=>controller.abort();
 },[load,needsOperations,staffAccess,accessKey]);
 useEffect(()=>{
  if(activeTab!=='catalog'||!catalogDirty)return;
  const warn=(event:BeforeUnloadEvent)=>event.preventDefault();
  window.addEventListener('beforeunload',warn);
  return ()=>window.removeEventListener('beforeunload',warn);
 },[activeTab,catalogDirty]);
 const refreshOverview=useCallback(async()=>{
  if(overviewRequest.current||overviewWrite.current||document.visibilityState!=='visible')return;
  const controller=new AbortController();
  overviewRequest.current=controller;
  setOverviewBusy(true);
  try{
   const {dashboard}=await getOperations<{dashboard:NonNullable<AdminData['dashboard']>}>('overview=1',controller.signal);
   if(!controller.signal.aborted){
    setData(current=>current?{...current,dashboard}:current);
    setOverviewError(false);
   }
  }catch{
   if(!controller.signal.aborted)setOverviewError(true);
  }finally{
   if(overviewRequest.current===controller){
    overviewRequest.current=null;
    setOverviewBusy(false);
   }
  }
 },[]);
 useEffect(()=>{
  if(!staffAccess||activeTab!=='overview'||!hasData)return;
  const refresh=()=>void refreshOverview();
  const timer=window.setInterval(refresh,20_000);
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('focus',refresh);
  refresh();
  return ()=>{
   overviewRequest.current?.abort();
   overviewRequest.current=null;
   window.clearInterval(timer);
   document.removeEventListener('visibilitychange',refresh);
   window.removeEventListener('focus',refresh);
  };
 },[activeTab,staffAccess,hasData,refreshOverview]);
 async function changeAttention(item:AttentionItem,dismissed:boolean){
  overviewWrite.current=true;
  overviewRequest.current?.abort();
  overviewRequest.current=null;
  setOverviewBusy(false);
  try{
   const {changed}=await postOperations<{changed:boolean}>({kind:'attention-dismissal',id:item.id,dismissed});
   if(changed)setData(current=>{
    if(!current?.dashboard)return current;
    const attention=current.dashboard.attention.filter(entry=>entry.id!==item.id);
    const hidden=current.dashboard.dismissed.filter(entry=>entry.id!==item.id);
    (dismissed?hidden:attention).push(item);
    attention.sort((a,b)=>a.at-b.at);
    return {...current,dashboard:{...current.dashboard,attention,dismissed:hidden,attentionTotal:attention.length}};
   });
  }finally{
   overviewWrite.current=false;
   void refreshOverview();
  }
 }
 useEffect(()=>{
  if(!hasData||!canOpenCustomers||busy||(activeTab!=='customers'&&activeTab!=='support'))return;
  const controller=new AbortController();
  let loading=false;
  async function refreshCustomers(){
   if(loading||document.visibilityState!=='visible')return;
   loading=true;
   try{
    const next=await getOperations<Pick<AdminData,'accounts'|'customerStatuses'>>('customers=list',controller.signal);
    if(!controller.signal.aborted&&Array.isArray(next.accounts)&&next.customerStatuses){
     setData(current=>current?{...current,accounts:next.accounts,customerStatuses:next.customerStatuses}:current);
    }
   }catch{/* Keep the current list until the next refresh. */}
   finally{loading=false}
  }
  void refreshCustomers();
  const timer=window.setInterval(refreshCustomers,15_000);
  document.addEventListener('visibilitychange',refreshCustomers);
  window.addEventListener('focus',refreshCustomers);
  return ()=>{
   controller.abort();
   window.clearInterval(timer);
   document.removeEventListener('visibilitychange',refreshCustomers);
   window.removeEventListener('focus',refreshCustomers);
  };
 },[activeTab,busy,canOpenCustomers,hasData]);
 const openTickets=useMemo(()=>(data?.accounts??[]).reduce((sum,account)=>sum+account.state.supportTickets.filter(ticket=>ticket.status==='open').length,0),[data]);
 const counters:Partial<Record<Tab,number>>={overview:data?.dashboard?.attentionTotal??0,support:activeTab==='overview'?(data?.dashboard?.openTickets??openTickets):openTickets,staff:data?.staff.filter(member=>member.status==='invited').length??0};
 const finance=useMemo(()=>{const orders=(data?.accounts??[]).flatMap(account=>account.state.orders),now=new Date(),monthStart=new Date(now.getFullYear(),now.getMonth(),1).getTime(),filtered=financePeriod==='month'?orders.filter(order=>order.quote.createdAt>=monthStart):orders;return summarizeSavedQuotes(filtered)},[data,financePeriod]);
 const customerStatus=useCallback(async(accountId:string,status:CustomerStatus)=>{setBusy(true);try{const response=await fetch('/api/operations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'customer-status',accountId,status})});const next=await response.json() as {audit?:AdminData['audit'];error?:string};if(!response.ok)throw Error(next.error??shell.statusFailed);setData(current=>current?{...current,customerStatuses:{...current.customerStatuses,[accountId]:status},audit:next.audit??current.audit}:current);toast.success(shell.statusSaved)}catch(error){toast.error((error as Error).message)}finally{setBusy(false)}},[shell.statusFailed,shell.statusSaved]);
 async function reply(account:{id:string;revision:number},ticketId:string,text:string){if(!text.trim())return;setBusy(true);try{const response=await fetch('/api/operations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'action',accountId:account.id,revision:data?.accounts.find(item=>item.id===account.id)?.revision??account.revision,action:{type:'support-reply',id:ticketId,text:text.trim()}})});const next=await response.json() as {error?:string};if(!response.ok)throw Error(next.error??shell.replyFailed);await load();setReplyTarget(null);setReplyText("");toast.success(shell.replySaved)}catch(error){toast.error((error as Error).message)}finally{setBusy(false)}}
 if(!staffAccess)return <Empty title={c.noAccessTitle} description={c.noAccessText} href="/account" label={c.cabinet}/>;
 // The ticket is read from the loaded data, so the thread shows the new reply after it is sent and the queue reloads.
 const replyThread=replyTarget?data?.accounts.find(account=>account.id===replyTarget.account.id)?.state.supportTickets.find(ticket=>ticket.id===replyTarget.ticketId)?.replies??[]:[];
 const threadNow=new Date().getTime();
 return <div className="operator-admin">
  <PageHeading overline={shell.over} title={shell.title} description={shell.intro}><span className="status-badge">{roleBadge}</span></PageHeading>
  <nav className="admin-tabs admin-tabs-icons" aria-label={c.sectionsLabel}>
   {can("operations.read")&&<Link className="btn primary admin-queue-link" href="/operations"><ClipboardList size={16} aria-hidden="true"/>{pickLocale(orderQueueLabel,lang)}</Link>}
   {tabs.map(item=>{const Icon=tabIcons[item.id],count=counters[item.id];return <button type="button" key={item.id} className={activeTab===item.id?'active':''} aria-current={activeTab===item.id?'page':undefined} onClick={()=>selectTab(item.id)}><Icon size={16} aria-hidden="true"/><span>{item.label}</span>{count?<b className="admin-tab-count" aria-label={`${count}`}>{count}</b>:null}</button>})}</nav>
  {activeTab==='catalog'
   ? <CatalogAdmin initialEntryId={catalogItem} onDirtyChange={setCatalogDirty}/>
   : !data
    ? <section className="surface admin-loading" role="status"><p>{loadError||shell.loading}</p>{loadError&&<button type="button" className="btn secondary" onClick={()=>void load()}>{shell.retry}</button>}</section>
    : <>
  {activeTab==='overview'&&<AdminOverview data={data} can={can} selectTab={selectTab} accessNotice={c.accessNotice} refreshing={overviewBusy} refreshError={overviewError}
    onRefresh={refreshOverview} onChangeAttention={data.access?.primaryOperator?changeAttention:undefined}/>}
  {activeTab==='content'&&<SiteContentAdmin/>}
  {activeTab==='pricing'&&<><PricingSummary pricing={data.pricing}/><PricingManager key={data.pricing.version} value={data.pricing} locale={state.communication.language} onSaved={pricing=>setData(current=>current?{...current,pricing}:current)} onDirtyChange={setPricingDirty}/></>}
  {activeTab==='staff'&&<AdminTeam data={data} userEmail={user?.email??''} copy={c} onChanged={next=>setData(current=>current?{...current,...(next.staff?{staff:next.staff}:{}),...(next.audit?{audit:next.audit}:{})}:current)}/>}
  {activeTab==='rules'&&<AdminRules policy={data.policy} audit={data.audit} onSaved={async next=>{setData(current=>current?{...current,policy:next.policy}:current);await load()}}/>}
  {activeTab==='promo'&&<AdminPromo/>}
  {activeTab==='audit'&&<AdminAudit/>}
  {activeTab==='customers'&&<AdminCustomers data={data} busy={busy} canBlock={access.operator} onStatus={customerStatus} initialCustomer={customerParam} onDeleted={load}/>}
  {activeTab==='support'&&<><AdminTelegramSettings/><AdminTelegram locale={lang} initialDialog={searchParams.get('dialog')??undefined} initialTicket={searchParams.get('ticket')??undefined} canSetup={access.operator} canOpenCustomer={canOpenCustomers}/><section className="surface admin-section"><div className="admin-section-head"><div><h2>{sp.title}</h2><p>{sp.intro}</p></div><span className="admin-count">{sp.open(openTickets)}</span></div><div className="audit-list support-list">{data.accounts.flatMap(account=>account.state.supportTickets.map(ticket=>({account,ticket}))).sort((a,b)=>Number(b.ticket.status==='open')-Number(a.ticket.status==='open')||b.ticket.updatedAt-a.ticket.updatedAt).map(({account,ticket})=>{const asked=ticket.replies.filter(item=>item.author==='customer').at(-1)?.text;return <article key={ticket.id} className={'is-'+ticket.status}><div><b>{ticket.subject}</b><span><span className="support-status">{sp.status[ticket.status]}</span> · {account.name} · {sp.messages(ticket.replies.length)} · {new Date(ticket.updatedAt).toLocaleDateString(intlLocale(lang))}</span>{asked&&<span className="support-preview" title={asked}>{asked}</span>}{canOpenCustomers&&<Link className="admin-support-customer" href={operatorCustomerPath(account.id)}>{customerCardLabel}</Link>}</div><button type="button" className="btn secondary" disabled={busy} onClick={()=>{setReplyTarget({account,ticketId:ticket.id,subject:ticket.subject});setReplyText("")}}>{sp.reply}</button></article>})}{!data.accounts.some(account=>account.state.supportTickets.length)&&<p className="micro">{sp.empty}</p>}</div></section></>}
  {activeTab==='finance'&&<><AccountingView/><details className="surface admin-section admin-legacy"><summary><span>Старая сводка расчётов</span><small>по сохранённым котировкам, до бухгалтерии</small></summary><div className="admin-legacy-body"><div className="admin-section-head"><div><h2>Финансовый контроль</h2><p>Это сохранённые предварительные расчёты, а не реальные поступления. Все платёжные статусы на сайте пока симулируются.</p></div><label className="field admin-period-filter"><span>Период</span><select value={financePeriod} onChange={event=>setFinancePeriod(event.target.value as 'all'|'month')}><option value="month">Текущий месяц</option><option value="all">Всё время</option></select></label></div><section className="admin-metrics admin-finance-metrics"><article><WalletCards/><span>Сумма расчётов</span><strong>{money(finance.quoteTotal)}</strong><small>{finance.includedCount} активных заказов · отменено: {finance.cancelledCount}</small></article><article><BarChart3/><span>Сборы Atlas по смете</span><strong>{money(finance.atlasFees)}</strong><small>сервис, выкуп, конвертация, маржа и услуги</small></article><article><ClipboardList/><span>Отмечено «оплачено»</span><strong>{money(finance.paymentStates.paid.amount)}</strong><small>{finance.paymentStates.paid.count} отметок в Atlas</small></article><article><History/><span>Ожидает отметки оплаты</span><strong>{money(finance.paymentStates.pending.amount)}</strong><small>{finance.paymentStates.pending.count} симулируемых статусов</small></article></section><div className="finance-breakdown"><h3>Подробный состав расчётов</h3><div className="finance-lines">{finance.lines.map(line=><div key={line.key}><span>{line.label}</span><strong>{money(line.amount)}</strong></div>)}<div className="finance-line-total"><span>Сумма сохранённых расчётов</span><strong>{money(finance.quoteTotal)}</strong></div></div></div><div className="finance-breakdown"><h3>Состояние оплат в системе</h3><div className="finance-payment-states"><div><span>Ожидается</span><b>{finance.paymentStates.pending.count}</b><small>{money(finance.paymentStates.pending.amount)}</small></div><div><span>Отмечено оплачено</span><b>{finance.paymentStates.paid.count}</b><small>{money(finance.paymentStates.paid.amount)}</small></div><div><span>Возврат</span><b>{finance.paymentStates.refunded.count}</b><small>{money(finance.paymentStates.refunded.amount)}</small></div><div><span>Без записи</span><b>{finance.paymentStates.unrecorded.count}</b><small>нет платёжного статуса</small></div></div></div><p className="micro">Итоги исключают отменённые заказы. Статус «оплачено» здесь — отметка в Atlas и не подтверждает движение денег; для сверки реальных поступлений нужен подключённый провайдер и его отчёты.</p></div></details></>}
  {activeTab==='investor'&&<AdminInvestor/>}
  {activeTab==='system'&&<AdminSystem data={data} copy={c} locale={lang} onChanged={next=>setData(current=>current?{...current,...(next.health?{health:next.health}:{}),...(next.audit?{audit:next.audit}:{}),...(next.pricing?{pricing:next.pricing}:{}),...(next.adminSettings?{adminSettings:next.adminSettings}:{})}:current)}/>}
  <Modal open={!!replyTarget} onClose={()=>setReplyTarget(null)} title={replyCopy.title} description={replyTarget?.subject??''} locale={state.communication.language}>
    {/* The conversation so far, oldest first and scrolled to the latest message: the operator answers what was asked. */}
    {replyThread.length>0&&<ol className="support-thread" aria-label={sp.thread} ref={scrollThreadEnd}>{replyThread.map(item=><li key={item.id} className={'is-'+item.author}><div><b>{item.author==='customer'?sp.customer:sp.support}</b><time dateTime={new Date(item.at).toISOString()} title={new Date(item.at).toLocaleString(intlLocale(lang))}>{agoLocalized(item.at,lang,threadNow)}</time></div><p>{item.text}</p></li>)}</ol>}
    <form className="support-reply-form" onSubmit={event=>{event.preventDefault();if(replyTarget)void reply(replyTarget.account,replyTarget.ticketId,replyText)}}>
      {/* The server keeps a reply up to 1000 characters (support-reply in lib/market/actions.ts). */}
      <label className="field" htmlFor="operator-reply"><span>{replyCopy.label}</span><textarea id="operator-reply" autoFocus rows={5} maxLength={1000} required value={replyText} onChange={event=>setReplyText(event.target.value)} aria-describedby="operator-reply-count"/><small className="micro support-reply-count" id="operator-reply-count">{replyText.length}/1000</small></label>
      <button className="btn primary" type="submit" disabled={busy||!replyText.trim()}>{busy?replyCopy.saving:replyCopy.send}</button>
    </form>
  </Modal>
    </>}
 </div>;
}
