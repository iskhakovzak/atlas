import {z} from 'zod';
import {courierAllowanceUsd} from './customs.ts';
import {toCyrillic} from './uz-cyrl.ts';

/**
 * The operator's quick replies (owner, 30.11.2026): a library by topic in ru/uz/en (Uzbek Cyrillic is the Latin text
 * transliterated), with placeholders filled from the customer's order. The operator edits it in the admin
 * (market_settings "telegram-templates"); without an edit the defaults below apply. Plain text only.
 */
export const templateLanguages = ['ru', 'uz', 'en'] as const;
type Base = typeof templateLanguages[number];
export type TemplateLanguage = Base | 'oz';
type Words = Record<Base, string>;

export const templateCategories = ['greeting', 'price', 'payment', 'customs', 'passport', 'warehouse', 'delivery', 'returns', 'guarantee', 'thanks'] as const;
export type TemplateCategory = typeof templateCategories[number];
export const categoryLabels: Record<TemplateCategory, Words> = {
  greeting:{ru:'👋 Приветствие',uz:'👋 Salomlashish',en:'👋 Greeting'},
  price:{ru:'🏷 Цена и наличие',uz:'🏷 Narx va mavjudlik',en:'🏷 Price & stock'},
  payment:{ru:'💳 Оплата',uz:'💳 To‘lov',en:'💳 Payment'},
  customs:{ru:'🛃 Таможня',uz:'🛃 Bojxona',en:'🛃 Customs'},
  passport:{ru:'🪪 Паспорт',uz:'🪪 Pasport',en:'🪪 Passport'},
  warehouse:{ru:'🏬 Склад',uz:'🏬 Ombor',en:'🏬 Warehouse'},
  delivery:{ru:'🚚 Доставка',uz:'🚚 Yetkazish',en:'🚚 Delivery'},
  returns:{ru:'↩️ Возврат',uz:'↩️ Qaytarish',en:'↩️ Returns'},
  guarantee:{ru:'🛡 Сохранность',uz:'🛡 Saqlash kafolati',en:'🛡 Safekeeping'},
  thanks:{ru:'🙏 Спасибо',uz:'🙏 Rahmat',en:'🙏 Thanks'},
};

/** {name} — the customer's first name, {order} — order number, {sum} — its total, {stage} — parcel stage, {eta} — delivery window. */
export const placeholders = ['name', 'order', 'sum', 'stage', 'eta'] as const;
export type Placeholder = typeof placeholders[number];
export type TemplateValues = Partial<Record<Placeholder, string>>;

const id = z.string().regex(/^[a-z0-9-]{1,16}$/);
const words = (max:number) => z.object({ru:z.string().trim().min(1).max(max),uz:z.string().trim().min(1).max(max),en:z.string().trim().min(1).max(max)}).strict();
export const templateSchema = z.object({id, category:z.enum(templateCategories), label:words(24), text:words(1200)}).strict();
export type SupportTemplate = z.infer<typeof templateSchema>;
export const templateLibrarySchema = z.array(templateSchema).min(1).max(80)
  .refine(list => new Set(list.map(item => item.id)).size === list.length, 'duplicate id');

const t = (idValue:string, category:TemplateCategory, label:Words, text:Words):SupportTemplate => ({id:idValue, category, label, text});
const limit = '$' + courierAllowanceUsd;

export const defaultTemplates: SupportTemplate[] = [
  t('hello','greeting',{ru:'Здравствуйте',uz:'Assalomu alaykum',en:'Hello'},{
    ru:'Здравствуйте, {name}! Это поддержка Atlas. Чем можем помочь?',
    uz:'Assalomu alaykum, {name}! Bu Atlas yordam xizmati. Qanday yordam bera olamiz?',
    en:'Hello {name}! This is Atlas support. How can we help?'}),
  t('wait','greeting',{ru:'Минутку',uz:'Bir daqiqa',en:'One moment'},{
    ru:'Минутку, уточняю информацию — скоро вернусь с ответом.',
    uz:'Bir daqiqa, ma’lumotni aniqlayapman — tez orada javob beraman.',
    en:'One moment, I am checking this and will be right back.'}),
  t('checking','price',{ru:'Проверяем',uz:'Tekshiryapmiz',en:'Checking'},{
    ru:'Принято! Проверяем наличие и цену в магазине. Напишем сюда, как только будет ответ.',
    uz:'Qabul qilindi! Do‘konda mavjudlik va narxni tekshiryapmiz. Javob bo‘lishi bilan shu yerga yozamiz.',
    en:'Got it! We are checking stock and the price with the store and will reply here as soon as we know.'}),
  t('price','price',{ru:'Сверим сумму',uz:'Summani tekshiramiz',en:'Total check'},{
    ru:'Итоговую сумму сверим перед оплатой. Если цена в магазине изменится, сначала согласуем её с вами.',
    uz:'Jami summani to‘lovdan oldin tekshiramiz. Do‘kondagi narx o‘zgarsa, avval siz bilan kelishamiz.',
    en:'We verify the final total before payment. If the store price changes, we agree it with you first.'}),
  t('no-stock','price',{ru:'Нет в наличии',uz:'Mavjud emas',en:'Out of stock'},{
    ru:'К сожалению, этого варианта сейчас нет в магазине. Можем подобрать другой размер или цвет — напишите, что подойдёт.',
    uz:'Afsuski, bu variant hozir do‘konda yo‘q. Boshqa o‘lcham yoki rang tanlashimiz mumkin — qaysi biri mos kelishini yozing.',
    en:'Unfortunately this option is out of stock at the store. We can pick another size or colour — tell us what works for you.'}),
  t('price-up','price',{ru:'Цена изменилась',uz:'Narx o‘zgardi',en:'Price changed'},{
    ru:'Магазин изменил цену по заказу {order}. Текущий итог — {sum}. Если согласны, подтвердите в разделе «Мои заказы».',
    uz:'Do‘kon {order} buyurtmasi narxini o‘zgartirdi. Joriy jami — {sum}. Rozi bo‘lsangiz, «Buyurtmalarim» bo‘limida tasdiqlang.',
    en:'The store changed the price for order {order}. The current total is {sum}. If you agree, confirm it in “My orders”.'}),
  t('pay-how','payment',{ru:'Как оплатить',uz:'Qanday to‘lash',en:'How to pay'},{
    ru:'Сумму и способ оплаты оператор подтвердит в этом чате. Данные карты и коды из SMS сюда присылать не нужно.',
    uz:'Summa va to‘lov usulini operator shu chatda tasdiqlaydi. Karta ma’lumotlari va SMS kodlarini bu yerga yubormang.',
    en:'An operator will confirm the amount and payment method in this chat. Please do not send card details or SMS codes here.'}),
  t('pay-noted','payment',{ru:'Оплату отметили',uz:'To‘lov qayd etildi',en:'Payment noted'},{
    ru:'Спасибо! Оплату по заказу {order} отметили. Дальше — выкуп в магазине, сообщим о каждом этапе.',
    uz:'Rahmat! {order} buyurtmasi bo‘yicha to‘lov qayd etildi. Keyingi qadam — do‘kondan xarid, har bir bosqich haqida xabar beramiz.',
    en:'Thank you! We have noted the payment for order {order}. Next we buy it from the store and will update you at every stage.'}),
  t('customs-limit','customs',{ru:'Лимит '+limit,uz:limit+' limiti',en:limit+' limit'},{
    ru:'Без пошлины можно ввезти покупки до '+limit+' в месяц на одного получателя. Сверх лимита начисляется пошлина — её расчёт виден в корзине до оплаты.',
    uz:'Bir qabul qiluvchiga oyiga '+limit+' gacha xarid bojsiz olib kiriladi. Limitdan oshsa, boj hisoblanadi — hisob-kitob to‘lovdan oldin savatda ko‘rinadi.',
    en:'Purchases up to '+limit+' a month per recipient enter duty-free. Above the limit customs duty applies — you will see it in the cart before paying.'}),
  t('duty','customs',{ru:'Пошлина',uz:'Boj',en:'Duty'},{
    ru:'По заказу {order} начислена таможенная пошлина. Подробности — в разделе «Мои заказы».',
    uz:'{order} buyurtmasi uchun bojxona boji hisoblandi. Tafsilotlar — «Buyurtmalarim» bo‘limida.',
    en:'Customs duty applies to order {order}. See the details in “My orders”.'}),
  t('passport','passport',{ru:'Нужен паспорт',uz:'Pasport kerak',en:'Passport needed'},{
    ru:'Для таможни нужен паспорт получателя. Добавьте его на сайте Atlas: Профиль → Документы. В чат паспорт присылать не нужно.',
    uz:'Bojxona uchun qabul qiluvchining pasporti kerak. Uni Atlas saytida qo‘shing: Profil → Hujjatlar. Pasportni chatga yubormang.',
    en:'Customs needs the recipient’s passport. Please add it on the Atlas website: Profile → Documents. Do not send the passport in this chat.'}),
  t('passport-why','passport',{ru:'Зачем паспорт',uz:'Pasport nima uchun',en:'Why a passport'},{
    ru:'Паспорт нужен для таможенной декларации на имя получателя. Добавьте его на сайте — в чат паспорт не присылайте.',
    uz:'Pasport qabul qiluvchi nomiga bojxona deklaratsiyasi uchun kerak. Uni saytda qo‘shing — chatga yubormang.',
    en:'The passport is needed for the customs declaration in the recipient’s name. Add it on the website — not in this chat.'}),
  t('warehouse','warehouse',{ru:'На складе',uz:'Omborda',en:'At warehouse'},{
    ru:'Посылка {order} пришла на наш склад. Сообщим, когда она отправится в Ташкент.',
    uz:'{order} posilkasi omborimizga keldi. Toshkentga jo‘natilganda xabar beramiz.',
    en:'Parcel {order} has arrived at our warehouse. We will let you know when it leaves for Tashkent.'}),
  t('weighed','warehouse',{ru:'Взвесили',uz:'Tortildi',en:'Weighed'},{
    ru:'Посылку {order} взвесили на складе. Итог по доставке виден в разделе «Мои заказы».',
    uz:'{order} posilkasi omborda tortildi. Yetkazish bo‘yicha jami «Buyurtmalarim» bo‘limida.',
    en:'Parcel {order} has been weighed at the warehouse. See the delivery total in “My orders”.'}),
  t('transit','delivery',{ru:'В пути',uz:'Yo‘lda',en:'In transit'},{
    ru:'Посылка {order} в пути в Ташкент. Сейчас этап: {stage}.',
    uz:'{order} posilkasi Toshkentga yo‘lda. Hozirgi bosqich: {stage}.',
    en:'Parcel {order} is on its way to Tashkent. Current stage: {stage}.'}),
  t('eta','delivery',{ru:'Срок',uz:'Muddat',en:'Timing'},{
    ru:'Ориентир по доставке заказа {order} — {eta}. Точный срок зависит от магазина и таможни.',
    uz:'{order} buyurtmasini yetkazishning taxminiy muddati — {eta}. Aniq muddat do‘kon va bojxonaga bog‘liq.',
    en:'The delivery estimate for order {order} is {eta}. The exact timing depends on the store and customs.'}),
  t('tashkent','delivery',{ru:'Только Ташкент',uz:'Faqat Toshkent',en:'Tashkent only'},{
    ru:'Сейчас мы доставляем только по Ташкенту.',
    uz:'Hozircha faqat Toshkent bo‘ylab yetkazib beramiz.',
    en:'At the moment we deliver within Tashkent only.'}),
  t('return','returns',{ru:'Что не так',uz:'Nima muammo',en:'What happened'},{
    ru:'Опишите, пожалуйста, что не так с товаром, и приложите фото. Оператор проверит и предложит решение.',
    uz:'Iltimos, tovarda nima muammo borligini yozing va rasm yuboring. Operator tekshirib, yechim taklif qiladi.',
    en:'Please describe what is wrong with the item and attach a photo. An operator will check and suggest a solution.'}),
  t('claim','returns',{ru:'Претензия принята',uz:'Da’vo qabul qilindi',en:'Claim received'},{
    ru:'Претензию по заказу {order} получили. Рассмотрим и ответим в этом чате.',
    uz:'{order} buyurtmasi bo‘yicha da’voni oldik. Ko‘rib chiqib, shu chatda javob beramiz.',
    en:'We have received your claim for order {order}. We will review it and reply in this chat.'}),
  t('guarantee','guarantee',{ru:'Гарантия',uz:'Kafolat',en:'Guarantee'},{
    ru:'Если с посылкой что-то случится в пути, действует гарантия сохранности Atlas на условиях оферты. Подробности — в правилах Atlas на сайте.',
    uz:'Yo‘lda posilkaga biror narsa bo‘lsa, oferta shartlari asosida Atlas saqlash kafolati amal qiladi. Tafsilotlar — saytdagi Atlas qoidalarida.',
    en:'If anything happens to the parcel in transit, the Atlas safekeeping guarantee applies under the terms of the offer. See the Atlas terms on the website.'}),
  t('done','thanks',{ru:'Рады помочь',uz:'Xursandmiz',en:'Happy to help'},{
    ru:'Рады помочь! Если появятся вопросы — пишите сюда.',
    uz:'Yordam berganimizdan xursandmiz! Savollar bo‘lsa, shu yerga yozing.',
    en:'Happy to help! Message us here if you have more questions.'}),
  t('bye','thanks',{ru:'Спасибо',uz:'Rahmat',en:'Thank you'},{
    ru:'Спасибо, что выбрали Atlas! Хорошего дня.',
    uz:'Atlasni tanlaganingiz uchun rahmat! Kuningiz xayrli o‘tsin.',
    en:'Thank you for choosing Atlas! Have a great day.'}),
];

export function templateWords(words:Words, lang:TemplateLanguage) {
  return lang === 'oz' ? toCyrillic(words.uz) : words[lang];
}

/** The placeholders a text uses. */
export function templatePlaceholders(text:string) {
  return placeholders.filter(key => text.includes('{' + key + '}'));
}

/** Fills the placeholders; `missing` lists those with no value (shown as "…" so the operator edits before sending). */
export function fillTemplate(text:string, values:TemplateValues) {
  const missing:Placeholder[] = [];
  const filled = text.replace(/\{(name|order|sum|stage|eta)\}/g, (_, key:Placeholder) => {
    const value = values[key]?.trim();
    if (value) return value;
    missing.push(key);
    return key === 'name' ? '' : '…';
  }).replace(/ {2,}/g, ' ').replace(/\s+([,!?.])/g, '$1').replace(/,([!?.])/g, '$1').trim();
  return {text:filled, missing:[...new Set(missing)]};
}

/** Most used first (the bot's top row), then the library order. */
export function rankTemplates(list:readonly SupportTemplate[], usage:Readonly<Record<string, number>>) {
  return list.map((item, index) => ({item, index, used:usage[item.id] ?? 0}))
    .sort((a, b) => b.used - a.used || a.index - b.index).map(entry => entry.item);
}

const fold = (value:string) => value.toLowerCase().replace(/[ʻʼ‘’'`]/g, '').replace(/ё/g, 'е');
/** Search by label, text and category in every language (the operator may type in any). */
export function searchTemplates(list:readonly SupportTemplate[], query:string) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter(item => {
    const haystack = fold([...Object.values(item.label), ...Object.values(item.text), ...Object.values(categoryLabels[item.category]), toCyrillic(item.text.uz)].join(' '));
    return words.every(word => haystack.includes(word));
  });
}
