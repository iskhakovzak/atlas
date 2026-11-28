'use client';

import {ChevronDown} from 'lucide-react';
import {useState} from 'react';
import {calcCopy} from '@/lib/market/calc-copy';
import {awaitsStoreShipping} from '@/lib/market/domain';
import {checkoutBreakdownTotals, type CheckoutSnapshot} from '@/lib/market/checkout-snapshot';
import {hasCustomsPrepayment, type Entry, type Order} from '@/lib/market/domain';
import {formatSum} from '@/lib/market/format';
import type {Locale} from '@/lib/market/i18n';
import {withCyrillic} from '@/lib/market/uz-cyrl';

const copy = /*@__PURE__*/withCyrillic({
  ru: {
    title: 'Смета и сверка', unavailable: 'Разбивка сметы для этого заказа отсутствует.',
    total: 'Итого при оформлении', balance: 'Доля внутреннего баланса', payable: 'К оплате при оформлении',
    tariff: 'Версия тарифа', fx: 'Курс сметы за 1 USD',
    external: 'Товар и доставка', item: 'Стоимость товара без наценки курса', store: 'Доставка магазина', carrier: 'Тариф перевозчика',
    own: 'Вознаграждение Atlas по смете', service: 'Сервис Atlas', buyout: 'Комиссия за выкуп', conversion: 'Комиссия за конвертацию',
    fxGain: 'Курсовая наценка', deliveryMargin: 'Маржа доставки', services: 'Дополнительные услуги', customsService: 'Услуга оплаты таможни', discount: 'Промоскидка',
    reserves: 'Резервы и авансы в смете', shippingReserve: 'Резерв международной доставки', dutyAdvance: 'Предоплата пошлины', storeHold: 'Резерв магазина вне итога',
    difference: 'Расхождение между сметой и её строками', fundingDifference: 'Расхождение между итогом и источниками оплаты',
    settlement: 'Уточнения по заказу', demo: 'Внутренний учёт Atlas. Оплата, выкуп и доставка симулируются.',
    purchase: 'Выкуп', purchaseRecorded: 'Выкуп отмечен в Atlas', waitingPurchase: 'Ожидается отметка выкупа', cancelled: 'Заказ отменён',
    waitingStore: 'Ждёт уточнения магазина', quotedStore: 'По смете при оформлении', waitingCarrier: 'Ждёт взвешивания', international: 'Международная доставка',
    duty: 'Таможенная пошлина', waitingDuty: 'Ждёт суммы для расчёта', recipientDuty: 'При начислении оплачивает получатель',
    extraPending: 'Доплата ждёт согласия', extraApproved: 'Клиент согласовал доплату', settlementCredit: 'Учтено на внутреннем балансе', holdReleased: 'Освобождено из резерва',
  },
  uz: {
    title: 'Smeta va solishtirish', unavailable: 'Bu buyurtma uchun smeta tafsilotlari mavjud emas.',
    total: 'Rasmiylashtirishdagi jami', balance: 'Ichki balans ulushi', payable: 'Rasmiylashtirishda to‘lanadigan summa',
    tariff: 'Tarif versiyasi', fx: 'Smetadagi 1 USD kursi',
    external: 'Tovar va yetkazib berish', item: 'Kurs ustamasisiz tovar narxi', store: 'Do‘kondan yetkazish', carrier: 'Tashuvchi tarifi',
    own: 'Smeta bo‘yicha Atlas haqi', service: 'Atlas xizmati', buyout: 'Xarid komissiyasi', conversion: 'Konvertatsiya komissiyasi',
    fxGain: 'Kurs ustamasi', deliveryMargin: 'Yetkazish marjasi', services: 'Qo‘shimcha xizmatlar', customsService: 'Bojni to‘lash xizmati', discount: 'Xizmat chegirmasi',
    reserves: 'Smetadagi zaxiralar va avanslar', shippingReserve: 'Xalqaro yetkazish zaxirasi', dutyAdvance: 'Bojxona boji avansi', storeHold: 'Jami summaga kirmagan do‘kon zaxirasi',
    difference: 'Smeta jami va uning satrlari o‘rtasidagi tafovut', fundingDifference: 'Jami va to‘lov manbalari o‘rtasidagi tafovut',
    settlement: 'Buyurtma bo‘yicha aniqliklar', demo: 'Atlas ichki hisobi. To‘lov, xarid va yetkazib berish sinov rejimida.',
    purchase: 'Xarid', purchaseRecorded: 'Xarid Atlasda qayd etilgan', waitingPurchase: 'Xarid qaydi kutilmoqda', cancelled: 'Buyurtma bekor qilingan',
    waitingStore: 'Do‘kon ma’lumoti kutilmoqda', quotedStore: 'Rasmiylashtirishdagi smeta bo‘yicha', waitingCarrier: 'Tortish kutilmoqda', international: 'Xalqaro yetkazib berish',
    duty: 'Bojxona boji', waitingDuty: 'Hisoblash uchun summa kutilmoqda', recipientDuty: 'Boj hisoblansa, oluvchi to‘laydi',
    extraPending: 'Qo‘shimcha to‘lov tasdiq kutmoqda', extraApproved: 'Mijoz qo‘shimcha to‘lovga rozi', settlementCredit: 'Ichki balansda hisobga olindi', holdReleased: 'Zaxiradan bo‘shatildi',
  },
  en: {
    title: 'Quote and reconciliation', unavailable: 'The quote breakdown is unavailable for this order.',
    total: 'Checkout total', balance: 'Internal balance share', payable: 'Amount due at checkout',
    tariff: 'Tariff version', fx: 'Quoted rate per 1 USD',
    external: 'Goods and shipping', item: 'Goods excluding FX markup', store: 'Store shipping', carrier: 'Carrier fee',
    own: 'Atlas fees in the quote', service: 'Atlas service', buyout: 'Purchase fee', conversion: 'Conversion fee',
    fxGain: 'FX markup', deliveryMargin: 'Shipping margin', services: 'Additional services', customsService: 'Duty payment service', discount: 'Service discount',
    reserves: 'Quoted reserves and advances', shippingReserve: 'International shipping reserve', dutyAdvance: 'Duty advance', storeHold: 'Store reserve outside the total',
    difference: 'Difference between the quote total and its lines', fundingDifference: 'Difference between the total and funding shares',
    settlement: 'Order adjustments', demo: 'Atlas internal records. Payment, purchase and delivery are simulated.',
    purchase: 'Purchase', purchaseRecorded: 'Purchase marked in Atlas', waitingPurchase: 'Purchase mark pending', cancelled: 'Order cancelled',
    waitingStore: 'Awaiting store confirmation', quotedStore: 'As quoted at checkout', waitingCarrier: 'Awaiting weighing', international: 'International shipping',
    duty: 'Customs duty', waitingDuty: 'Assessment amount pending', recipientDuty: 'Payable by the recipient if assessed',
    extraPending: 'Extra charge awaiting approval', extraApproved: 'Customer approved the extra charge', settlementCredit: 'Recorded in internal balance', holdReleased: 'Released from reserve',
  },
});

type MoneyLine = readonly [label: string, amount: number];

function MoneyLines({lines, locale}: {lines: readonly MoneyLine[]; locale: Locale}) {
  return <dl className="checkout-review-lines">
    {lines.map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{formatSum(amount, locale)}</dd></div>)}
  </dl>;
}

export function CheckoutSnapshotFacts({snapshot, locale}: {snapshot?: CheckoutSnapshot; locale: Locale}) {
  const words = copy[locale];
  if (!snapshot) return <p className="micro">{words.unavailable}</p>;

  const totals = checkoutBreakdownTotals(snapshot);
  const rate = snapshot.fx === undefined ? undefined : new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'ru-RU', {maximumFractionDigits: 6}).format(snapshot.fx);
  const groups: {title: string; total: number; lines: MoneyLine[]}[] = [
    {title: words.external, total: totals.external, lines: [[words.item, snapshot.goods], [words.store, snapshot.merchantShipping], [words.carrier, snapshot.carrierShipping]]},
    {title: words.own, total: totals.own, lines: [[words.service, snapshot.service], [words.buyout, snapshot.buyout], [words.conversion, snapshot.conversion], [words.fxGain, snapshot.fxGain], [words.deliveryMargin, snapshot.deliveryMargin], [words.services, snapshot.additionalServices], [words.customsService, snapshot.customsService], [words.discount, -snapshot.promoDiscount]]},
    {title: words.reserves, total: totals.advances, lines: [[words.shippingReserve, snapshot.shippingReserve], [words.dutyAdvance, snapshot.customsAdvance]]},
  ];
  if (snapshot.vat) groups.push({title: calcCopy[locale].vat, total: snapshot.vat, lines: []});
  const difference: MoneyLine[] = [[words.difference, totals.discrepancy], [words.fundingDifference, totals.fundingDiscrepancy]];
  const unmatched = difference.filter(([, amount]) => amount !== 0);

  return <div className="checkout-review">
    <p className="micro checkout-review-meta">{words.tariff} <b>{snapshot.tariffVersion}</b>{rate && <> · {words.fx} <b>{rate} UZS</b></>}</p>
    <MoneyLines locale={locale} lines={[[words.total, snapshot.total], [words.balance, snapshot.balanceUsed], [words.payable, snapshot.payable]]}/>
    {groups.map(group => <section key={group.title} className="checkout-review-group">
      <h4><span>{group.title}</span><span>{formatSum(group.total, locale)}</span></h4>
      {group.lines.some(([, amount]) => amount !== 0) && <MoneyLines locale={locale} lines={group.lines.filter(([, amount]) => amount !== 0)}/>}
    </section>)}
    {snapshot.storeShippingHold > 0 && <MoneyLines locale={locale} lines={[[words.storeHold, snapshot.storeShippingHold]]}/>}
    {unmatched.length > 0 && <div className="notice warning"><MoneyLines locale={locale} lines={unmatched}/></div>}
  </div>;
}

export function OrderCheckoutBreakdown({order, entries, locale, embedded = false}: {order: Order; entries: readonly Entry[]; locale: Locale; embedded?: boolean}) {
  const [open, setOpen] = useState(false);
  const words = copy[locale];
  const store = order.storeShippingSettlement, carrier = order.settlement, customs = order.customsSettlement;
  const credit = (prefix: string) => entries.find(entry => entry.id === `${prefix}:${order.id}` && entry.credit === 'customer-credit')?.amount ?? 0;
  const rows = [
    {label: words.store, amount: store?.actual, missing: awaitsStoreShipping(order) ? words.waitingStore : words.quotedStore, extra: store?.extra, approved: order.storeShippingExtraApproved, balanceCredit: credit('store-shipping'), released: store?.released},
    {label: words.international, amount: carrier?.shipping, missing: words.waitingCarrier, extra: carrier?.extra, approved: order.extraApproved, balanceCredit: credit('settlement')},
    {label: words.duty, amount: customs?.actual, missing: hasCustomsPrepayment(order.quote) ? words.waitingDuty : words.recipientDuty, extra: customs?.extra, approved: order.customsExtraApproved, balanceCredit: credit('customs-duty')},
  ];
  const cancellationCredit = credit('cancel');

  const body = (open || embedded) && <>
      <CheckoutSnapshotFacts snapshot={order.checkoutSnapshot} locale={locale}/>
      <section className="checkout-review-group">
        <h4>{words.settlement}</h4>
        <dl className="checkout-review-lines">
          <div><dt>{words.purchase}</dt><dd>{order.cancelled ? words.cancelled : order.status >= 1 ? words.purchaseRecorded : words.waitingPurchase}</dd></div>
          {rows.map(row => <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>
              {row.amount === undefined ? (order.cancelled ? '—' : row.missing) : formatSum(row.amount, locale)}
              {!!row.extra && (row.approved || !order.cancelled) && <small>{row.approved ? words.extraApproved : words.extraPending} · {formatSum(row.extra, locale)}</small>}
              {row.balanceCredit > 0 && <small>{words.settlementCredit} · {formatSum(row.balanceCredit, locale)}</small>}
              {!!row.released && <small>{words.holdReleased} · {formatSum(row.released, locale)}</small>}
            </dd>
          </div>)}
          {cancellationCredit > 0 && <div><dt>{words.settlementCredit}</dt><dd>{formatSum(cancellationCredit, locale)}</dd></div>}
        </dl>
      </section>
      <p className="micro checkout-review-note">{words.demo}</p>
    </>;
  if(embedded)return <section className="checkout-review-panel ops-quote"><h3>{words.title}</h3>{body}</section>;
  return <details className="order-documents checkout-review-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{words.title}<ChevronDown size={18} aria-hidden="true"/></summary>{body}
  </details>;
}
