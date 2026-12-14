import type { Locale } from './i18n.ts';
import {withCyrillic} from './uz-cyrl.ts';

// The account's own words (8 December 2026): profile, orders, balance, recipients and documents. They lived in
// customer-copy.ts with the cart and the order by link, so the product page and /order-by-link loaded every account
// text with their first screen. Pages import them from here: a re-export through customer-copy.ts would keep both
// files in one chunk.

function ruPlural(count: number, one: string, few: string, many: string) {
  const tail = count % 100, last = count % 10;
  if (tail >= 11 && tail <= 14) return many;
  return last === 1 ? one : last >= 2 && last <= 4 ? few : many;
}

export type AccountCopy = {
  title: string;
  manage: string;
  since: (date: string) => string;
  signin: { title: string; text: string; action: string };
  next: {
    label: string; payment: string; inProgress: string; cart: string; cartHint: (items: string) => string;
    recipient: string; recipientHint: string; allSet: string; allSetHint: string; open: string; add: string; newOrder: string;
    stage: (current: number, total: number) => string;
    due: string; orderNo: (id: string) => string; noCharge: string;
    /** A new customer (no orders, empty cart): the first order by link is the one thing to do. */
    firstOrder: string; firstOrderHint: string;
    /** The cart branch: its button and the note under the cart sum. */
    checkout: string; cartEstimate: string;
    /** The order branches' button ("Open order"); `open` stays as the fallback. */
    openOrder: string;
    /** Under "Order again": the price is not the old one. */
    repeatNote: string;
  };
  tiles: {
    label: string; orders: string; ordersActive: (count: number) => string; ordersTotal: (count: number) => string; none: string;
    cart: string; cartEmpty: string; balance: string; balanceSub: string; notifications: string; unread: (count: number) => string; noUnread: string;
    favorites: string;
  };
  customs: { title: string; used: (used: number, limit: number) => string; left: (amount: number) => string; over: string; note: string; link: string; perPerson: (limit: string) => string; empty: string; unnamed: string; cart: (amount: number) => string; leftLabel: string; overLabel: string; how: string };
  recipients: { title: string; lead: string; primary: string; passportOk: (masked: string) => string; passportMissing: string; addPassport: string; remove: string; add: string; empty: string; edit: string; makePrimary: string };
  documents: { title: string; passport: string; passportCount: (count: number) => string; missing: string; declarations: string; declarationsCount: (count: number) => string; note: string };
  support: {
    title: string; lead: string; telegram: string; waiting: string; answered: string; closed: string; messages: (count: number) => string; history: string;
    team: string; you: string; replyPlaceholder: string; reply: string; none: string; newTicket: string; showAll: (count: number) => string; showRecent: string; subject: string; question: string; send: string; sending: string; sent: string;
    aboutOrder: (id: string) => string;
  };
  settings: {
    title: string; language: string; theme: string; rules: string; signOut: string;
    support: string; privacy: string; terms: string;
    /** The folded row with consents and account deletion; `consentsOk` / `consentsNeed` on its right. */
    account: string; consentsOk: string; consentsNeed: string;
    consents: string; consentsNone: string; consentsAccept: string; consentVersion: (version: string) => string; consentDoc: Record<'privacy' | 'terms', string>;
    restore: string; restored: (orders: number) => string;
    about: string; aboutVersion: (version: string, build: string) => string; aboutPlatform: Record<'ios' | 'android', string>; aboutLink: string;
  };
  /** «Скачать мои данные» next to account deletion (3 November 2026): a JSON file from GET /api/account/export. */
  dataExport: { lead: string; open: string; busy: string; done: string; failed: string };
  deletion: {
    title: string; lead: string; open: string; removed: string; removedList: string[]; kept: string; keptList: string[];
    blocked: (count: number) => string; blockedHint: string; orders: string; support: string; supportSubject: string;
    autoCancel: (count: number) => string; balance: (sum: string) => string; confirm: string; cancel: string; done: string; failed: string;
  };
};


export const accountCopy: Record<Locale, AccountCopy> = /*@__PURE__*/withCyrillic({
  ru: {
    title: 'Личный кабинет',
    manage: 'Управление Atlas',
    since: date => `Профиль создан ${date}`,
    signin: { title: 'Вход и создание аккаунта', text: 'Войдите через Telegram, телефон, почту или Google — профиль Atlas создастся автоматически.', action: 'Войти' },
    next: {
      label: 'Сейчас важно', payment: 'Завершите оплату', inProgress: 'Заказ в работе',
      cart: 'Проверьте корзину', cartHint: items => `В корзине ${items}. Осталось оформить заказ.`,
      recipient: 'Добавьте получателя', recipientHint: 'Адрес подставится при оформлении заказа.',
      allSet: 'Всё в порядке', allSetHint: 'Сейчас от вас ничего не требуется.', open: 'Открыть', add: 'Добавить', newOrder: 'Заказать по ссылке',
      stage: (current, total) => `Этап ${current} из ${total}`,
      due: 'К оплате', orderNo: id => `Заказ ${id}`, noCharge: 'Оплата на сайте не подключена: деньги не списываются.',
      firstOrder: 'Сделайте первый заказ', firstOrderHint: 'Вставьте ссылку на товар из зарубежного магазина — мы рассчитаем итог с доставкой в Ташкент.',
      checkout: 'К оформлению', cartEstimate: 'предварительно, итог — в корзине', openOrder: 'Открыть заказ',
      repeatNote: 'Цена и наличие проверятся заново',
    },
    tiles: {
      label: 'Коротко о покупках', orders: 'Заказы', ordersActive: count => `${count} в работе`, ordersTotal: count => `всего ${count}`, none: 'пока нет',
      cart: 'Корзина', cartEmpty: 'пусто', balance: 'Баланс', balanceSub: 'внутренний счёт Atlas',
      notifications: 'Уведомления', unread: count => `${count} ${ruPlural(count, 'новое', 'новых', 'новых')}`, noUnread: 'нет новых',
      favorites: 'Избранное',
    },
    customs: {
      title: 'Таможенный лимит месяца', used: (used, limit) => `$${used} из $${limit}`, left: amount => `Ещё $${amount} без пошлины`,
      over: 'Пошлина платится только с суммы сверх лимита.',
      note: 'Считаются только покупки через Atlas в этом месяце, по дате заказа. Покупки в других сервисах учитывайте сами.', link: 'Как считается таможня',
      perPerson: limit => `Лимит ${limit} на каждого получателя.`, empty: 'В этом месяце заказов ещё не было — лимит свободен.', unnamed: 'Получатель не указан', leftLabel: 'осталось без пошлины', overLabel: 'сверх лимита', how: 'Как работает лимит', cart: amount => `К оформлению в корзине выбрано товаров на $${amount}.`,
    },
    recipients: {
      title: 'Получатели и адреса', lead: 'Подставляются при оформлении заказа.', primary: 'основной', passportOk: masked => `Паспорт ${masked}`,
      passportMissing: 'Паспорт не добавлен', addPassport: 'Указать паспорт', remove: 'Удалить', add: 'Добавить получателя', empty: 'Сохранённых получателей пока нет.', edit: 'Изменить', makePrimary: 'Сделать основным',
    },
    documents: {
      title: 'Документы', passport: 'Паспорт', passportCount: count => `добавлено: ${count}`, missing: 'не добавлен',
      declarations: 'Декларации', declarationsCount: count => count ? `подготовлено: ${count}` : 'пока нет', note: 'Счета и фото со склада — внутри каждого заказа.',
    },
    support: {
      title: 'Поддержка', lead: 'Ответ придёт сюда и в уведомления.', telegram: 'Написать в Telegram', waiting: 'Ждём ответа', answered: 'Есть ответ', closed: 'Закрыто',
      messages: count => `${count} ${ruPlural(count, 'сообщение', 'сообщения', 'сообщений')}`, history: 'Открыть переписку', team: 'Поддержка Atlas', you: 'Вы',
      replyPlaceholder: 'Ваш ответ', reply: 'Ответить', none: 'Обращений пока нет.', newTicket: 'Новое обращение', showAll: count => `Все обращения (${count})`, showRecent: 'Только последние три', subject: 'Тема', question: 'Опишите вопрос',
      send: 'Отправить', sending: 'Отправляем…', sent: 'Обращение отправлено.', aboutOrder: id => `Вопрос по заказу ${id}`,
    },
    settings: {
      title: 'Настройки', language: 'Язык', theme: 'Тема', rules: 'Правила и обработка данных', signOut: 'Выйти из аккаунта',
      support: 'Поддержка и помощь', privacy: 'Политика конфиденциальности', terms: 'Условия использования',
      account: 'Согласия и аккаунт', consentsOk: 'Приняты', consentsNeed: 'Нужно принять',
      consents: 'Согласия', consentsNone: 'Не зафиксированы', consentsAccept: 'Принять', consentVersion: version => `редакция ${version}`, consentDoc: { privacy: 'Политика конфиденциальности', terms: 'Условия использования' },
      restore: 'Восстановить покупки', restored: orders => `В Atlas нет встроенных покупок App Store и Google Play. Заказы (${orders}) и баланс восстановлены из вашего аккаунта.`,
      about: 'О приложении', aboutVersion: (version, build) => `Версия ${version} (${build})`, aboutPlatform: { ios: 'iOS', android: 'Android' }, aboutLink: 'Подробнее о приложении',
    },
    dataExport: {
      lead: 'Файл со всеми вашими данными в Atlas: профиль, способы входа, получатели, заказы и посылки, баланс, согласия, уведомления.',
      open: 'Скачать мои данные', busy: 'Готовим файл…', done: 'Файл с данными скачан.', failed: 'Не удалось скачать данные. Повторите через минуту.',
    },
    deletion: {
      title: 'Удалить аккаунт', lead: 'Аккаунт и личные данные будут удалены без возможности восстановления.', open: 'Удалить аккаунт',
      removed: 'Будет удалено', removedList: ['профиль и контакты', 'получатели и адреса', 'паспортные данные и ранее загруженные сканы', 'корзина и избранное', 'уведомления', 'способы входа', 'история обращений в поддержку'],
      kept: 'Останется без личных данных', keptList: ['записи о заказах и бухгалтерские записи, которые требует хранить закон, — на установленный законом срок, под обезличенным идентификатором'],
      blocked: count => count === 1 ? 'Один оплаченный заказ ещё в работе.' : `Оплаченных заказов в работе: ${count}.`, blockedHint: 'Сначала дождитесь доставки или отмените их — или напишите в поддержку, и мы поможем закрыть их.',
      orders: 'Открыть заказы', support: 'Написать в поддержку', supportSubject: 'Удаление аккаунта',
      autoCancel: count => count === 1 ? 'Один неоплаченный запрос будет отменён автоматически.' : `Неоплаченные запросы (${count}) будут отменены автоматически.`,
      balance: sum => `Понимаю, что баланс ${sum} будет потерян`, confirm: 'Удалить аккаунт навсегда', cancel: 'Отмена', done: 'Аккаунт удалён.', failed: 'Не удалось удалить аккаунт. Повторите через минуту или напишите в поддержку.',
    },
  },
  uz: {
    title: 'Shaxsiy kabinet',
    manage: 'Atlas boshqaruvi',
    since: date => `Profil yaratilgan: ${date}`,
    signin: { title: 'Kirish va akkaunt yaratish', text: 'Telegram, telefon, pochta yoki Google orqali kiring — Atlas profilingiz avtomatik yaratiladi.', action: 'Kirish' },
    next: {
      label: 'Hozir muhim', payment: 'To‘lovni yakunlang', inProgress: 'Buyurtma jarayonda',
      cart: 'Savatni tekshiring', cartHint: items => `Savatda ${items} bor. Buyurtmani rasmiylashtirish qoldi.`,
      recipient: 'Qabul qiluvchini qo‘shing', recipientHint: 'Manzil buyurtma rasmiylashtirishda avtomatik qo‘yiladi.',
      allSet: 'Hammasi joyida', allSetHint: 'Hozir sizdan hech narsa talab qilinmaydi.', open: 'Ochish', add: 'Qo‘shish', newOrder: 'Havola orqali buyurtma',
      stage: (current, total) => `Bosqich: ${current} / ${total}`,
      due: 'To‘lovga', orderNo: id => `${id} buyurtma`, noCharge: 'Saytda to‘lov ulanmagan: pul yechilmaydi.',
      firstOrder: 'Birinchi buyurtmani bering', firstOrderHint: 'Xorijiy do‘kondagi tovar havolasini qo‘ying — Toshkentgacha yetkazib berish bilan yakuniy summani hisoblaymiz.',
      checkout: 'Rasmiylashtirishga o‘tish', cartEstimate: 'taxminiy, yakuniy summa — savatda', openOrder: 'Buyurtmani ochish',
      repeatNote: 'Narx va mavjudlik qaytadan tekshiriladi',
    },
    tiles: {
      label: 'Xaridlar haqida qisqacha', orders: 'Buyurtmalar', ordersActive: count => `${count} ta jarayonda`, ordersTotal: count => `jami ${count} ta`, none: 'hali yo‘q',
      cart: 'Savat', cartEmpty: 'bo‘sh', balance: 'Balans', balanceSub: 'Atlas ichki hisobi',
      notifications: 'Bildirishnomalar', unread: count => `${count} ta yangi`, noUnread: 'yangi yo‘q',
      favorites: 'Saqlanganlar',
    },
    customs: {
      title: 'Oylik bojxona limiti', used: (used, limit) => `$${used} / $${limit}`, left: amount => `Yana $${amount} bojsiz`,
      over: 'Boj faqat limitdan oshgan summadan to‘lanadi.',
      note: 'Faqat shu oy Atlas orqali qilingan xaridlar buyurtma sanasi bo‘yicha hisoblanadi. Boshqa xizmatlardagi xaridlarni o‘zingiz hisobga oling.', link: 'Bojxona qanday hisoblanadi',
      perPerson: limit => `Har bir qabul qiluvchiga ${limit} limit.`, empty: 'Bu oy hali buyurtma yo‘q — limit bo‘sh.', unnamed: 'Qabul qiluvchi ko‘rsatilmagan', leftLabel: 'bojsiz qoldi', overLabel: 'limitdan ortiq', how: 'Limit qanday ishlaydi', cart: amount => `Savatda $${amount} lik tovarlar rasmiylashtirish uchun tanlangan.`,
    },
    recipients: {
      title: 'Qabul qiluvchilar va manzillar', lead: 'Buyurtma rasmiylashtirishda avtomatik qo‘yiladi.', primary: 'asosiy', passportOk: masked => `Pasport ${masked}`,
      passportMissing: 'Pasport qo‘shilmagan', addPassport: 'Pasportni kiritish', remove: 'O‘chirish', add: 'Qabul qiluvchi qo‘shish', empty: 'Hali saqlangan qabul qiluvchilar yo‘q.', edit: 'O‘zgartirish', makePrimary: 'Asosiy qilish',
    },
    documents: {
      title: 'Hujjatlar', passport: 'Pasport', passportCount: count => `qo‘shilgan: ${count}`, missing: 'qo‘shilmagan',
      declarations: 'Deklaratsiyalar', declarationsCount: count => count ? `tayyorlangan: ${count}` : 'hali yo‘q', note: 'Hisoblar va ombor fotosuratlari — har bir buyurtma ichida.',
    },
    support: {
      title: 'Yordam', lead: 'Javob shu yerga va bildirishnomalarga keladi.', telegram: 'Telegram’da yozish', waiting: 'Javob kutilmoqda', answered: 'Javob bor', closed: 'Yopilgan',
      messages: count => `${count} ta xabar`, history: 'Yozishmani ochish', team: 'Atlas yordami', you: 'Siz',
      replyPlaceholder: 'Javobingiz', reply: 'Javob berish', none: 'Hali murojaatlar yo‘q.', newTicket: 'Yangi murojaat', showAll: count => `Barcha murojaatlar (${count})`, showRecent: 'Oxirgi uchtasi', subject: 'Mavzu', question: 'Savolingizni yozing',
      send: 'Yuborish', sending: 'Yuborilmoqda…', sent: 'Murojaat yuborildi.', aboutOrder: id => `${id} buyurtma bo‘yicha savol`,
    },
    settings: {
      title: 'Sozlamalar', language: 'Til', theme: 'Ko‘rinish', rules: 'Qoidalar va ma’lumotlarga ishlov berish', signOut: 'Akkauntdan chiqish',
      support: 'Yordam va qo‘llab-quvvatlash', privacy: 'Maxfiylik siyosati', terms: 'Foydalanish shartlari',
      account: 'Roziliklar va akkaunt', consentsOk: 'Qabul qilingan', consentsNeed: 'Qabul qilish kerak',
      consents: 'Roziliklar', consentsNone: 'Qayd etilmagan', consentsAccept: 'Qabul qilish', consentVersion: version => `${version} tahriri`, consentDoc: { privacy: 'Maxfiylik siyosati', terms: 'Foydalanish shartlari' },
      restore: 'Xaridlarni tiklash', restored: orders => `Atlasda App Store va Google Play ichki xaridlari yo‘q. Buyurtmalar (${orders}) va balans akkauntingizdan tiklandi.`,
      about: 'Ilova haqida', aboutVersion: (version, build) => `Versiya ${version} (${build})`, aboutPlatform: { ios: 'iOS', android: 'Android' }, aboutLink: 'Ilova haqida batafsil',
    },
    dataExport: {
      lead: 'Atlas’dagi barcha ma’lumotlaringiz fayli: profil, kirish usullari, qabul qiluvchilar, buyurtmalar va posilkalar, balans, roziliklar, bildirishnomalar.',
      open: 'Ma’lumotlarimni yuklab olish', busy: 'Fayl tayyorlanmoqda…', done: 'Ma’lumotlar fayli yuklab olindi.', failed: 'Ma’lumotlarni yuklab bo‘lmadi. Bir daqiqadan so‘ng qayta urinib ko‘ring.',
    },
    deletion: {
      title: 'Akkauntni o‘chirish', lead: 'Akkaunt va shaxsiy ma’lumotlar qaytarib bo‘lmaydigan tarzda o‘chiriladi.', open: 'Akkauntni o‘chirish',
      removed: 'O‘chiriladi', removedList: ['profil va kontaktlar', 'qabul qiluvchilar va manzillar', 'pasport ma’lumotlari va avval yuklangan skanlar', 'savat va sevimlilar', 'bildirishnomalar', 'kirish usullari', 'yordam xizmatiga murojaatlar tarixi'],
      kept: 'Shaxsiy ma’lumotlarsiz saqlanadi', keptList: ['qonun saqlashni talab qiladigan buyurtma va buxgalteriya yozuvlari — qonunda belgilangan muddatga, shaxssizlantirilgan identifikator ostida'],
      blocked: count => count === 1 ? 'Bitta to‘langan buyurtma hali jarayonda.' : `Jarayondagi to‘langan buyurtmalar: ${count}.`, blockedHint: 'Avval yetkazilishini kuting yoki ularni bekor qiling — yoki yordam xizmatiga yozing, yopishga yordam beramiz.',
      orders: 'Buyurtmalarni ochish', support: 'Yordam xizmatiga yozish', supportSubject: 'Akkauntni o‘chirish',
      autoCancel: count => count === 1 ? 'Bitta to‘lanmagan so‘rov avtomatik bekor qilinadi.' : `To‘lanmagan so‘rovlar (${count}) avtomatik bekor qilinadi.`,
      balance: sum => `${sum} balans yo‘qolishini tushunaman`, confirm: 'Akkauntni o‘chirish', cancel: 'Bekor qilish', done: 'Akkaunt o‘chirildi.', failed: 'Akkauntni o‘chirib bo‘lmadi. Bir daqiqadan so‘ng qayta urining yoki qo‘llab-quvvatlashga yozing.',
    },
  },
  en: {
    title: 'Your account',
    manage: 'Manage Atlas',
    since: date => `Member since ${date}`,
    signin: { title: 'Sign in and create an account', text: 'Sign in with Telegram, phone, email or Google — your Atlas profile is created automatically.', action: 'Sign in' },
    next: {
      label: 'Needs your attention', payment: 'Complete payment', inProgress: 'Order in progress',
      cart: 'Review your cart', cartHint: items => `${items} in your cart. Only checkout is left.`,
      recipient: 'Add a recipient', recipientHint: 'The address will be filled in at checkout.',
      allSet: 'You’re all set', allSetHint: 'Nothing needs your attention right now.', open: 'Open', add: 'Add', newOrder: 'Order by link',
      stage: (current, total) => `Step ${current} of ${total}`,
      due: 'To pay', orderNo: id => `Order ${id}`, noCharge: 'Online payment is not connected: no money is charged.',
      firstOrder: 'Place your first order', firstOrderHint: 'Paste a product link from a foreign store — we’ll work out the total with delivery to Tashkent.',
      checkout: 'Go to checkout', cartEstimate: 'estimate, final total in your cart', openOrder: 'Open order',
      repeatNote: 'Price and availability will be checked again',
    },
    tiles: {
      label: 'Your shopping at a glance', orders: 'Orders', ordersActive: count => `${count} in progress`, ordersTotal: count => `${count} total`, none: 'none yet',
      cart: 'Cart', cartEmpty: 'empty', balance: 'Balance', balanceSub: 'Atlas internal account',
      notifications: 'Notifications', unread: count => `${count} new`, noUnread: 'nothing new',
      favorites: 'Saved items',
    },
    customs: {
      title: 'Monthly customs allowance', used: (used, limit) => `$${used} of $${limit}`, left: amount => `$${amount} left duty-free`,
      over: 'Duty is due only on the amount over the allowance.',
      note: 'Only this month’s purchases through Atlas are counted, by order date. Track purchases made through other services yourself.', link: 'How customs is calculated',
      perPerson: limit => `The ${limit} allowance is per recipient.`, empty: 'No orders this month yet — the allowance is free.', unnamed: 'No recipient given', leftLabel: 'left duty-free', overLabel: 'over the allowance', how: 'How the allowance works', cart: amount => `Items worth $${amount} selected for checkout.`,
    },
    recipients: {
      title: 'Recipients & addresses', lead: 'Filled in automatically at checkout.', primary: 'primary', passportOk: masked => `Passport ${masked}`,
      passportMissing: 'No passport added', addPassport: 'Add passport details', remove: 'Remove', add: 'Add recipient', empty: 'No saved recipients yet.', edit: 'Edit', makePrimary: 'Make default',
    },
    documents: {
      title: 'Documents', passport: 'Passport', passportCount: count => `added: ${count}`, missing: 'not added',
      declarations: 'Declarations', declarationsCount: count => count ? `prepared: ${count}` : 'none yet', note: 'Invoices and warehouse photos are inside each order.',
    },
    support: {
      title: 'Support', lead: 'Replies arrive here and in notifications.', telegram: 'Message us on Telegram', waiting: 'Waiting for reply', answered: 'Reply received', closed: 'Closed',
      messages: count => `${count} ${count === 1 ? 'message' : 'messages'}`, history: 'Open conversation', team: 'Atlas support', you: 'You',
      replyPlaceholder: 'Your reply', reply: 'Reply', none: 'No tickets yet.', newTicket: 'New request', showAll: count => `All requests (${count})`, showRecent: 'Show latest three', subject: 'Subject', question: 'Describe your question',
      send: 'Send', sending: 'Sending…', sent: 'Request sent.', aboutOrder: id => `Question about order ${id}`,
    },
    settings: {
      title: 'Settings', language: 'Language', theme: 'Theme', rules: 'Terms and data processing', signOut: 'Sign out',
      support: 'Support and help', privacy: 'Privacy policy', terms: 'Terms of use',
      account: 'Consents and account', consentsOk: 'Accepted', consentsNeed: 'Needs accepting',
      consents: 'Consents', consentsNone: 'Not recorded', consentsAccept: 'Accept', consentVersion: version => `edition ${version}`, consentDoc: { privacy: 'Privacy policy', terms: 'Terms of use' },
      restore: 'Restore purchases', restored: orders => `Atlas has no App Store or Google Play in-app purchases. Your orders (${orders}) and balance were restored from your account.`,
      about: 'About the app', aboutVersion: (version, build) => `Version ${version} (${build})`, aboutPlatform: { ios: 'iOS', android: 'Android' }, aboutLink: 'More about the app',
    },
    dataExport: {
      lead: 'A file with all your data in Atlas: profile, sign-in methods, recipients, orders and parcels, balance, consents, notifications.',
      open: 'Download my data', busy: 'Preparing the file…', done: 'Your data file was downloaded.', failed: 'Could not download your data. Try again in a minute.',
    },
    deletion: {
      title: 'Delete account', lead: 'The account and personal data will be deleted permanently.', open: 'Delete account',
      removed: 'Will be deleted', removedList: ['profile and contacts', 'recipients and addresses', 'passport details and any scans uploaded earlier', 'cart and favourites', 'notifications', 'sign-in methods', 'support history'],
      kept: 'Kept without personal data', keptList: ['order and accounting records the law requires us to keep — for the statutory period, under an anonymised identifier'],
      blocked: count => count === 1 ? 'One paid order is still in progress.' : `Paid orders in progress: ${count}.`, blockedHint: 'Wait for delivery or cancel them first — or write to support and we will help close them.',
      orders: 'Open orders', support: 'Write to support', supportSubject: 'Account deletion',
      autoCancel: count => count === 1 ? 'One unpaid request will be cancelled automatically.' : `Unpaid requests (${count}) will be cancelled automatically.`,
      balance: sum => `I understand the balance of ${sum} will be lost`, confirm: 'Delete account permanently', cancel: 'Cancel', done: 'Account deleted.', failed: 'Couldn’t delete the account. Try again in a minute or contact support.',
    },
  },
});

export type OrdersCopy = {
  title: string;
  active: (count: number) => string;
  search: string;
  actionNeeded: string;
  stage: (current: number, total: number) => string;
  progress: string;
  placed: (date: string) => string;
  quantity: (count: number) => string;
  openStore: string;
  item: string;
  total: string;
  atCheckout: (amount: string) => string;
  delivery: string;
  tracking: string;
  payment: string;
  orderNumber: string;
  newOrder: string;
  cart: string;
  /** Empty /orders while the cart still holds items: "В корзине 2 товара — осталось оформить заказ." */
  cartWaiting: (items: string) => string;
  toCart: string;
  repeat: string;
  ask: string;
  allowance: string;
  allowanceValue: (used: number, limit: number) => string;
  recipients: string;
  allRecipients: string;
};

export type BalanceCopy = {
  title: string;
  label: string;
  note: string;
  spend: string;
  withdraw: string;
  withdrawTitle: string;
  withdrawText: string;
  close: string;
  reserve: string;
  reserveText: string;
  orders: string;
  history: string;
  operations: (count: number) => string;
  order: string;
  emptyTitle: string;
  emptyText: string;
  notice: string;
  signin: { title: string; text: string; action: string };
  loading: string;
};

export const ordersCopy: Record<Locale, OrdersCopy> = /*@__PURE__*/withCyrillic({
  ru: {
    title: 'Мои заказы', active: count => `${count} в работе`,
    search: 'Номер заказа, товар или трек-номер', actionNeeded: 'Нужно ваше действие', stage: (current, total) => `Этап ${current} из ${total}`, progress: 'Ход заказа',
    placed: date => `Оформлен ${date}`, quantity: count => `${count} шт.`, openStore: 'Открыть в магазине', item: 'Товар', total: 'Сумма заказа',
    atCheckout: amount => `при оформлении ${amount}`, delivery: 'Получатель', tracking: 'Отслеживание', payment: 'Оплата',
    orderNumber: 'Номер заказа', newOrder: 'Заказать по ссылке', cart: 'Корзина',
    cartWaiting: items => `В корзине ${items} — осталось оформить заказ.`, toCart: 'Перейти в корзину',
    repeat: 'Повторить заказ', ask: 'Вопрос по заказу', allowance: 'Лимит получателя', allowanceValue: (used, limit) => used > limit ? `использовано $${used} из $${limit} — лимит превышен` : `использовано $${used} из $${limit} в этом месяце`, recipients: 'Получатель', allRecipients: 'Все',
  },
  uz: {
    title: 'Buyurtmalarim', active: count => `${count} ta jarayonda`,
    search: 'Buyurtma, tovar yoki trek raqami', actionNeeded: 'Sizdan harakat kerak', stage: (current, total) => `Bosqich: ${current} / ${total}`, progress: 'Buyurtma jarayoni',
    placed: date => `Rasmiylashtirilgan: ${date}`, quantity: count => `${count} dona`, openStore: 'Do‘konda ochish', item: 'Tovar', total: 'Buyurtma summasi',
    atCheckout: amount => `rasmiylashtirishda ${amount}`, delivery: 'Qabul qiluvchi', tracking: 'Kuzatish', payment: 'To‘lov',
    orderNumber: 'Buyurtma raqami', newOrder: 'Havola orqali buyurtma', cart: 'Savat',
    cartWaiting: items => `Savatda ${items} bor — buyurtmani rasmiylashtirish qoldi.`, toCart: 'Savatga o‘tish',
    repeat: 'Qayta buyurtma', ask: 'Buyurtma bo‘yicha savol', allowance: 'Qabul qiluvchi limiti', allowanceValue: (used, limit) => used > limit ? `$${limit} dan $${used} ishlatildi — limitdan oshdi` : `bu oy $${limit} dan $${used} ishlatildi`, recipients: 'Qabul qiluvchi', allRecipients: 'Barchasi',
  },
  en: {
    title: 'My orders', active: count => `${count} in progress`,
    search: 'Order number, item or tracking number', actionNeeded: 'Action needed', stage: (current, total) => `Step ${current} of ${total}`, progress: 'Order progress',
    placed: date => `Placed ${date}`, quantity: count => `${count} pcs`, openStore: 'Open in store', item: 'Item', total: 'Order total',
    atCheckout: amount => `${amount} at checkout`, delivery: 'Recipient', tracking: 'Tracking', payment: 'Payment',
    orderNumber: 'Order number', newOrder: 'Order by link', cart: 'Cart',
    cartWaiting: items => `${items} in your cart — only checkout is left.`, toCart: 'Go to cart',
    repeat: 'Order again', ask: 'Ask about this order', allowance: 'Recipient allowance', allowanceValue: (used, limit) => used > limit ? `$${used} of $${limit} used — over the limit` : `$${used} of $${limit} used this month`, recipients: 'Recipient', allRecipients: 'All',
  },
});

export const balanceCopy: Record<Locale, BalanceCopy> = /*@__PURE__*/withCyrillic({
  ru: {
    title: 'Баланс', label: 'Баланс Atlas', note: 'Внутренний счёт для расчётов по заказам — не банковская карта и не кошелёк.',
    spend: 'Заказать по ссылке', withdraw: 'Вернуть на карту оплаты', withdrawTitle: 'Возврат только на карту оплаты',
    withdrawText: 'Деньги с баланса возвращаем только на ту же карту, с которой вы платили, — на другую карту или другому человеку перевести нельзя. Возврат на сайте пока не подключён: этот экран не отправляет запрос и не переводит деньги. Баланс — внутренний учёт заказов, не кошелёк и не банковский счёт.',
    close: 'Понятно', reserve: 'Резерв доставки в заказах', reserveText: 'Уже входит в суммы заказов. После взвешивания посылок остаток вернётся на баланс, а доплата выше резерва — только с вашего согласия.',
    orders: 'Мои заказы', history: 'История операций', operations: count => `${count} ${ruPlural(count, 'операция', 'операции', 'операций')}`, order: 'Заказ',
    emptyTitle: 'Операций пока нет', emptyText: 'Здесь появятся возвраты разницы после взвешивания и оплата заказов с баланса.',
    notice: 'Оплата и возврат на карту на сайте не подключены — деньги не переводятся.',
    signin: { title: 'Войдите, чтобы открыть баланс', text: 'Расчёты по заказам и возвратам хранятся в вашем профиле.', action: 'Войти' }, loading: 'Загружаем операции…',
  },
  uz: {
    title: 'Balans', label: 'Atlas balansi', note: 'Buyurtmalar bo‘yicha hisob-kitob uchun ichki hisob — bank kartasi yoki hamyon emas.',
    spend: 'Havola orqali buyurtma', withdraw: 'To‘lov kartasiga qaytarish', withdrawTitle: 'Faqat to‘lov kartasiga qaytariladi',
    withdrawText: 'Balansdagi pulni faqat siz to‘lagan kartaning o‘ziga qaytaramiz — boshqa kartaga yoki boshqa odamga o‘tkazib bo‘lmaydi. Saytda qaytarish hali ulanmagan: bu ekran so‘rov yubormaydi va pul o‘tkazmaydi. Balans — buyurtmalarning ichki hisobi, hamyon ham, bank hisob raqami ham emas.',
    close: 'Tushunarli', reserve: 'Buyurtmalardagi yetkazish zaxirasi', reserveText: 'Buyurtma summalariga allaqachon kiritilgan. Posilkalar tortilgach qoldiq balansga qaytadi, zaxiradan ortiq to‘lov — faqat roziligingiz bilan.',
    orders: 'Buyurtmalarim', history: 'Amallar tarixi', operations: count => `${count} ta amal`, order: 'Buyurtma',
    emptyTitle: 'Hali amallar yo‘q', emptyText: 'Tortishdan keyingi farq qaytarilishi va balansdan to‘langan buyurtmalar shu yerda ko‘rinadi.',
    notice: 'Saytda to‘lov va kartaga qaytarish ulanmagan — pul o‘tkazilmaydi.',
    signin: { title: 'Balansni ochish uchun kiring', text: 'Buyurtma va qaytarishlar hisobi profilingizda saqlanadi.', action: 'Kirish' }, loading: 'Amallar yuklanmoqda…',
  },
  en: {
    title: 'Balance', label: 'Atlas balance', note: 'An internal account for order settlements — not a bank card or a wallet.',
    spend: 'Order by link', withdraw: 'Refund to the paying card', withdrawTitle: 'Refunds go only to the paying card',
    withdrawText: 'Money on the balance goes back only to the same card you paid with — never to another card or another person. Refunds are not connected on the site yet: this screen does not submit a request or transfer funds. The balance is internal order accounting, not a wallet or a bank account.',
    close: 'Got it', reserve: 'Delivery reserve in orders', reserveText: 'Already included in order totals. After parcels are weighed, any remainder returns to your balance; anything above the reserve needs your consent.',
    orders: 'My orders', history: 'Transaction history', operations: count => `${count} ${count === 1 ? 'transaction' : 'transactions'}`, order: 'Order',
    emptyTitle: 'No transactions yet', emptyText: 'Refunds after weighing and orders paid from the balance will appear here.',
    notice: 'Payments and refunds to the card are not connected on the site — no money is transferred.',
    signin: { title: 'Sign in to open your balance', text: 'Order and refund settlements are saved in your profile.', action: 'Sign in' }, loading: 'Loading transactions…',
  },
});

export type RecipientCopy = {
  addTitle: string; editTitle: string; note: string;
  labelLegend: string; labels: { home: string; work: string; parents: string; other: string }; customLabel: string;
  name: string; nameHint: string; phone: string; phoneHint: string; phoneError: string;
  region: string; regionPlaceholder: string; city: string; address: string; addressPlaceholder: string;
  postal: string; postalHint: string; postalError: string; comment: string; commentPlaceholder: string; optional: string;
  primary: string; save: string; saving: string; saved: string; updated: string; required: string; privacy: string;
  /** Delivery is Tashkent-only for now (10.10.2026): the fixed city's note, and the warning on a recipient saved elsewhere. */
  servedOnly: string; outsideServed: string;
};

export const recipientCopy: Record<Locale, RecipientCopy> = /*@__PURE__*/withCyrillic({
  ru: {
    addTitle: 'Новый получатель', editTitle: 'Изменить получателя', note: 'Тот, кто заберёт посылку. ФИО — как в паспорте.',
    labelLegend: 'Как подписать', labels: { home: 'Дом', work: 'Работа', parents: 'Родители', other: 'Другое' }, customLabel: 'Своя подпись',
    name: 'ФИО получателя', nameHint: 'Как в паспорте — так посылку выдадут без вопросов.',
    phone: 'Телефон', phoneHint: 'Курьер позвонит перед доставкой.', phoneError: 'Введите 9 цифр номера после +998.',
    region: 'Область', regionPlaceholder: 'Выберите область', city: 'Город или район', address: 'Улица, дом, квартира', addressPlaceholder: 'Например: ул. Навои, 15, кв. 4',
    postal: 'Почтовый индекс', postalHint: '6 цифр, например 100000.', postalError: 'Введите 6 цифр индекса.', comment: 'Комментарий для курьера', commentPlaceholder: 'Подъезд, ориентир, удобное время', optional: 'необязательно',
    primary: 'Основной получатель — подставляется в заказ сам', save: 'Сохранить получателя', saving: 'Сохраняем…', saved: 'Получатель сохранён.', updated: 'Изменения сохранены.',
    required: 'Заполните это поле.', servedOnly: 'Пока доставляем только по Ташкенту.', outsideServed: 'Этот адрес не в Ташкенте, а пока доставляем только туда. Укажите адрес в Ташкенте.', privacy: 'Подсказки работают на устройстве — адрес не уходит в сторонние сервисы поиска.',
  },
  uz: {
    addTitle: 'Yangi qabul qiluvchi', editTitle: 'Qabul qiluvchini o‘zgartirish', note: 'Posilkani oladigan odam. F.I.Sh. — pasportdagidek.',
    labelLegend: 'Qanday nomlash', labels: { home: 'Uy', work: 'Ish', parents: 'Ota-ona', other: 'Boshqa' }, customLabel: 'O‘z nomingiz',
    name: 'Qabul qiluvchining F.I.Sh.', nameHint: 'Pasportdagidek — shunda posilka muammosiz beriladi.',
    phone: 'Telefon', phoneHint: 'Kuryer yetkazishdan oldin qo‘ng‘iroq qiladi.', phoneError: '+998 dan keyin 9 ta raqamni kiriting.',
    region: 'Viloyat', regionPlaceholder: 'Viloyatni tanlang', city: 'Shahar yoki tuman', address: 'Ko‘cha, uy, xonadon', addressPlaceholder: 'Masalan: Navoiy ko‘chasi, 15-uy, 4-xonadon',
    postal: 'Pochta indeksi', postalHint: '6 ta raqam, masalan 100000.', postalError: 'Indeksning 6 ta raqamini kiriting.', comment: 'Kuryer uchun izoh', commentPlaceholder: 'Podyezd, mo‘ljal, qulay vaqt', optional: 'ixtiyoriy',
    primary: 'Asosiy qabul qiluvchi — buyurtmaga avtomatik qo‘yiladi', save: 'Qabul qiluvchini saqlash', saving: 'Saqlanmoqda…', saved: 'Qabul qiluvchi saqlandi.', updated: 'O‘zgarishlar saqlandi.',
    required: 'Bu maydonni to‘ldiring.', servedOnly: 'Hozircha faqat Toshkent bo‘ylab yetkazamiz.', outsideServed: 'Bu manzil Toshkentda emas, hozircha esa faqat u yerga yetkazamiz. Toshkentdagi manzilni kiriting.', privacy: 'Maslahatlar qurilmangizda ishlaydi — manzil tashqi qidiruv xizmatlariga yuborilmaydi.',
  },
  en: {
    addTitle: 'New recipient', editTitle: 'Edit recipient', note: 'The person who will collect the parcel. Full name as in the passport.',
    labelLegend: 'Label', labels: { home: 'Home', work: 'Work', parents: 'Parents', other: 'Other' }, customLabel: 'Your own label',
    name: 'Recipient’s full name', nameHint: 'As in the passport, so the parcel is handed over without questions.',
    phone: 'Phone', phoneHint: 'The courier calls before delivery.', phoneError: 'Enter the 9 digits after +998.',
    region: 'Region', regionPlaceholder: 'Choose a region', city: 'City or district', address: 'Street, building, apartment', addressPlaceholder: 'For example: Navoi St 15, apt 4',
    postal: 'Postal code', postalHint: '6 digits, for example 100000.', postalError: 'Enter the 6 digits of the postal code.', comment: 'Note for the courier', commentPlaceholder: 'Entrance, landmark, convenient time', optional: 'optional',
    primary: 'Default recipient — filled in at checkout', save: 'Save recipient', saving: 'Saving…', saved: 'Recipient saved.', updated: 'Changes saved.',
    required: 'Fill in this field.', servedOnly: 'For now we deliver only within Tashkent.', outsideServed: 'This address is not in Tashkent, and for now we deliver only there. Enter an address in Tashkent.', privacy: 'Suggestions run on your device — the address is not sent to third-party search.',
  },
});

export type DocsCopy = {
  title: string; lead: string; whose: string; whoseHint: string; noRecipient: string; addRecipient: string;
  passportOk: (masked: string) => string; passportMissing: string; uploadStep: string; replaceStep: string;
  pickFirst: string; confirmedToast: string; deleteConfirm: string; deleteDataConfirm: string; deleted: string;
  loadError: string; deleteError: string;
  declTitle: string; declLead: string; need: string; needRecipient: string; needPassport: string; needOrders: string; addPassport: string; newOrder: string;
  /** After the passport is saved while orders of that recipient still wait. */
  backToOrders: string;
  ordersFor: (name: string) => string; selectGroup: string; usd: (amount: number) => string; overLimit: string; history: string;
};

export const docsCopy: Record<Locale, DocsCopy> = /*@__PURE__*/withCyrillic({
  ru: {
    // \u2011 is a non-breaking hyphen: «ID-карта» stays whole when the title wraps.
    title: 'Паспорт или ID\u2011карта получателя', lead: 'Нужны для таможенного оформления посылки. Данные вводятся текстом — их видите вы и сотрудники Atlas, которые оформляют посылку.',
    whose: 'Чей паспорт', whoseHint: 'Паспорт привязывается к получателю — тому, кто заберёт посылку.', noRecipient: 'Сначала добавьте получателя.', addRecipient: 'Добавить получателя',
    passportOk: masked => `Паспорт ${masked}`, passportMissing: 'паспорт не добавлен', uploadStep: 'Данные паспорта', replaceStep: 'Обновить данные паспорта',
    pickFirst: 'Выберите получателя выше.', confirmedToast: 'Паспортные данные сохранены.', deleteConfirm: 'Удалить скан паспорта из защищённого хранилища?', deleteDataConfirm: 'Удалить паспортные данные этого получателя?', deleted: 'Удалено.',
    loadError: 'Не удалось загрузить документы. Обновите страницу.', deleteError: 'Не удалось удалить документ. Обновите страницу и повторите.',
    declTitle: 'Декларация', declLead: 'Соберём черновик из ваших заказов и подтверждённого паспорта — без повторного ввода.', need: 'Что нужно для декларации',
    needRecipient: 'Получатель', needPassport: 'Паспорт получателя', needOrders: 'Хотя бы один заказ', addPassport: 'Указать паспорт', newOrder: 'Заказать по ссылке', backToOrders: 'Вернуться к заказам',
    ordersFor: name => `Заказы для: ${name}`, selectGroup: 'Выбрать все', usd: amount => `≈ $${amount}`, overLimit: 'Больше $200 — с превышения платится пошлина.', history: 'Черновики деклараций',
  },
  uz: {
    title: 'Qabul qiluvchi pasporti yoki ID\u2011kartasi', lead: 'Posilkani bojxonada rasmiylashtirish uchun kerak. Ma’lumotlar matn bilan kiritiladi — ularni siz va posilkani rasmiylashtiradigan Atlas xodimlari ko‘radi.',
    whose: 'Kimning pasporti', whoseHint: 'Pasport qabul qiluvchiga — posilkani oladigan odamga bog‘lanadi.', noRecipient: 'Avval qabul qiluvchini qo‘shing.', addRecipient: 'Qabul qiluvchi qo‘shish',
    passportOk: masked => `Pasport ${masked}`, passportMissing: 'pasport qo‘shilmagan', uploadStep: 'Pasport ma’lumotlari', replaceStep: 'Pasport ma’lumotlarini yangilash',
    pickFirst: 'Yuqorida qabul qiluvchini tanlang.', confirmedToast: 'Pasport ma’lumotlari saqlandi.', deleteConfirm: 'Pasport skani himoyalangan omborxonadan o‘chirilsinmi?', deleteDataConfirm: 'Bu qabul qiluvchining pasport ma’lumotlari o‘chirilsinmi?', deleted: 'O‘chirildi.',
    loadError: 'Hujjatlarni yuklab bo‘lmadi. Sahifani yangilang.', deleteError: 'Hujjatni o‘chirib bo‘lmadi. Sahifani yangilab, qayta urining.',
    declTitle: 'Deklaratsiya', declLead: 'Buyurtmalaringiz va tasdiqlangan pasportdan qoralama tayyorlaymiz — qayta kiritmasdan.', need: 'Deklaratsiya uchun nima kerak',
    needRecipient: 'Qabul qiluvchi', needPassport: 'Qabul qiluvchi pasporti', needOrders: 'Kamida bitta buyurtma', addPassport: 'Pasportni kiritish', newOrder: 'Havola orqali buyurtma', backToOrders: 'Buyurtmalarga qaytish',
    ordersFor: name => `Buyurtmalar: ${name}`, selectGroup: 'Hammasini tanlash', usd: amount => `≈ $${amount}`, overLimit: '$200 dan ko‘p — limitdan ortiq qismga boj to‘lanadi.', history: 'Deklaratsiya qoralamalari',
  },
  en: {
    title: 'Recipient passport or ID card', lead: 'Needed to clear the parcel through customs. The details are typed as text and seen by you and by the Atlas staff who process the parcel.',
    whose: 'Whose passport', whoseHint: 'A passport belongs to a recipient — the person who collects the parcel.', noRecipient: 'Add a recipient first.', addRecipient: 'Add recipient',
    passportOk: masked => `Passport ${masked}`, passportMissing: 'no passport yet', uploadStep: 'Passport details', replaceStep: 'Update passport details',
    pickFirst: 'Choose a recipient above.', confirmedToast: 'Passport details saved.', deleteConfirm: 'Delete the passport scan from protected storage?', deleteDataConfirm: 'Delete this recipient’s passport details?', deleted: 'Deleted.',
    loadError: 'Couldn’t load documents. Refresh the page.', deleteError: 'Couldn’t delete the document. Refresh and try again.',
    declTitle: 'Declaration', declLead: 'We build a draft from your orders and the confirmed passport — nothing to retype.', need: 'What a declaration needs',
    needRecipient: 'A recipient', needPassport: 'The recipient’s passport', needOrders: 'At least one order', addPassport: 'Add passport details', newOrder: 'Order by link', backToOrders: 'Back to my orders',
    ordersFor: name => `Orders for: ${name}`, selectGroup: 'Select all', usd: amount => `≈ $${amount}`, overLimit: 'Over $200 — duty applies to the excess.', history: 'Declaration drafts',
  },
});
