import {isBotLanguage, type BotLanguage} from '../auth/telegram-bot.ts';
import {withCyrillic} from './uz-cyrl.ts';

export type MenuLanguage = BotLanguage;
export const languageNames={ru:'Русский',uz:'O‘zbekcha',oz:'Ўзбекча',en:'English'} satisfies Record<MenuLanguage,string>;
type LanguageReturn = 'home'|'settings'|'help';
const languageReturn=(value:string|undefined):LanguageReturn|null=>
  value==='home'||value==='settings'||value==='help' ? value : null;
export const ticketTopics = ['general', 'order', 'payment', 'delivery'] as const;
export type TicketTopic = typeof ticketTopics[number];
export type TicketStatus = 'draft' | 'open' | 'answered' | 'closed';

export type MenuAction =
  | {screen:'home'|'new'|'faq'|'help'|'staff'|'settings'|'notices'}
  | {screen:'language'; back:LanguageReturn}
  | {screen:'lang'; language:MenuLanguage; back:LanguageReturn}
  | {screen:'orders'|'tickets'|'queue'|'all'|'requests'; page:number}
  | {screen:'order'|'order-question'|'request'|'staff-confirm-order'; id:string}
  | {screen:'ticket'|'staff-ticket'; id:string; page:number}
  | {screen:'write'|'staff-write'|'close'|'staff-close'|'reopen'|'staff-reopen'; id:string}
  | {screen:'topic'; topic:Exclude<TicketTopic,'order'>}
  | {screen:'answer'; topic:'price'|'pay'|'shipping'}
  | {screen:'file'|'read'; id:string; messageId:number};

const ticketId = /^[a-f0-9]{32}$/;
const orderId = /^[A-Za-z0-9_-]{1,48}$/;
const pageNumber = (value:string|undefined) => value===undefined ? 0 : /^\d{1,4}$/.test(value) ? Number(value) : null;

export function parseMenuAction(data:string):MenuAction|null {
  if (!data.startsWith('ab:') || data.length>64) return null;
  const [,screen,value,detail,...rest]=data.split(':');
  if (rest.length) return null;
  switch (screen) {
    case 'home': case 'new': case 'faq': case 'help': case 'staff': case 'settings': case 'notices':
      return value===undefined ? {screen} : null;
    case 'language': {
      const back=languageReturn(value??'settings');
      return detail===undefined&&back ? {screen,back} : null;
    }
    case 'lang': {
      const back=languageReturn(detail);
      return isBotLanguage(value)&&back ? {screen,language:value,back} : null;
    }
    case 'orders': case 'tickets': case 'queue': case 'all': case 'requests': {
      const page=pageNumber(value);
      return detail===undefined && page!==null ? {screen,page} : null;
    }
    case 'order': case 'order-question':
      return value && orderId.test(value) && detail===undefined ? {screen,id:value} : null;
    case 'request': case 'staff-confirm-order':
      return value && ticketId.test(value) && detail===undefined ? {screen,id:value} : null;
    case 'ticket': case 'staff-ticket': {
      const page=pageNumber(detail);
      return value && ticketId.test(value) && page!==null ? {screen,id:value,page} : null;
    }
    case 'write': case 'staff-write': case 'close': case 'staff-close': case 'reopen': case 'staff-reopen':
      return value && ticketId.test(value) && detail===undefined ? {screen,id:value} : null;
    case 'topic':
      return detail===undefined && (value==='general'||value==='payment'||value==='delivery') ? {screen,topic:value} : null;
    case 'answer':
      return detail===undefined && (value==='price'||value==='pay'||value==='shipping') ? {screen,topic:value} : null;
    case 'file': case 'read':
      return value && ticketId.test(value) && detail && /^\d{1,12}$/.test(detail) && Number(detail)>0
        ? {screen,id:value,messageId:Number(detail)} : null;
    default: return null;
  }
}

export function staffAction(action:MenuAction) {
  return action.screen.startsWith('staff') || ['queue','all','requests','request','file'].includes(action.screen);
}

export const menuCopy = withCyrillic({
  ru:{
    intro:'Atlas · покупки с доставкой в Ташкент\n\nВыберите действие. В поддержку можно написать и без регистрации.',
    orders:'Мои заказы', tickets:'Мои обращения', ask:'Задать вопрос', faq:'Частые вопросы', site:'Открыть Atlas', home:'Главное меню',
    settings:'Настройки', language:'Язык', changeLanguage:'Сменить язык', chooseLanguage:'Выберите язык', orderByLink:'Заказать по ссылке',
    notices:'Уведомления о заказах', siteSettings:'Настройки на сайте',
    noticeStatus:{on:'Уведомления включены.',off:'Уведомления выключены.',pending:'Для активации нажмите Start из настроек Atlas.',unlinked:'Чтобы получать уведомления, войдите в Atlas через Telegram или привяжите этот чат к аккаунту.',reconnect:'Подключите уведомления заново в настройках Atlas.'},
    helpIntro:'Выберите тему или задайте вопрос оператору.', questions:{price:'Цена и доплаты',pay:'Как оплатить',shipping:'Срок доставки'},
    orderQuestion:'Вопрос по этому заказу', emptyOrders:'В этом Telegram пока нет доступных заказов. Войдите через Telegram на сайте или привяжите его в настройках Atlas.',
    emptyTickets:'Здесь появятся ваши обращения.', emptyPage:'На этой странице ничего нет.', unavailable:'Запись недоступна. Откройте список и выберите её заново.',
    notStaff:'Меню администратора доступно в Telegram, привязанном к основному аккаунту Atlas.',
    chooseTopic:'О чём ваш вопрос?', topics:{general:'Другой вопрос',order:'Вопрос о заказе',payment:'Оплата',delivery:'Доставка'},
    supportHeading:'Поддержка Atlas', ticket:'Обращение', history:'Переписка', overviewOrder:'Открыть заказ', replyToAtlas:'Ответить Atlas',
    requestSaved:'Заявка сохранена', buyerConfirmed:'Вы подтвердили заявку', contactCheck:'Подтвердите свой номер',
    requestLinkError:'Откройте заявку заново', sentToSupport:'Сообщение принято', nextReview:'Проверьте заказ перед подтверждением.', readyReply:'Можно ответить покупателю из бота.',
    statuses:{draft:'Черновик',open:'Ждёт ответа',answered:'Есть ответ',closed:'Закрыто'},
    write:'Написать в обращение', reply:'Ответить клиенту', close:'Закрыть обращение', reopen:'Открыть снова',
    prompt:'Ответьте на это сообщение. Можно отправить текст или приложить скриншот. Пожалуйста, не присылайте пароли, коды и документы.',
    staffPrompt:'Ответьте на это сообщение текстом. Ответ получит клиент из указанного обращения.',
    expiredPrompt:'Кнопка ответа устарела. Откройте обращение и нажмите «Написать» или «Ответить» снова.',
    closedPrompt:'Обращение закрыто. Откройте его снова, чтобы продолжить.', pickTicket:'У вас несколько обращений. Откройте нужное и нажмите «Написать в обращение», чтобы вопрос попал в правильный диалог.',
    saved:'Обращение открыто', queued:'Ответ поставлен в очередь. Статус доставки виден в переписке.', outgoing:'Ответ Atlas по обращению', deliveryState:{sent:'доставлен',queued:'в очереди',failed:'не доставлен'},
    customer:'Вы', operator:'Atlas', automated:'Автоответ Atlas', newer:'Новые', older:'Ранее', previous:'Назад', next:'Далее',
    order:'Заказ', status:'Статус', variant:'Вариант', quantity:'Количество', total:'Текущий итог', updated:'Обновлено',
    cancelled:'Отменён', pending:'Сохранён, ждёт подтверждения в Telegram', confirmed:'На проверке у оператора', due:'Ожидается оплата',
    acceptOrder:'Подтвердить заявку', orderAccepted:'Подтверждена оператором', acceptanceText:'Оператор подтвердил заявку. Вы можете обсудить детали заказа и способ оплаты в этом чате.',
    customerCard:'Карточка клиента', customerTelegram:'Telegram клиента', orderUnavailable:'У заявки больше нет активных позиций.',
    browse:'Заказы на сайте', staffHome:'Управление Atlas', queue:'Ждут ответа', all:'Все обращения', requests:'Заявки на заказы',
    noQueue:'Нет обращений, которые ждут ответа.', noRequests:'Заявок пока нет.', viewOrder:'Открыть очередь на сайте', viewTicket:'Открыть обращение', webTicket:'Переписка на сайте',
    alerts:{order:'Новая заявка Atlas',confirmed:'Клиент подтвердил заявку в Telegram',support:'Новое обращение в Telegram Atlas.',overdue:'Клиент ещё ждёт ответа в Telegram.',orderWeb:'Заказ на сайте',orderBot:'Заказ в боте',dialog:'Диалог'},
    attachments:'Файл', attachmentUnavailable:'Файл недоступен в Telegram. Попросите клиента отправить его повторно.', fullMessage:'Полный текст',
    ownerHint:'Чтобы ответить клиенту, откройте обращение или ответьте на уведомление бота.', noConfirmedChat:'Клиент ещё не подтвердил заявку в боте.',
  },
  uz:{
    intro:'Atlas · Toshkentga yetkazib berish bilan xaridlar\n\nKerakli bo‘limni tanlang. Yordamga ro‘yxatdan o‘tmay yozish mumkin.',
    orders:'Buyurtmalarim', tickets:'Murojaatlarim', ask:'Savol berish', faq:'Tez-tez so‘raladigan savollar', site:'Atlasni ochish', home:'Bosh menyu',
    settings:'Sozlamalar', language:'Til', changeLanguage:'Tilni o‘zgartirish', chooseLanguage:'Tilni tanlang', orderByLink:'Havola orqali buyurtma',
    notices:'Buyurtma bildirishnomalari', siteSettings:'Saytdagi sozlamalar',
    noticeStatus:{on:'Bildirishnomalar yoqilgan.',off:'Bildirishnomalar o‘chirilgan.',pending:'Yoqish uchun Atlas sozlamalaridan Start tugmasini bosing.',unlinked:'Bildirishnomalar uchun Atlasga Telegram orqali kiring yoki bu chatni hisobingizga bog‘lang.',reconnect:'Atlas sozlamalaridan bildirishnomalarni qayta yoqing.'},
    helpIntro:'Mavzuni tanlang yoki operatorga savol bering.', questions:{price:'Narx va qo‘shimcha xarajat',pay:'To‘lov usuli',shipping:'Yetkazish muddati'},
    orderQuestion:'Bu buyurtma haqida savol', emptyOrders:'Bu Telegramda hali buyurtma yo‘q. Atlas saytiga Telegram orqali kiring yoki hisobingizga Telegramni bog‘lang.',
    emptyTickets:'Murojaatlaringiz shu yerda ko‘rinadi.', emptyPage:'Bu sahifa bo‘sh.', unavailable:'Yozuv mavjud emas. Ro‘yxatni qayta oching.',
    notStaff:'Administrator menyusi asosiy Atlas hisobiga bog‘langan Telegram uchun ochiq.',
    chooseTopic:'Savolingiz qaysi mavzuda?', topics:{general:'Boshqa savol',order:'Buyurtma haqida',payment:'To‘lov',delivery:'Yetkazish'},
    supportHeading:'Atlas yordami', ticket:'Murojaat', history:'Yozishma', overviewOrder:'Buyurtmani ochish', replyToAtlas:'Atlasga javob berish',
    requestSaved:'Ariza saqlandi', buyerConfirmed:'Arizani tasdiqladingiz', contactCheck:'Raqamingizni tasdiqlang',
    requestLinkError:'Arizani qayta oching', sentToSupport:'Xabar qabul qilindi', nextReview:'Tasdiqlashdan oldin buyurtmani tekshiring.', readyReply:'Mijozga bot orqali javob berish mumkin.',
    statuses:{draft:'Qoralama',open:'Javob kutilmoqda',answered:'Javob berildi',closed:'Yopilgan'},
    write:'Murojaatga yozish', reply:'Mijozga javob', close:'Murojaatni yopish', reopen:'Qayta ochish',
    prompt:'Shu xabarga javob bering. Matn yoki skrinshot jo‘natish mumkin. Parol, kod va hujjat yubormang.',
    staffPrompt:'Shu xabarga matn bilan javob bering. Javob murojaat egasiga boradi.',
    expiredPrompt:'Javob tugmasining muddati o‘tdi. Murojaatni ochib, javob tugmasini yana bosing.',
    closedPrompt:'Murojaat yopilgan. Davom etish uchun qayta oching.', pickTicket:'Bir nechta murojaatingiz bor. Keraklisini ochib, «Murojaatga yozish»ni bosing.',
    saved:'Murojaat ochildi', queued:'Javob navbatga qo‘yildi. Yetkazish holati yozishmada ko‘rinadi.', outgoing:'Atlas javobi', deliveryState:{sent:'yuborildi',queued:'navbatda',failed:'yetkazilmadi'},
    customer:'Siz',operator:'Atlas',automated:'Atlas avtomatik javobi',newer:'Yangiroq',older:'Avvalgi',previous:'Orqaga',next:'Keyingi',
    order:'Buyurtma',status:'Holati',variant:'Variant',quantity:'Soni',total:'Joriy jami',updated:'Yangilangan',
    cancelled:'Bekor qilingan',pending:'Saqlandi, Telegramda tasdiqlash kerak',confirmed:'Operator tekshirmoqda',due:'To‘lov kutilmoqda',
    acceptOrder:'Arizani tasdiqlash',orderAccepted:'Operator tasdiqladi',acceptanceText:'Operator arizani tasdiqladi. Buyurtma tafsilotlari va to‘lov usulini shu chatda muhokama qilishingiz mumkin.',
    customerCard:'Mijoz kartasi',customerTelegram:'Mijozning Telegrami',orderUnavailable:'Arizada faol tovarlar qolmagan.',
    browse:'Saytda buyurtmalar',staffHome:'Atlas boshqaruvi',queue:'Javob kutilmoqda',all:'Barcha murojaatlar',requests:'Buyurtma arizalari',
    noQueue:'Javob kutilayotgan murojaatlar yo‘q.',noRequests:'Hozircha arizalar yo‘q.',viewOrder:'Saytda navbatni ochish',viewTicket:'Murojaatni ochish',webTicket:'Saytdagi yozishma',
    alerts:{order:'Yangi Atlas arizasi',confirmed:'Mijoz arizani Telegramda tasdiqladi',support:'Atlas Telegramida yangi murojaat.',overdue:'Mijoz Telegramda javob kutmoqda.',orderWeb:'Saytdagi buyurtma',orderBot:'Botdagi buyurtma',dialog:'Yozishma'},
    attachments:'Fayl',attachmentUnavailable:'Fayl Telegramda ochilmadi. Mijozdan qayta yuborishni so‘rang.',fullMessage:'To‘liq matn',
    ownerHint:'Javob berish uchun murojaatni oching yoki bot xabariga javob bering.',noConfirmedChat:'Mijoz arizani botda hali tasdiqlamagan.',
  },
  en:{
    intro:'Atlas · shopping with delivery to Tashkent\n\nChoose an option. You can ask for help without an account.',
    orders:'My orders', tickets:'My support tickets', ask:'Ask a question', faq:'Frequently asked questions', site:'Open Atlas', home:'Main menu',
    settings:'Settings', language:'Language', changeLanguage:'Change language', chooseLanguage:'Choose a language', orderByLink:'Order by link',
    notices:'Order notifications', siteSettings:'Settings on the website',
    noticeStatus:{on:'Order notifications are on.',off:'Order notifications are off.',pending:'To finish enabling notifications, tap Start from Atlas settings.',unlinked:'Sign in to Atlas with Telegram or link this chat to your account to receive notifications.',reconnect:'Enable order notifications again in Atlas settings.'},
    helpIntro:'Choose a topic or ask an operator.', questions:{price:'Price and extra charges',pay:'How to pay',shipping:'Delivery time'},
    orderQuestion:'Ask about this order', emptyOrders:'There are no orders available in this chat yet. Sign in with Telegram or link it in your Atlas account settings.',
    emptyTickets:'Your support tickets will appear here.', emptyPage:'There is nothing on this page.', unavailable:'This entry is unavailable. Open the list and choose it again.',
    notStaff:'The admin menu is available to the Telegram linked to the main Atlas account.',
    chooseTopic:'What is your question about?', topics:{general:'Another question',order:'Question about an order',payment:'Payment',delivery:'Delivery'},
    supportHeading:'Atlas support', ticket:'Ticket', history:'Conversation', overviewOrder:'Open order', replyToAtlas:'Reply to Atlas',
    requestSaved:'Request saved', buyerConfirmed:'You confirmed the request', contactCheck:'Confirm your own number',
    requestLinkError:'Reopen the request', sentToSupport:'Message received', nextReview:'Check the order before confirming it.', readyReply:'You can reply to the customer from the bot.',
    statuses:{draft:'Draft',open:'Waiting for a reply',answered:'Answered',closed:'Closed'},
    write:'Write in this ticket', reply:'Reply to customer', close:'Close ticket', reopen:'Reopen ticket',
    prompt:'Reply to this message with text or a screenshot. Please keep passwords, codes and documents out of this chat.',
    staffPrompt:'Reply to this message with text. Your reply will go to the customer in this ticket.',
    expiredPrompt:'This reply prompt has expired. Open the ticket and tap the reply button again.',
    closedPrompt:'This ticket is closed. Reopen it to continue.', pickTicket:'You have several tickets. Open the right one and tap “Write in this ticket” to send your message.',
    saved:'Ticket opened', queued:'Your reply is queued. Check the conversation for its delivery status.', outgoing:'Atlas reply to your ticket', deliveryState:{sent:'delivered',queued:'queued',failed:'delivery failed'},
    customer:'You',operator:'Atlas',automated:'Atlas automated reply',newer:'Newer',older:'Older',previous:'Previous',next:'Next',
    order:'Order',status:'Status',variant:'Option',quantity:'Quantity',total:'Current total',updated:'Updated',
    cancelled:'Cancelled',pending:'Saved, waiting for Telegram confirmation',confirmed:'Under operator review',due:'Waiting for payment',
    acceptOrder:'Confirm request',orderAccepted:'Confirmed by the operator',acceptanceText:'The operator confirmed your request. You can discuss your order details and payment options in this chat.',
    customerCard:'Customer profile',customerTelegram:'Customer Telegram',orderUnavailable:'This request has no active items.',
    browse:'Orders on the website',staffHome:'Atlas administration',queue:'Waiting for a reply',all:'All support tickets',requests:'Order requests',
    noQueue:'No tickets are waiting for a reply.',noRequests:'No order requests yet.',viewOrder:'Open operations on the website',viewTicket:'Open ticket',webTicket:'Conversation on the website',
    alerts:{order:'New Atlas request',confirmed:'The customer confirmed the request in Telegram',support:'New support ticket in Atlas Telegram.',overdue:'A customer is waiting for a reply in Telegram.',orderWeb:'Order on the website',orderBot:'Order in the bot',dialog:'Conversation'},
    attachments:'File',attachmentUnavailable:'The file is unavailable in Telegram. Ask the customer to send it again.',fullMessage:'Full message',
    ownerHint:'Open a ticket or reply to the bot notification to answer a customer.',noConfirmedChat:'The customer has yet to confirm this request in the bot.',
  },
});
