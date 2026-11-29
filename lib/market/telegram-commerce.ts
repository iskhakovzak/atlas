import {botLang, validStartToken} from '../auth/telegram-bot.ts';
import {deepLinkAction, keyboardAction, parseMenuAction, productLink, type MenuAction} from './telegram-menu.ts';
import {withCyrillic} from './uz-cyrl.ts';

type BotLocale = ReturnType<typeof botLang>;
export type TelegramPerson = {subject:string; name:string; username:string; lang:BotLocale};
export type CommerceUpdate = TelegramPerson & (
  | {kind:'help'; messageId:number}
  | {kind:'order-start'; token:string}
  | {kind:'order-confirm'; token:string; callbackId:string}
  | {kind:'contact'; phone:string}
  | {kind:'message'; messageId:number; text:string; replyTo?:number; attachment?:true}
  /** A pasted product link: answered with the estimate button unless a support conversation is already open. */
  | {kind:'link'; messageId:number; text:string; url:string}
  | {kind:'menu'; action:MenuAction|null; callbackId?:string; screenMessageId?:number; plainStart?:true}
);

export const responseTargetMs = 3 * 60_000;
export const orderInviteTtlMs = 30 * 60_000;
export const telegramOutboxPath = '/api/internal/telegram-outbox';

export function validBotName(value: string | undefined | null) {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{4,31}$/i.test(value) ? value : null;
}

export function telegramHelpUrl(bot: string | undefined | null, locale: string) {
  const name = validBotName(bot);
  return name ? 'https://t.me/' + name + '?start=help_' + botLang(locale) : null;
}

const object = (value:unknown):Record<string,unknown> => value && typeof value==='object' ? value as Record<string,unknown> : {};
const messageId = (value:unknown):value is number => typeof value==='number' && Number.isSafeInteger(value) && value>0;

function privatePerson(chat:Record<string,unknown>, sender:Record<string,unknown>):TelegramPerson|null {
  if (chat.type!=='private' || !messageId(sender.id) || chat.id!==sender.id || sender.is_bot===true) return null;
  const name = [sender.first_name,sender.last_name].filter(value=>typeof value==='string').join(' ').trim().slice(0,120);
  const username = typeof sender.username==='string' && /^[a-z0-9_]{4,32}$/i.test(sender.username) ? sender.username : '';
  return {subject:'tg:'+sender.id,name,username,lang:botLang(sender.language_code)};
}

/** Separates checkout and support from the existing login and notification commands. */
export function parseCommerceUpdate(raw:unknown):CommerceUpdate|null {
  const root=object(raw), callback=object(root.callback_query);
  if (typeof callback.data==='string' && callback.data.startsWith('ab:') && typeof callback.id==='string') {
    const message=object(callback.message), user=privatePerson(object(message.chat),object(callback.from));
    return user ? {...user,kind:'menu',action:parseMenuAction(callback.data),callbackId:callback.id,
      ...(messageId(message.message_id)?{screenMessageId:message.message_id}:{})} : null;
  }
  if (typeof callback.data==='string' && callback.data.startsWith('order:') && typeof callback.id==='string') {
    const user=privatePerson(object(object(callback.message).chat),object(callback.from)), token=callback.data.slice(6);
    return user && validStartToken(token) ? {...user,kind:'order-confirm',token,callbackId:callback.id} : null;
  }
  const message=object(root.message), sender=object(message.from);
  const user=privatePerson(object(message.chat),sender);
  if (!user || !messageId(message.message_id)) return null;
  const contact=object(message.contact);
  if (typeof contact.phone_number==='string') {
    return contact.user_id===sender.id ? {...user,kind:'contact',phone:contact.phone_number.slice(0,32)} : null;
  }
  let text=typeof message.text==='string' ? message.text.trim() : '';
  // The persistent keyboard sends its label as text (lib/market/telegram-menu.ts keyboardAction).
  const keyed=keyboardAction(text);
  if (keyed) return {...user,kind:'menu',action:keyed};
  const command=/^\/(start|menu|orders|tickets|admin|settings|language)(?:@\w+)?$/i.exec(text)?.[1]?.toLowerCase();
  if (command==='orders'||command==='tickets') return {...user,kind:'menu',action:{screen:command,page:0}};
  if (command==='admin') return {...user,kind:'menu',action:{screen:'staff'}};
  if (command==='settings') return {...user,kind:'menu',action:{screen:'settings'}};
  if (command==='language') return {...user,kind:'menu',action:{screen:'language',back:'settings'}};
  if (command==='menu'||command==='start') return {...user,kind:'menu',action:{screen:'home'},...(command==='start'?{plainStart:true}:{})};
  const start=/^\/start(?:@\w+)?\s+(\S+)$/.exec(text)?.[1];
  // Deep links run after a pending "Turn on" is completed, like a plain Start (plainStart).
  const deep=deepLinkAction(start);
  if (deep) return {...user,kind:'menu',action:deep,plainStart:true};
  const help=/^help_(ru|uz|oz|en)$/.exec(start??'')?.[1];
  if (help || /^\/help(?:@\w+)?$/i.test(text)) return {...user,lang:help ? botLang(help) : user.lang,kind:'help',messageId:message.message_id};
  const order=start?.startsWith('o_') ? start.slice(2) : undefined;
  if (validStartToken(order)) return {...user,kind:'order-start',token:order};
  // The operator's template search: "/t passport" sent as a reply to a ticket card (telegram-menu-server.ts).
  const quoted=object(message.reply_to_message).message_id;
  if (/^\/t(?:@\w+)?\s+\S/i.test(text) && messageId(quoted)) return {...user,kind:'message',messageId:message.message_id,text:text.slice(0,200),replyTo:quoted};
  if (/^\/inbox(?:@\w+)?$/i.test(text)) return {...user,kind:'menu',action:{screen:'queue',page:0}};
  if (/^\/(?:parcel|parcels)(?:@\w+)?$/i.test(text)) return {...user,kind:'menu',action:{screen:'parcels',page:0}};
  if (/^\/cart(?:@\w+)?$/i.test(text)) return {...user,kind:'menu',action:{screen:'cart'}};
  if (/^\/link(?:@\w+)?$/i.test(text)) return {...user,kind:'menu',action:{screen:'link'}};
  if (/^\/[a-z][\w]*(?:@\w+)?(?:\s|$)/i.test(text) || /^(?:stop|стоп)[.!]*$/i.test(text)) return null;
  const attachment=message.photo || message.document || message.video || message.voice || message.audio || message.sticker || message.animation;
  if (attachment) text=typeof message.caption==='string' ? message.caption.trim() : '';
  if (!text&&!attachment) return null;
  const replyTo=object(message.reply_to_message).message_id;
  const url=!attachment && !messageId(replyTo) ? productLink(text) : null;
  if (url) return {...user,kind:'link',messageId:message.message_id,text:text.slice(0,3800),url};
  return {...user,kind:'message',messageId:message.message_id,text:text.slice(0,3800),...(messageId(replyTo)?{replyTo}:{}),...(attachment?{attachment:true}:{})};
}

export const commerceCopy = withCyrillic({
  ru:{
    help:'Здравствуйте! Напишите ваш вопрос. Ориентир ответа оператора — до 3 минут. Номер карты, коды из SMS и паспортные данные сюда отправлять не нужно.',
    received:'Получили ваш вопрос. Ориентир ответа оператора — до 3 минут.',
    order:'Нажмите «Подтвердить заявку». Оператор сверит наличие и сумму, затем напишет сюда.',
    confirmed:'Заявка у оператора. Он сверит наличие и сумму и напишет сюда, как можно оплатить.',
    confirm:'Подтвердить заявку',
    expired:'Ссылка устарела или заявка недоступна для этого аккаунта. Откройте заказ на сайте Atlas и перейдите в Telegram снова.',
    contact:'Чтобы подтвердить заявку, поделитесь своим номером Telegram. Он должен совпадать с номером в профиле Atlas.',
    share:'Поделиться моим номером',
    mismatch:'Номер не совпал с профилем Atlas. Проверьте его в кабинете или откройте заявку в своём Telegram.',
    attachment:'[Вложение Telegram]',
    price:'Автоответ Atlas. В корзине — текущий расчёт с доставкой до Ташкента. Оператор сверит наличие, цену и условия перед оплатой. Любую дополнительную сумму согласуем с вами заранее.',
    pay:'Автоответ Atlas. После оформления подтвердите заявку в этом чате. Оператор сообщит итоговую сумму и доступный способ оплаты для вашего товара.',
    shipping:'Автоответ Atlas. Ориентир по сроку доставки есть рядом с ценой товара. Срок зависит от магазина, страны отправления и выбранной доставки.',
  },
  uz:{
    help:'Assalomu alaykum! Savolingizni yozing. Operator odatda 3 daqiqa ichida javob beradi. Karta, SMS-kod va pasport ma’lumotlarini bu yerga yubormang.',
    received:'Savolingizni oldik. Operatorning javob berish vaqti odatda 3 daqiqagacha.',
    order:'«Arizani tasdiqlash»ni bosing. Operator mahsulot mavjudligi va summani tekshirib, shu yerga yozadi.',
    confirmed:'Ariza operatorga yuborildi. U mahsulot mavjudligi va summani tekshirib, to‘lov usulini shu yerga yozadi.',
    confirm:'Arizani tasdiqlash',
    expired:'Havola eskirgan yoki ariza bu hisobga tegishli emas. Atlas saytida buyurtmani ochib, Telegramga qayta o‘ting.',
    contact:'Arizani tasdiqlash uchun Telegramdagi raqamingizni ulashing. U Atlas profilingizdagi raqam bilan bir xil bo‘lishi kerak.',
    share:'Raqamimni ulashish',
    mismatch:'Raqam Atlas profiliga mos kelmadi. Kabinetdagi raqamni tekshiring yoki arizani o‘z Telegramingizda oching.',
    attachment:'[Telegram fayli]',
    price:'Atlas avtomatik javobi. Savatda Toshkentgacha yetkazish bilan joriy hisob-kitob bor. Operator to‘lovdan oldin mavjudlik, narx va shartlarni tekshiradi. Qo‘shimcha summa siz bilan oldindan kelishiladi.',
    pay:'Atlas avtomatik javobi. Rasmiylashtirgach arizani shu chatda tasdiqlang. Operator jami summa va to‘lov usulini yozadi.',
    shipping:'Atlas avtomatik javobi. Yetkazishning taxminiy muddati tovar narxi yonida. Muddat do‘kon, jo‘natish mamlakati va yetkazish usuliga bog‘liq.',
  },
  en:{
    help:'Hello! Send your question here. An Atlas operator usually responds within 3 minutes. Please keep card details, SMS codes and passport data out of this chat.',
    received:'We received your question. An operator usually responds within 3 minutes.',
    order:'Tap “Confirm request”. An operator will check stock and the total, then reply here.',
    confirmed:'Your request is with an operator. They will check stock and the total, then explain how to pay in this chat.',
    confirm:'Confirm request',
    expired:'This link has expired or the request is unavailable for this account. Open your Atlas order and go to Telegram again.',
    contact:'Share your own Telegram phone number to confirm the request. It must match the number in your Atlas profile.',
    share:'Share my phone number',
    mismatch:'This number does not match your Atlas profile. Check the profile or open the request with your own Telegram account.',
    attachment:'[Telegram attachment]',
    price:'Atlas automated reply. Your basket shows the current estimate including delivery to Tashkent. An operator verifies price, stock and terms before payment. Any additional amount is agreed with you first.',
    pay:'Atlas automated reply. Confirm your order request in this chat after checkout. An operator will share the verified total and available payment method.',
    shipping:'Atlas automated reply. See the estimated delivery time next to the product price. Timing depends on the store, dispatch country and delivery method.',
  },
});

export function faqReply(text:string, lang:BotLocale) {
  const question=text.toLowerCase();
  const copy=commerceCopy[lang];
  if (/доплач|доплат|точн.{0,8}(цен|сумм)|актуальн.{0,8}цен|цен[аы][\s,]+.{0,12}(точн|актуальн)|price.*(accurate|final)|narx.*(aniq|yakuniy)|нарх.*(аниқ|якуний)/.test(question)) return copy.price;
  if (/как (можно )?оплат|оплата при получен|how (can i|to) pay|cash on delivery|qanday to[‘’']?la|қандай тўла/.test(question)) return copy.pay;
  if (/срок.{0,12}достав|сколько.{0,8}(дней|ид[её]т)|how long.*deliver|yetkazish muddati|етказиш муддати/.test(question)) return copy.shipping;
  return null;
}
