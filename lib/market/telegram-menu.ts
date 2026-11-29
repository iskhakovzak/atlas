import {isBotLanguage, type BotLanguage} from '../auth/telegram-bot.ts';
import {templateCategories, type TemplateCategory} from './telegram-templates.ts';
import {withCyrillic} from './uz-cyrl.ts';

export type MenuLanguage = BotLanguage;
export const languageNames={ru:'Русский',uz:'O‘zbekcha',oz:'Ўзбекча',en:'English'} satisfies Record<MenuLanguage,string>;
type LanguageReturn = 'home'|'settings'|'help';
const languageReturn=(value:string|undefined):LanguageReturn|null=>
  value==='home'||value==='settings'||value==='help' ? value : null;
export const ticketTopics = ['general', 'order', 'payment', 'delivery'] as const;
export type TicketTopic = typeof ticketTopics[number];
export type TicketStatus = 'draft' | 'open' | 'answered' | 'closed';

/** Template ids are checked against the library on the server; here only their shape. */
const templateId = /^[a-z0-9-]{1,16}$/;
const isCategory = (value:string|undefined):value is TemplateCategory => (templateCategories as readonly string[]).includes(value??'');
/** Reminder delays the operator can pick, in minutes. */
export const snoozeMinutes = [30, 120, 1440] as const;

export type MenuAction =
  | {screen:'home'|'new'|'faq'|'help'|'staff'|'settings'|'notices'|'cart'|'link'}
  | {screen:'language'; back:LanguageReturn}
  | {screen:'lang'; language:MenuLanguage; back:LanguageReturn}
  | {screen:'orders'|'parcels'|'tickets'|'queue'|'all'|'requests'; page:number}
  | {screen:'order'|'order-question'|'request'|'staff-confirm-order'; id:string}
  | {screen:'ticket'|'staff-ticket'; id:string; page:number}
  | {screen:'write'|'staff-write'|'close'|'staff-close'|'reopen'|'staff-reopen'|'staff-tpl'|'staff-orders'|'staff-ai'|'staff-ais'|'staff-aie'|'solved'; id:string}
  /** Operator quick replies: tpc lists a topic, tpv previews in the customer's language, tpe edits, tps sends. */
  | {screen:'staff-tpc'; id:string; category:TemplateCategory}
  | {screen:'staff-tpv'|'staff-tps'|'staff-tpe'; id:string; template:string}
  | {screen:'staff-snz'; id:string; minutes:typeof snoozeMinutes[number]|null}
  | {screen:'rate'; id:string; score:1|2|3|4|5}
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
    case 'home': case 'new': case 'faq': case 'help': case 'staff': case 'settings': case 'notices': case 'cart': case 'link':
      return value===undefined ? {screen} : null;
    case 'language': {
      const back=languageReturn(value??'settings');
      return detail===undefined&&back ? {screen,back} : null;
    }
    case 'lang': {
      const back=languageReturn(detail);
      return isBotLanguage(value)&&back ? {screen,language:value,back} : null;
    }
    case 'orders': case 'parcels': case 'tickets': case 'queue': case 'all': case 'requests': {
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
    case 'write': case 'staff-write': case 'close': case 'staff-close': case 'reopen': case 'staff-reopen': case 'staff-tpl': case 'staff-orders':
    case 'staff-ai': case 'staff-ais': case 'staff-aie': case 'solved':
      return value && ticketId.test(value) && detail===undefined ? {screen,id:value} : null;
    case 'staff-tpc':
      return value && ticketId.test(value) && isCategory(detail) ? {screen,id:value,category:detail} : null;
    case 'staff-tpv': case 'staff-tps': case 'staff-tpe':
      return value && ticketId.test(value) && detail && templateId.test(detail) ? {screen,id:value,template:detail} : null;
    case 'staff-snz': {
      if (!value || !ticketId.test(value)) return null;
      if (detail===undefined) return {screen,id:value,minutes:null};
      const minutes=snoozeMinutes.find(item=>String(item)===detail);
      return minutes ? {screen,id:value,minutes} : null;
    }
    case 'rate':
      return value && ticketId.test(value) && detail && /^[1-5]$/.test(detail) ? {screen,id:value,score:Number(detail) as 1|2|3|4|5} : null;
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
    parcels:'Где посылка', parcelsEmpty:'Активных посылок нет. Все заказы — в разделе «Мои заказы».', stage:(step:number,total:number,name:string)=>'Этап '+step+' из '+total+' · '+name,
    cart:'Корзина', cartEmpty:'Корзина пуста. Пришлите ссылку на товар — посчитаем цену с доставкой до Ташкента.', cartItems:(count:number)=>'Товаров в корзине: '+count,
    cartSignIn:'Корзина хранится в аккаунте Atlas. Войдите на сайте через Telegram, чтобы видеть её здесь.', openCart:'Открыть корзину', signIn:'Войти на сайте',
    link:'Расчёт по ссылке', linkPrompt:'Пришлите сюда ссылку на товар из зарубежного магазина — откроем расчёт цены с доставкой до Ташкента.',
    linkFrom:(host:string)=>'Товар из '+host, linkText:'Откройте расчёт: цена товара, доставка и сбор Atlas до Ташкента. Перед оплатой оператор сверит наличие и цену.',
    calculate:'Рассчитать', askOperator:'Спросить оператора', openOnSite:'Открыть на сайте', payNow:'Перейти к оплате', actionNeeded:'Нужно ваше действие',
    keyboardReady:'Кнопки меню — внизу экрана.', keyboardPlaceholder:'Ссылка на товар или вопрос',
    templates:'Шаблоны', templatesFor:(language:string)=>'Быстрый ответ · язык клиента: '+language, previewHeading:'Отправить клиенту?', sendTemplate:'Отправить', back:'Назад', templateSent:'Ответ отправлен',
    customerOrders:'Заказы клиента', noCustomerOrders:'У клиента пока нет заказов в Atlas.', lastMessage:'Последнее сообщение', guest:'Гость без аккаунта Atlas',
    replyHint:'Ответьте на это сообщение (Reply) — текст уйдёт клиенту.', inAdmin:'В админке', operations:'Операции',
    digest:'Сводка Atlas', digestQuiet:'Всё спокойно: никто не ждёт ответа.', digestWaiting:(count:number,minutes:number)=>'Ждут ответа: '+count+' · дольше всех '+minutes+' мин',
    digestRequests:(count:number)=>'Заявки без подтверждения: '+count, digestFailed:(count:number)=>'Не доставлено за сутки: '+count,
    welcomeTitle:'Добро пожаловать в Atlas', welcomeLines:'🔗 Пришлите ссылку на товар из любого магазина — посчитаем цену с доставкой до Ташкента.\n📦 Следите здесь за заказами и посылками.\n💬 Задайте вопрос — ответит живой оператор.',
    startLink:'🔗 Посчитать товар по ссылке', startOrders:'📦 Мои заказы', startAsk:'💬 Задать вопрос', fullMenu:'Всё меню',
    moreQuestion:'💬 Ещё вопрос', solved:'✅ Решено', rateAsk:'Рады, что вопрос решён! Оцените, пожалуйста, помощь Atlas:', rated:'Спасибо за оценку!',
    closedAsk:'Оператор закрыл обращение. Всё решено?', notSolved:'🔄 Нет, есть вопрос', ratingNote:(score:number)=>'Оценка клиента: '+'⭐'.repeat(score)+' ('+score+'/5)',
    templateCategories:'Темы шаблонов', mostUsed:'Чаще всего', editTemplate:'✏️ Изменить', cancel:'Отмена',
    missingData:'Нет данных заказа для части текста («…»): нажмите «Изменить».', editPrompt:'Нажмите на текст, чтобы скопировать, исправьте и отправьте ответом на это сообщение.',
    searchHint:'Поиск: ответьте на карточку обращения командой «/t паспорт».', noTemplates:'Ничего не нашлось.', templateResults:(count:number)=>'Найдено шаблонов: '+count,
    snooze:'⏰ Напомнить', snoozeAsk:'Когда напомнить об этом обращении?', snoozeOptions:{30:'Через 30 мин',120:'Через 2 часа',1440:'Через сутки'}, snoozed:'Напомню',snoozeTitle:'⏰ Напоминание об обращении',
    aiDraft:'🤖 Черновик ИИ', aiPreparing:'Готовим черновик…', aiUnavailable:'Черновик недоступен: ИИ выключен, лимит исчерпан или сервис не ответил.', aiSent:'Черновик отправлен клиенту',
    waitingFor:(minutes:number)=>'⏱ '+(minutes<60?minutes+' мин':Math.floor(minutes/60)+' ч '+(minutes%60)+' мин'),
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
    parcels:'Posilka qayerda',parcelsEmpty:'Faol posilkalar yo‘q. Barcha buyurtmalar — «Buyurtmalarim» bo‘limida.',stage:(step:number,total:number,name:string)=>step+'/'+total+'-bosqich · '+name,
    cart:'Savat',cartEmpty:'Savat bo‘sh. Mahsulot havolasini yuboring — Toshkentgacha yetkazish bilan narxini hisoblaymiz.',cartItems:(count:number)=>'Savatdagi tovarlar: '+count,
    cartSignIn:'Savat Atlas hisobida saqlanadi. Uni shu yerda ko‘rish uchun saytga Telegram orqali kiring.',openCart:'Savatni ochish',signIn:'Saytga kirish',
    link:'Havola bo‘yicha hisob',linkPrompt:'Xorijiy do‘kondagi mahsulot havolasini shu yerga yuboring — Toshkentgacha yetkazish bilan narx hisobini ochamiz.',
    linkFrom:(host:string)=>host+' do‘konidan mahsulot',linkText:'Hisobni oching: mahsulot narxi, yetkazish va Atlas xizmati Toshkentgacha. To‘lovdan oldin operator mavjudlik va narxni tekshiradi.',
    calculate:'Hisoblash',askOperator:'Operatordan so‘rash',openOnSite:'Saytda ochish',payNow:'To‘lovga o‘tish',actionNeeded:'Sizdan harakat kerak',
    keyboardReady:'Menyu tugmalari ekranning pastida.',keyboardPlaceholder:'Mahsulot havolasi yoki savol',
    templates:'Shablonlar',templatesFor:(language:string)=>'Tez javob · mijoz tili: '+language,previewHeading:'Mijozga yuborilsinmi?',sendTemplate:'Yuborish',back:'Orqaga',templateSent:'Javob yuborildi',
    customerOrders:'Mijoz buyurtmalari',noCustomerOrders:'Mijozning Atlasda hali buyurtmasi yo‘q.',lastMessage:'Oxirgi xabar',guest:'Atlas hisobisiz mehmon',
    replyHint:'Shu xabarga javob bering (Reply) — matn mijozga boradi.',inAdmin:'Boshqaruvda',operations:'Operatsiyalar',
    digest:'Atlas xulosasi',digestQuiet:'Hammasi joyida: hech kim javob kutmayapti.',digestWaiting:(count:number,minutes:number)=>'Javob kutmoqda: '+count+' · eng uzoq '+minutes+' daq',
    digestRequests:(count:number)=>'Tasdiqlanmagan arizalar: '+count,digestFailed:(count:number)=>'Bir kunda yetkazilmadi: '+count,
    welcomeTitle:'Atlasga xush kelibsiz',welcomeLines:'🔗 Istalgan do‘kondagi mahsulot havolasini yuboring — Toshkentgacha yetkazish bilan narxini hisoblaymiz.\n📦 Buyurtma va posilkalarni shu yerda kuzating.\n💬 Savol bering — jonli operator javob beradi.',
    startLink:'🔗 Havola bo‘yicha hisoblash',startOrders:'📦 Buyurtmalarim',startAsk:'💬 Savol berish',fullMenu:'To‘liq menyu',
    moreQuestion:'💬 Yana savol',solved:'✅ Hal bo‘ldi',rateAsk:'Savol hal bo‘lganidan xursandmiz! Atlas yordamini baholang:',rated:'Baho uchun rahmat!',
    closedAsk:'Operator murojaatni yopdi. Hammasi hal bo‘ldimi?',notSolved:'🔄 Yo‘q, savolim bor',ratingNote:(score:number)=>'Mijoz bahosi: '+'⭐'.repeat(score)+' ('+score+'/5)',
    templateCategories:'Shablon mavzulari',mostUsed:'Ko‘p ishlatiladi',editTemplate:'✏️ Tahrirlash',cancel:'Bekor qilish',
    missingData:'Matnning bir qismi uchun buyurtma ma’lumoti yo‘q («…»): «Tahrirlash»ni bosing.',editPrompt:'Nusxa olish uchun matnni bosing, tuzating va shu xabarga javob qilib yuboring.',
    searchHint:'Qidiruv: murojaat kartasiga «/t pasport» buyrug‘i bilan javob bering.',noTemplates:'Hech narsa topilmadi.',templateResults:(count:number)=>'Topilgan shablonlar: '+count,
    snooze:'⏰ Eslatish',snoozeAsk:'Bu murojaat haqida qachon eslatay?',snoozeOptions:{30:'30 daqiqadan keyin',120:'2 soatdan keyin',1440:'Bir kundan keyin'},snoozed:'Eslataman',snoozeTitle:'⏰ Murojaat haqida eslatma',
    aiDraft:'🤖 SI qoralamasi',aiPreparing:'Qoralama tayyorlanmoqda…',aiUnavailable:'Qoralama mavjud emas: SI o‘chirilgan, limit tugagan yoki xizmat javob bermadi.',aiSent:'Qoralama mijozga yuborildi',
    waitingFor:(minutes:number)=>'⏱ '+(minutes<60?minutes+' daq':Math.floor(minutes/60)+' soat '+(minutes%60)+' daq'),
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
    parcels:'Parcel status',parcelsEmpty:'No active parcels. All orders are in “My orders”.',stage:(step:number,total:number,name:string)=>'Stage '+step+' of '+total+' · '+name,
    cart:'Cart',cartEmpty:'Your cart is empty. Send a product link and we will price it with delivery to Tashkent.',cartItems:(count:number)=>'Items in your cart: '+count,
    cartSignIn:'Your cart lives in your Atlas account. Sign in on the website with Telegram to see it here.',openCart:'Open cart',signIn:'Sign in on the website',
    link:'Price a link',linkPrompt:'Send a product link from any store abroad and we will open the price with delivery to Tashkent.',
    linkFrom:(host:string)=>'Product from '+host,linkText:'Open the estimate: product price, delivery and the Atlas fee to Tashkent. An operator verifies stock and price before payment.',
    calculate:'Calculate',askOperator:'Ask an operator',openOnSite:'Open on the website',payNow:'Go to payment',actionNeeded:'Your action is needed',
    keyboardReady:'The menu buttons are at the bottom of the screen.',keyboardPlaceholder:'Product link or question',
    templates:'Templates',templatesFor:(language:string)=>'Quick reply · customer language: '+language,previewHeading:'Send to the customer?',sendTemplate:'Send',back:'Back',templateSent:'Reply sent',
    customerOrders:'Customer orders',noCustomerOrders:'The customer has no Atlas orders yet.',lastMessage:'Latest message',guest:'Guest without an Atlas account',
    replyHint:'Reply to this message — the text goes to the customer.',inAdmin:'In admin',operations:'Operations',
    digest:'Atlas digest',digestQuiet:'All quiet: nobody is waiting for a reply.',digestWaiting:(count:number,minutes:number)=>'Waiting for a reply: '+count+' · longest '+minutes+' min',
    digestRequests:(count:number)=>'Requests awaiting confirmation: '+count,digestFailed:(count:number)=>'Undelivered in 24 h: '+count,
    welcomeTitle:'Welcome to Atlas',welcomeLines:'🔗 Send a product link from any store and we will price it with delivery to Tashkent.\n📦 Follow your orders and parcels right here.\n💬 Ask a question — a real operator replies.',
    startLink:'🔗 Price a product link',startOrders:'📦 My orders',startAsk:'💬 Ask a question',fullMenu:'Full menu',
    moreQuestion:'💬 Another question',solved:'✅ Solved',rateAsk:'Glad it is solved! Please rate the help from Atlas:',rated:'Thank you for the rating!',
    closedAsk:'The operator closed the ticket. Is everything solved?',notSolved:'🔄 No, I have a question',ratingNote:(score:number)=>'Customer rating: '+'⭐'.repeat(score)+' ('+score+'/5)',
    templateCategories:'Template topics',mostUsed:'Most used',editTemplate:'✏️ Edit',cancel:'Cancel',
    missingData:'Order details are missing for part of the text (“…”): tap “Edit”.',editPrompt:'Tap the text to copy it, edit it and send it as a reply to this message.',
    searchHint:'Search: reply to a ticket card with “/t passport”.',noTemplates:'Nothing found.',templateResults:(count:number)=>'Templates found: '+count,
    snooze:'⏰ Remind me',snoozeAsk:'When should I remind you about this ticket?',snoozeOptions:{30:'In 30 min',120:'In 2 hours',1440:'In a day'},snoozed:'I will remind you',snoozeTitle:'⏰ Ticket reminder',
    aiDraft:'🤖 AI draft',aiPreparing:'Preparing a draft…',aiUnavailable:'No draft: AI is off, the limit is used up or the service did not answer.',aiSent:'Draft sent to the customer',
    waitingFor:(minutes:number)=>'⏱ '+(minutes<60?minutes+' min':Math.floor(minutes/60)+' h '+(minutes%60)+' min'),
  },
});

/** The persistent keyboard under the chat (owner, 29.11.2026): two buttons a row, the same six actions in every language. */
export const keyboardCopy = withCyrillic({
  ru:{orders:'📦 Мои заказы',parcels:'🚚 Где посылка',link:'🔗 Посчитать по ссылке',cart:'🛒 Корзина',help:'💬 Поддержка',language:'🌐 Язык'},
  uz:{orders:'📦 Buyurtmalarim',parcels:'🚚 Posilka qayerda',link:'🔗 Havola bo‘yicha hisob',cart:'🛒 Savat',help:'💬 Yordam',language:'🌐 Til'},
  en:{orders:'📦 My orders',parcels:'🚚 Parcel status',link:'🔗 Price a link',cart:'🛒 Cart',help:'💬 Support',language:'🌐 Language'},
}) satisfies Record<MenuLanguage,Record<'orders'|'parcels'|'link'|'cart'|'help'|'language',string>>;
type KeyboardKey = keyof typeof keyboardCopy.ru;
const keyboardActions:Record<KeyboardKey,MenuAction> = {
  orders:{screen:'orders',page:0}, parcels:{screen:'parcels',page:0}, link:{screen:'link'}, cart:{screen:'cart'},
  help:{screen:'help'}, language:{screen:'language',back:'home'},
};

export function replyKeyboard(lang:MenuLanguage) {
  const k=keyboardCopy[lang];
  return {keyboard:[[{text:k.orders},{text:k.parcels}],[{text:k.link},{text:k.cart}],[{text:k.help},{text:k.language}]],
    is_persistent:true, resize_keyboard:true, input_field_placeholder:menuCopy[lang].keyboardPlaceholder};
}

/** A tap on the keyboard arrives as its label; a label from any language counts (the keyboard may predate a language change). */
export function keyboardAction(text:string):MenuAction|null {
  const value=text.trim();
  for (const labels of Object.values(keyboardCopy)) {
    for (const key of Object.keys(labels) as KeyboardKey[]) if (labels[key]===value) return keyboardActions[key];
  }
  return null;
}

/** /start deep links (t.me/<bot>?start=orders): the same screens as the keyboard. */
const deepLinks:Record<string,MenuAction> = {
  menu:{screen:'home'}, orders:{screen:'orders',page:0}, parcels:{screen:'parcels',page:0}, cart:{screen:'cart'},
  link:{screen:'link'}, support:{screen:'help'}, language:{screen:'language',back:'home'},
};
export function deepLinkAction(value:string|undefined):MenuAction|null {
  return value && Object.hasOwn(deepLinks,value) ? deepLinks[value] : null;
}

/** A pasted product link (owner, 29.11.2026): one http(s) address with at most a short caption and no question. */
export function productLink(text:string) {
  const match=/https?:\/\/[^\s<>"']{3,1500}/i.exec(text);
  if (!match) return null;
  const rest=text.replace(match[0],'').trim();
  if (rest.length>60 || /[?？]/.test(rest)) return null;
  try {
    const url=new URL(match[0].replace(/[),.!»"]+$/,''));
    if ((url.protocol!=='https:'&&url.protocol!=='http:') || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || url.username || url.password) return null;
    if (/(^|\.)atlasmarket\.uz$/i.test(url.hostname)) return null;
    return url.href;
  } catch {return null}
}
