import type {Order} from './domain';

export type SavedQuoteLine={key:string;label:string;amount:number};

export function summarizeSavedQuotes(orders:Order[]){
 const included=orders.filter(order=>!order.cancelled);
 const sum=(get:(order:Order)=>number)=>included.reduce((total,order)=>total+get(order),0);
 const lines:SavedQuoteLine[]=[
  {key:'merchandise',label:'Товары',amount:sum(order=>order.quote.merchandise)},
  {key:'service',label:'Сервис Atlas',amount:sum(order=>order.quote.service)},
  {key:'buyout',label:'Выкуп',amount:sum(order=>order.quote.buyout??0)},
  {key:'conversion',label:'Конвертация',amount:sum(order=>order.quote.conversion??0)},
  {key:'merchant-shipping',label:'Доставка магазина',amount:sum(order=>order.quote.sourceShipping??0)},
  {key:'international-shipping',label:'Международная доставка',amount:sum(order=>order.quote.shipping)},
  {key:'international-reserve',label:'Резерв международной доставки',amount:sum(order=>order.quote.reserve)},
  {key:'delivery-margin',label:'Маржа доставки',amount:sum(order=>order.quote.deliveryMargin??0)},
  {key:'optional-services',label:'Дополнительные услуги',amount:sum(order=>order.quote.optionalServices??0)},
  // Promo codes take money off the Atlas fee only (redesign stage 6): a negative line, and less in Atlas's fees.
  {key:'promo-discount',label:'Скидки по промокодам',amount:0-sum(order=>order.quote.promoDiscount??0)||0},
  // Atlas's own fees too (8.12.2026): the fee for paying customs through Atlas, the guarantee, the parcel services.
  {key:'customs-help',label:'Оплата таможни через Atlas',amount:sum(order=>order.quote.customsHelp??0)},
  {key:'guarantee',label:'Гарантия сохранности Atlas',amount:sum(order=>(order.quote.serviceFees??[]).reduce((total,fee)=>total+fee.amount,0))},
  {key:'parcel-services',label:'Услуги склада',amount:sum(order=>(order.quote.parcelServiceFees??[]).reduce((total,fee)=>total+fee.amount,0))},
  // Transit in the bill: the prepaid duty and the VAT. With them the lines add up to the saved totals.
  {key:'customs-duty',label:'Предоплата пошлины',amount:sum(order=>order.quote.customsDuty??0)},
  {key:'vat',label:'НДС',amount:sum(order=>order.quote.vat??0)},
 ];
 const paymentStates={pending:{count:0,amount:0},paid:{count:0,amount:0},refunded:{count:0,amount:0},unrecorded:{count:0,amount:0}};
 for(const order of included){
  const payment=order.payment;
  const key=payment?.status??'unrecorded';
  const bucket=paymentStates[key];
  bucket.count++;
  bucket.amount+=payment?.amount??0;
 }
 return{
  includedCount:included.length,
  cancelledCount:orders.length-included.length,
  quoteTotal:sum(order=>order.quote.total),
  atlasFees:lines.filter(line=>['service','buyout','conversion','delivery-margin','optional-services','promo-discount','customs-help','guarantee','parcel-services'].includes(line.key)).reduce((total,line)=>total+line.amount,0),
  lines,
  paymentStates,
 };
}
