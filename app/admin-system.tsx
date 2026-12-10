"use client";
// Admin → Система: the status board (D1, the CBU rate, the projection, the tariff version, the last backup), the action
// buttons (refresh the rate, sync the projection, download the backup), the attention thresholds, warnings and errors.
import {useEffect,useState} from "react";
import {Database,History,Package,RefreshCw,ShieldCheck,ShoppingBag,TriangleAlert,WalletCards} from "lucide-react";
import { toast } from "@/lib/market/toast";
import type {Pricing} from "@/lib/market/domain";
import {defaultAdminSettings,type AdminSettings} from "@/lib/market/admin-dashboard";
import type {Locale} from "@/lib/market/i18n";
import type {OrderIntake} from "@/lib/market/order-intake";
import {pickLocale} from "@/lib/market/uz-cyrl";
import {PerformanceSummary} from "./performance-summary";
import {AiUsageCard} from "./admin-telegram-settings";
import {ago,dateTime,getOperations,postOperations,type AdminData,type AuditEvent,type SystemStatus} from "./admin-shared";

type Thresholds=AdminSettings['attention'];
const megabytes=(bytes:number)=>`${new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0}).format(bytes/1_048_576)} МБ`;
const thresholdFields:Array<{key:keyof Thresholds;label:string;unit:string;max:number}>=[
 {key:'pendingPaymentDays',label:'Ожидают оплаты дольше',unit:'дн.',max:365},{key:'paidNotBoughtDays',label:'Оплачены, но не выкуплены дольше',unit:'дн.',max:365},{key:'warehouseDays',label:'На складе дольше',unit:'дн.',max:365},
 {key:'topupDays',label:'Доплата без ответа дольше',unit:'дн.',max:365},{key:'ticketDays',label:'Обращение открыто дольше',unit:'дн.',max:365},{key:'fxStaleHours',label:'Курс старше',unit:'ч',max:720},
];

const intakeCopy={
 ru:{title:'Приём новых заказов',accepting:'Новые заказы принимаются',paused:'Приём новых заказов приостановлен',scope:'Пауза применяется к оформлению новых заказов.',pause:'Приостановить приём',resume:'Возобновить приём',confirmPause:'Приостановить приём новых заказов? Покупатели увидят сообщение о паузе на странице оформления.',confirmResume:'Возобновить приём новых заказов?',saving:'Сохраняем…',loading:'Проверяем приём заказов…',unavailable:'Не удалось проверить приём заказов.',retry:'Повторить',changed:'Изменено'},
 uz:{title:'Yangi buyurtmalar qabuli',accepting:'Yangi buyurtmalar qabul qilinyapti',paused:'Yangi buyurtmalar qabuli to‘xtatilgan',scope:'Pauza yangi buyurtmalarni rasmiylashtirishga taalluqli.',pause:'Qabulni to‘xtatish',resume:'Qabulni davom ettirish',confirmPause:'Yangi buyurtmalar qabulini to‘xtatasizmi? Xaridorlar rasmiylashtirish sahifasida bu haqda xabar ko‘rishadi.',confirmResume:'Yangi buyurtmalar qabulini davom ettirasizmi?',saving:'Saqlayapmiz…',loading:'Buyurtmalar qabulini tekshiryapmiz…',unavailable:'Buyurtmalar qabulini tekshirib bo‘lmadi.',retry:'Qayta urinish',changed:'O‘zgartirilgan'},
 en:{title:'Accepting new orders',accepting:'New orders are open',paused:'New orders are paused',scope:'The pause applies when customers place new orders.',pause:'Pause new orders',resume:'Resume new orders',confirmPause:'Pause new orders? Customers will see a notice at checkout.',confirmResume:'Resume accepting new orders?',saving:'Saving…',loading:'Checking order status…',unavailable:'Could not check whether orders are open.',retry:'Try again',changed:'Changed'},
};

export function AdminSystem({data,copy,locale,onChanged}:{data:AdminData;copy:{system:string;sync:string;backup:string;errors:string;clear:string};locale:Locale;onChanged:(next:{health?:AdminData['health'];audit?:AuditEvent[];pricing?:Pricing;adminSettings?:AdminSettings})=>void}){
 const [status,setStatus]=useState<SystemStatus|null>(null),[statusError,setStatusError]=useState(''),[busy,setBusy]=useState(''),[thresholds,setThresholds]=useState<Thresholds>(data.adminSettings?.attention??defaultAdminSettings.attention);
 const loadStatus=()=>getOperations<{system:SystemStatus}>('system=1').then(next=>{setStatus(next.system);setStatusError('')}).catch(error=>setStatusError((error as Error).message));
 useEffect(()=>{void loadStatus()},[]);
 // Saved thresholds arriving from the server replace the draft; tracked during render, not in an effect.
 const [seenSettings,setSeenSettings]=useState(data.adminSettings);
 if(data.adminSettings!==seenSettings){setSeenSettings(data.adminSettings);setThresholds(data.adminSettings?.attention??defaultAdminSettings.attention)}
 async function run(kind:'projection-rebuild'|'fx-refresh',success:string){setBusy(kind);try{const next=await postOperations<{health?:AdminData['health'];audit?:AuditEvent[];pricing?:Pricing}>({kind});onChanged(next);toast.success(success);await loadStatus()}catch(error){toast.error((error as Error).message)}finally{setBusy('')}}
 // Old passport scans (before 13.10.2026) are removed from storage in batches; confirmed typed details stay.
 async function purgeScans(){if(!window.confirm('Удалить все старые сканы и фото паспортов из хранилища? Подтверждённые данные паспорта (текстом) останутся. Отменить нельзя.'))return;setBusy('scans');try{let total=0;for(let round=0;round<20;round++){const next=await postOperations<{health?:AdminData['health'];audit?:AuditEvent[];scans:{removed:number;remaining:number}}>({kind:'passport-scans-purge'});onChanged(next);total+=next.scans.removed;if(!next.scans.remaining||!next.scans.removed)break}toast.success(total?`Удалено сканов паспортов: ${total}.`:'Старых сканов паспортов нет.')}catch(error){toast.error((error as Error).message)}finally{setBusy('')}}
 async function saveThresholds(){setBusy('settings');try{const next=await postOperations<{adminSettings:AdminSettings;audit:AuditEvent[]}>({kind:'admin-settings',value:{attention:thresholds}});onChanged(next);toast.success('Пороги сохранены. Список «Требуют внимания» пересчитается при следующей загрузке.')}catch(error){toast.error((error as Error).message)}finally{setBusy('')}}
 const intake=status?.orderIntake,t=pickLocale(intakeCopy,locale);
 async function changeIntake(current:OrderIntake){
  const paused=!current.paused;
  if(!window.confirm(paused?t.confirmPause:t.confirmResume))return;
  setBusy('checkout-intake');
  try{
   const next=await postOperations<{orderIntake:OrderIntake;audit:AuditEvent[]}>({kind:'checkout-intake',paused,expectedUpdatedAt:current.updatedAt});
   setStatus(previous=>previous?{...previous,orderIntake:next.orderIntake}:previous);
   onChanged(next);
   toast.success(next.orderIntake.paused?t.paused:t.accepting);
  }catch(error){toast.error((error as Error).message);await loadStatus()}
  finally{setBusy('')}
 }
 async function retryStatus(){setBusy('intake-status');try{await loadStatus()}finally{setBusy('')}}
 const dirty=JSON.stringify(thresholds)!==JSON.stringify(data.adminSettings?.attention??defaultAdminSettings.attention);
 return <>
  <section className="surface admin-section admin-system">
   <div className="admin-section-head"><div><h2>{copy.system}</h2><p>Заказы хранятся документом аккаунта и одновременно раскладываются по операционным таблицам.</p></div>
    <div className="admin-system-actions"><button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void run('fx-refresh','Курс обновлён и записан в журнал.')}><RefreshCw size={16}/>{busy==='fx-refresh'?'Запрашиваем курс…':'Обновить курс сейчас'}</button><button type="button" className="btn primary" disabled={!!busy} onClick={()=>void run('projection-rebuild','Операционная база синхронизирована.')}>{busy==='projection-rebuild'?'…':copy.sync}</button><a className="btn secondary" href="/api/backup?scope=orders" download>{pickLocale({ru:"Заказы в CSV",uz:"Buyurtmalar CSV faylida",en:"Orders CSV"},locale)}</a><a className="btn secondary" href="/api/backup">{copy.backup}</a><button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void purgeScans()}>{busy==='scans'?'Удаляем сканы…':'Удалить старые сканы паспортов'}</button></div></div>
   {statusError&&<p className="notice error" role="alert">{statusError}</p>}
   <section aria-labelledby="admin-intake-heading">
    <h3 className="admin-subhead" id="admin-intake-heading">{t.title}</h3>
    <p className={intake?.paused?'notice warning':'notice'} role="status"><ShoppingBag size={18} aria-hidden="true"/><strong>{intake?intake.paused?t.paused:t.accepting:status||statusError?t.unavailable:t.loading}</strong></p>
    <p className="micro">{t.scope}</p>
    <div className="admin-system-actions">
     {intake?(data.access?.primaryOperator&&<button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void changeIntake(intake)}>{busy==='checkout-intake'?t.saving:intake.paused?t.resume:t.pause}</button>):status||statusError?<button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void retryStatus()}>{t.retry}</button>:null}
     {!!intake?.updatedAt&&<span className="micro">{t.changed} <time dateTime={new Date(intake.updatedAt).toISOString()}>{dateTime(intake.updatedAt,locale)}</time></span>}
    </div>
   </section>
   <section className="admin-metrics admin-status-grid">
    <article className={status&&!status.db.ok?'bad':''}><Database/><span>База D1</span><strong>{status?status.db.ok?'в порядке':'нет ответа':'…'}</strong><small>{status?`ответ ${status.db.latencyMs} мс · проверено ${ago(status.checkedAt)}`:'проверяем'}</small></article>
    <article><WalletCards/><span>Курс USD</span><strong>{status?`${new Intl.NumberFormat('ru-RU').format(Math.round(status.fx.rate))} сум`:'…'}</strong><small>{status?status.fx.source==='cbu'?`Банк${status.fx.cbuDate?` на ${status.fx.cbuDate}`:''}${status.fx.updatedAt?` · обновлён ${ago(status.fx.updatedAt)}`:' · ещё не читался'}`:'установлен вручную':''}</small></article>
    <article><RefreshCw/><span>Синхронизация</span><strong>{status?.projection.lastSyncAt?ago(status.projection.lastSyncAt):'—'}</strong><small>{status?`${status.projection.customers} клиентов · ${status.projection.orders} заказов в проекции`:''}</small></article>
    <article><Package/><span>Версия тарифа</span><strong>{status?.pricing.revision??'—'}</strong><small>{status?`${status.pricing.version} · ${dateTime(status.pricing.updatedAt)}`:''}</small></article>
    {/* The nightly VPS archive and the PC's copy (10.12.2026); a manual export from this page is the third, optional kind. */}
    <article className={status&&(!status.backup.server||status.checkedAt-status.backup.server.at>30*3_600_000)?'bad':''}><History/><span>Резервная копия</span><strong>{status?.backup.server?ago(status.backup.server.at):status?'нет данных':'…'}</strong><small>{status?[status.backup.server?`ночная копия сервера · ${megabytes(status.backup.server.bytes)}`:'ночная копия сервера ещё не отметилась',status.backup.offsite?`копия на ПК ${ago(status.backup.offsite.at)}`:'копии на ПК ещё нет',status.backup.lastAt?`выгрузка отсюда ${ago(status.backup.lastAt)}`:''].filter(Boolean).join(' · '):''}</small></article>
    <AiUsageCard/>
    <article><Database/><span>Операционная база</span><strong>{data.health.orders}</strong><small>{data.health.customers} клиентов · {data.health.feeLines} начислений · {data.health.events} событий</small></article>
   </section>
   {status&&!status.customerNotesTable&&<div className="notice warning" role="alert"><TriangleAlert/><span>Таблица заметок о клиентах не создана: примените миграцию drizzle/0011_admin_customer_notes.sql.</span></div>}
   {data.setupWarnings?.map(warning=><div className="notice" role="alert" key={warning}><TriangleAlert/><span>{warning}</span></div>)}
   <TelegramBotSetup/>
   <h3 className="admin-subhead">Пороги «Требуют внимания»</h3>
   <div className="admin-thresholds">{thresholdFields.map(field=><label className="field" key={field.key} htmlFor={`threshold-${field.key}`}><span>{field.label}</span><span className="admin-unit"><input id={`threshold-${field.key}`} type="number" inputMode="numeric" min="0" max={field.max} step="1" value={thresholds[field.key]} onChange={event=>setThresholds({...thresholds,[field.key]:Math.max(0,Math.min(field.max,Math.round(Number(event.target.value)||0)))})}/><b>{field.unit}</b></span></label>)}</div>
   <div className="admin-system-actions"><button type="button" className="btn primary" disabled={!!busy||!dirty} onClick={()=>void saveThresholds()}>{busy==='settings'?'Сохраняем…':'Сохранить пороги'}</button><button type="button" className="btn secondary" disabled={!!busy} onClick={()=>setThresholds(defaultAdminSettings.attention)}>По умолчанию</button>{data.adminSettings?.updatedAt?<span className="micro">Изменено {dateTime(data.adminSettings.updatedAt)}{data.adminSettings.managedBy?` · ${data.adminSettings.managedBy}`:''}</span>:null}</div>
   <h3 className="admin-subhead">{copy.errors}</h3>
   {data.errors.length?<div className="admin-scroll"><table className="admin-grid admin-errors"><thead><tr><th>Область</th><th>Сообщение</th><th className="num">Повторов</th><th className="num">Последний раз</th></tr></thead><tbody>{data.errors.slice(0,10).map(error=><tr key={error.id}><td><b>{error.area}</b>{error.route&&<small>{error.route}</small>}</td><td className="admin-cell-text">{error.message}</td><td className="num">{error.count&&error.count>1?`×${error.count}`:'1'}</td><td className="num"><time dateTime={new Date(error.lastSeen??error.createdAt).toISOString()}>{dateTime(error.lastSeen??error.createdAt)}</time></td></tr>)}</tbody></table></div>:<p className="micro">{copy.clear}</p>}
   {status?.api&&<ApiTimingTable summary={status.api}/>}
   <div className="notice"><ShieldCheck/><span>Экспорт доступен только администратору, содержит контрольную сумму и фиксируется в журнале. Паспортные файлы не включаются.</span></div>
  </section>
  <PerformanceSummary field={data.vitals??null}/>
 </>;
}

const ms=(value:number)=>(value>=1000?`${(value/1000).toFixed(value>=10000?0:1)} с`:`${value>=100?Math.round(value):value.toFixed(1)} мс`).replace('.',',');
/** /api/* handler time in this server process (lib/market/api-timing.ts): kept in memory, gone after a restart. */
function ApiTimingTable({summary}:{summary:NonNullable<SystemStatus['api']>}){
 const minutes=Math.round(summary.windowMs/60000);
 return <>
  <h3 className="admin-subhead">Скорость API</h3>
  <p className="micro">Последние {minutes} мин в этом процессе сервера (с {dateTime(summary.since)}); время до ответа обработчика, без записи в базу. После перезапуска сервера счёт начинается заново.</p>
  {summary.routes.length?<div className="admin-scroll"><table className="admin-grid admin-api-timing"><thead><tr><th>Маршрут</th><th className="num">Запросов</th><th className="num">p50</th><th className="num">p95</th><th className="num">Макс.</th><th className="num">Ошибок 5xx</th></tr></thead><tbody>{summary.routes.map(row=><tr key={row.method+' '+row.route}><td><b>{row.method}</b> {row.route}{row.sampled<row.count&&<small>p50/p95 по последним {row.sampled}</small>}</td><td className="num">{row.count}</td><td className="num">{ms(row.p50)}</td><td className="num">{ms(row.p95)}</td><td className="num">{ms(row.max)}</td><td className="num">{row.errors||'—'}</td></tr>)}</tbody></table></div>:<p className="micro">Запросов к API за это время не было.</p>}
 </>;
}

/** Sign-in through the Telegram bot: connects the bot's webhook to this site once; until then the widget stays. */
export function TelegramBotSetup(){
 const [status,setStatus]=useState<{configured:boolean;connected:boolean}|null>(null),[busy,setBusy]=useState(false);
 useEffect(()=>{fetch('/api/auth/telegram/connect',{credentials:'same-origin'}).then(response=>response.ok?response.json() as Promise<{configured:boolean;connected:boolean}>:null).then(setStatus).catch(()=>setStatus(null))},[]);
 if(!status)return null;
 async function connect(){
  setBusy(true);
  try{
   const response=await fetch('/api/auth/telegram/connect',{method:'POST',credentials:'same-origin'});
   const data=await response.json().catch(()=>({})) as {ok?:boolean;detail?:string};
   if(!response.ok||!data.ok)throw Error(data.detail??String(response.status));
   setStatus({configured:true,connected:true});toast.success('Бот подключён: кнопка входа теперь открывает Telegram.');
  }catch(error){toast.error('Не удалось подключить бота: '+(error as Error).message)}
  finally{setBusy(false)}
 }
 return <div className="notice" role="status"><ShieldCheck/><span>{!status.configured
  ?'Вход через Telegram выключен: задайте секреты TELEGRAM_BOT_TOKEN и TELEGRAM_BOT_USERNAME.'
  :status.connected?'Вход через Telegram-бота подключён к этому сайту. Подключите снова, если сменился адрес сайта или токен бота.'
  :'Вход через Telegram работает старым виджетом. Подключите бота, и кнопка будет сразу открывать приложение Telegram.'}
  {status.configured&&<> <button type="button" className="btn secondary" disabled={busy} onClick={()=>void connect()}>{status.connected?'Подключить снова':'Подключить бота'}</button></>}</span></div>;
}
