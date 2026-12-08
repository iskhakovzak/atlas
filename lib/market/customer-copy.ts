import type { Locale } from './i18n.ts';
import {withCyrillic,uzText} from './uz-cyrl.ts';
import {isUzbek} from './i18n.ts';
import {uzMonths} from './notices-copy.ts';
export {formatDateTime,noticesCopy,type NoticesCopy} from './notices-copy.ts';

function ruPlural(count: number, one: string, few: string, many: string) {
  const tail = count % 100, last = count % 10;
  if (tail >= 11 && tail <= 14) return many;
  return last === 1 ? one : last >= 2 && last <= 4 ? few : many;
}

/** "3 товара" / "3 ta tovar" / "3 items". */
export function itemCount(count: number, locale: Locale) {
  if (locale === 'ru') return `${count} ${ruPlural(count, 'товар', 'товара', 'товаров')}`;
  if (isUzbek(locale)) return uzText(locale, `${count} ta tovar`);
  return `${count} ${count === 1 ? 'item' : 'items'}`;
}

/** "2 посылки" / "2 ta posilka" / "2 parcels". */
export function parcelCount(count: number, locale: Locale) {
  if (locale === 'ru') return `${count} ${ruPlural(count, 'посылка', 'посылки', 'посылок')}`;
  if (isUzbek(locale)) return uzText(locale, `${count} ta posilka`);
  return `${count} ${count === 1 ? 'parcel' : 'parcels'}`;
}

/** Whole minutes left on a price, never "0": "14 мин" / "14 daqiqa" / "14 min". */
export function minutesLeft(milliseconds: number, locale: Locale) {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60000));
  return `${minutes} ${isUzbek(locale) ? uzText(locale, 'daqiqa') : locale === 'ru' ? 'мин' : 'min'}`;
}

const countryNames: Record<string, { uz: string; en: string }> = {
  'США': { uz: 'AQSH', en: 'United States' }, 'Испания': { uz: 'Ispaniya', en: 'Spain' }, 'Германия': { uz: 'Germaniya', en: 'Germany' },
  'Великобритания': { uz: 'Buyuk Britaniya', en: 'United Kingdom' }, 'Франция': { uz: 'Fransiya', en: 'France' }, 'Италия': { uz: 'Italiya', en: 'Italy' },
  'Румыния': { uz: 'Ruminiya', en: 'Romania' }, 'Китай': { uz: 'Xitoy', en: 'China' }, 'Турция': { uz: 'Turkiya', en: 'Turkey' },
  'Япония': { uz: 'Yaponiya', en: 'Japan' }, 'Южная Корея': { uz: 'Janubiy Koreya', en: 'South Korea' }, 'ОАЭ': { uz: 'BAA', en: 'United Arab Emirates' },
  'Канада': { uz: 'Kanada', en: 'Canada' }, 'Австралия': { uz: 'Avstraliya', en: 'Australia' }, 'Другая страна': { uz: 'Boshqa mamlakat', en: 'Other country' },
};


/** Long date; Uzbek is built by hand because browser Intl data renders it as "2026 M10 3". */
export function formatLongDate(timestamp: number, locale: Locale) {
  const date = new Date(timestamp);
  if (isUzbek(locale)) return uzText(locale, `${date.getDate()}-${uzMonths[date.getMonth()]}, ${date.getFullYear()}-yil`);
  return date.toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Date without time, year only when it is not the current one: "3 октября" / "3-oktabr". */
export function formatShortDate(timestamp: number, locale: Locale, now = Date.now()) {
  const date = new Date(timestamp), sameYear = date.getFullYear() === new Date(now).getFullYear();
  if (isUzbek(locale)) return uzText(locale, `${date.getDate()}-${uzMonths[date.getMonth()]}${sameYear ? '' : ` ${date.getFullYear()}-yil`}`);
  return date.toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US', sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
}

/** "3 заказа" / "3 ta buyurtma" / "3 orders". */
export function orderCount(count: number, locale: Locale) {
  if (locale === 'ru') return `${count} ${ruPlural(count, 'заказ', 'заказа', 'заказов')}`;
  if (isUzbek(locale)) return uzText(locale, `${count} ta buyurtma`);
  return `${count} ${count === 1 ? 'order' : 'orders'}`;
}

/** Stored country names are Russian; show them in the interface language. */
export function countryLabel(country: string, locale: Locale) {
  const names = countryNames[country];
  return locale === 'ru' || !names ? country : locale === 'en' ? names.en : uzText(locale, names.uz);
}

type Sentence = { before: string; link: string; after: string };

export type CartCopy = {
  title: string;
  steps: [string, string, string];
  stepsLabel: string;
  loading: string;
  signin: { title: string; text: string; action: string };
  /** `favorites` links the saved products (with their count); `ordered` heads the delivered orders that can be ordered again. */
  empty: { title: string; text: string; paste: string; stores: string; favorites: (count: number) => string; ordered: string };
  item: {
    remove: string; decrease: string; increase: string; quantity: string; storePrice: string; openStore: string; parcelFrom: (store: string) => string; forQuantity: (count: number) => string;
    /** Store-delivery reserve of one store order: how much more removes it, or that it is not taken. */
    parcelReserve: (missing: string) => string;
    /** How many more kilograms from this store fit into the 1 kg minimum of the parcel's international delivery. */
    parcelRoom: (room: string, store: string) => string;
    /** The link to this store's products in the catalog. */
    moreFrom: (store: string) => string;
    /** Results of the live check with the store. */
    priceUp: (from: string, to: string) => string; priceDown: (from: string, to: string) => string; shippingChanged: (from: string, to: string) => string;
    issues: { currency: string; variant: string; price: string; unreachable: string; stock: string }; reload: string; checked: (time: string) => string;
  };
  /** `hint` says once that the services are outside the order total; the rows do not repeat it. */
  services: { optional: string; /** Above the parcel services (29.11.2026): ticked ones are in the order total. */ hint: string; /** Added when the list also has a service the operator prices after intake. */ quoteHint: string; fixed: string; quote: string; /** A value-percent service (the safe-arrival guarantee, its own row of the parcel): the rate of the goods and delivery and the higher rate above the threshold; the amount stands beside it. */ percentRule: (rate: string, high: string | undefined) => string; highRule: (threshold: string, rate: string) => string; /** "at least 25 000 soum per parcel" under a value-percent service with a minimum. */ minRule: (sum: string) => string; /** Under the guarantee: the most a loss of this parcel is compensated without it (claimLimit). */ uninsuredLimit: (limit: string) => string; quantity: string; required: string; units: { package: string; item: string; day: string; photo: string; 'half-hour': string } };
  summary: {
    title: string; balance: string; available: string; fromBalance: string; payable: string;
    assurance: string; continue: string; addByLink: string; outside: string;
    verifying: string; recheckNote: string;
  };
  sticky: { label: string };
  checkout: {
    title: string; hint: string; reviewTitle: string; reviewHint: string; saved: string; primary: string; passportOk: string; passportMissing: string;
    newRecipient: string; recipient: string; phone: string; region: string; city: string; street: string; streetPlaceholder: string;
    postal: string; postalHint: string; postalMissing: string; comment: string; next: string; consent: Sentence; consentRequired: string;
    /** Delivery is Tashkent-only for now (10.10.2026): the fixed city's note and the mark on a saved recipient elsewhere. */
    servedOnly: string; outsideServed: string;
    /** No duty for this recipient: no checkbox, the button accepts the customs terms (the server still records the edition). */
    consentImplied: Sentence;
    /** The last button names the action and the amount ("Place order · N"); never "Pay": payment is a later step. */
    confirm: string; saving: string; estimated: string; saveRecipient: string;
    /** A new recipient's note for the courier stays behind this link until asked for. */
    addComment: string;
    /** Under each field after the customer leaves it: what is missing, in plain words. */
    errors: { recipient: string; address: string; city: string; region: string };
    /** Quiet trust under the last button: nothing is charged yet, and the terms and customs one tap away. */
    trust: string; termsLink: string; customsLink: string;
    /** The Atlas balance is debited when the order is placed (lib/market/domain.ts checkoutCart), so with it on the
     *  trust line says how much goes from it; `rest` when something is still left to pay later. */
    trustBalance: (amount: string, rest: boolean) => string;
    /** The balance covers the whole order: nothing to pay in My orders. */
    nextStepPaid: string;
    /** The held price ran out on the review: the stores were checked again and the customer confirms the renewed total. */
    rechecked: string;
    /** One line under the confirm button: what happens next. The demo-payment note lives once, in the pay dialog of My orders. */
    nextStep: string;
  };
  success: { title: string; pending: string; paid: string };
};

export const cartCopy: Record<Locale, CartCopy> = /*@__PURE__*/withCyrillic({
  ru: {
    title: 'Корзина',
    steps: ['Корзина', 'Получатель', 'Подтверждение'],
    stepsLabel: 'Этапы оформления',
    loading: 'Загружаем корзину…',
    signin: { title: 'Войдите, чтобы открыть корзину', text: 'Корзина и заказы хранятся в вашем профиле Atlas.', action: 'Войти' },
    empty: { title: 'Корзина пуста', text: 'Вставьте ссылку на товар из зарубежного магазина, и мы посчитаем цену с доставкой до Ташкента.', paste: 'Вставить ссылку', stores: 'Смотреть магазины', favorites: count => `Избранное · ${count}`, ordered: 'Вы уже заказывали' },
    item: { remove: 'Удалить', decrease: 'Уменьшить количество', increase: 'Увеличить количество', quantity: 'Количество', storePrice: 'В магазине', openStore: 'Открыть в магазине', parcelFrom: store => `Посылка из ${store}`, forQuantity: count => `за ${count} шт.`,
      parcelReserve: missing => `Доставка магазина уточняется. Ещё ${missing} из этого магазина — и она бесплатна.`,
      parcelRoom: (room, store) => `Международная доставка считается минимум за 1 кг — ещё ${room} кг из ${store} в этой посылке её цену не изменят.`,
      moreFrom: store => `Ещё из ${store}`,
      priceUp: (from, to) => `Цена в магазине выросла: ${from} → ${to}. Итог пересчитан.`,
      priceDown: (from, to) => `Цена в магазине снизилась: ${from} → ${to}. Итог пересчитан.`,
      shippingChanged: (from, to) => `Доставка магазина изменилась: ${from} → ${to}.`,
      issues: { currency: 'Магазин сменил валюту витрины — откройте товар заново.', variant: 'Этот вариант больше не найден в магазине — выберите его заново.', price: 'Магазин не подтвердил цену — откройте товар заново.', unreachable: 'Магазин не ответил при проверке. Atlas сверит цену перед выкупом.', stock: 'У магазина осталось меньше, чем в корзине, — уменьшите количество.' },
      reload: 'Открыть товар', checked: time => `Цена сверена с магазином в ${time}` },
    services: {
      optional: 'по желанию',
      hint: 'Отмеченные услуги входят в сумму заказа. Если склад не сможет выполнить услугу, её стоимость вернётся на баланс Atlas.',
      quoteHint: 'Услуги без цены оплачиваются отдельно: оператор назовёт сумму после приёмки, выполним только с вашего согласия.',
      percentRule: (rate, high) => `${rate} от стоимости товаров и доставки${high ? ` (${high})` : ''}`, highRule: (threshold, rate) => `дороже ${threshold} — ${rate}`, minRule: sum => `не меньше ${sum} за посылку`,
      uninsuredLimit: limit => `Для этой посылки — до ${limit}.`,
      fixed: 'Цена', quote: 'Цену назовёт оператор', quantity: 'Количество', required: 'обязательно',
      units: { package: 'посылка', item: 'шт.', day: 'день', photo: 'фото', 'half-hour': '30 мин' },
    },
    summary: {
      title: 'Итого', balance: 'Использовать баланс Atlas', available: 'Доступно', fromBalance: 'С баланса Atlas', payable: 'К оплате',
      assurance: 'Оплата — только с вашего согласия',
      continue: 'Продолжить покупки', addByLink: 'Добавить по ссылке', outside: 'Не входит в сумму к оплате',
      verifying: 'Сверяем цены…', recheckNote: 'Перед оформлением сверим цены с магазинами.',
    },
    sticky: { label: 'Итог корзины' },
    checkout: {
      title: 'Получатель и адрес', hint: 'Кому и куда в Ташкенте доставить посылку.', servedOnly: 'Пока доставляем только по Ташкенту.', outsideServed: 'Не в Ташкенте — пока туда не доставляем', reviewTitle: 'Проверьте заказ', reviewHint: 'Проверьте получателя, состав и сумму.',
      saved: 'Сохранённые получатели', primary: 'основной', passportOk: 'Паспорт добавлен', passportMissing: 'Паспорт не добавлен',
      newRecipient: 'Новый получатель', recipient: 'Получатель (ФИО)', phone: 'Телефон',
      region: 'Область', city: 'Город', street: 'Улица, дом, квартира', streetPlaceholder: 'Начните вводить улицу',
      postal: 'Почтовый индекс', postalHint: '6 цифр, например 100000.', postalMissing: 'У этого получателя не указан индекс. Сохраним его в профиле получателя.', comment: 'Комментарий для курьера',
      next: 'Далее: проверка',
      consent: { before: 'Я ознакомлен(а) с ', link: 'таможенными условиями', after: '.' },
      consentImplied: { before: 'Оформляя заказ, вы принимаете ', link: 'таможенные условия', after: '.' },
      consentRequired: 'Отметьте согласие с таможенными условиями.',
      confirm: 'Оформить заказ', saving: 'Оформляем заказ…', addComment: 'Добавить комментарий для курьера',
      errors: { recipient: 'Укажите имя и фамилию получателя.', address: 'Укажите улицу, дом и квартиру.', city: 'Укажите город.', region: 'Выберите область.' },
      trust: 'Деньги не списываются до вашего подтверждения.', termsLink: 'Условия сервиса', customsLink: 'Таможня',
      trustBalance: (amount, rest) => `С баланса Atlas при оформлении спишется ${amount}.${rest ? ' Остальное — только после вашего подтверждения.' : ''}`,
      nextStepPaid: 'Заказ будет оплачен с баланса Atlas — в «Моих заказах» платить не нужно. Если цена изменится, спросим перед выкупом.',
      nextStep: 'Дальше — оплата в «Моих заказах». Если цена изменится, спросим перед выкупом.', estimated: 'К оплате',
      saveRecipient: 'Сохранить получателя в профиле — для следующих заказов и паспорта',
      rechecked: 'Цены сверены заново. Проверьте сумму и оформите заказ.',
    },
    success: {
      title: 'Заказ оформлен',
      pending: 'Заказ сохранён. Оплатить его можно в «Моих заказах».',
      paid: 'Заказ оформлен и оплачен с баланса Atlas.',
    },
  },
  uz: {
    title: 'Savat',
    steps: ['Savat', 'Qabul qiluvchi', 'Tasdiqlash'],
    stepsLabel: 'Rasmiylashtirish bosqichlari',
    loading: 'Savat yuklanmoqda…',
    signin: { title: 'Savatni ochish uchun kiring', text: 'Savat va buyurtmalar Atlas profilingizda saqlanadi.', action: 'Kirish' },
    empty: { title: 'Savat bo‘sh', text: 'Xorijiy do‘kondagi tovar havolasini qo‘ying, Toshkentgacha yetkazish bilan narxini hisoblaymiz.', paste: 'Havolani qo‘yish', stores: 'Do‘konlarni ko‘rish', favorites: count => `Saqlanganlar · ${count}`, ordered: 'Avval buyurtma qilgansiz' },
    item: { remove: 'O‘chirish', decrease: 'Miqdorni kamaytirish', increase: 'Miqdorni oshirish', quantity: 'Miqdor', storePrice: 'Do‘konda', openStore: 'Do‘konda ochish', parcelFrom: store => `${store} posilkasi`, forQuantity: count => `${count} dona uchun`,
      parcelReserve: missing => `Do‘kon yetkazishi aniqlanmoqda. Bu do‘kondan yana ${missing} — va u bepul.`,
      parcelRoom: (room, store) => `Xalqaro yetkazish kamida 1 kg uchun hisoblanadi — shu posilkaga ${store} dan yana ${room} kg qo‘shilsa, uning narxi o‘zgarmaydi.`,
      moreFrom: store => `${store} dan yana`,
      priceUp: (from, to) => `Do‘kondagi narx oshdi: ${from} → ${to}. Jami qayta hisoblandi.`,
      priceDown: (from, to) => `Do‘kondagi narx tushdi: ${from} → ${to}. Jami qayta hisoblandi.`,
      shippingChanged: (from, to) => `Do‘kon yetkazishi o‘zgardi: ${from} → ${to}.`,
      issues: { currency: 'Do‘kon valyutani o‘zgartirdi — tovarni qayta oching.', variant: 'Bu variant do‘konda topilmadi — uni qayta tanlang.', price: 'Do‘kon narxni tasdiqlamadi — tovarni qayta oching.', unreachable: 'Tekshiruvda do‘kon javob bermadi. Atlas xariddan oldin narxni tekshiradi.', stock: 'Do‘konda savatdagidan kam qoldi — sonini kamaytiring.' },
      reload: 'Tovarni ochish', checked: time => `Narx do‘kon bilan ${time} da tekshirildi` },
    services: {
      optional: 'ixtiyoriy',
      hint: 'Belgilangan xizmatlar buyurtma summasiga kiradi. Ombor xizmatni bajara olmasa, uning narxi Atlas balansiga qaytariladi.',
      quoteHint: 'Narxi ko‘rsatilmagan xizmatlar alohida to‘lanadi: operator summani qabuldan keyin aytadi, faqat roziligingiz bilan bajariladi.',
      percentRule: (rate, high) => `Tovarlar va yetkazish qiymatining ${rate}${high ? ` (${high})` : ''}`, highRule: (threshold, rate) => `${threshold} dan qimmat bo‘lsa — ${rate}`, minRule: sum => `posilka uchun kamida ${sum}`,
      uninsuredLimit: limit => `Bu posilka uchun — ${limit} gacha.`,
      fixed: 'Narx', quote: 'Narxni operator aytadi', quantity: 'Miqdor', required: 'majburiy',
      units: { package: 'posilka', item: 'dona', day: 'kun', photo: 'foto', 'half-hour': '30 daqiqa' },
    },
    summary: {
      title: 'Jami', balance: 'Atlas balansidan foydalanish', available: 'Mavjud', fromBalance: 'Atlas balansidan', payable: 'To‘lovga',
      assurance: 'To‘lov — faqat roziligingiz bilan',
      continue: 'Xaridni davom ettirish', addByLink: 'Havola orqali qo‘shish', outside: 'To‘lov summasiga kirmaydi',
      verifying: 'Narxlar tekshirilmoqda…', recheckNote: 'Rasmiylashtirishdan oldin narxlarni do‘konlar bilan tekshiramiz.',
    },
    sticky: { label: 'Savat jami' },
    checkout: {
      title: 'Qabul qiluvchi va manzil', hint: 'Posilkani Toshkentda kimga va qayerga yetkazamiz.', servedOnly: 'Hozircha faqat Toshkent bo‘ylab yetkazamiz.', outsideServed: 'Toshkentda emas — hozircha u yerga yetkazmaymiz', reviewTitle: 'Buyurtmani tekshiring', reviewHint: 'Qabul qiluvchi, tarkib va summani tekshiring.',
      saved: 'Saqlangan qabul qiluvchilar', primary: 'asosiy', passportOk: 'Pasport qo‘shilgan', passportMissing: 'Pasport qo‘shilmagan',
      newRecipient: 'Yangi qabul qiluvchi', recipient: 'Qabul qiluvchi (F.I.Sh.)', phone: 'Telefon',
      region: 'Viloyat', city: 'Shahar', street: 'Ko‘cha, uy, xonadon', streetPlaceholder: 'Ko‘cha nomini yozing',
      postal: 'Pochta indeksi', postalHint: '6 ta raqam, masalan 100000.', postalMissing: 'Bu qabul qiluvchida indeks ko‘rsatilmagan. Uni qabul qiluvchi profilida saqlaymiz.', comment: 'Kuryer uchun izoh',
      next: 'Keyingi: tekshirish',
      consent: { before: '', link: 'Bojxona shartlari', after: ' bilan tanishdim.' },
      consentImplied: { before: 'Buyurtma berib, ', link: 'bojxona shartlarini', after: ' qabul qilasiz.' },
      consentRequired: 'Bojxona shartlariga roziligingizni belgilang.',
      confirm: 'Buyurtma berish', saving: 'Buyurtma rasmiylashtirilmoqda…', addComment: 'Kuryer uchun izoh qo‘shish',
      errors: { recipient: 'Qabul qiluvchining ism-familiyasini kiriting.', address: 'Ko‘cha, uy va xonadonni kiriting.', city: 'Shaharni kiriting.', region: 'Viloyatni tanlang.' },
      trust: 'Tasdiqlamaguningizcha pul yechilmaydi.', termsLink: 'Xizmat shartlari', customsLink: 'Bojxona',
      trustBalance: (amount, rest) => `Rasmiylashtirishda Atlas balansidan ${amount} yechiladi.${rest ? ' Qolgani — faqat tasdiqlaganingizdan keyin.' : ''}`,
      nextStepPaid: 'Buyurtma Atlas balansidan to‘lanadi — «Buyurtmalarim»da to‘lash shart emas. Narx o‘zgarsa, xariddan oldin so‘raymiz.',
      nextStep: 'Keyin — «Buyurtmalarim»da to‘lov. Narx o‘zgarsa, xariddan oldin so‘raymiz.', estimated: 'To‘lovga',
      saveRecipient: 'Qabul qiluvchini profilga saqlash — keyingi buyurtmalar va pasport uchun',
      rechecked: 'Narxlar qayta tekshirildi. Summani ko‘rib chiqing va buyurtma bering.',
    },
    success: {
      title: 'Buyurtma rasmiylashtirildi',
      pending: 'Buyurtma saqlandi. Uni «Buyurtmalarim»da to‘lash mumkin.',
      paid: 'Buyurtma rasmiylashtirildi va Atlas balansidan to‘landi.',
    },
  },
  en: {
    title: 'Cart',
    steps: ['Cart', 'Recipient', 'Confirmation'],
    stepsLabel: 'Checkout steps',
    loading: 'Loading cart…',
    signin: { title: 'Sign in to open your cart', text: 'Your cart and orders are saved to your Atlas profile.', action: 'Sign in' },
    empty: { title: 'Your cart is empty', text: 'Paste a product link from a store abroad and we calculate the price with delivery to Tashkent.', paste: 'Paste a link', stores: 'Browse stores', favorites: count => `Favourites · ${count}`, ordered: 'You ordered before' },
    item: { remove: 'Remove', decrease: 'Decrease quantity', increase: 'Increase quantity', quantity: 'Quantity', storePrice: 'In store', openStore: 'Open in store', parcelFrom: store => `Parcel from ${store}`, forQuantity: count => `for ${count}`,
      parcelReserve: missing => `Store delivery is being confirmed. Add ${missing} more from this store and it is free.`,
      parcelRoom: (room, store) => `International delivery is charged for at least 1 kg — ${room} kg more from ${store} in this parcel won’t change its price.`,
      moreFrom: store => `More from ${store}`,
      priceUp: (from, to) => `The store price went up: ${from} → ${to}. Total recalculated.`,
      priceDown: (from, to) => `The store price went down: ${from} → ${to}. Total recalculated.`,
      shippingChanged: (from, to) => `Store delivery changed: ${from} → ${to}.`,
      issues: { currency: 'The store changed its currency — open the item again.', variant: 'This option is no longer listed — choose it again.', price: 'The store did not confirm the price — open the item again.', unreachable: 'The store did not answer the check. Atlas confirms the price before buying.', stock: 'The store has fewer left than your cart asks for — lower the quantity.' },
      reload: 'Open item', checked: time => `Price checked with the store at ${time}` },
    services: {
      optional: 'optional',
      hint: 'Ticked services are part of the order total. If the warehouse cannot do one, its price goes back to your Atlas balance.',
      quoteHint: 'Services without a price are paid separately: an operator quotes them after intake, and they are done only with your approval.',
      percentRule: (rate, high) => `${rate} of the goods and delivery${high ? ` (${high})` : ''}`, highRule: (threshold, rate) => `over ${threshold}: ${rate}`, minRule: sum => `at least ${sum} per parcel`,
      uninsuredLimit: limit => `For this parcel — up to ${limit}.`,
      fixed: 'Price', quote: 'Operator will quote', quantity: 'Quantity', required: 'required',
      units: { package: 'package', item: 'item', day: 'day', photo: 'photo', 'half-hour': '30 min' },
    },
    summary: {
      title: 'Summary', balance: 'Use Atlas balance', available: 'Available', fromBalance: 'From Atlas balance', payable: 'To pay',
      assurance: 'Payment only with your approval',
      continue: 'Continue shopping', addByLink: 'Add by link', outside: 'Not in the amount to pay',
      verifying: 'Checking prices…', recheckNote: 'We check prices with the stores before checkout.',
    },
    sticky: { label: 'Cart total' },
    checkout: {
      title: 'Recipient and address', hint: 'Who receives the parcel and where in Tashkent.', servedOnly: 'For now we deliver only within Tashkent.', outsideServed: 'Not in Tashkent — we do not deliver there yet', reviewTitle: 'Review your order', reviewHint: 'Check the recipient, items and total.',
      saved: 'Saved recipients', primary: 'primary', passportOk: 'Passport added', passportMissing: 'No passport added',
      newRecipient: 'New recipient', recipient: 'Recipient (full name)', phone: 'Phone',
      region: 'Region', city: 'City', street: 'Street, building, apartment', streetPlaceholder: 'Start typing a street',
      postal: 'Postal code', postalHint: '6 digits, for example 100000.', postalMissing: 'This recipient has no postal code yet. We will save it to the recipient.', comment: 'Note for the courier',
      next: 'Next: review',
      consent: { before: 'I have read the ', link: 'customs terms', after: '.' },
      consentImplied: { before: 'By placing the order, you accept the ', link: 'customs terms', after: '.' },
      consentRequired: 'Please confirm the customs terms.',
      confirm: 'Place order', saving: 'Placing order…', addComment: 'Add a note for the courier',
      errors: { recipient: 'Enter the recipient’s full name.', address: 'Enter the street, building and apartment.', city: 'Enter the city.', region: 'Choose a region.' },
      trust: 'No money is taken until you confirm.', termsLink: 'Terms of service', customsLink: 'Customs',
      trustBalance: (amount, rest) => `${amount} is taken from your Atlas balance when you place the order.${rest ? ' The rest only after you confirm.' : ''}`,
      nextStepPaid: 'The order is paid from your Atlas balance — nothing to pay in My orders. If the price changes, we ask before buying.',
      nextStep: 'Next: payment in My orders. If the price changes, we ask before buying.', estimated: 'To pay',
      saveRecipient: 'Save this recipient to your profile — for next orders and the passport',
      rechecked: 'Prices were checked again. Review the total and place the order.',
    },
    success: {
      title: 'Order placed',
      pending: 'Order saved. You can pay for it in My orders.',
      paid: 'Order placed and paid from your Atlas balance.',
    },
  },
});

export type LinkOrderCopy = {
  title: string;
  lead: string;
  leadLoaded: string;
  label: string;
  placeholder: string;
  calculate: string;
  loading: string;
  hint: string;
  stores: string;
  batch: string;
  openStore: string;
  /** Opens an empty link field to paste a new link into. */
  change: string;
  /** The link last copied replaces this one; the same link (or none) opens the empty field instead. */
  replace: string;
  replaceHint: string;
  /** Shown once after "Поделиться → Atlas" brought text without a web link. */
  sharedNoLink: string;
  storePrice: string;
  checkedAt: (time: string) => string;
  unconfirmed: string;
  total: string;
  emptyTotal: string;
  data: string;
  shippingReserve: string;
  storeShipping: (amount: string) => string;
  kg: string;
  add: string;
  addShort: string;
  signinAdd: string;
  guest: string;
  details: string;
  unnamed: string;
  fillFromStore: string;
  /** Short sign-in label for the phone total bar; `signinAdd` says the item goes to the cart after sign-in. */
  signinAddShort: string;
  /** Where this device keeps nothing (blocked storage): an honest sign-in label and guest note, no promise. */
  signinContinue: string;
  guestNoKeep: string;
  /** While nothing is chosen among several options: the total of the lowest-priced option, labelled "from". */
  fromLabel: string;
  fromNote: string;
  /** The add button's text while the size is still to choose (the colour and option use the page's own words). */
  chooseSize: string;
  /** A store Atlas does not read, before the option, price and weight are typed in. */
  manualTotal: string;
  /** The delivery speed the total uses; the other one is chosen in the cart (`expressInCart` follows "Express is N days faster — "). */
  speedLabel: string;
  standardInCart: string;
  expressInCart: string;
  /** The empty page: stores to get a link from, three steps, and the way to every store (`all` gets their count). */
  where: { title: string; steps: string[]; all: (count: number) => string };
  /** Items this person started on this device and did not add yet. */
  recent: { title: string; continue: string };
  /** Opening the page without a link brought back the unfinished draft. */
  resumed: (host: string) => string;
  startNew: string;
  /** An earlier choice that cannot be applied as it was: the store did not answer, or now lists its own options. */
  choice: { unanswered: (list: string) => string; typed: (item: string) => string };
  /** Calculation details Atlas loaded from the store: shown as read-only lines with a lock. */
  locked: {
    badge: string; catalogBadge: string; hint: string; catalogHint: string; value: string;
    note: (time: string) => string; partNote: string; catalogNote: string; manualNote: string;
    reserve: (amount: string) => string; byOption: string; weight: string;
  };
  /** A chosen option the reloaded product no longer sells; another one is never picked silently. */
  optionGone: (labels: string[]) => string;
  /** The cart add a guest asked for, sent after sign-in; `…Elsewhere` when it was sent from the cart, not the item page. */
  pending: {
    added: (units: number) => string; addedItem: (name: string, units: number) => string; changed: string; failed: string;
    changedElsewhere: string; failedElsewhere: string; open: string; sending: string; speedKept: string; notKept: string;
  };
};

export const linkOrderCopy: Record<Locale, LinkOrderCopy> = /*@__PURE__*/withCyrillic({
  ru: {
    title: 'Заказ по ссылке', lead: 'Вставьте ссылку на товар из зарубежного магазина, и мы посчитаем итог с доставкой до Ташкента.', leadLoaded: 'Выберите вариант и проверьте расчёт.',
    label: 'Ссылка на товар', placeholder: 'Вставьте ссылку', calculate: 'Рассчитать', loading: 'Загружаем цену и варианты из магазина…',
    hint: 'Нужна ссылка на страницу товара: Nike, Zara, Amazon, eBay и другие магазины.', stores: 'Где это работает', batch: 'Добавить несколько ссылок',
    openStore: 'Открыть в магазине', change: 'Изменить ссылку', replace: 'Заменить ссылку', replaceHint: 'Вставить ссылку из буфера обмена', sharedNoLink: 'В том, чем вы поделились, нет ссылки на товар. Вставьте её сюда.', storePrice: 'Цена в магазине', checkedAt: time => `проверено в ${time}`,
    unconfirmed: 'Магазин не подтвердил все данные — проверьте их ниже.', total: 'Итого с доставкой до Ташкента', emptyTotal: 'Укажите цену и вес — покажем итог.',
    data: 'Данные для расчёта', shippingReserve: 'доставка магазина: резерв', storeShipping: amount => `доставка магазина ${amount}`, kg: 'кг',
    add: 'Добавить в корзину', addShort: 'В корзину', signinAdd: 'Войти и добавить в корзину', guest: 'Входить сейчас не нужно: корзина сохранится в этом браузере, а войти можно при оформлении.', details: 'Подробности загрузки',
    unnamed: 'Название не получено — укажите его ниже', fillFromStore: 'Заполните по странице товара в магазине.',
    signinAddShort: 'Войти и добавить',
    locked: {
      badge: 'Загружено Atlas', catalogBadge: 'Из каталога Atlas', hint: 'Только для просмотра — Atlas получил их из магазина.', catalogHint: 'Только для просмотра — значения из каталога Atlas.', value: 'изменить нельзя',
      note: time => `Эти данные Atlas получил из магазина${time ? ` в ${time}` : ''} — изменить их нельзя. Если что-то не совпадает с магазином, напишите в комментарии к заказу.`,
      partNote: 'Поля без замка магазин не сообщил — заполните их по странице товара.',
      catalogNote: 'Значения с замком взяты из каталога Atlas — изменить их нельзя. Если что-то не совпадает с магазином, напишите в комментарии к заказу.',
      manualNote: 'Atlas не смог загрузить эти данные из магазина — заполните их по странице товара. Перед выкупом Atlas сверит их с магазином.',
      reserve: amount => `резерв ${amount}`, byOption: 'по выбранному варианту', weight: 'Вес — оценка Atlas. Склад взвесит посылку, поэтому точный вес указывать не нужно.',
    },
    optionGone: labels => labels.length > 1 ? `Варианты ${labels.map(label => `«${label}»`).join(', ')} больше не продаются — выберите другие.` : `Вариант «${labels[0] ?? ''}» больше не продаётся — выберите другой.`,
    signinContinue: 'Войти и продолжить',
    guestNoKeep: 'Этот браузер не сохраняет данные сайта (приватный режим): войдите, и товар попадёт в корзину аккаунта.',
    fromLabel: 'К оплате от', fromNote: 'Для самого недорогого варианта. Точная сумма — после выбора.', chooseSize: 'Выберите размер',
    manualTotal: 'Впишите вариант, цену и вес — покажем итог.',
    speedLabel: 'Доставка', standardInCart: 'Обычную доставку можно выбрать в корзине.', expressInCart: 'его можно выбрать в корзине',
    where: {
      title: 'Откуда взять ссылку',
      steps: ['Откройте товар в магазине и скопируйте ссылку', 'Вставьте её сюда — Atlas посчитает итог в сумах', 'Выберите вариант и добавьте в корзину'],
      all: count => `Все магазины (${count})`,
    },
    recent: { title: 'Недавно считали', continue: 'Продолжить' },
    resumed: host => `Вернули незавершённый заказ: ${host}`, startNew: 'Начать с новой ссылки',
    choice: {
      unanswered: list => `Магазин сейчас не ответил, поэтому варианты не загрузились. Раньше вы выбрали: ${list} — укажите вариант вручную.`,
      typed: item => `Раньше вы указали «${item}». Теперь магазин показал свои варианты — выберите подходящий.`,
    },
    pending: {
      added: units => `Товар добавлен в корзину: +${units} шт.`, addedItem: (name, units) => `Добавлено в корзину: «${name}», ${units} шт.`,
      changed: 'Пока вы входили, цена в магазине изменилась — товар не добавлен. Проверьте новый итог и добавьте его снова.',
      failed: 'Не удалось добавить товар после входа. Проверьте данные и добавьте его ещё раз.',
      changedElsewhere: 'Пока вы входили, цена в магазине изменилась — товар не добавлен. Откройте товар, проверьте новый итог и добавьте его снова.',
      failedElsewhere: 'Не удалось добавить товар после входа. Откройте товар и добавьте его ещё раз.',
      open: 'Открыть товар', sending: 'Добавляем товар в корзину после входа…',
      speedKept: 'В корзине оставлена прежняя скорость доставки — её можно сменить в корзине.',
      notKept: 'Не удалось запомнить товар на этом устройстве. Войдите — после входа добавьте его ещё раз.',
    },
  },
  uz: {
    title: 'Havola orqali buyurtma', lead: 'Xorijiy do‘kondagi tovar havolasini qo‘ying, Toshkentgacha yetkazish bilan jami summani hisoblaymiz.', leadLoaded: 'Variantni tanlang va hisobni tekshiring.',
    label: 'Tovar havolasi', placeholder: 'Havolani qo‘ying', calculate: 'Hisoblash', loading: 'Do‘kondan narx va variantlar yuklanmoqda…',
    hint: 'Tovar sahifasi havolasi kerak: Nike, Zara, Amazon, eBay va boshqa do‘konlar.', stores: 'Qayerlarda ishlaydi', batch: 'Bir nechta havola qo‘shish',
    openStore: 'Do‘konda ochish', change: 'Havolani o‘zgartirish', replace: 'Havolani almashtirish', replaceHint: 'Buferdagi havolani qo‘yish', sharedNoLink: 'Ulashilgan matnda mahsulot havolasi yo‘q. Uni shu yerga qo‘ying.', storePrice: 'Do‘kondagi narx', checkedAt: time => `${time} da tekshirildi`,
    unconfirmed: 'Do‘kon barcha ma’lumotlarni tasdiqlamadi — quyida tekshiring.', total: 'Toshkentgacha yetkazish bilan jami', emptyTotal: 'Narx va vaznni kiriting — jami summani ko‘rsatamiz.',
    data: 'Hisob uchun ma’lumotlar', shippingReserve: 'do‘kon yetkazishi: zaxira', storeShipping: amount => `do‘kon yetkazishi ${amount}`, kg: 'kg',
    add: 'Savatga qo‘shish', addShort: 'Savatga', signinAdd: 'Kirib, savatga qo‘shish', guest: 'Hozir kirish shart emas: savat shu brauzerda saqlanadi, kirishni rasmiylashtirishda qilasiz.', details: 'Yuklash tafsilotlari',
    unnamed: 'Nomi olinmadi — quyida kiriting', fillFromStore: 'Do‘kondagi tovar sahifasiga qarab to‘ldiring.',
    signinAddShort: 'Kirib qo‘shish',
    locked: {
      badge: 'Atlas yukladi', catalogBadge: 'Atlas katalogidan', hint: 'Faqat ko‘rish uchun — Atlas ularni do‘kondan oldi.', catalogHint: 'Faqat ko‘rish uchun — qiymatlar Atlas katalogidan.', value: 'o‘zgartirib bo‘lmaydi',
      note: time => `Bu ma’lumotlarni Atlas do‘kondan${time ? ` ${time} da` : ''} oldi — ularni o‘zgartirib bo‘lmaydi. Do‘kondagi bilan mos kelmasa, buyurtmaga izohda yozing.`,
      partNote: 'Qulfsiz maydonlarni do‘kon ko‘rsatmagan — ularni tovar sahifasiga qarab to‘ldiring.',
      catalogNote: 'Qulfli qiymatlar Atlas katalogidan olingan — ularni o‘zgartirib bo‘lmaydi. Do‘kondagi bilan mos kelmasa, buyurtmaga izohda yozing.',
      manualNote: 'Atlas bu ma’lumotlarni do‘kondan yuklay olmadi — ularni tovar sahifasiga qarab to‘ldiring. Xariddan oldin Atlas ularni do‘kon bilan solishtiradi.',
      reserve: amount => `zaxira ${amount}`, byOption: 'tanlangan variant bo‘yicha', weight: 'Vazn — Atlas bahosi. Ombor jo‘natmani tortadi, shuning uchun aniq vaznni kiritish shart emas.',
    },
    optionGone: labels => labels.length > 1 ? `${labels.map(label => `«${label}»`).join(', ')} variantlari endi sotilmaydi — boshqasini tanlang.` : `«${labels[0] ?? ''}» varianti endi sotilmaydi — boshqasini tanlang.`,
    signinContinue: 'Kirish va davom etish',
    guestNoKeep: 'Bu brauzer sayt ma’lumotlarini saqlamaydi (maxfiy rejim): kiring, tovar akkaunt savatiga tushadi.',
    fromLabel: 'To‘lovga, kamida', fromNote: 'Eng arzon variant uchun. Aniq summa — tanlaganingizdan keyin.', chooseSize: 'O‘lchamni tanlang',
    manualTotal: 'Variant, narx va vaznni kiriting — jamini ko‘rsatamiz.',
    speedLabel: 'Yetkazish', standardInCart: 'Oddiy yetkazishni savatda tanlash mumkin.', expressInCart: 'uni savatda tanlash mumkin',
    where: {
      title: 'Havolani qayerdan olish mumkin',
      steps: ['Do‘konda tovarni oching va havolasini nusxalang', 'Shu yerga qo‘ying — Atlas jamini so‘mda hisoblaydi', 'Variantni tanlab, savatga qo‘shing'],
      all: count => `Barcha do‘konlar (${count})`,
    },
    recent: { title: 'Yaqinda hisoblanganlar', continue: 'Davom etish' },
    resumed: host => `Tugallanmagan buyurtma qaytarildi: ${host}`, startNew: 'Yangi havoladan boshlash',
    choice: {
      unanswered: list => `Do‘kon hozir javob bermadi, shuning uchun variantlar yuklanmadi. Avval tanlaganingiz: ${list} — variantni qo‘lda kiriting.`,
      typed: item => `Avval «${item}» ni kiritgansiz. Endi do‘kon o‘z variantlarini ko‘rsatdi — mosini tanlang.`,
    },
    pending: {
      added: units => `Tovar savatga qo‘shildi: +${units} dona`, addedItem: (name, units) => `Savatga qo‘shildi: «${name}», ${units} dona`,
      changed: 'Siz kirayotganingizda do‘kondagi narx o‘zgardi — tovar qo‘shilmadi. Yangi jamini tekshirib, uni qayta qo‘shing.',
      failed: 'Kirgandan keyin tovarni qo‘shib bo‘lmadi. Ma’lumotlarni tekshirib, uni qayta qo‘shing.',
      changedElsewhere: 'Siz kirayotganingizda do‘kondagi narx o‘zgardi — tovar qo‘shilmadi. Tovarni ochib, yangi jamini tekshiring va qayta qo‘shing.',
      failedElsewhere: 'Kirgandan keyin tovarni qo‘shib bo‘lmadi. Tovarni ochib, uni qayta qo‘shing.',
      open: 'Tovarni ochish', sending: 'Kirgandan keyin tovarni savatga qo‘shyapmiz…',
      speedKept: 'Savatda avvalgi yetkazish tezligi qoldirildi — uni savatda o‘zgartirish mumkin.',
      notKept: 'Tovarni bu qurilmada eslab qolib bo‘lmadi. Kiring — kirgandan keyin uni qayta qo‘shing.',
    },
  },
  en: {
    title: 'Order by link', lead: 'Paste a product link from a store abroad and we calculate the total with delivery to Tashkent.', leadLoaded: 'Choose an option and review the estimate.',
    label: 'Product link', placeholder: 'Paste a link', calculate: 'Calculate', loading: 'Loading price and options from the store…',
    hint: 'Use a product page link: Nike, Zara, Amazon, eBay and other stores.', stores: 'Where it works', batch: 'Add several links',
    openStore: 'Open in store', change: 'Change link', replace: 'Replace link', replaceHint: 'Paste the link from the clipboard', sharedNoLink: 'What you shared has no product link. Paste it here.', storePrice: 'Store price', checkedAt: time => `checked at ${time}`,
    unconfirmed: 'The store did not confirm every detail — review them below.', total: 'Total with delivery to Tashkent', emptyTotal: 'Enter a price and weight to see the total.',
    data: 'Calculation details', shippingReserve: 'store delivery: reserve', storeShipping: amount => `store delivery ${amount}`, kg: 'kg',
    add: 'Add to cart', addShort: 'Add', signinAdd: 'Sign in and add to cart', guest: 'No need to sign in now: the cart stays in this browser, and you sign in at checkout.', details: 'Import details',
    unnamed: 'No name received — enter it below', fillFromStore: 'Fill these in from the product page in the store.',
    signinAddShort: 'Sign in & add',
    locked: {
      badge: 'Loaded by Atlas', catalogBadge: 'From the Atlas catalog', hint: 'View only — Atlas got these from the store.', catalogHint: 'View only — values from the Atlas catalog.', value: 'cannot be changed',
      note: time => `Atlas got these details from the store${time ? ` at ${time}` : ''} — they cannot be changed. If something differs from the store, say so in the order comment.`,
      partNote: 'The store did not give the fields without a lock — fill them in from the product page.',
      catalogNote: 'Values with a lock come from the Atlas catalog and cannot be changed. If something differs from the store, say so in the order comment.',
      manualNote: 'Atlas could not load these details from the store — fill them in from the product page. Atlas checks them with the store before buying.',
      reserve: amount => `reserve ${amount}`, byOption: 'per chosen option', weight: 'Weight is an Atlas estimate. The warehouse weighs the parcel, so you do not need the exact weight.',
    },
    optionGone: labels => labels.length > 1 ? `Options ${labels.map(label => `“${label}”`).join(', ')} are no longer sold — choose others.` : `Option “${labels[0] ?? ''}” is no longer sold — choose another.`,
    signinContinue: 'Sign in and continue',
    guestNoKeep: 'This browser keeps no site data (private mode): sign in and the item goes to your account’s cart.',
    fromLabel: 'To pay, from', fromNote: 'For the lowest-priced option. The exact total follows your choice.', chooseSize: 'Choose a size',
    manualTotal: 'Enter the option, price and weight to see the total.',
    speedLabel: 'Delivery', standardInCart: 'You can switch to standard delivery in the cart.', expressInCart: 'you can choose it in the cart',
    where: {
      title: 'Where to get a link',
      steps: ['Open the item in the store and copy its link', 'Paste it here — Atlas works out the total in soum', 'Choose an option and add it to your cart'],
      all: count => `All stores (${count})`,
    },
    recent: { title: 'Recently checked', continue: 'Continue' },
    resumed: host => `Your unfinished order is back: ${host}`, startNew: 'Start with a new link',
    choice: {
      unanswered: list => `The store did not answer just now, so its options did not load. You chose earlier: ${list} — enter the option by hand.`,
      typed: item => `You entered “${item}” earlier. The store now lists its own options — choose the matching one.`,
    },
    pending: {
      added: units => `Added to your cart: ${units} pcs`, addedItem: (name, units) => `Added to your cart: “${name}”, ${units} pcs`,
      changed: 'The store price changed while you were signing in — the item was not added. Check the new total and add it again.',
      failed: 'Could not add the item after sign-in. Check the details and add it again.',
      changedElsewhere: 'The store price changed while you were signing in — the item was not added. Open the item, check the new total and add it again.',
      failedElsewhere: 'Could not add the item after sign-in. Open the item and add it again.',
      open: 'Open item', sending: 'Adding the item to your cart after sign-in…',
      speedKept: 'Your cart keeps its earlier delivery speed — you can change it in the cart.',
      notKept: 'This device could not keep the item. Sign in, then add it again.',
    },
  },
});
