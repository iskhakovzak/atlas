import { localizedParcelStages, localizedStatuses, type Locale } from './i18n.ts';
import { formatSum } from './format.ts';
import {withCyrillic,pickLocale,verbatim} from './uz-cyrl.ts';
import {isUzbek} from './i18n.ts';

/**
 * Order history and notifications in the customer's language. The domain keeps writing the Russian `text`
 * (`title`/`message`) for operators, exports and older clients; since 6 October 2026 customer-visible events also
 * carry `code` and `params` (soum amounts as numbers), rendered here in ru/uz/en with formatSum. Entries without a
 * code, or with one this module does not know, go through the legacy localizer of stored Russian strings.
 * Payments are simulated: a hold is never called charged money, and nothing here says money moved through a bank.
 */
export type HistoryParams = Record<string, number | string>;
type Coded = { code?: string; params?: HistoryParams };
type Values = { sum: (key: string) => string; text: (key: string) => string; num: (key: string) => number; has: (key: string) => boolean; title: () => string };
type Copy = Record<Locale, (v: Values) => string>;

class MissingParam extends Error {}
function values(params: HistoryParams | undefined, locale: Locale): Values {
  const p = params ?? {};
  const num = (key: string) => { const value = p[key]; if (typeof value !== 'number' || !Number.isFinite(value)) throw new MissingParam(key); return value; };
  const raw = (key: string) => { const value = p[key]; if (value === undefined || value === '') throw new MissingParam(key); return String(value); };
  // Uzbek Cyrillic is the Uzbek line transliterated: stored values (names, prices, codes) stay as written.
  const text = (key: string) => locale === 'oz' ? verbatim(raw(key)) : raw(key);
  return {
    num, text,
    sum: (key) => formatSum(num(key), locale),
    has: (key) => typeof p[key] === 'number' ? p[key] !== 0 : Boolean(p[key]),
    title: () => raw(locale === 'ru' ? 'titleRu' : isUzbek(locale) ? 'titleUz' : 'titleEn'),
  };
}
function render(table: Record<string, Copy>, item: Coded, locale: Locale): string | undefined {
  const copy = item.code ? table[item.code] : undefined;
  if (!copy) return undefined;
  try { return copy[locale](values(item.params, locale)); } catch (error) { if (error instanceof MissingParam) return undefined; throw error; }
}

export const pickupReadyCopy = withCyrillic({
  ru: 'Готов к выдаче',
  uz: 'Olib ketishga tayyor',
  en: 'Ready for pickup',
});
const pickupReadyDescription = withCyrillic({
  ru: () => 'Оператор Atlas отметил готовность к выдаче. Условия получения можно уточнить в поддержке.',
  uz: () => 'Atlas operatori topshirishga tayyorligini qayd etdi. Olish tafsilotlarini yordam xizmatidan so‘rashingiz mumkin.',
  en: () => 'Atlas marked the parcel as ready for pickup. Support can help with pickup details.',
});

const historyCopy: Record<string, Copy> = {
  'pickup-ready': pickupReadyDescription,
  'cancel-manual-refund': withCyrillic({
    ru: v => `Заказ отменён до выкупа. Возврат обработает администратор.${v.has('refund') ? ` На внутренний баланс возвращено ${v.sum('refund')}.` : ''}`,
    uz: v => `Buyurtma xariddan oldin bekor qilindi. Qaytarishni administrator ko‘rib chiqadi.${v.has('refund') ? ` Ichki balansga ${v.sum('refund')} qaytarildi.` : ''}`,
    en: v => `Order cancelled before purchase. An administrator will handle the refund.${v.has('refund') ? ` ${v.sum('refund')} was returned to the internal balance.` : ''}`,
  }),
  checkout: /*@__PURE__*/withCyrillic({
    ru: v => `Заказ оформлен в Atlas. Сумма ${v.sum('total')}.${v.has('fromBalance') ? ' Учтено из внутреннего баланса Atlas.' : ''}`,
    uz: v => `Buyurtma Atlasda rasmiylashtirildi. Summa ${v.sum('total')}.${v.has('fromBalance') ? ' Atlas ichki balansidan hisobga olindi.' : ''}`,
    en: v => `Order placed in Atlas. Total ${v.sum('total')}.${v.has('fromBalance') ? ' Accounted for from the Atlas internal balance.' : ''}`,
  }),
  // The stored text keeps the provider note for operators and older clients; the customer reads the status only.
  'checkout-manual': /*@__PURE__*/withCyrillic({
    ru:()=>'Заявка сохранена. Оператор уточнит сумму и способ оплаты.',
    uz:()=>'Ariza saqlandi. Operator summa va to‘lov usulini tekshiradi.',
    en:()=>'Request saved. An operator will verify the total and payment arrangement.',
  }),
  'payment-manual-recorded': /*@__PURE__*/withCyrillic({
    ru:()=>'Оператор Atlas записал отметку об оплате.',
    uz:()=>'Atlas operatori to‘lov qaydini yozdi.',
    en:()=>'The Atlas operator recorded a payment update.',
  }),
  'payment-recorded': /*@__PURE__*/withCyrillic({
    ru: () => 'Оплата отмечена.',
    uz: () => 'To‘lov belgilandi.',
    en: () => 'Payment recorded.',
  }),
  'payment-on-receipt': /*@__PURE__*/withCyrillic({
    ru: () => 'Оператор согласовал оплату при получении.',
    uz: () => 'Operator buyurtmani olganda to‘lashni belgiladi.',
    en: () => 'The operator arranged payment on receipt.',
  }),
  'payment-prepayment-required': /*@__PURE__*/withCyrillic({
    ru: () => 'Оператор восстановил оплату до выкупа.',
    uz: () => 'Operator xariddan oldingi to‘lovni qayta belgiladi.',
    en: () => 'The operator required payment before purchase again.',
  }),
  'store-hold': /*@__PURE__*/withCyrillic({
    ru: v => `Резерв на доставку магазина ${v.sum('hold')} держим отдельно, в сумму заказа он не входит. Фактическую доставку менеджер подтвердит у магазина.`,
    uz: v => `Do‘kon yetkazib berishi uchun ${v.sum('hold')} zaxira alohida turadi va buyurtma summasiga kirmaydi. Haqiqiy yetkazib berishni menejer do‘kondan tasdiqlaydi.`,
    en: v => `A store-delivery reserve of ${v.sum('hold')} is kept separately and is not part of the order total. A manager will confirm the actual delivery with the store.`,
  }),
  'customs-help': /*@__PURE__*/withCyrillic({
    ru: v => `Покупатель выбрал оплату таможни через Atlas: сбор ${v.sum('fee')} и предоплата пошлины ${v.sum('duty')} входят в сумму заказа. Остаток пошлины вернётся на баланс, доплата — только с согласия покупателя.`,
    uz: v => `Xaridor bojxona to‘lovini Atlas orqali tanladi: ${v.sum('fee')} xizmat haqi va ${v.sum('duty')} bojning oldindan to‘lovi buyurtma summasiga kiradi. Bojning qoldig‘i balansga qaytadi, qo‘shimcha to‘lov — faqat xaridor roziligi bilan.`,
    en: v => `The customer chose to have Atlas pay customs: the ${v.sum('fee')} fee and the ${v.sum('duty')} duty prepayment are part of the order total. Unused duty returns to the balance; any extra only with the customer’s consent.`,
  }),
  'insured': /*@__PURE__*/withCyrillic({
    ru: v => `Гарантия сохранности Atlas: ${v.sum('fee')} входит в сумму заказа.`,
    uz: v => `Atlas saqlash kafolati: ${v.sum('fee')} buyurtma summasiga kiradi.`,
    en: v => `Atlas safe-arrival guarantee: ${v.sum('fee')} is part of the order total.`,
  }),
  'parcel-services': /*@__PURE__*/withCyrillic({
    ru: v => `Услуги склада: ${v.sum('fee')} входят в сумму заказа.`,
    uz: v => `Ombor xizmatlari: ${v.sum('fee')} buyurtma summasiga kiradi.`,
    en: v => `Warehouse services: ${v.sum('fee')} are part of the order total.`,
  }),
  'promo': /*@__PURE__*/withCyrillic({
    ru: v => `Промокод ${v.text('code')}: скидка ${v.sum('discount')} с комиссии Atlas.`,
    uz: v => `${v.text('code')} promokodi: Atlas komissiyasidan ${v.sum('discount')} chegirma.`,
    en: v => `Promo code ${v.text('code')}: ${v.sum('discount')} off the Atlas fee.`,
  }),
  'source-price-changed': /*@__PURE__*/withCyrillic({
    ru: v => `Цена в магазине изменилась до оформления: ${v.text('from')} → ${v.text('to')} ${v.text('currency')}. Покупатель оформил заказ по новому расчёту.`,
    uz: v => `Do‘kondagi narx rasmiylashtirishdan oldin o‘zgardi: ${v.text('from')} → ${v.text('to')} ${v.text('currency')}. Xaridor buyurtmani yangi hisob bo‘yicha rasmiylashtirdi.`,
    en: v => `The store price changed before checkout: ${v.text('from')} → ${v.text('to')} ${v.text('currency')}. The customer placed the order at the new total.`,
  }),
  'source-shipping-changed': /*@__PURE__*/withCyrillic({
    ru: v => `Доставка магазина изменилась до оформления: ${v.text('from')} → ${v.text('to')} ${v.text('currency')}.`,
    uz: v => `Do‘kon yetkazib berishi rasmiylashtirishdan oldin o‘zgardi: ${v.text('from')} → ${v.text('to')} ${v.text('currency')}.`,
    en: v => `Store delivery changed before checkout: ${v.text('from')} → ${v.text('to')} ${v.text('currency')}.`,
  }),
  'store-shipping-over': /*@__PURE__*/withCyrillic({
    ru: v => `Менеджер подтвердил доставку магазина ${v.sum('actual')}. Это больше резерва ${v.sum('hold')}: нужно согласие покупателя на разницу ${v.sum('extra')}.`,
    uz: v => `Menejer do‘kon yetkazib berishini ${v.sum('actual')} deb tasdiqladi. Bu ${v.sum('hold')} zaxiradan ko‘p: ${v.sum('extra')} farq uchun xaridor roziligi kerak.`,
    en: v => `A manager confirmed store delivery at ${v.sum('actual')}. That is more than the ${v.sum('hold')} reserve: the customer’s consent is needed for the ${v.sum('extra')} difference.`,
  }),
  'store-shipping-within': /*@__PURE__*/withCyrillic({
    ru: v => `Менеджер подтвердил доставку магазина ${v.sum('actual')} в пределах резерва ${v.sum('hold')}.` + (v.has('released') ? ` Неиспользованная часть резерва ${v.sum('released')} освобождается.` : ''),
    uz: v => `Menejer do‘kon yetkazib berishini ${v.sum('actual')} deb tasdiqladi — ${v.sum('hold')} zaxira doirasida.` + (v.has('released') ? ` Zaxiraning ishlatilmagan qismi ${v.sum('released')} bo‘shatiladi.` : ''),
    en: v => `A manager confirmed store delivery at ${v.sum('actual')}, within the ${v.sum('hold')} reserve.` + (v.has('released') ? ` The unused ${v.sum('released')} of the reserve is released.` : ''),
  }),
  'store-shipping-extra-legacy': /*@__PURE__*/withCyrillic({
    ru: v => `Менеджер подтвердил доставку магазина. Требуется согласование доплаты ${v.sum('extra')}`,
    uz: v => `Menejer do‘kon yetkazib berishini tasdiqladi. ${v.sum('extra')} qo‘shimcha to‘lovni kelishish kerak.`,
    en: v => `A manager confirmed store delivery. An additional ${v.sum('extra')} needs approval.`,
  }),
  'store-shipping-refund-legacy': /*@__PURE__*/withCyrillic({
    ru: v => `Менеджер подтвердил доставку магазина. Возврат разницы: ${v.sum('refund')}`,
    uz: v => `Menejer do‘kon yetkazib berishini tasdiqladi. Farq: ${v.sum('refund')}.`,
    en: v => `A manager confirmed store delivery. Difference: ${v.sum('refund')}.`,
  }),
  // Older order whose cheaper store delivery found no (or only part of the) payment recorded: no refund is claimed.
  'store-shipping-partial-legacy': /*@__PURE__*/withCyrillic({
    ru: v => `Менеджер подтвердил доставку магазина. Она дешевле резерва на ${v.sum('refund')}; ` + (v.has('credited') ? `оплата по заказу записана не полностью — на внутренний баланс Atlas зачислено ${v.sum('credited')}.` : 'оплата по заказу не записана — на баланс ничего не зачислено.'),
    uz: v => `Menejer do‘kon yetkazib berishini tasdiqladi. U zaxiradan ${v.sum('refund')} arzonroq; ` + (v.has('credited') ? `buyurtma bo‘yicha to‘lov to‘liq qayd etilmagan — Atlas ichki balansiga ${v.sum('credited')} yozildi.` : 'buyurtma bo‘yicha to‘lov qayd etilmagan — balansga hech narsa yozilmadi.'),
    en: v => `A manager confirmed store delivery. It is ${v.sum('refund')} below the reserve; ` + (v.has('credited') ? `only part of the payment is recorded for the order — ${v.sum('credited')} was credited to the Atlas internal balance.` : 'no payment is recorded for the order, so nothing was credited to the balance.'),
  }),
  'store-shipping-extra-approved': /*@__PURE__*/withCyrillic({
    ru: v => `Доплата за доставку магазина ${v.sum('extra')} отмечена.`,
    uz: v => `Do‘kon yetkazib berishi uchun ${v.sum('extra')} qo‘shimcha to‘lov belgilandi.`,
    en: v => `Extra payment of ${v.sum('extra')} for store delivery recorded.`,
  }),
  'customs-duty-over': /*@__PURE__*/withCyrillic({
    ru: v => `Таможня начислила пошлину ${v.sum('actual')}. Это больше предоплаты ${v.sum('estimated')}: нужно согласие покупателя на разницу ${v.sum('extra')}.`,
    uz: v => `Bojxona ${v.sum('actual')} boj hisobladi. Bu ${v.sum('estimated')} oldindan to‘lovdan ko‘p: ${v.sum('extra')} farq uchun xaridor roziligi kerak.`,
    en: v => `Customs charged ${v.sum('actual')} duty. That is more than the ${v.sum('estimated')} prepayment: the customer’s consent is needed for the ${v.sum('extra')} difference.`,
  }),
  'customs-duty-paid': /*@__PURE__*/withCyrillic({
    ru: v => `В Atlas учтено начисление пошлины ${v.sum('actual')}.` + (v.has('refund') ? ` На внутренний баланс зачислено ${v.sum('refund')}.` : ''),
    uz: v => `Atlasda ${v.sum('actual')} boj hisoblangani qayd etildi.` + (v.has('refund') ? ` Ichki balansga ${v.sum('refund')} qo‘shildi.` : ''),
    en: v => `Atlas recorded the ${v.sum('actual')} duty assessment.` + (v.has('refund') ? ` ${v.sum('refund')} was credited to the internal balance.` : ''),
  }),
  'customs-extra-approved': /*@__PURE__*/withCyrillic({
    ru: v => `Покупатель согласовал доплату пошлины ${v.sum('extra')}.`,
    uz: v => `Xaridor ${v.sum('extra')} qo‘shimcha boj to‘loviga rozilik berdi.`,
    en: v => `The customer approved the additional duty of ${v.sum('extra')}.`,
  }),
  'parcel-extra': /*@__PURE__*/withCyrillic({
    ru: v => `Взвешивание завершено. Требуется согласование доплаты ${v.sum('extra')}`,
    uz: v => `Tortish yakunlandi. ${v.sum('extra')} qo‘shimcha to‘lovni kelishish kerak.`,
    en: v => `Weighing complete. An additional ${v.sum('extra')} needs approval.`,
  }),
  'parcel-weighed': /*@__PURE__*/withCyrillic({
    ru: v => `Взвешивание завершено. Возврат остатка: ${v.sum('refund')}`,
    uz: v => `Tortish yakunlandi. Qoldiq: ${v.sum('refund')}.`,
    en: v => `Weighing complete. Remainder: ${v.sum('refund')}.`,
  }),
  'extra-approved': /*@__PURE__*/withCyrillic({
    ru: v => `Доплата ${v.sum('extra')} отмечена.`,
    uz: v => `${v.sum('extra')} qo‘shimcha to‘lov belgilandi.`,
    en: v => `Extra payment of ${v.sum('extra')} recorded.`,
  }),
  'cancel-refund': /*@__PURE__*/withCyrillic({
    ru: v => `Заказ отменён до выкупа. Сумма ${v.sum('refund')} учтена на внутреннем балансе Atlas; банковский перевод не выполнялся.`,
    uz: v => `Buyurtma xariddan oldin bekor qilindi. ${v.sum('refund')} Atlas ichki balansida qayd etildi; bank o‘tkazmasi bajarilmadi.`,
    en: v => `Order cancelled before purchase. ${v.sum('refund')} was recorded in the Atlas internal balance; no bank transfer was made.`,
  }),
  'cancel-unpaid': /*@__PURE__*/withCyrillic({
    ru: () => 'Заказ отменён до оплаты. Списаний не было.',
    uz: () => 'Buyurtma to‘lovdan oldin bekor qilindi. Pul yechilmagan.',
    en: () => 'Order cancelled before payment. Nothing was charged.',
  }),
  'cancel-by-operator': /*@__PURE__*/withCyrillic({
    ru: v => `Заказ отменён оператором${v.has('reason') ? `: ${v.text('reason')}` : ''}.`,
    uz: v => `Buyurtma operator tomonidan bekor qilindi${v.has('reason') ? `: ${v.text('reason')}` : ''}.`,
    en: v => `An operator cancelled the order${v.has('reason') ? `: ${v.text('reason')}` : ''}.`,
  }),
  'cancel-by-staff': /*@__PURE__*/withCyrillic({
    ru: v => `Заказ отменён оператором по просьбе покупателя${v.has('reason') ? `: ${v.text('reason')}` : ''}.`,
    uz: v => `Buyurtma xaridorning iltimosiga ko‘ra operator tomonidan bekor qilindi${v.has('reason') ? `: ${v.text('reason')}` : ''}.`,
    en: v => `An operator cancelled the order at the customer’s request${v.has('reason') ? `: ${v.text('reason')}` : ''}.`,
  }),
  'tracking-added': /*@__PURE__*/withCyrillic({
    ru: v => `Добавлен трек-номер ${v.text('tracking')}.`,
    uz: v => `Kuzatuv raqami qo‘shildi: ${v.text('tracking')}.`,
    en: v => `Tracking number added: ${v.text('tracking')}.`,
  }),
  'service-requested': /*@__PURE__*/withCyrillic({
    ru: v => `Клиент запросил услугу склада «${v.title()}»; оператор проверит выполнимость и отправит стоимость на согласование.`,
    uz: v => `Mijoz «${v.title()}» ombor xizmatini so‘radi; operator bajarish imkonini tekshirib, narxni kelishuvga yuboradi.`,
    en: v => `The customer requested the “${v.title()}” warehouse service; an operator will check feasibility and send the price for approval.`,
  }),
  'service-done': /*@__PURE__*/withCyrillic({
    ru: v => `Склад отметил услугу «${v.title()}» выполненной.`,
    uz: v => `Ombor «${v.title()}» xizmatini bajarilgan deb belgiladi.`,
    en: v => `The warehouse marked the “${v.title()}” service as done.`,
  }),
  'service-declined': /*@__PURE__*/withCyrillic({
    ru: v => `Оператор отклонил услугу «${v.title()}»: ${v.text('reason')}${v.has('refund') ? `. Оплата услуги ${v.sum('refund')} возвращена на баланс Atlas.` : ''}`,
    uz: v => `Operator «${v.title()}» xizmatini rad etdi: ${v.text('reason')}${v.has('refund') ? `. Xizmat uchun ${v.sum('refund')} Atlas balansiga qaytarildi.` : ''}`,
    en: v => `An operator declined the “${v.title()}” service: ${v.text('reason')}${v.has('refund') ? `. The ${v.sum('refund')} paid for it is back on the Atlas balance.` : ''}`,
  }),
  'claim-submitted': /*@__PURE__*/withCyrillic({
    ru: v => `Покупатель сообщил о ${v.text('kind') === 'loss' ? 'утере' : 'порче'} посылки. Возмещение до ${v.sum('limit')}.`,
    uz: v => `Xaridor posilka ${v.text('kind') === 'loss' ? 'yo‘qolgani' : 'shikastlangani'} haqida xabar berdi. Qoplash ${v.sum('limit')} gacha.`,
    en: v => `The customer reported the parcel ${v.text('kind') === 'loss' ? 'lost' : 'damaged'}. Compensation up to ${v.sum('limit')}.`,
  }),
  'claim-approved': /*@__PURE__*/withCyrillic({
    ru: v => `Претензия одобрена: ${v.sum('amount')} зачислено на баланс.`,
    uz: v => `Da’vo qondirildi: ${v.sum('amount')} balansga o‘tkazildi.`,
    en: v => `Claim approved: ${v.sum('amount')} credited to the balance.`,
  }),
  'claim-declined': /*@__PURE__*/withCyrillic({
    ru: v => `Претензия отклонена: ${v.text('reason')}`,
    uz: v => `Da’vo rad etildi: ${v.text('reason')}`,
    en: v => `Claim declined: ${v.text('reason')}`,
  }),
  'extra-charge-requested': /*@__PURE__*/withCyrillic({
    ru: v => `Оператор выставил счёт на доплату ${v.sum('amount')}: ${v.text('reason')}`,
    uz: v => `Operator ${v.sum('amount')} qo‘shimcha to‘lov hisobini yubordi: ${v.text('reason')}`,
    en: v => `An operator issued an extra invoice for ${v.sum('amount')}: ${v.text('reason')}`,
  }),
  'extra-charge-paid': /*@__PURE__*/withCyrillic({
    ru: v => `Доплата ${v.sum('amount')} отмечена.`,
    uz: v => `${v.sum('amount')} qo‘shimcha to‘lov belgilandi.`,
    en: v => `Extra payment of ${v.sum('amount')} recorded.`,
  }),
  'extra-charge-cancelled': /*@__PURE__*/withCyrillic({
    ru: v => `Счёт на доплату ${v.sum('amount')} отменён оператором.`,
    uz: v => `${v.sum('amount')} qo‘shimcha to‘lov hisobi operator tomonidan bekor qilindi.`,
    en: v => `The ${v.sum('amount')} extra invoice was withdrawn by an operator.`,
  }),
  'change-requested': /*@__PURE__*/withCyrillic({
    ru: v => `Запрошено согласование: ${v.text('title')}.`,
    uz: v => `Kelishuv so‘raldi: ${v.text('title')}.`,
    en: v => `Approval requested: ${v.text('title')}.`,
  }),
  'change-approved': /*@__PURE__*/withCyrillic({
    ru: v => `Покупатель подтвердил: ${v.text('title')}.`,
    uz: v => `Xaridor tasdiqladi: ${v.text('title')}.`,
    en: v => `The customer approved: ${v.text('title')}.`,
  }),
  'change-declined': /*@__PURE__*/withCyrillic({
    ru: v => `Покупатель отклонил: ${v.text('title')}.`,
    uz: v => `Xaridor rad etdi: ${v.text('title')}.`,
    en: v => `The customer declined: ${v.text('title')}.`,
  }),
};
const statusName = (locale: Locale, v: Values) => { const name = localizedStatuses(locale)[v.num('status')]; if (!name) throw new MissingParam('status'); return name; };
historyCopy.status = /*@__PURE__*/withCyrillic({ ru: v => statusName('ru', v), uz: v => statusName('uz', v), en: v => statusName('en', v) });
// "Таможня" and "В Ташкенте" (1 November 2026): the operator's mark on a parcel already on its way (domain.ts parcelStageOf).
const stageName = (locale: Locale, v: Values) => { const name = localizedParcelStages(locale)[v.num('stage')]; if (!name) throw new MissingParam('stage'); return name; };
historyCopy['parcel-stage'] = /*@__PURE__*/withCyrillic({ ru: v => stageName('ru', v), uz: v => stageName('uz', v), en: v => stageName('en', v) });

const noticeTitles: Record<string, Record<Locale, string>> = {
  approval: /*@__PURE__*/withCyrillic({ ru: 'Нужна доплата за доставку магазина', uz: 'Do‘kon yetkazib berishi uchun qo‘shimcha to‘lov kerak', en: 'Extra payment needed for store delivery' }),
  storeDone: /*@__PURE__*/withCyrillic({ ru: 'Доставка магазина уточнена', uz: 'Do‘kon yetkazib berishi aniqlandi', en: 'Store delivery confirmed' }),
  duty: /*@__PURE__*/withCyrillic({ ru: 'Нужна доплата пошлины', uz: 'Boj uchun qo‘shimcha to‘lov kerak', en: 'Extra duty payment needed' }),
  dutyPaid: /*@__PURE__*/withCyrillic({ ru: 'Начисление пошлины учтено', uz: 'Boj hisoblangani qayd etildi', en: 'Duty assessment recorded' }),
  extra: /*@__PURE__*/withCyrillic({ ru: 'Нужна доплата за доставку', uz: 'Yetkazib berish uchun qo‘shimcha to‘lov kerak', en: 'Extra delivery payment needed' }),
  weighed: /*@__PURE__*/withCyrillic({ ru: 'Посылка взвешена', uz: 'Jo‘natma tortildi', en: 'Parcel weighed' }),
  cancelled: /*@__PURE__*/withCyrillic({ ru: 'Заказ отменён', uz: 'Buyurtma bekor qilindi', en: 'Order cancelled' }),
};
type NoticeCopy = { title: Record<Locale, string> | Copy; message: Copy };
const noticeCopy: Record<string, NoticeCopy> = {
  'order-cancelled-by-operator': { title: noticeTitles.cancelled, message: /*@__PURE__*/withCyrillic({
    ru: v => `«${v.text('product')}» отменён оператором.${v.has('refund') ? ` Сумма ${v.sum('refund')} учтена на внутреннем балансе Atlas.` : v.has('manual') ? ' Возврат оформит администратор.' : ''}`,
    uz: v => `«${v.text('product')}» operator tomonidan bekor qilindi.${v.has('refund') ? ` ${v.sum('refund')} Atlas ichki balansida qayd etildi.` : v.has('manual') ? ' Qaytarishni administrator rasmiylashtiradi.' : ''}`,
    en: v => `“${v.text('product')}” was cancelled by an operator.${v.has('refund') ? ` ${v.sum('refund')} was recorded in the Atlas internal balance.` : v.has('manual') ? ' An administrator will arrange the refund.' : ''}`,
  }) },
  'order-cancelled-by-staff': { title: noticeTitles.cancelled, message: /*@__PURE__*/withCyrillic({
    ru: v => `«${v.text('product')}» отменён по вашей просьбе.${v.has('refund') ? ` Сумма ${v.sum('refund')} учтена на внутреннем балансе Atlas.` : v.has('manual') ? ' Возврат оформит администратор.' : ''}`,
    uz: v => `«${v.text('product')}» iltimosingizga ko‘ra bekor qilindi.${v.has('refund') ? ` ${v.sum('refund')} Atlas ichki balansida qayd etildi.` : v.has('manual') ? ' Qaytarishni administrator rasmiylashtiradi.' : ''}`,
    en: v => `“${v.text('product')}” was cancelled at your request.${v.has('refund') ? ` ${v.sum('refund')} was recorded in the Atlas internal balance.` : v.has('manual') ? ' An administrator will arrange the refund.' : ''}`,
  }) },
  'store-shipping-over': { title: noticeTitles.approval, message: /*@__PURE__*/withCyrillic({
    ru: v => `Фактическая стоимость доставки магазина — ${v.sum('actual')}, это больше резерва ${v.sum('hold')}. Откройте заказ и доплатите ${v.sum('extra')}.`,
    uz: v => `Do‘kon yetkazib berishining haqiqiy narxi ${v.sum('actual')} — bu ${v.sum('hold')} zaxiradan ko‘p. Buyurtmani oching va ${v.sum('extra')} qo‘shimcha to‘lang.`,
    en: v => `The store’s actual delivery of ${v.sum('actual')} is above the ${v.sum('hold')} reserve. Open the order and pay ${v.sum('extra')} extra.`,
  }) },
  'store-shipping-within': { title: noticeTitles.storeDone, message: /*@__PURE__*/withCyrillic({
    ru: v => `Фактическая стоимость доставки магазина — ${v.sum('actual')}, это в пределах резерва ${v.sum('hold')}.`,
    uz: v => `Do‘kon yetkazib berishining haqiqiy narxi ${v.sum('actual')} — bu ${v.sum('hold')} zaxira doirasida.`,
    en: v => `The store’s actual delivery of ${v.sum('actual')} is within the ${v.sum('hold')} reserve.`,
  }) },
  'store-shipping-extra-legacy': { title: noticeTitles.approval, message: /*@__PURE__*/withCyrillic({
    ru: v => `Менеджер уточнил стоимость. Откройте заказ и доплатите ${v.sum('extra')}.`,
    uz: v => `Menejer narxni aniqladi. Buyurtmani oching va ${v.sum('extra')} qo‘shimcha to‘lang.`,
    en: v => `A manager confirmed the cost. Open the order and pay ${v.sum('extra')} extra.`,
  }) },
  'store-shipping-refund-legacy': { title: noticeTitles.storeDone, message: /*@__PURE__*/withCyrillic({
    ru: v => `Разница ${v.sum('credited')} учтена на внутреннем балансе Atlas. Банковский перевод не выполнялся.`,
    uz: v => `${v.sum('credited')} farq Atlas ichki balansida qayd etildi. Bank o‘tkazmasi bajarilmadi.`,
    en: v => `The ${v.sum('credited')} difference was recorded in the Atlas internal balance. No bank transfer was made.`,
  }) },
  'store-shipping-unpaid-legacy': { title: noticeTitles.storeDone, message: /*@__PURE__*/withCyrillic({
    ru: () => 'Доставка магазина дешевле резерва. Заказ ещё не был оплачен — возвращать нечего.',
    uz: () => 'Do‘kon yetkazib berishi zaxiradan arzonroq. Buyurtma hali to‘lanmagan — qaytariladigan narsa yo‘q.',
    en: () => 'Store delivery cost less than the reserve. The order was not paid yet, so there is nothing to return.',
  }) },
  'store-shipping-match-legacy': { title: noticeTitles.storeDone, message: /*@__PURE__*/withCyrillic({
    ru: () => 'Стоимость совпала с резервом заказа.',
    uz: () => 'Narx buyurtma zaxirasiga teng chiqdi.',
    en: () => 'The cost matched the order reserve.',
  }) },
  'customs-duty-over': { title: noticeTitles.duty, message: /*@__PURE__*/withCyrillic({
    ru: v => `Таможня начислила пошлину ${v.sum('actual')} — это больше предоплаты ${v.sum('estimated')}. Откройте заказ и доплатите ${v.sum('extra')}.`,
    uz: v => `Bojxona ${v.sum('actual')} hisobladi, bu ${v.sum('estimated')} oldindan to‘lovdan ko‘p. Buyurtmani oching va ${v.sum('extra')} qo‘shimcha to‘lang.`,
    en: v => `Customs assessed ${v.sum('actual')} in duty, above the ${v.sum('estimated')} prepayment. Open the order and pay ${v.sum('extra')} extra.`,
  }) },
  'customs-duty-refund': { title: noticeTitles.dutyPaid, message: /*@__PURE__*/withCyrillic({
    ru: v => `Остаток предоплаты пошлины ${v.sum('refund')} учтён на внутреннем балансе Atlas. Банковский перевод не выполнялся.`,
    uz: v => `Boj oldindan to‘lovining qoldig‘i ${v.sum('refund')} Atlas ichki balansida qayd etildi. Bank o‘tkazmasi bajarilmadi.`,
    en: v => `The remaining ${v.sum('refund')} of the duty prepayment was recorded in the Atlas internal balance. No bank transfer was made.`,
  }) },
  'customs-duty-match': { title: noticeTitles.dutyPaid, message: /*@__PURE__*/withCyrillic({
    ru: v => `Начисление ${v.sum('actual')} сохранено в заказе.`,
    uz: v => `${v.sum('actual')} hisoblangan boj buyurtmada saqlandi.`,
    en: v => `The ${v.sum('actual')} assessment was saved in the order.`,
  }) },
  'parcel-extra': { title: noticeTitles.extra, message: /*@__PURE__*/withCyrillic({
    ru: v => `Посылка тяжелее расчёта: нужна доплата ${v.sum('extra')}. Откройте заказ и доплатите.`,
    uz: v => `Posilka hisobdan og‘irroq: ${v.sum('extra')} qo‘shimcha to‘lov kerak. Buyurtmani oching va qo‘shimcha to‘lang.`,
    en: v => `The parcel is heavier than estimated: ${v.sum('extra')} extra is needed. Open the order and pay the difference.`,
  }) },
  'parcel-refund': { title: noticeTitles.weighed, message: /*@__PURE__*/withCyrillic({
    ru: v => `Остаток ${v.sum('refund')} учтён на внутреннем балансе Atlas. Банковский перевод не выполнялся.`,
    uz: v => `Qoldiq ${v.sum('refund')} Atlas ichki balansida qayd etildi. Bank o‘tkazmasi bajarilmadi.`,
    en: v => `The remaining ${v.sum('refund')} was recorded in the Atlas internal balance. No bank transfer was made.`,
  }) },
  'parcel-weighed': { title: noticeTitles.weighed, message: /*@__PURE__*/withCyrillic({
    ru: () => 'Фактическая стоимость доставки подтверждена.',
    uz: () => 'Yetkazib berishning haqiqiy narxi tasdiqlandi.',
    en: () => 'The actual delivery cost is confirmed.',
  }) },
  'tracking-added': { title: /*@__PURE__*/withCyrillic({ ru: 'Добавлен трек-номер', uz: 'Kuzatuv raqami qo‘shildi', en: 'Tracking number added' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `${v.text('carrier')}: ${v.text('tracking')}`, uz: v => `${v.text('carrier')}: ${v.text('tracking')}`, en: v => `${v.text('carrier')}: ${v.text('tracking')}`,
  }) },
  'service-requested': { title: /*@__PURE__*/withCyrillic({ ru: 'Запрос передан оператору', uz: 'So‘rov operatorga yuborildi', en: 'Request sent to an operator' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `${v.title()}. Оператор подтвердит цену и выполнимость до начала работы.`,
    uz: v => `${v.title()}. Operator narx va bajarish imkonini ish boshlanishidan oldin tasdiqlaydi.`,
    en: v => `${v.title()}. An operator confirms the price and feasibility before the work starts.`,
  }) },
  'service-done': { title: /*@__PURE__*/withCyrillic({ ru: 'Услуга выполнена', uz: 'Xizmat bajarildi', en: 'Service done' }), message: /*@__PURE__*/withCyrillic({ ru: v => v.title(), uz: v => v.title(), en: v => v.title() }) },
  'service-declined': { title: /*@__PURE__*/withCyrillic({ ru: 'Услуга недоступна', uz: 'Xizmat mavjud emas', en: 'Service unavailable' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `${v.title()}: ${v.text('reason')}${v.has('refund') ? ` Возвращено на баланс: ${v.sum('refund')}.` : ''}`, uz: v => `${v.title()}: ${v.text('reason')}${v.has('refund') ? ` Balansga qaytarildi: ${v.sum('refund')}.` : ''}`, en: v => `${v.title()}: ${v.text('reason')}${v.has('refund') ? ` Returned to the balance: ${v.sum('refund')}.` : ''}`,
  }) },
  'claim-submitted': { title: /*@__PURE__*/withCyrillic({ ru: 'Претензия принята', uz: 'Da’vo qabul qilindi', en: 'Claim received' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `Проверим и ответим. Возмещение — до ${v.sum('limit')}.`,
    uz: v => `Tekshirib javob beramiz. Qoplash — ${v.sum('limit')} gacha.`,
    en: v => `We will check and reply. Compensation up to ${v.sum('limit')}.`,
  }) },
  'claim-approved': { title: /*@__PURE__*/withCyrillic({ ru: 'Возмещение зачислено', uz: 'Qoplash o‘tkazildi', en: 'Compensation credited' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `${v.sum('amount')} — на ваш баланс в Atlas.`,
    uz: v => `${v.sum('amount')} — Atlasdagi balansingizga.`,
    en: v => `${v.sum('amount')} to your Atlas balance.`,
  }) },
  'claim-declined': { title: /*@__PURE__*/withCyrillic({ ru: 'Претензия отклонена', uz: 'Da’vo rad etildi', en: 'Claim declined' }), message: /*@__PURE__*/withCyrillic({
    ru: v => v.text('reason'), uz: v => v.text('reason'), en: v => v.text('reason'),
  }) },
  'extra-charge-requested': { title: /*@__PURE__*/withCyrillic({ ru: 'Нужна доплата по заказу', uz: 'Buyurtma bo‘yicha qo‘shimcha to‘lov kerak', en: 'Extra payment needed' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `${v.sum('amount')} · ${v.text('reason')}`, uz: v => `${v.sum('amount')} · ${v.text('reason')}`, en: v => `${v.sum('amount')} · ${v.text('reason')}`,
  }) },
  'extra-charge-paid': { title: /*@__PURE__*/withCyrillic({ ru: 'Доплата отмечена', uz: 'Qo‘shimcha to‘lov belgilandi', en: 'Extra payment recorded' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `${v.sum('amount')}.`, uz: v => `${v.sum('amount')}.`, en: v => `${v.sum('amount')}.`,
  }) },
  'pickup-ready': { title: pickupReadyCopy, message: pickupReadyDescription },
  'payment-manual-recorded': { title: withCyrillic({ ru: 'Оплата подтверждена Atlas', uz: 'To‘lovni Atlas tasdiqladi', en: 'Payment confirmed by Atlas' }), message: withCyrillic({
    ru: v => v.has('batchId') ? `Заявка ${v.text('batchId')} · ${v.sum('amount')}` : 'Оплата отмечена в Atlas.',
    uz: v => v.has('batchId') ? `Ariza ${v.text('batchId')} · ${v.sum('amount')}` : 'To‘lov Atlasda qayd etildi.',
    en: v => v.has('batchId') ? `Order ${v.text('batchId')} · ${v.sum('amount')}` : 'Payment recorded in Atlas.',
  }) },
  'payment-recorded': { title: /*@__PURE__*/withCyrillic({ ru: 'Оплата отмечена', uz: 'To‘lov belgilandi', en: 'Payment recorded' }), message: /*@__PURE__*/withCyrillic({
    ru: () => 'Дальше — выкуп в магазине.',
    uz: () => 'Keyingi — do‘kondan xarid.',
    en: () => 'Next — purchase at the store.',
  }) },
  'extra-charge-cancelled': { title: /*@__PURE__*/withCyrillic({ ru: 'Доплата отменена', uz: 'Qo‘shimcha to‘lov bekor qilindi', en: 'Extra payment withdrawn' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `Счёт на ${v.sum('amount')} больше не нужно оплачивать.`,
    uz: v => `${v.sum('amount')} hisobini endi to‘lash shart emas.`,
    en: v => `The ${v.sum('amount')} invoice no longer needs paying.`,
  }) },
  'change-requested': { title: /*@__PURE__*/withCyrillic({ ru: 'Нужно ваше решение', uz: 'Qaroringiz kerak', en: 'Your decision is needed' }), message: /*@__PURE__*/withCyrillic({
    ru: v => `${v.text('title')}${v.has('delta') ? ` · изменение ${v.sum('delta')}` : ''}.`,
    uz: v => `${v.text('title')}${v.has('delta') ? ` · o‘zgarish ${v.sum('delta')}` : ''}.`,
    en: v => `${v.text('title')}${v.has('delta') ? ` · change ${v.sum('delta')}` : ''}.`,
  }) },
  'change-approved': { title: /*@__PURE__*/withCyrillic({ ru: 'Изменение подтверждено', uz: 'O‘zgarish tasdiqlandi', en: 'Change approved' }), message: /*@__PURE__*/withCyrillic({ ru: v => v.text('title'), uz: v => v.text('title'), en: v => v.text('title') }) },
  'change-declined': { title: /*@__PURE__*/withCyrillic({ ru: 'Изменение отклонено', uz: 'O‘zgarish rad etildi', en: 'Change declined' }), message: /*@__PURE__*/withCyrillic({ ru: v => v.text('title'), uz: v => v.text('title'), en: v => v.text('title') }) },
  status: { title: /*@__PURE__*/withCyrillic({ ru: 'Статус заказа изменён', uz: 'Buyurtma holati o‘zgardi', en: 'Order status changed' }), message: historyCopy.status },
  // One notice for the whole parcel; the message says what the stage means for the buyer, nothing is promised by date.
  'parcel-stage': { title: /*@__PURE__*/withCyrillic({
    ru: v => `Посылка: ${stageName('ru', v)}`,
    uz: v => `Posilka: ${stageName('uz', v)}`,
    en: v => `Parcel: ${stageName('en', v)}`,
  }), message: /*@__PURE__*/withCyrillic({
    ru: v => v.num('stage') === 5 ? 'Посылка проходит таможенное оформление в Узбекистане. Следующий этап — Ташкент.' : v.num('stage') === 6 ? 'Посылка в Ташкенте. Atlas сообщит о следующем шаге.' : stageName('ru', v),
    uz: v => v.num('stage') === 5 ? 'Posilka O‘zbekistonda bojxona rasmiylashtiruvidan o‘tmoqda. Keyingi bosqich — Toshkent.' : v.num('stage') === 6 ? 'Posilka Toshkentda. Atlas keyingi qadam haqida xabar beradi.' : stageName('uz', v),
    en: v => v.num('stage') === 5 ? 'The parcel is going through customs in Uzbekistan. Next stage: Tashkent.' : v.num('stage') === 6 ? 'The parcel is in Tashkent. Atlas will share the next step.' : stageName('en', v),
  }) },
  // An action notice of its own (Telegram marks it "Нужно ваше действие"); it names no one.
  'passport-needed': { title: /*@__PURE__*/withCyrillic({ ru: 'Нужен паспорт получателя', uz: 'Qabul qiluvchining pasporti kerak', en: 'Recipient’s passport needed' }), message: /*@__PURE__*/withCyrillic({
    ru: () => 'Добавьте паспорт получателя: он нужен для таможенной декларации до отправки посылки.',
    uz: () => 'Qabul qiluvchining pasportini qo‘shing: u posilka jo‘natilishidan oldin bojxona deklaratsiyasi uchun kerak.',
    en: () => 'Add the recipient’s passport: customs needs it for the declaration before the parcel ships.',
  }) },
  // The subject the customer wrote; the answer itself stays in the account.
  'support-answered': { title: /*@__PURE__*/withCyrillic({ ru: 'Поддержка ответила', uz: 'Yordam xizmati javob berdi', en: 'Support replied' }), message: /*@__PURE__*/withCyrillic({ ru: v => v.text('subject'), uz: v => v.text('subject'), en: v => v.text('subject') }) },
};

/** Fixed Russian strings stored by earlier and current versions, in every language. */
export const legacyStoredCopy: Record<string, Record<Locale, string>> = {
  // The balance page's line for an order paid from the balance (14.10.2026: says what happened, as the other lines do).
  "Оплата заказа из внутреннего баланса Atlas": /*@__PURE__*/withCyrillic({
    ru: "Оплата заказа с баланса Atlas",
    uz: "Buyurtma uchun Atlas balansidan to‘lov",
    en: "Order payment from the Atlas balance",
  }),
  "Статус оплаты записан в Atlas; провайдер не подключён": /*@__PURE__*/withCyrillic({
    ru: "Отметка оплаты записана в Atlas; провайдер не подключён",
    uz: "To‘lov holati Atlasda qayd etildi; provayder ulanmagan",
    en: "Payment status recorded in Atlas; provider not connected",
  }),
  "Статус оплаты отмечен в Atlas. Платёжный провайдер не подтвердил списание.": /*@__PURE__*/withCyrillic({
    ru: "Статус отмечен в Atlas; провайдер не подтвердил списание.",
    uz: "Holat Atlasda qayd etildi; provayder pul yechilishini tasdiqlamadi.",
    en: "Status recorded in Atlas; the provider did not confirm a charge.",
  }),
  "Статус оплаты обновлён в Atlas": /*@__PURE__*/withCyrillic({
    ru: "Статус оплаты записан в Atlas",
    uz: "To‘lov holati Atlasda qayd etildi",
    en: "Payment status recorded in Atlas",
  }),
  "Платёжный провайдер не подключён: списания и банковского подтверждения нет.": /*@__PURE__*/withCyrillic({
    ru: "Платёжный провайдер не подключён: списания и банковского подтверждения нет.",
    uz: "To‘lov provayderi ulanmagan: pul yechilmagan va bank tasdig‘i yo‘q.",
    en: "No payment provider is connected; no charge or bank confirmation exists.",
  }),
  "Черновик декларации подготовлен": /*@__PURE__*/withCyrillic({
    ru: "Черновик декларации сохранён в Atlas",
    uz: "Deklaratsiya qoralamasi Atlasda saqlandi",
    en: "Declaration draft saved in Atlas",
  }),
  "Разница учтена на внутреннем балансе Atlas. Банковский перевод не выполнялся.": /*@__PURE__*/withCyrillic({
    ru: "Разница учтена на внутреннем балансе Atlas. Банковский перевод не выполнялся.",
    uz: "Farq Atlas ichki balansida qayd etildi. Bank o‘tkazmasi bajarilmadi.",
    en: "The difference was recorded in the Atlas internal balance. No bank transfer was made.",
  }),
  "Остаток учтён на внутреннем балансе Atlas. Банковский перевод не выполнялся.": /*@__PURE__*/withCyrillic({
    ru: "Остаток учтён на внутреннем балансе Atlas. Банковский перевод не выполнялся.",
    uz: "Qoldiq Atlas ichki balansida qayd etildi. Bank o‘tkazmasi bajarilmadi.",
    en: "The remainder was recorded in the Atlas internal balance. No bank transfer was made.",
  }),
  "Заказ отменён до выкупа. Сумма учтена на внутреннем балансе Atlas; банковский перевод не выполнялся.": /*@__PURE__*/withCyrillic({
    ru: "Заказ отменён до выкупа. Сумма учтена на внутреннем балансе Atlas; банковский перевод не выполнялся.",
    uz: "Buyurtma xariddan oldin bekor qilindi. Summa Atlas ichki balansida qayd etildi; bank o‘tkazmasi bajarilmadi.",
    en: "Order cancelled before purchase. The amount was recorded in the Atlas internal balance; no bank transfer was made.",
  }),
  "Заказ отменён до оплаты. Списаний не было.": /*@__PURE__*/withCyrillic({
    ru: "Заказ отменён до оплаты. Списаний не было.",
    uz: "Buyurtma to‘lovdan oldin bekor qilindi. Pul yechilmagan.",
    en: "Order cancelled before payment. Nothing was charged.",
  }),
  "Оплата заказа демобалансом": /*@__PURE__*/withCyrillic({
    ru: "Оплата заказа с баланса Atlas",
    uz: "Buyurtma uchun Atlas balansidan to‘lov",
    en: "Order payment from the Atlas balance",
  }),
  "Тестовая оплата по платёжной ссылке": /*@__PURE__*/withCyrillic({
    ru: "Отметка оплаты записана в Atlas",
    uz: "To‘lov holati Atlasda qayd etildi",
    en: "Payment status recorded in Atlas",
  }),
  "Тестовый платёж подтверждён. Реального списания не было.": /*@__PURE__*/withCyrillic({
    ru: "В Atlas записана отметка; платёж провайдером не подтверждён и деньги не списывались.",
    uz: "Atlasda qayd yozildi; to‘lov provayder tomonidan tasdiqlanmagan va pul yechilmagan.",
    en: "Recorded in Atlas; not confirmed by a payment provider and no money was charged.",
  }),
  "Предрелизный платёж принят в тестовом режиме. Реального списания не было.": /*@__PURE__*/withCyrillic({
    ru: "Статус записан в Atlas. Платёжный провайдер не подключён, деньги не списывались.",
    uz: "Holat Atlasda qayd etildi. To‘lov provayderi ulanmagan, pul yechilmagan.",
    en: "Status recorded in Atlas. No payment provider is connected and no money was charged.",
  }),
  "Оплата подтверждена": /*@__PURE__*/withCyrillic({
    ru: "Статус оплаты записан в Atlas",
    uz: "To‘lov holati Atlasda qayd etildi",
    en: "Payment status recorded in Atlas",
  }),
  "Тестовая декларация подготовлена": /*@__PURE__*/withCyrillic({
    ru: "Предпросмотр декларации сохранён в Atlas",
    uz: "Deklaratsiya ko‘rib chiqish uchun Atlasda saqlandi",
    en: "Declaration preview saved in Atlas",
  }),
  "Разница с резервом возвращена на демобаланс.": /*@__PURE__*/withCyrillic({
    ru: "Разница учтена во внутреннем балансе Atlas; перевод не выполнялся.",
    uz: "Farq Atlas ichki balansida qayd etildi; pul o‘tkazilmadi.",
    en: "The difference was recorded in the Atlas internal balance; no transfer was made.",
  }),
  "Остаток доставки возвращён на демобаланс.": /*@__PURE__*/withCyrillic({
    ru: "Остаток доставки учтён во внутреннем балансе Atlas; перевод не выполнялся.",
    uz: "Yetkazib berish qoldig‘i Atlas ichki balansida qayd etildi; pul o‘tkazilmadi.",
    en: "The shipping remainder was recorded in the Atlas internal balance; no transfer was made.",
  }),
  "Отменён до выкупа. Вся сумма возвращена на демобаланс.": /*@__PURE__*/withCyrillic({
    ru: "Заказ отменён; сумма учтена во внутреннем балансе Atlas. Перевод денег не выполнялся.",
    uz: "Buyurtma bekor qilindi; summa Atlas ichki balansida qayd etildi. Pul o‘tkazilmadi.",
    en: "Order cancelled; the amount was recorded in the Atlas internal balance. No transfer was made.",
  }),
  "Цена и вариант сверены с магазином перед оформлением.": /*@__PURE__*/withCyrillic({
    ru: "Цена и вариант сверены с магазином перед оформлением.",
    uz: "Narx va variant rasmiylashtirishdan oldin do‘kon bilan tekshirildi.",
    en: "Price and option were checked with the store before checkout.",
  }),
  "Магазин не ответил при оформлении; цена была сверена незадолго до этого. Оператор сверит её перед выкупом.": /*@__PURE__*/withCyrillic({
    ru: "Магазин не ответил при оформлении; цена была сверена незадолго до этого. Оператор сверит её перед выкупом.",
    uz: "Rasmiylashtirishda do‘kon javob bermadi; narx shundan biroz oldin tekshirilgan edi. Operator xariddan oldin uni qayta tekshiradi.",
    en: "The store did not respond at checkout; the price had been checked shortly before. An operator will recheck it before purchase.",
  }),
  "Склад подтвердил комплектность и состояние товара.": /*@__PURE__*/withCyrillic({
    ru: "Склад подтвердил комплектность и состояние товара.",
    uz: "Ombor tovarning to‘liqligi va holatini tasdiqladi.",
    en: "The warehouse confirmed the item’s contents and condition.",
  }),
  "Склад зафиксировал проблему; требуется решение оператора и покупателя.": /*@__PURE__*/withCyrillic({
    ru: "Склад зафиксировал проблему; требуется решение оператора и покупателя.",
    uz: "Ombor muammoni qayd etdi; operator va xaridor qarori kerak.",
    en: "The warehouse recorded a problem; the operator and the customer need to decide.",
  }),
  "Товар принят на складе": /*@__PURE__*/withCyrillic({ ru: "Товар принят на складе", uz: "Tovar omborda qabul qilindi", en: "Item received at the warehouse" }),
  "На складе обнаружена проблема": /*@__PURE__*/withCyrillic({ ru: "На складе обнаружена проблема", uz: "Omborda muammo aniqlandi", en: "The warehouse found a problem" }),
  "Комплектность и состояние подтверждены.": /*@__PURE__*/withCyrillic({ ru: "Комплектность и состояние подтверждены.", uz: "To‘liqligi va holati tasdiqlandi.", en: "Contents and condition confirmed." }),
  "Откройте заказ: оператор подготовит вариант решения.": /*@__PURE__*/withCyrillic({ ru: "Откройте заказ: оператор подготовит вариант решения.", uz: "Buyurtmani oching: operator yechim variantini tayyorlaydi.", en: "Open the order: an operator will prepare a solution." }),
  "Оператор добавил внутреннюю заметку.": /*@__PURE__*/withCyrillic({ ru: "Оператор добавил внутреннюю заметку.", uz: "Operator ichki izoh qo‘shdi.", en: "An operator added an internal note." }),
  "Оператор обновил разбор проблемы/возврата.": /*@__PURE__*/withCyrillic({ ru: "Оператор обновил разбор проблемы/возврата.", uz: "Operator muammo/qaytarish ko‘rib chiqilishini yangiladi.", en: "An operator updated the problem/refund review." }),
  "Оператор отправил уведомление в Atlas.": /*@__PURE__*/withCyrillic({ ru: "Оператор отправил уведомление в Atlas.", uz: "Operator Atlasda bildirishnoma yubordi.", en: "An operator sent a notification in Atlas." }),
  "Нужно согласовать доставку": noticeTitles.approval,
  "Доставка магазина уточнена": noticeTitles.storeDone,
  "Фактическая доставка магазина больше резерва. Откройте заказ и подтвердите разницу.": /*@__PURE__*/withCyrillic({
    ru: "Фактическая доставка магазина больше резерва. Откройте заказ и доплатите разницу.",
    uz: "Do‘konning haqiqiy yetkazib berishi zaxiradan ko‘p. Buyurtmani oching va farqni qo‘shimcha to‘lang.",
    en: "The store’s actual delivery is above the reserve. Open the order and pay the difference.",
  }),
  "Фактическая доставка магазина в пределах резерва. Списаний не было: оплата пока не подключена.": /*@__PURE__*/withCyrillic({
    ru: "Фактическая доставка магазина в пределах резерва. Деньги не списывались: оплата на сайте не подключена.",
    uz: "Do‘konning haqiqiy yetkazib berishi zaxira doirasida. Pul yechilmagan: saytda to‘lov ulanmagan.",
    en: "The store’s actual delivery is within the reserve. Nothing was charged: online payment is not connected.",
  }),
  "Менеджер уточнил стоимость. Откройте заказ и подтвердите доплату.": /*@__PURE__*/withCyrillic({
    ru: "Менеджер уточнил стоимость. Откройте заказ и доплатите.",
    uz: "Menejer narxni aniqladi. Buyurtmani oching va qo‘shimcha to‘lang.",
    en: "A manager confirmed the cost. Open the order and pay the difference.",
  }),
  "Стоимость совпала с резервом заказа.": /*@__PURE__*/withCyrillic({ ru: "Стоимость совпала с резервом заказа.", uz: "Narx buyurtma zaxirasiga teng chiqdi.", en: "The cost matched the order reserve." }),
  "Доставка магазина дешевле резерва. Оплата по заказу не записана, поэтому на баланс ничего не зачислено.": /*@__PURE__*/withCyrillic({
    ru: "Доставка магазина дешевле резерва. Оплата по заказу не записана, поэтому на баланс ничего не зачислено.",
    uz: "Do‘kon yetkazib berishi zaxiradan arzonroq. Buyurtma bo‘yicha to‘lov qayd etilmagan, shuning uchun balansga hech narsa yozilmadi.",
    en: "Store delivery cost less than the reserve. No payment is recorded for the order, so nothing was credited to the balance.",
  }),
  "Нужно согласовать пошлину": noticeTitles.duty,
  "Пошлина оплачена": noticeTitles.dutyPaid,
  "Таможня начислила больше предоплаты. Откройте заказ и подтвердите доплату.": /*@__PURE__*/withCyrillic({
    ru: "Таможня начислила больше предоплаты. Откройте заказ и доплатите.",
    uz: "Bojxona oldindan to‘lovdan ko‘p hisobladi. Buyurtmani oching va qo‘shimcha to‘lang.",
    en: "Customs assessed more than the prepayment. Open the order and pay the difference.",
  }),
  "Остаток предоплаты пошлины учтён на внутреннем балансе Atlas. Банковский перевод не выполнялся.": /*@__PURE__*/withCyrillic({
    ru: "Остаток предоплаты пошлины учтён на внутреннем балансе Atlas. Банковский перевод не выполнялся.",
    uz: "Boj oldindan to‘lovining qoldig‘i Atlas ichki balansida qayd etildi. Bank o‘tkazmasi bajarilmadi.",
    en: "The rest of the duty prepayment was recorded in the Atlas internal balance. No bank transfer was made.",
  }),
  "Пошлина совпала с предоплатой.": /*@__PURE__*/withCyrillic({ ru: "Пошлина совпала с предоплатой.", uz: "Boj oldindan to‘lovga teng.", en: "The duty matched the prepayment." }),
  "Нужна доплата за доставку": noticeTitles.extra,
  "Посылка взвешена": noticeTitles.weighed,
  "Фактический или объёмный вес превысил резерв. Проверьте новый расчёт.": /*@__PURE__*/withCyrillic({
    ru: "Фактический или объёмный вес оказался больше расчётного. Откройте заказ и доплатите разницу.",
    uz: "Haqiqiy yoki hajmiy vazn hisoblangandan ko‘p chiqdi. Buyurtmani oching va farqni qo‘shimcha to‘lang.",
    en: "The actual or dimensional weight is above the estimate. Open the order and pay the difference.",
  }),
  "Фактическая стоимость доставки подтверждена.": /*@__PURE__*/withCyrillic({ ru: "Фактическая стоимость доставки подтверждена.", uz: "Yetkazib berishning haqiqiy narxi tasdiqlandi.", en: "The actual delivery cost is confirmed." }),
  "Добавлен трек-номер": /*@__PURE__*/withCyrillic({ ru: "Добавлен трек-номер", uz: "Kuzatuv raqami qo‘shildi", en: "Tracking number added" }),
  "Запрос передан оператору": /*@__PURE__*/withCyrillic({ ru: "Запрос передан оператору", uz: "So‘rov operatorga yuborildi", en: "Request sent to an operator" }),
  "Услуга выполнена": /*@__PURE__*/withCyrillic({ ru: "Услуга выполнена", uz: "Xizmat bajarildi", en: "Service done" }),
  "Услуга недоступна": /*@__PURE__*/withCyrillic({ ru: "Услуга недоступна", uz: "Xizmat mavjud emas", en: "Service unavailable" }),
  "Нужно ваше решение": /*@__PURE__*/withCyrillic({ ru: "Нужно ваше решение", uz: "Qaroringiz kerak", en: "Your decision is needed" }),
  "Изменение подтверждено": /*@__PURE__*/withCyrillic({ ru: "Изменение подтверждено", uz: "O‘zgarish tasdiqlandi", en: "Change approved" }),
  "Изменение отклонено": /*@__PURE__*/withCyrillic({ ru: "Изменение отклонено", uz: "O‘zgarish rad etildi", en: "Change declined" }),
  "Статус заказа изменён": /*@__PURE__*/withCyrillic({ ru: "Статус заказа изменён", uz: "Buyurtma holati o‘zgardi", en: "Order status changed" }),
  "Возврат разницы доставки магазина": /*@__PURE__*/withCyrillic({ ru: "Возврат разницы доставки магазина", uz: "Do‘kon yetkazib berishi farqi qaytarildi", en: "Store delivery difference returned" }),
  "Возврат остатка доставки": /*@__PURE__*/withCyrillic({ ru: "Возврат остатка доставки", uz: "Yetkazib berish qoldig‘i qaytarildi", en: "Delivery remainder returned" }),
  "Возврат отменённого заказа": /*@__PURE__*/withCyrillic({ ru: "Возврат отменённого заказа", uz: "Bekor qilingan buyurtma qaytarildi", en: "Cancelled order returned to the balance" }),
  "Возврат остатка предоплаты пошлины": /*@__PURE__*/withCyrillic({ ru: "Возврат остатка предоплаты пошлины", uz: "Boj oldindan to‘lovining qoldig‘i qaytarildi", en: "Duty prepayment remainder returned" }),
};

// "1 234 567 сум" as money() wrote it (no-break spaces, a leading minus for negative deltas).
const SUM = '(-?[\\d\\s\\u00a0\\u202f]+) сум';
const amountOf = (value: string) => (value.trim().startsWith('-') ? -1 : 1) * Number(value.replace(/[^\d]/g, ''));
const pattern = (source: string) => new RegExp('^' + source.replaceAll('{sum}', SUM) + '$');
const teams: Record<string, Record<Locale, string>> = {
  Закупки: /*@__PURE__*/withCyrillic({ ru: 'Закупки', uz: 'Xaridlar', en: 'Purchasing' }), Склад: /*@__PURE__*/withCyrillic({ ru: 'Склад', uz: 'Ombor', en: 'Warehouse' }),
  Поддержка: /*@__PURE__*/withCyrillic({ ru: 'Поддержка', uz: 'Yordam', en: 'Support' }), Финансы: /*@__PURE__*/withCyrillic({ ru: 'Финансы', uz: 'Moliya', en: 'Finance' }),
};
const priorities: Record<string, Record<Locale, string>> = {
  Обычный: /*@__PURE__*/withCyrillic({ ru: 'Обычный', uz: 'Oddiy', en: 'Normal' }), Высокий: /*@__PURE__*/withCyrillic({ ru: 'Высокий', uz: 'Yuqori', en: 'High' }), Срочный: /*@__PURE__*/withCyrillic({ ru: 'Срочный', uz: 'Shoshilinch', en: 'Urgent' }),
};
/** Stored Russian strings with amounts: the pattern and how to read its parameters into a history code. */
const legacyPatterns: { re: RegExp; code: string; read: (m: RegExpMatchArray) => HistoryParams }[] = [
  { re: pattern('Предварительный резерв доставки магазина {sum} удерживается отдельно и не входит в сумму заказа\\. Менеджер уточнит фактическую доставку\\.'), code: 'store-hold', read: m => ({ hold: amountOf(m[1]) }) },
  { re: pattern('Покупатель выбрал оплату таможни через Atlas: сбор {sum} и предоплата пошлины {sum} входят в сумму заказа\\. .*'), code: 'customs-help', read: m => ({ fee: amountOf(m[1]), duty: amountOf(m[2]) }) },
  { re: pattern('Менеджер подтвердил доставку магазина {sum}\\. Это больше резерва {sum}: нужно согласие покупателя на разницу {sum}\\.'), code: 'store-shipping-over', read: m => ({ actual: amountOf(m[1]), hold: amountOf(m[2]), extra: amountOf(m[3]) }) },
  { re: pattern('Менеджер подтвердил доставку магазина {sum} в пределах резерва {sum}\\.(?: Неиспользованная часть резерва {sum} освобождается\\.)?'), code: 'store-shipping-within', read: m => ({ actual: amountOf(m[1]), hold: amountOf(m[2]), released: m[3] ? amountOf(m[3]) : 0 }) },
  { re: pattern('Менеджер подтвердил доставку магазина\\. Требуется согласование доплаты {sum}'), code: 'store-shipping-extra-legacy', read: m => ({ extra: amountOf(m[1]) }) },
  { re: pattern('Менеджер подтвердил доставку магазина\\. Возврат разницы: {sum}'), code: 'store-shipping-refund-legacy', read: m => ({ refund: amountOf(m[1]) }) },
  { re: pattern('Покупатель подтвердил доплату за доставку магазина {sum}'), code: 'store-shipping-extra-approved', read: m => ({ extra: amountOf(m[1]) }) },
  { re: pattern('Таможня начислила пошлину {sum}\\. Это больше предоплаты {sum}: нужно согласие покупателя на разницу {sum}\\.'), code: 'customs-duty-over', read: m => ({ actual: amountOf(m[1]), estimated: amountOf(m[2]), extra: amountOf(m[3]) }) },
  { re: pattern('Таможня начислила пошлину {sum}\\. Atlas оплатил её из предоплаты {sum}\\.(?: Остаток {sum} возвращён на баланс\\.)?'), code: 'customs-duty-paid', read: m => ({ actual: amountOf(m[1]), estimated: amountOf(m[2]), refund: m[3] ? amountOf(m[3]) : 0 }) },
  { re: pattern('Покупатель подтвердил доплату пошлины {sum}'), code: 'customs-extra-approved', read: m => ({ extra: amountOf(m[1]) }) },
  { re: pattern('Взвешивание завершено\\. Требуется согласование доплаты {sum}'), code: 'parcel-extra', read: m => ({ extra: amountOf(m[1]) }) },
  { re: pattern('Взвешивание завершено\\. Возврат остатка: {sum}'), code: 'parcel-weighed', read: m => ({ refund: amountOf(m[1]) }) },
  { re: pattern('Покупатель (?:согласовал|подтвердил тестовую) доплату {sum}'), code: 'extra-approved', read: m => ({ extra: amountOf(m[1]) }) },
  { re: pattern('(?:Заказ оформлен в Atlas|Предрелизный заказ оформлен)\\. Сумма {sum}\\. (Ожидается подтверждение платёжного провайдера|Учтено из внутреннего баланса Atlas|Ожидается тестовая оплата|Оплачен демобалансом)\\.'), code: 'checkout', read: m => ({ total: amountOf(m[1]), fromBalance: /баланс/.test(m[2]) ? 1 : 0 }) },
  { re: pattern('Цена в магазине изменилась до оформления: (\\S+) → (\\S+) (\\S+)\\. Покупатель оформил заказ по новому расчёту\\.'), code: 'source-price-changed', read: m => ({ from: m[1], to: m[2], currency: m[3] }) },
  { re: pattern('Доставка магазина изменилась до оформления: (\\S+) → (\\S+) (\\S+)\\.'), code: 'source-shipping-changed', read: m => ({ from: m[1], to: m[2], currency: m[3] }) },
  { re: pattern('Добавлен трек-номер (.+)\\.'), code: 'tracking-added', read: m => ({ tracking: m[1] }) },
  { re: pattern('Запрошено согласование: (.+)\\.'), code: 'change-requested', read: m => ({ title: m[1] }) },
  { re: pattern('Покупатель подтвердил: (.+)\\.'), code: 'change-approved', read: m => ({ title: m[1] }) },
  { re: pattern('Покупатель отклонил: (.+)\\.'), code: 'change-declined', read: m => ({ title: m[1] }) },
];
const legacyNoticePatterns: { re: RegExp; code: string; read: (m: RegExpMatchArray) => HistoryParams }[] = [
  { re: pattern('(.+) · изменение {sum}\\.'), code: 'change-requested', read: m => ({ title: m[1], delta: amountOf(m[2]) }) },
];

/** Stored Russian text (history, notification fields, ledger descriptions) in the customer's language; unknown text stays as is. */
export function localizeLegacyStoredCopy(value: string, locale: Locale): string {
  const exact = legacyStoredCopy[value];
  if (exact) return exact[locale];
  const status = localizedStatuses('ru').indexOf(value);
  if (status >= 0) return localizedStatuses(locale)[status];
  for (const { re, code, read } of legacyPatterns) {
    const match = value.match(re);
    if (match) return render(historyCopy, { code, params: read(match) }, locale) ?? value;
  }
  const assignment = value.match(/^Назначено: (.+)\. Приоритет: (.+)\.$/);
  if (assignment && teams[assignment[1]] && priorities[assignment[2]])
    return pickLocale({ ru: 'Назначено', uz: 'Tayinlandi', en: 'Assigned' }, locale) + `: ${teams[assignment[1]][locale]}. ` + pickLocale({ ru: 'Приоритет', uz: 'Ustuvorlik', en: 'Priority' }, locale) + `: ${priorities[assignment[2]][locale]}.`;
  const declaration = value.match(/^Пакет ([A-Z0-9-]+) сохранён внутри Atlas\. В таможню он не отправлялся\.$/);
  if (declaration) {
    // The package number stays Latin in Cyrillic Uzbek too.
    const id = locale === 'oz' ? verbatim(declaration[1]) : declaration[1];
    return pickLocale({
      ru: `Пакет ${declaration[1]} сохранён в Atlas; в таможню не отправлялся.`,
      uz: `${id} paketi Atlasda saqlandi; bojxonaga yuborilmadi.`,
      en: `Package ${declaration[1]} was saved in Atlas and was not sent to customs.`,
    }, locale);
  }
  for (const { re, code, read } of legacyNoticePatterns) {
    const match = value.match(re);
    if (match) {
      const copy = noticeCopy[code];
      try { return copy.message[locale](values(read(match), locale)); } catch { return value; }
    }
  }
  return value;
}

/** One history line in the customer's language: by its code when it has one, else from the stored Russian text. */
export function renderHistory(entry: Coded & { text: string }, locale: Locale): string {
  return render(historyCopy, entry, locale) ?? localizeLegacyStoredCopy(entry.text, locale);
}

/** A notification's title and message in the customer's language; operator-written ones stay as written. */
export function renderNotification(notice: Coded & { title: string; message: string }, locale: Locale): { title: string; message: string } {
  const copy = notice.code ? noticeCopy[notice.code] : undefined;
  if (copy) {
    const message = render({ [notice.code!]: copy.message }, notice, locale);
    if (message !== undefined) {
      const title = typeof copy.title[locale] === 'function' ? render({ [notice.code!]: copy.title as Copy }, notice, locale) : copy.title[locale] as string;
      if (title !== undefined) return { title, message };
    }
  }
  return { title: localizeLegacyStoredCopy(notice.title, locale), message: localizeLegacyStoredCopy(notice.message, locale) };
}

/** A notice as a list row shows it: an order's status change leads with the status itself ("Доставлено") and names
 *  the product under it; "Статус заказа изменён" over every status repeated one line on each row. */
export function renderNoticeRow(notice: Coded & { title: string; message: string }, locale: Locale, product?: string): { title: string; message: string } {
  const text = renderNotification(notice, locale);
  if (notice.code === 'parcel-stage' && product) return { title: render(historyCopy, notice, locale) ?? text.title, message: product };
  return notice.code === 'status' && product ? { title: text.message, message: product } : text;
}

/** Every code the renderers know, for tests and for keeping ru/uz/en in step. */
export const historyCodes = Object.keys(historyCopy);
export const notificationCodes = Object.keys(noticeCopy);
