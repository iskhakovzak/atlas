import type { Locale } from './i18n.ts';
import { withCyrillic } from './uz-cyrl.ts';

// The delivery page (/delivery, redesign stage 8, 1 November 2026): rates per dispatch country, the duty-free limit and a
// weight calculator. Every number on it comes from the tariff (lib/market/home-facts.ts tariffRows), never from this copy.

function ruPlural(count: number, [one, few, many]: [string, string, string]) {
  const tens = count % 100, units = count % 10;
  if (tens >= 11 && tens <= 14) return many;
  return units === 1 ? one : units >= 2 && units <= 4 ? few : many;
}

const ru = {
  title: 'Доставка в Ташкент',
  /** The opening line, true to the tariff: one price for every country until one is priced apart (owner, 2 November 2026). */
  lead: (samePrice: boolean, sameDays: boolean) => (samePrice
    ? sameDays ? 'Цена за килограмм и срок одинаковы для всех стран.' : 'Цена за килограмм одна для всех стран, срок у каждой страны свой.'
    : sameDays ? 'Своя цена у каждой страны, срок одинаковый.' : 'Своя цена у каждой страны и свой срок.') + ' Скорость выбираете при оформлении: экспресс или обычная.',
  countriesTitle: 'Откуда везём',
  stores: (count: number) => `${count} ${ruPlural(count, ['магазин', 'магазина', 'магазинов'])}`,
  storesLink: 'Магазины страны',
  perKg: '/кг',
  pending: 'срок уточняется',
  // Written out in full, as on the home rates table and in the store descriptions (review of stage 8: one form for prose;
  // the abbreviated «раб. дней» stays only in compact controls such as the cart's speed switch and the store header chips).
  days: (min: number, max: number) => `${min}–${max} ${ruPlural(max, ['рабочий день', 'рабочих дня', 'рабочих дней'])}`,
  limitTitle: (limit: string) => `Без пошлины до ${limit} в месяц`,
  limitText: (limit: string) => `Лимит считается на каждого получателя за календарный месяц. Сверх ${limit} — таможенный платёж; его сумму покажем в корзине до оплаты.`,
  limitLink: 'Как считается пошлина',
  weightTitle: 'Как считаем вес',
  weightRules: [
    'Вес берём с коробкой магазина.',
    'Добавляем 0,3 кг на упаковку — один раз на посылку.',
    'Минимум 1 кг на посылку из одного магазина: товары одного магазина едут вместе.',
  ],
  // Volumetric weight (owner, 15.12.2026: always the greater of the two, as the warehouse bills it; domain.ts settle()).
  volumeRule: (divisor: string) => `Большую и лёгкую коробку считаем по объёму: длина × ширина × высота в сантиметрах, делённые на ${divisor}. Платите за больший вес — фактический или объёмный.`,
  volumeExample: (kg: string) => `Например, коробка 60 × 40 × 40 см весом 2 кг — это ${kg} кг к оплате. Мягкая одежда обычно идёт по фактическому весу, а коробки с обувью, игрушками и техникой бывают легче своего объёма.`,
  calcTitle: 'Калькулятор доставки',
  calcLead: 'Сколько стоит доставка от склада за рубежом до Ташкента. Цена товара и Сервис Atlas — в расчёте по ссылке.',
  calcCountry: 'Страна магазина',
  calcWeight: 'Вес с коробкой, кг',
  calcWeightHint: 'Например, кроссовки в коробке — около 1,2 кг.',
  calcSpeed: 'Скорость',
  calcBilled: (kg: string) => `К оплате ${kg} кг`,
  calcBilledNote: 'с упаковкой, не меньше 1 кг',
  calcTotal: 'Доставка до Ташкента',
  calcSum: (sum: string) => `≈ ${sum} по курсу Atlas`,
  calcInvalid: 'Введите вес от 0,01 до 50 кг.',
  calcSize: 'Размеры коробки, см',
  calcSizeHint: 'Необязательно. Для больших и лёгких вещей: игрушки, лампы, чемоданы.',
  calcSides: ['Длина', 'Ширина', 'Высота'] as [string, string, string],
  calcVolume: (actual: string) => `по объёму; фактический вес с упаковкой — ${actual} кг`,
  calcCta: 'Рассчитать товар по ссылке',
  courierTitle: 'По Ташкенту',
  note: 'Текущие тарифы Atlas, не оферта. Сроки ориентировочные, в рабочих днях от склада за рубежом; курс Atlas — на день расчёта.',
};
type DeliveryCopy = typeof ru;

const uz: DeliveryCopy = {
  title: 'Toshkentga yetkazib berish',
  lead: (samePrice: boolean, sameDays: boolean) => (samePrice
    ? sameDays ? 'Kilogramm narxi va muddat barcha mamlakatlar uchun bir xil.' : 'Kilogramm narxi barcha mamlakatlar uchun bir xil, muddat esa har bir mamlakatda o‘ziga xos.'
    : sameDays ? 'Har bir mamlakatning o‘z narxi bor, muddat bir xil.' : 'Har bir mamlakatning o‘z narxi va o‘z muddati bor.') + ' Tezlikni rasmiylashtirishda tanlaysiz: ekspress yoki oddiy.',
  countriesTitle: 'Qayerdan olib kelamiz',
  stores: (count: number) => `${count} ta do‘kon`,
  storesLink: 'Mamlakat do‘konlari',
  perKg: '/kg',
  pending: 'muddat aniqlanadi',
  days: (min: number, max: number) => `${min}–${max} ish kuni`,
  limitTitle: (limit: string) => `Oyiga ${limit} gacha bojsiz`,
  limitText: (limit: string) => `Limit har bir qabul qiluvchiga kalendar oyi uchun hisoblanadi. ${limit} dan oshgan qismiga bojxona to‘lovi olinadi; uning summasini to‘lovdan oldin savatda ko‘rsatamiz.`,
  limitLink: 'Boj qanday hisoblanadi',
  weightTitle: 'Og‘irlikni qanday hisoblaymiz',
  weightRules: [
    'Og‘irlik do‘kon qutisi bilan olinadi.',
    'Qadoq uchun 0,3 kg qo‘shamiz — posilkaga bir marta.',
    'Bitta do‘kondan posilkaga kamida 1 kg: bir do‘kon tovarlari birga keladi.',
  ],
  volumeRule: (divisor: string) => `Katta va yengil qutini hajmi bo‘yicha hisoblaymiz: santimetrdagi uzunlik × kenglik × balandlik ${divisor} ga bo‘linadi. Ikki vazndan kattasi — haqiqiy yoki hajmiy vazn uchun to‘laysiz.`,
  volumeExample: (kg: string) => `Masalan, 60 × 40 × 40 sm, og‘irligi 2 kg li quti — to‘lovga ${kg} kg. Yumshoq kiyim odatda haqiqiy vazn bo‘yicha ketadi, poyabzal, o‘yinchoq va texnika qutilari esa hajmidan yengilroq bo‘lishi mumkin.`,
  calcTitle: 'Yetkazish kalkulyatori',
  calcLead: 'Xorijdagi ombordan Toshkentgacha yetkazish qancha turadi. Tovar narxi va Atlas xizmati — havola bo‘yicha hisobda.',
  calcCountry: 'Do‘kon mamlakati',
  calcWeight: 'Quti bilan og‘irlik, kg',
  calcWeightHint: 'Masalan, qutidagi krossovka — taxminan 1,2 kg.',
  calcSpeed: 'Tezlik',
  calcBilled: (kg: string) => `To‘lovga ${kg} kg`,
  calcBilledNote: 'qadoq bilan, kamida 1 kg',
  calcTotal: 'Toshkentgacha yetkazish',
  calcSum: (sum: string) => `≈ ${sum} Atlas kursi bo‘yicha`,
  calcInvalid: 'Og‘irlikni 0,01 dan 50 kg gacha kiriting.',
  calcSize: 'Quti o‘lchamlari, sm',
  calcSizeHint: 'Majburiy emas. Katta va yengil narsalar uchun: o‘yinchoqlar, chiroqlar, chamadonlar.',
  calcSides: ['Uzunlik', 'Kenglik', 'Balandlik'],
  calcVolume: (actual: string) => `hajm bo‘yicha; qadoq bilan haqiqiy vazn — ${actual} kg`,
  calcCta: 'Tovarni havola bo‘yicha hisoblash',
  courierTitle: 'Toshkent bo‘ylab',
  note: 'Atlasning joriy tariflari, oferta emas. Muddatlar taxminiy, xorijdagi ombordan ish kunlarida; Atlas kursi — hisob kuniga.',
};

const en: DeliveryCopy = {
  title: 'Delivery to Tashkent',
  lead: (samePrice: boolean, sameDays: boolean) => (samePrice
    ? sameDays ? 'The price per kilogram and the delivery time are the same for every country.' : 'The price per kilogram is the same for every country; the delivery time depends on the country.'
    : sameDays ? 'Each country has its own price per kilogram; the delivery time is the same.' : 'Each country has its own price per kilogram and its own delivery time.') + ' You choose the speed at checkout: express or standard.',
  countriesTitle: 'Where we ship from',
  stores: (count: number) => `${count} ${count === 1 ? 'store' : 'stores'}`,
  storesLink: 'Stores in this country',
  perKg: '/kg',
  pending: 'time to be confirmed',
  days: (min: number, max: number) => `${min}–${max} business days`,
  limitTitle: (limit: string) => `Duty-free up to ${limit} a month`,
  limitText: (limit: string) => `The allowance counts per recipient per calendar month. Above ${limit} a customs payment applies; we show its amount in the cart before you pay.`,
  limitLink: 'How the duty is calculated',
  weightTitle: 'How we count the weight',
  weightRules: [
    'The weight includes the store’s box.',
    'We add 0.3 kg for packaging, once per parcel.',
    'At least 1 kg per parcel from one store: items from one store travel together.',
  ],
  volumeRule: (divisor: string) => `A large, light box is counted by volume: length × width × height in centimetres, divided by ${divisor}. You pay for the greater weight, actual or volumetric.`,
  volumeExample: (kg: string) => `For example, a 60 × 40 × 40 cm box weighing 2 kg is billed as ${kg} kg. Soft clothes usually go by actual weight; boxes of shoes, toys and electronics can be lighter than their volume.`,
  calcTitle: 'Delivery calculator',
  calcLead: 'What delivery costs from the warehouse abroad to Tashkent. The item price and the Atlas service are in the link estimate.',
  calcCountry: 'Store country',
  calcWeight: 'Weight with the box, kg',
  calcWeightHint: 'For example, boxed sneakers weigh about 1.2 kg.',
  calcSpeed: 'Speed',
  calcBilled: (kg: string) => `Billed ${kg} kg`,
  calcBilledNote: 'with packaging, at least 1 kg',
  calcTotal: 'Delivery to Tashkent',
  calcSum: (sum: string) => `≈ ${sum} at the Atlas rate`,
  calcInvalid: 'Enter a weight from 0.01 to 50 kg.',
  calcSize: 'Box size, cm',
  calcSizeHint: 'Optional. For large, light items: toys, lamps, suitcases.',
  calcSides: ['Length', 'Width', 'Height'],
  calcVolume: (actual: string) => `by volume; the actual weight with packaging is ${actual} kg`,
  calcCta: 'Price an item by its link',
  courierTitle: 'Within Tashkent',
  note: 'Current Atlas rates, not an offer. Times are approximate, in business days from the warehouse abroad; the Atlas exchange rate is that of the day of the estimate.',
};

export const deliveryCopy: Record<Locale, DeliveryCopy> = /*@__PURE__*/withCyrillic({ ru, uz, en });
