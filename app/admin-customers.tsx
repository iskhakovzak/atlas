"use client";
// Admin → Клиенты: search, the table, CSV export (contacts and totals only) and the customer card with operator notes.
import {useEffect,useMemo,useState} from "react";
import Link from "@/components/site-link";
import {Download,MessageCircle,Search,UserRound} from "lucide-react";
import { toast } from "@/lib/market/toast";
import {localizedParcelStages,localizedStatuses,type Locale} from "@/lib/market/i18n";
import {customerRow,searchCustomers,type CustomerRow} from "@/lib/market/admin-dashboard";
import {useMarket} from "@/lib/market/store";
import {intlLocale,pickLocale,withCyrillic} from "@/lib/market/uz-cyrl";
import {agoLocalized} from "@/lib/market/relative-time";
import {deliveryAddressLine, type DeliveryProfile} from "@/lib/market/domain";
import {receiptPaymentCopy} from "@/lib/market/receipt-payment-copy";
import {Modal} from "./modal";
import {CopyText} from "./copy-text";
import {AdminTelegramContact} from "./admin-telegram-contact";
import {customerStatusLabelsFor,dateOnly,dateTime,downloadCsv,getOperations,money,postOperations,type AdminData,type CustomerNote,type CustomerStatus} from "./admin-shared";
import {CustomerAnalyticsOverview,CustomerProductLinks,CustomerSiteEngagement,type CustomerEngagement} from "./admin-customer-engagement";

type ProductLine={id:string;name:string;brand:string;variant:string;quantity:number;sourceUrl?:string|null;catalogUrl?:string|null};
type ReceiptOffer={batchId:string;amount:number;enabled?:boolean};
type OrderAddress=Pick<DeliveryProfile,'recipient'|'phone'|'region'|'city'|'address'|'postalCode'>;
type CardOrder=ProductLine&{status:number;parcelStage?:number;cancelled:boolean;payable:number;createdAt:number;payment:string|null;operatorConfirmedAt?:number|null;
 paymentOnReceipt?:boolean;delivery?:OrderAddress;receiptOffer?:ReceiptOffer};
type Card={
 customer:CustomerRow;revision:number;canDelete:boolean;language:string;
 telegramUsername?:string;
 telegram?:{subject:string;username:string|null;name:string|null;url:string|null}|null;
 engagement?:CustomerEngagement|null;
 cart:Array<ProductLine&{total:number;selected:boolean}>;
 orders:CardOrder[];
 activity:Array<{id:string;kind:string;reference:string|null;at:number}>;
 dialogs:Array<{subject:string;name:string;username:string}>;
 tickets:Array<{id:string;subject:string;status:string;updatedAt:number;replies:number}>;
 notes:CustomerNote[];
 recipients:Array<{recipient:string;city:string}>;
};
type StatusFilter='all'|CustomerStatus|'cart';
// Closing access or sending a customer for review asks first: both stop checkout (app/api/actions) and land in the log.
const confirmCopy={
 ru:{blocked:(name:string)=>`Закрыть доступ ${name}?`,blockedText:'Клиент не сможет оформлять заказы, пока вы не вернёте доступ. Действие запишется в журнал.',review:(name:string)=>`Отправить ${name} на проверку?`,reviewText:'Пока клиент на проверке, он не сможет оформлять и оплачивать заказы. Действие запишется в журнал.',confirm:'Подтвердить',cancel:'Отмена',cart:'Корзина',cartFilter:'С корзиной без заказа'},
 uz:{blocked:(name:string)=>`${name} uchun kirish yopilsinmi?`,blockedText:'Siz qaytarmaguningizcha mijoz buyurtma bera olmaydi. Amal jurnalga yoziladi.',review:(name:string)=>`${name} tekshiruvga yuborilsinmi?`,reviewText:'Tekshiruv davomida mijoz buyurtma bera olmaydi va to‘lay olmaydi. Amal jurnalga yoziladi.',confirm:'Tasdiqlash',cancel:'Bekor qilish',cart:'Savat',cartFilter:'Savati bor, buyurtmasi yo‘q'},
 en:{blocked:(name:string)=>`Close access for ${name}?`,blockedText:'The customer can’t place orders until you restore access. The action is logged.',review:(name:string)=>`Send ${name} for review?`,reviewText:'While under review, the customer can’t place or pay for orders. The action is logged.',confirm:'Confirm',cancel:'Cancel',cart:'Cart',cartFilter:'Cart without an order'},
};
// The table and the customer card in the screen language; customer data (names, notes, item names) stays as entered.
const customersCopy={
 ru:{title:'Клиенты и доступ',intro:'Поиск по имени, телефону, email или номеру заказа. Карточка открывает заказы, обращения и заметки операторов.',exportCsv:'Экспорт CSV',search:'Поиск',searchPlaceholder:'Имя, телефон, email, @ник, AT-…',access:'Доступ',all:'Все',activeMany:'Активные',reviewMany:'На проверке',blockedMany:'Заблокированные',shown:(n:number,all:number)=>n+' из '+all,
  customer:'Клиент',orders:'Заказы',payable:'К оплате',balance:'Баланс',tickets:'Обращения',priceChanged:'цена изменилась в корзине',inWork:(n:number)=>n+' в работе',accessFor:(name:string)=>'Доступ '+name,nobody:'Никого не найдено.',
  exportNote:'Экспорт содержит контакты и суммы; паспортные данные и адреса не выгружаются. «Заблокирован» ставит только администратор.',
  cardFallback:'Клиент',cardLoading:'Загружаем карточку…',ordersCount:'Заказов',openTickets:'Открытых обращений',language:'Язык',firstOrder:'Первый заказ',
  recipients:(list:string)=>'Получатели: '+list,order:'Заказ',item:'Товар',stage:'Этап',payment:'Оплата',created:'Создан',cancelled:'Отменён',
  paymentLabels:{pending:'ожидает отметки',paid:'отмечен оплаченным',refunded:'возврат'} as Record<string,string>,noRecord:'нет записи',noOrders:'Заказов ещё нет.',
  ticketStatus:{open:'ждёт ответа',answered:'отвечено',closed:'закрыто'} as Record<string,string>,messages:(n:number)=>{const t=n%100,l=n%10;return n+' '+(t>=11&&t<=14?'сообщений':l===1?'сообщение':l>=2&&l<=4?'сообщения':'сообщений')},noTickets:'Обращений нет.',
  notes:'Заметки операторов',noNotes:'Заметок пока нет. Они видны только сотрудникам и записываются в журнал.',newNote:'Новая заметка',notePlaceholder:'Что важно знать о клиенте: договорённости, особенности доставки…',saving:'Сохраняем…',addNote:'Добавить заметку',noteSaved:'Заметка сохранена и записана в журнал.'},
 uz:{title:'Mijozlar va ruxsat',intro:'Ism, telefon, email yoki buyurtma raqami bo‘yicha qidiruv. Karta buyurtmalar, murojaatlar va operator qaydlarini ochadi.',exportCsv:'CSV eksport',search:'Qidiruv',searchPlaceholder:'Ism, telefon, email, @nom, AT-…',access:'Ruxsat',all:'Hammasi',activeMany:'Faollar',reviewMany:'Tekshiruvda',blockedMany:'Bloklanganlar',shown:(n:number,all:number)=>all+' tadan '+n+' ta',
  customer:'Mijoz',orders:'Buyurtmalar',payable:'To‘lovga',balance:'Balans',tickets:'Murojaatlar',priceChanged:'savatda narx o‘zgardi',inWork:(n:number)=>n+' ta jarayonda',accessFor:(name:string)=>name+': ruxsat',nobody:'Hech kim topilmadi.',
  exportNote:'Eksportda kontaktlar va summalar bor; pasport ma’lumotlari va manzillar chiqarilmaydi. «Bloklangan» holatini faqat administrator qo‘yadi.',
  cardFallback:'Mijoz',cardLoading:'Karta yuklanmoqda…',ordersCount:'Buyurtmalar',openTickets:'Ochiq murojaatlar',language:'Til',firstOrder:'Birinchi buyurtma',
  recipients:(list:string)=>'Qabul qiluvchilar: '+list,order:'Buyurtma',item:'Tovar',stage:'Bosqich',payment:'To‘lov',created:'Yaratilgan',cancelled:'Bekor qilingan',
  paymentLabels:{pending:'belgi kutilmoqda',paid:'to‘langan deb belgilangan',refunded:'qaytarilgan'} as Record<string,string>,noRecord:'yozuv yo‘q',noOrders:'Hali buyurtmalar yo‘q.',
  ticketStatus:{open:'javob kutmoqda',answered:'javob berilgan',closed:'yopilgan'} as Record<string,string>,messages:(n:number)=>n+' ta xabar',noTickets:'Murojaatlar yo‘q.',
  notes:'Operator qaydlari',noNotes:'Hozircha qaydlar yo‘q. Ularni faqat xodimlar ko‘radi, har biri jurnalga yoziladi.',newNote:'Yangi qayd',notePlaceholder:'Mijoz haqida muhim narsalar: kelishuvlar, yetkazib berish xususiyatlari…',saving:'Saqlanmoqda…',addNote:'Qayd qo‘shish',noteSaved:'Qayd saqlandi va jurnalga yozildi.'},
 en:{title:'Customers and access',intro:'Search by name, phone, email or order number. The card opens orders, requests and operator notes.',exportCsv:'Export CSV',search:'Search',searchPlaceholder:'Name, phone, email, @username, AT-…',access:'Access',all:'All',activeMany:'Active',reviewMany:'Under review',blockedMany:'Blocked',shown:(n:number,all:number)=>n+' of '+all,
  customer:'Customer',orders:'Orders',payable:'Payable',balance:'Balance',tickets:'Requests',priceChanged:'price changed in cart',inWork:(n:number)=>n+' in progress',accessFor:(name:string)=>'Access for '+name,nobody:'No one found.',
  exportNote:'The export holds contacts and totals; passport data and addresses are not exported. Only the administrator sets “Blocked”.',
  cardFallback:'Customer',cardLoading:'Loading the card…',ordersCount:'Orders',openTickets:'Open requests',language:'Language',firstOrder:'First order',
  recipients:(list:string)=>'Recipients: '+list,order:'Order',item:'Item',stage:'Stage',payment:'Payment',created:'Created',cancelled:'Cancelled',
  paymentLabels:{pending:'awaiting a mark',paid:'marked paid',refunded:'refunded'} as Record<string,string>,noRecord:'no record',noOrders:'No orders yet.',
  ticketStatus:{open:'awaiting reply',answered:'answered',closed:'closed'} as Record<string,string>,messages:(n:number)=>n+' '+(n===1?'message':'messages'),noTickets:'No requests.',
  notes:'Operator notes',noNotes:'No notes yet. Only staff see them, and each one is logged.',newNote:'New note',notePlaceholder:'What matters about the customer: agreements, delivery details…',saving:'Saving…',addNote:'Add note',noteSaved:'Note saved and logged.'},
};

const cardCopy=withCyrillic({
 ru:{cart:'Товары в корзине',emptyCart:'Корзина пуста.',later:'Отложено',activity:'Действия клиента',noActivity:'Событий пока нет.',telegram:'Переписка в Telegram',remove:'Удалить аккаунт',warning:'Профиль, корзина, сохранённые контакты и сессии будут удалены. Учётные записи по заказам сохранятся обезличенными.',balance:'Подтверждаю удаление оставшегося внутреннего баланса',cancel:'Отмена',removed:'Аккаунт удалён',failure:'Удалить аккаунт не удалось.',events:{'sign-in':'Вход','checkout':'Заявка сохранена','telegram-confirmed':'Подтвердил в Telegram','cart-add':'Добавил в корзину','cart-remove':'Убрал из корзины','cart-quantity':'Изменил количество','cart-check':'Сверил цены в корзине','contact-profile':'Сохранил контактные данные'} as Record<string,string>},
 uz:{cart:'Savatdagi tovarlar',emptyCart:'Savat bo‘sh.',later:'Keyinga qoldirilgan',activity:'Mijoz harakatlari',noActivity:'Hozircha harakatlar yo‘q.',telegram:'Telegram yozishmalari',remove:'Hisobni o‘chirish',warning:'Profil, savat, kontaktlar va seanslar o‘chiriladi. Buyurtmalarning shaxssiz yozuvlari saqlanadi.',balance:'Ichki balans qoldig‘ini o‘chirishni tasdiqlayman',cancel:'Bekor qilish',removed:'Hisob o‘chirildi',failure:'Hisob o‘chirilmadi.',events:{'sign-in':'Kirish','checkout':'Ariza saqlandi','telegram-confirmed':'Telegramda tasdiqlandi','cart-add':'Savatga qo‘shdi','cart-remove':'Savatdan olib tashladi','cart-quantity':'Miqdorni o‘zgartirdi','cart-check':'Savat narxlarini tekshirdi','contact-profile':'Kontaktlarni saqladi'} as Record<string,string>},
 en:{cart:'Items in basket',emptyCart:'The basket is empty.',later:'Saved for later',activity:'Customer activity',noActivity:'No activity yet.',telegram:'Telegram conversations',remove:'Delete account',warning:'This removes the profile, basket, saved contacts, and sessions. Anonymised order records are retained.',balance:'I confirm deletion of the remaining internal balance',cancel:'Cancel',removed:'Account deleted',failure:'Could not delete the account.',events:{'sign-in':'Signed in','checkout':'Saved a request','telegram-confirmed':'Confirmed in Telegram','cart-add':'Added to basket','cart-remove':'Removed from basket','cart-quantity':'Changed quantity','cart-check':'Checked basket prices','contact-profile':'Saved contact details'} as Record<string,string>},
});

const connectionCopy=withCyrillic({
 ru:{telegram:"Telegram",provided:"Ник, указанный клиентом",openDialog:"Переписка в Atlas",operatorConfirmed:"Оператор подтвердил заявку",awaitingConfirmation:"Ожидает подтверждения оператора"},
 uz:{telegram:"Telegram",provided:"Mijoz ko‘rsatgan nom",openDialog:"Atlas yozishmasi",operatorConfirmed:"Operator arizani tasdiqladi",awaitingConfirmation:"Operator tasdiqlashi kutilmoqda"},
 en:{telegram:"Telegram",provided:"Customer-provided username",openDialog:"Atlas conversation",operatorConfirmed:"Request confirmed by operator",awaitingConfirmation:"Awaiting operator confirmation"},
});

export function AdminCustomers({data,busy,canBlock,onStatus,initialCustomer,onDeleted}:{data:AdminData&{access?:{primaryOperator?:boolean}};busy:boolean;canBlock:boolean;onStatus:(accountId:string,status:CustomerStatus)=>Promise<void>;initialCustomer?:string;onDeleted:()=>void|Promise<void>}){
 const {state}=useMarket(),lang=state.communication.language,k=pickLocale(confirmCopy,lang),t=pickLocale(customersCopy,lang),statusLabels=customerStatusLabelsFor(lang);
 const showAnalytics=data.access?.primaryOperator===true;
 const [query,setQuery]=useState(''),[statusFilter,setStatusFilter]=useState<StatusFilter>('all'),[open,setOpen]=useState<string|null>(initialCustomer??null);
 const rows=useMemo(()=>{
  const matches=new Set(searchCustomers(data.accounts,query));
  const username=query.trim().toLowerCase().replace(/^@/,'');
  if(username)for(const account of data.accounts){
   if(account.state.launchContact?.telegramUsername?.toLowerCase().includes(username))matches.add(account);
  }
  return [...matches].map(account=>customerRow(account,data.customerStatuses[account.id]??'active'))
   .filter(row=>statusFilter==='all'||(statusFilter==='cart'?row.cartLines>0&&row.orders===0:row.status===statusFilter))
   .sort((a,b)=>b.updatedAt-a.updatedAt);
 },[data,query,statusFilter]);
 // "Active" applies at once; "review" and "blocked" wait for the confirmation below (the select keeps the saved value until then).
 const [pendingStatus,setPendingStatus]=useState<{id:string;name:string;status:'review'|'blocked'}|null>(null);
 const requestStatus=async(accountId:string,status:CustomerStatus)=>{
  if(status==='active')return onStatus(accountId,status);
  const account=data.accounts.find(item=>item.id===accountId);
  setPendingStatus({id:accountId,name:account?customerRow(account).name:accountId,status});
 };
 // ?customer=<id> from an attention link opens the card; tracked during render (no effect), so a later manual close holds.
 const [seenCustomer,setSeenCustomer]=useState(initialCustomer);
 if(initialCustomer!==seenCustomer){setSeenCustomer(initialCustomer);if(initialCustomer)setOpen(initialCustomer)}
 return <section className="surface admin-section admin-customers">
  <div className="admin-section-head"><div><h2>{t.title}</h2><p>{t.intro}</p></div><div className="admin-system-actions"><button type="button" className="btn secondary" onClick={()=>downloadCsv('customers=csv')}><Download size={18}/>{t.exportCsv}</button></div></div>
  {showAnalytics&&<CustomerAnalyticsOverview locale={lang}/>}
  <div className="admin-filters">
   <label className="field"><span>{t.search}</span><span className="admin-search"><Search size={16} aria-hidden="true"/><input type="search" placeholder={t.searchPlaceholder} value={query} onChange={event=>setQuery(event.target.value)}/></span></label>
   <label className="field"><span>{t.access}</span><select value={statusFilter} onChange={event=>setStatusFilter(event.target.value as StatusFilter)}><option value="all">{t.all}</option><option value="active">{t.activeMany}</option><option value="review">{t.reviewMany}</option><option value="blocked">{t.blockedMany}</option><option value="cart">{k.cartFilter}</option></select></label>
   <p className="micro admin-filter-count">{t.shown(rows.length,data.accounts.length)}</p>
  </div>
  <div className="admin-scroll"><table className="admin-grid"><thead><tr><th>{t.customer}</th><th className="num">{t.orders}</th><th className="num">{t.payable}</th><th className="num">{t.balance}</th><th className="num">{t.tickets}</th><th className="num">{k.cart}</th><th>{t.access}</th></tr></thead><tbody>
   {rows.map(row=><tr key={row.id}>
    <td><button type="button" className="admin-link" onClick={()=>setOpen(row.id)}><b>{row.name}</b><small>{row.email||row.phone||row.id}</small></button>{row.cartPriceChanges>0&&<i className="admin-flag">{t.priceChanged}</i>}</td>
    <td className="num"><b>{row.orders}</b>{row.activeOrders?<small>{t.inWork(row.activeOrders)}</small>:null}</td>
    <td className="num">{money(row.payable,lang)}</td>
    <td className="num">{money(row.balance,lang)}</td>
    <td className="num">{row.openTickets}</td>
    <td className={row.cartLines?'num':'num admin-zero'}>{row.cartLines}</td>
    <td className="admin-cell-control"><select aria-label={t.accessFor(row.name)} disabled={busy} value={row.status} onChange={event=>void requestStatus(row.id,event.target.value as CustomerStatus)}><option value="active">{statusLabels.active}</option><option value="review">{statusLabels.review}</option><option value="blocked" disabled={!canBlock}>{statusLabels.blocked}</option></select></td>
   </tr>)}
   {!rows.length&&<tr><td colSpan={7} className="micro">{t.nobody}</td></tr>}
  </tbody></table></div>
  <p className="micro">{t.exportNote}</p>
  <CustomerCard key={open??'none'} id={open} busy={busy} canBlock={canBlock} showAnalytics={showAnalytics} onClose={()=>setOpen(null)} onStatus={requestStatus} onDeleted={()=>{setOpen(null);void onDeleted()}} status={open?data.customerStatuses[open]??'active':'active'}/>
  <Modal open={!!pendingStatus} onClose={()=>setPendingStatus(null)} title={pendingStatus?(pendingStatus.status==='blocked'?k.blocked(pendingStatus.name):k.review(pendingStatus.name)):''} description={pendingStatus?.status==='blocked'?k.blockedText:k.reviewText} locale={state.communication.language}>
   <div className="admin-confirm-actions">
    <button type="button" className="btn secondary" onClick={()=>setPendingStatus(null)}>{k.cancel}</button>
    <button type="button" className="btn primary" disabled={busy} onClick={()=>{const next=pendingStatus;setPendingStatus(null);if(next)void onStatus(next.id,next.status)}}>{k.confirm}</button>
   </div>
  </Modal>
 </section>;
}

function CustomerTelegram({card,locale}:{card:Card;locale:Locale}){
 const copy=connectionCopy[locale],telegram=card.telegram;
 if(!telegram&&!card.telegramUsername&&!card.dialogs.length)return null;
 return <section className="admin-customer-contact" aria-labelledby="customer-telegram-heading">
  <h3 id="customer-telegram-heading"><MessageCircle size={17} aria-hidden="true"/>{copy.telegram}</h3>
  {telegram?<div className="admin-customer-contact-profile">
   {telegram.name&&<b>{telegram.name}</b>}
   <AdminTelegramContact subject={telegram.subject} username={telegram.username} locale={locale}/>
  </div>:card.telegramUsername&&<p className="micro admin-telegram-contact-value">
   {copy.provided} · @{card.telegramUsername}<CopyText text={'@'+card.telegramUsername} locale={locale} what="telegramUsername"/>
  </p>}
  {card.dialogs.length>0&&<ul className="admin-plain-list admin-customer-dialogs">
   {card.dialogs.map(dialog=><li key={dialog.subject}>
    <Link href={'/admin?tab=support&dialog='+encodeURIComponent(dialog.subject)}>{copy.openDialog}{dialog.name||dialog.username?' · '+(dialog.name||'@'+dialog.username):''}</Link>
   </li>)}
  </ul>}
 </section>;
}

function CustomerOrders({orders,locale,exactTime,paymentBusy,receiptTarget,onReceipt,onReceiptConfirm,onReceiptCancel}:{
 orders:CardOrder[];locale:Locale;exactTime:Intl.DateTimeFormat;paymentBusy:boolean;receiptTarget:{id:string;offer:ReceiptOffer}|null;
 onReceipt:(id:string,offer:ReceiptOffer)=>void;onReceiptConfirm:()=>void;onReceiptCancel:()=>void;
}){
 const t=pickLocale(customersCopy,locale),connection=connectionCopy[locale],stages=localizedParcelStages(locale),statuses=localizedStatuses(locale),receipt=receiptPaymentCopy[locale];
 if(!orders.length)return <p className="micro">{t.noOrders}</p>;
 return <ul className="admin-plain-list admin-customer-orders">
  {orders.map(order=><li key={order.id} className={order.cancelled?'muted':undefined}>
   <div className="admin-customer-order-heading">
    <Link href={'/operations#'+encodeURIComponent(order.id)}>{order.id}</Link>
    <span>{order.cancelled?t.cancelled:(order.parcelStage!==undefined?stages[order.parcelStage]:statuses[order.status])}</span>
   </div>
   <b>{[order.brand,order.name].filter(Boolean).join(' · ')}</b>
   <span>{[order.variant,'×'+order.quantity].filter(Boolean).join(' · ')}</span>
   <CustomerProductLinks sourceUrl={order.sourceUrl} catalogUrl={order.catalogUrl} name={order.name} locale={locale}/>
   {!order.cancelled&&order.operatorConfirmedAt!==undefined&&<div className="admin-customer-confirmation">
    {order.operatorConfirmedAt===null?connection.awaitingConfirmation:<>{connection.operatorConfirmed} · <time dateTime={new Date(order.operatorConfirmedAt).toISOString()}>{exactTime.format(order.operatorConfirmedAt)}</time></>}
   </div>}
   <dl className="admin-customer-order-details">
    <div><dt>{t.payable}</dt><dd>{money(order.payable,locale)}</dd></div>
    <div><dt>{t.payment}</dt><dd>{order.paymentOnReceipt&&order.payment==='pending'&&!order.cancelled?receipt.label:
      order.payment?t.paymentLabels[order.payment]??order.payment:t.noRecord}</dd></div>
    <div><dt>{t.created}</dt><dd><time dateTime={new Date(order.createdAt).toISOString()}>{exactTime.format(order.createdAt)}</time></dd></div>
   </dl>
   {order.delivery&&<div className="admin-customer-order-address">
     <span><b>{receipt.address}</b>{[order.delivery.recipient,deliveryAddressLine(order.delivery),order.delivery.phone].filter(Boolean).join(' · ')}</span>
     <CopyText what="address" text={[order.delivery.recipient,deliveryAddressLine(order.delivery),order.delivery.phone].filter(Boolean).join('\n')} locale={locale}/>
   </div>}
   {receiptTarget?.id===order.id?<div className="notice admin-customer-payment-confirm" role="group" aria-label={receipt.confirm}>
    <p>{receipt.confirm} <strong>{money(receiptTarget.offer.amount,locale)}</strong></p>
    <div className="admin-confirm-actions">
     <button type="button" className="btn secondary" autoFocus disabled={paymentBusy} onClick={onReceiptCancel}>{cardCopy[locale].cancel}</button>
     <button type="button" className="btn primary" disabled={paymentBusy} onClick={onReceiptConfirm}>{receipt.assign}</button>
    </div>
   </div>:order.receiptOffer&&order.receiptOffer.enabled!==false&&<button className="btn secondary admin-customer-receipt" type="button"
    disabled={paymentBusy||receiptTarget!==null} onClick={()=>{if(order.receiptOffer)onReceipt(order.id,order.receiptOffer)}}>{receipt.assign}</button>}
  </li>)}
 </ul>;
}

function CustomerCard({id,busy,canBlock,showAnalytics,onClose,onStatus,onDeleted,status}:{id:string|null;busy:boolean;canBlock:boolean;showAnalytics:boolean;onClose:()=>void;onStatus:(accountId:string,status:CustomerStatus)=>Promise<void>;onDeleted:()=>void;status:CustomerStatus}){
 const [card,setCard]=useState<Card|null>(null),[error,setError]=useState(''),[note,setNote]=useState(''),[saving,setSaving]=useState(false);
 const {state}=useMarket(),lang=state.communication.language,t=pickLocale(customersCopy,lang),statusLabels=customerStatusLabelsFor(lang),now=new Date().getTime();
 // The parent keys this component by `id`, so every card starts empty; the effect only runs the request.
 useEffect(()=>{if(!id)return;let cancelled=false;getOperations<Card>(`customer=${encodeURIComponent(id)}`).then(next=>{if(!cancelled)setCard(next)}).catch(failure=>{if(!cancelled)setError((failure as Error).message)});return()=>{cancelled=true}},[id]);
 async function addNote(){if(!id||!note.trim())return;setSaving(true);try{const next=await postOperations<{notes:CustomerNote[]}>({kind:'customer-note',accountId:id,text:note.trim()});setCard(current=>current?{...current,notes:next.notes}:current);setNote('');toast.success(t.noteSaved)}catch(failure){toast.error((failure as Error).message)}finally{setSaving(false)}}
 const customer=card?.customer, cardText=cardCopy[lang];
 const [paymentBusy,setPaymentBusy]=useState(false);
 const [receiptTarget,setReceiptTarget]=useState<{id:string;offer:ReceiptOffer}|null>(null);
 const [receiptError,setReceiptError]=useState('');
 const receipt=receiptPaymentCopy[lang];
 const [removing,setRemoving]=useState(false),[confirmed,setConfirmed]=useState(false),[acknowledged,setAcknowledged]=useState(false);
 const exactTime=new Intl.DateTimeFormat(intlLocale(lang),{timeZone:'Asia/Tashkent',dateStyle:'short',timeStyle:'medium'});
 async function assignReceipt(){
  if(!card||!customer||!receiptTarget||paymentBusy)return;
  setPaymentBusy(true);setReceiptError('');
  try{
   await postOperations({kind:'action',accountId:customer.id,revision:card.revision,
     action:{type:'manual-payment-on-receipt',id:receiptTarget.id,...receiptTarget.offer}});
   setReceiptTarget(null);
   toast.success(receipt.assigned);
   setCard(await getOperations<Card>('customer='+encodeURIComponent(customer.id)));
  }catch(error){
   setReceiptError((error as Error).message);
   const latest=await getOperations<Card>('customer='+encodeURIComponent(customer.id)).catch(()=>null);
   if(latest){
    setCard(latest);
    setReceiptTarget(null);
   }
  }finally{setPaymentBusy(false)}
 }
 async function remove(){
  if(!customer||!card||!confirmed||removing)return;
  setRemoving(true);
  try{
   const response=await fetch('/api/operations/customers/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId:customer.id,revision:card.revision,confirm:true,acknowledgeBalance:acknowledged})});
   const result=await response.json() as {deleted?:boolean;error?:string};
   if(!response.ok||!result.deleted)throw new Error(result.error??cardText.failure);
   toast.success(cardText.removed);onDeleted();
  }catch(error){toast.error((error as Error).message)}finally{setRemoving(false)}
 }
 return <Modal className="atlas-customer-modal" open={!!id} onClose={removing?()=>{}:onClose} title={customer?.name??t.cardFallback} description={customer?[customer.email,customer.phone].filter(Boolean).join(' · ')||customer.id:t.cardLoading} locale={lang}>
  {error&&<p className="notice error" role="alert">{error}</p>}
  {card&&customer&&<div className="admin-card">
   <div className="admin-card-facts">
    <div><span>{t.ordersCount}</span><b>{customer.orders}</b></div><div><span>{t.payable}</span><b>{money(customer.payable,lang)}</b></div><div><span>{t.balance}</span><b>{money(customer.balance,lang)}</b></div><div><span>{t.openTickets}</span><b>{customer.openTickets}</b></div><div><span>{t.language}</span><b>{card.language}</b></div><div><span>{t.firstOrder}</span><b>{dateOnly(customer.createdAt,lang)}</b></div>
   </div>
   <CustomerTelegram card={card} locale={lang}/>
   <label className="field admin-card-status"><span>{t.access}</span><select disabled={busy} value={status} onChange={event=>void onStatus(customer.id,event.target.value as CustomerStatus)}><option value="active">{statusLabels.active}</option><option value="review">{statusLabels.review}</option><option value="blocked" disabled={!canBlock}>{statusLabels.blocked}</option></select></label>
   {card.recipients.length>0&&<p className="micro">{t.recipients(card.recipients.map(item=>`${item.recipient}${item.city?` (${item.city})`:''}`).join(', '))}</p>}
   <h3>{cardText.cart}</h3>
   {card.cart.length?<ul className="admin-plain-list admin-customer-cart">{card.cart.map(line=><li key={line.id}>
    <b>{[line.brand,line.name].filter(Boolean).join(' · ')}</b><span>{[line.variant,'×'+line.quantity,money(line.total,lang),!line.selected?cardText.later:''].filter(Boolean).join(' · ')}</span>
    <CustomerProductLinks sourceUrl={line.sourceUrl} catalogUrl={line.catalogUrl} name={line.name} locale={lang}/>
   </li>)}</ul>:<p className="micro">{cardText.emptyCart}</p>}
   <h3>{t.orders}</h3>
   {receiptError&&<p className="notice error" role="alert">{receiptError}</p>}
   <CustomerOrders orders={card.orders} locale={lang} exactTime={exactTime} paymentBusy={paymentBusy} receiptTarget={receiptTarget}
     onReceipt={(orderId,offer)=>{setReceiptError('');setReceiptTarget({id:orderId,offer})}}
     onReceiptConfirm={()=>void assignReceipt()} onReceiptCancel={()=>setReceiptTarget(null)}/>
   {showAnalytics&&<CustomerSiteEngagement data={card.engagement} locale={lang}/>}
   <h3>{cardText.activity}</h3>
   {card.activity.length?<ol className="admin-plain-list admin-customer-activity">{card.activity.map(event=><li key={event.id}><b>{event.kind==='operator-confirmed'?connectionCopy[lang].operatorConfirmed:cardText.events[event.kind]??event.kind}{event.reference?.startsWith('AT-')&&<> · <Link href={'/operations#'+encodeURIComponent(event.reference)}>{event.reference}</Link></>}</b><time dateTime={new Date(event.at).toISOString()}>{exactTime.format(event.at)}</time></li>)}</ol>:<p className="micro">{cardText.noActivity}</p>}
   <h3>{t.tickets}</h3>
   {card.tickets.length?<ul className="admin-plain-list">{card.tickets.map(ticket=><li key={ticket.id}><b>{ticket.subject}</b><span>{t.ticketStatus[ticket.status]??ticket.status} · {t.messages(ticket.replies)} · {agoLocalized(ticket.updatedAt,lang,now)}</span></li>)}</ul>:<p className="micro">{t.noTickets}</p>}
   <h3><UserRound size={16} aria-hidden="true"/> {t.notes}</h3>
   <ul className="admin-plain-list admin-notes">{card.notes.map(item=><li key={item.id}><span>{item.text}</span><small>{item.authorEmail} · {dateTime(item.createdAt,lang)}</small></li>)}{!card.notes.length&&<li className="micro">{t.noNotes}</li>}</ul>
   <form className="admin-note-form" onSubmit={event=>{event.preventDefault();void addNote()}}><label className="field" htmlFor="customer-note"><span>{t.newNote}</span><textarea id="customer-note" rows={3} maxLength={1000} value={note} onChange={event=>setNote(event.target.value)} placeholder={t.notePlaceholder}/></label><button type="submit" className="btn primary" disabled={saving||!note.trim()}>{saving?t.saving:t.addNote}</button></form>
   {canBlock&&card.canDelete&&<div className="admin-customer-delete">
    {confirmed?<><p>{cardText.warning}</p>
      {customer.balance>0&&<label className="admin-delete-ack"><input type="checkbox" checked={acknowledged} onChange={event=>setAcknowledged(event.target.checked)}/>{cardText.balance}</label>}
      <div className="admin-confirm-actions"><button type="button" className="btn secondary" disabled={removing} onClick={()=>setConfirmed(false)}>{cardText.cancel}</button>
      <button type="button" className="btn secondary admin-delete-button" disabled={removing||customer.balance>0&&!acknowledged} onClick={()=>void remove()}>{cardText.remove}</button></div>
    </>:<button type="button" className="text-button admin-delete-button" onClick={()=>setConfirmed(true)}>{cardText.remove}</button>}
   </div>}
  </div>}
 </Modal>;
}
