/**
 * Buying guides for the most popular stores, shown on the store page (/stores/<key>) under its catalog, keyed by
 * StoreBrand.key (lib/market/store-brands.ts). Owner, 15.12.2026: «гиды с самых популярных и лучших магазинов»
 * (from the Pochtoy review, outputs/research/pochtoy-sales-2026-12-15.md, written in our own words).
 *
 * Rules the text keeps: Atlas's estimate is never a promise of price, stock or a date; no tariff-bound numbers
 * (prices per kg, the duty-free amount, rates, fees) — they are named in words; no store promo codes; no advice to
 * remove a shoe box. The short store notes (lib/market/store-notes.ts) and each store's own delivery to the warehouse
 * (lib/market/store-shipping.ts) are shown elsewhere on the page and are not repeated here.
 *
 * Sizing facts were read on the brands' official pages on 15.12.2026: Nike size charts and the Air Force 1 '07 page,
 * adidas men's shoe chart, New Balance size guide, H&M size guide, Uniqlo US extended sizes, Zara help centre,
 * Amazon and eBay help pages, iHerb and Sephora product and shipping pages. Anything not confirmed there is written
 * as advice to check the store's own chart or reviews.
 *
 * Uzbek is Latin; the Cyrillic version is transliterated from it (lib/market/uz-cyrl.ts), so the Uzbek text keeps
 * English store labels and model names out where it can.
 */

export type StoreGuideText = {
  /** One or two sentences: what the store is good for when buying through Atlas. */
  lead: string;
  /** Sizes and fit of this brand: 3–5 points. Empty array for stores where sizes do not apply (iHerb, Sephora). */
  fit: string[];
  /** What to check before ordering: 3–4 points. */
  before: string[];
  /** Common mistakes: exactly 3 points. */
  mistakes: string[];
  /** When it is cheaper: 2–3 points (the brand's usual sale periods, outlet sections). */
  cheaper: string[];
  /** Questions and answers: 3–4 items (also published as FAQPage structured data). */
  faq: { q: string; a: string }[];
};

export type StoreGuide = { ru: StoreGuideText; uz: StoreGuideText; en: StoreGuideText };

export const storeGuides: Record<string, StoreGuide> = {
  amazon: {
    ru: {
      lead: 'Amazon — маркетплейс: технику, товары для дома, детские вещи и витамины продаёт и сам Amazon, и сторонние продавцы. Перед заказом важно понять, кто продаёт и кто отправляет товар.',
      fit: [
        'Одежду и обувь на Amazon продают разные бренды, и сетки у них свои: открывайте таблицу размеров (Size Chart) рядом с выбором размера именно этого товара.',
        'На американском Amazon размеры указаны по шкале США. У обуви мужская и женская сетки различаются — проверьте, для кого модель.',
        'О посадке больше всего говорят отзывы: покупатели часто пишут, маломерит вещь или нет и какой размер они взяли.',
      ],
      before: [
        'Смотрите строки Ships from и Sold by у кнопки покупки. Надёжнее, когда в обеих строках указан Amazon: если продаёт и отправляет сторонний продавец, сроки и обслуживание зависят от него.',
        'Проверьте размеры и вес упаковки в блоке Product information: большую лёгкую коробку могут посчитать по объёму, и доставка выйдет дороже, чем по весу.',
        'Техника из США рассчитана на сеть 120 В и американскую вилку. Посмотрите на блок питания: если на нём написано 100–240V, хватит переходника, иначе нужен трансформатор.',
        'Выберите цвет, размер и комплектацию на странице Amazon и проверьте, что в расчёте Atlas стоит тот же вариант.',
      ],
      mistakes: [
        'Не проверить, сколько штук в предложении: одна страница Amazon часто объединяет варианты Pack of 1, Pack of 2 и больше, и цена меняется вместе с выбранным вариантом.',
        'Не заметить, что товар продаёт и отправляет сторонний продавец из другой страны: до склада такой товар может идти заметно дольше.',
        'Ждать заказ одной коробкой. Amazon часто отправляет товары одного заказа разными посылками и в разные дни, и срок прибытия на склад определяет последняя.',
      ],
      cheaper: [
        'Крупные распродажи в США — Чёрная пятница и Киберпонедельник в конце ноября, а также распродажа остатков после Рождества.',
        'Amazon Resale (раньше Warehouse Deals) — вскрытые и б/у товары, которые проверил Amazon. У каждого указано состояние — от Like New до Acceptable.',
        'Раздел Today’s Deals — цены на один день. До выкупа цена может вернуться к обычной: расчёт Atlas — оценка, цену мы проверяем при выкупе.',
      ],
      faq: [
        { q: 'Можно ли заказать у стороннего продавца на Amazon?', a: 'Можно: расчёт Atlas делается по странице товара. Но если товар продаёт и отправляет сторонний продавец, сроки отправки и обслуживание зависят от него, а из другой страны товар идёт до склада дольше. Если тот же товар продаёт и отправляет сам Amazon, надёжнее выбрать его.' },
        { q: 'Почему вес в расчёте больше, чем указано на Amazon?', a: 'Amazon часто указывает вес самого товара, а Atlas считает вес с коробкой. Большую лёгкую коробку склад считает по объёму, и платите вы за больший из двух весов — фактический или объёмный. После взвешивания на складе мы пересчитаем: если вышло меньше, разницу вернём на баланс.' },
        { q: 'Подойдёт ли техника из США для Ташкента?', a: 'В США в сети 120 В и вилки другого типа, в Узбекистане — 220 В. Зарядки телефонов и ноутбуков обычно рассчитаны на 100–240 В, им хватит переходника. Фены, кухонная техника и другие приборы только на 120 В без трансформатора работать не будут. Проверьте характеристики до заказа.' },
        { q: 'Почему товары одного заказа приходят на склад в разные дни?', a: 'Amazon отправляет товары с разных складов и разными посылками, даже если вы оформили их одним заказом. Срок прибытия на наш склад определяет последняя посылка.' },
      ],
    },
    uz: {
      lead: 'Amazon — marketpleys: texnika, uy uchun tovarlar, bolalar buyumlari va vitaminlarni Amazon’ning o‘zi ham, boshqa sotuvchilar ham sotadi. Buyurtmadan oldin tovarni kim sotishi va kim jo‘natishini aniqlang.',
      fit: [
        'Amazon’da kiyim va poyabzalni turli brendlar sotadi, o‘lcham jadvallari ham har xil: aynan shu tovarning jadvalini oching — u o‘lcham tanlanadigan joy yonida.',
        'AQSh Amazon saytida o‘lchamlar AQSh shkalasi bo‘yicha ko‘rsatiladi. Poyabzalda erkaklar va ayollar o‘lchamlari farq qiladi — model kim uchunligini tekshiring.',
        'Bichim haqida eng ko‘p narsani xaridorlar fikrlari aytadi: ular ko‘pincha kiyim kichik chiqqan-chiqmaganini va qaysi o‘lchamni olganini yozadi.',
      ],
      before: [
        'Sotib olish tugmasi yonidagi «kim jo‘natadi» va «kim sotadi» qatorlariga qarang. Ikkalasida ham Amazon bo‘lsa, ishonchliroq: boshqa sotuvchida muddat va xizmat unga bog‘liq.',
        'Mahsulot ma’lumotlari bo‘limida qadoq o‘lchamlari va og‘irligini tekshiring: katta va yengil quti hajm bo‘yicha hisoblanishi mumkin, shunda yetkazish vazn bo‘yicha hisobdan qimmatroq chiqadi.',
        'AQSh texnikasi 120 V tarmoq va Amerika vilkasiga mo‘ljallangan. Quvvat blokiga qarang: 100–240 V deb yozilgan bo‘lsa, adapter yetarli, aks holda transformator kerak.',
        'Rang, o‘lcham va komplektni Amazon sahifasida tanlang va Atlas hisobida xuddi shu variant turganini tekshiring.',
      ],
      mistakes: [
        'Taklifda nechta dona borligini tekshirmaslik: Amazon’ning bitta sahifasida ko‘pincha bir donali, ikki donali va undan katta variantlar bo‘ladi, narx esa tanlangan variant bilan o‘zgaradi.',
        'Tovarni boshqa davlatdagi sotuvchi sotib, jo‘natayotganini sezmaslik: bunday tovar omborgacha ancha uzoqroq kelishi mumkin.',
        'Buyurtma bitta qutida keladi deb kutish. Amazon bitta buyurtmadagi tovarlarni ko‘pincha alohida posilkalarda va turli kunlarda jo‘natadi, omborga kelish muddatini esa oxirgisi belgilaydi.',
      ],
      cheaper: [
        'AQShdagi yirik chegirmalar — noyabr oxiridagi Qora juma va Kiberdushanba, shuningdek Rojdestvodan keyingi qoldiqlar savdosi.',
        'Amazon’ning ochilgan va ishlatilgan tovarlar bo‘limi: ularni Amazon tekshirgan, har birining holati ko‘rsatilgan — «yangidek»dan «qoniqarli»gacha.',
        'Kunlik chegirmalar bo‘limi — bir kunlik narxlar. Xaridgacha narx odatiy holiga qaytishi mumkin: Atlas hisobi taxminiy, narxni xaridda tekshiramiz.',
      ],
      faq: [
        { q: 'Amazon’da boshqa sotuvchidan buyurtma qilsa bo‘ladimi?', a: 'Mumkin: Atlas hisobi tovar sahifasi bo‘yicha tuziladi. Biroq tovarni boshqa sotuvchi sotib, jo‘natsa, jo‘natish muddati va xizmat unga bog‘liq, boshqa davlatdan esa tovar omborgacha uzoqroq keladi. Xuddi shu tovarni Amazon’ning o‘zi sotib, jo‘natsa, uni tanlash ishonchliroq.' },
        { q: 'Nega hisobdagi vazn Amazon ko‘rsatganidan ko‘p?', a: 'Amazon ko‘pincha tovarning o‘z vaznini yozadi, Atlas esa vaznni quti bilan hisoblaydi. Katta va yengil qutini ombor hajmi bo‘yicha hisoblaydi, siz esa ikki vazndan kattasi — haqiqiy yoki hajmiy vazn uchun to‘laysiz. Omborda tortilgach qayta hisoblaymiz: kam chiqsa, farqni balansga qaytaramiz.' },
        { q: 'AQSh texnikasi Toshkentda ishlaydimi?', a: 'AQShda tarmoq 120 V va vilkalar boshqa turda, O‘zbekistonda esa 220 V. Telefon va noutbuk zaryadlovchilari odatda 100–240 V ga mo‘ljallangan, ularga adapter yetarli. Faqat 120 V li fen, oshxona texnikasi va boshqa jihozlar transformatorsiz ishlamaydi. Xususiyatlarini buyurtmadan oldin tekshiring.' },
        { q: 'Nega bitta buyurtmadagi tovarlar omborga turli kunlarda keladi?', a: 'Amazon tovarlarni turli omborlardan va alohida posilkalarda jo‘natadi, hatto ular bitta buyurtmada bo‘lsa ham. Omborimizga kelish muddatini oxirgi posilka belgilaydi.' },
      ],
    },
    en: {
      lead: 'Amazon is a marketplace: electronics, home goods, kids’ items and vitamins are sold both by Amazon itself and by third-party sellers. Before ordering, check who sells and who ships the item.',
      fit: [
        'Clothes and shoes on Amazon come from many brands, each with its own chart: open the Size Chart next to the size picker of this exact item.',
        'Amazon US lists US sizes. Men’s and women’s shoe sizes differ, so check who the model is made for.',
        'Reviews tell you most about fit: buyers often say whether an item runs small and which size they took.',
      ],
      before: [
        'Check the Ships from and Sold by lines next to the buy button. It is safest when both say Amazon: with a third-party seller, timing and service depend on that seller.',
        'Check the package dimensions and weight under Product information: a large, light box may be billed by volume, which costs more than billing by weight.',
        'US electronics are made for 120 V mains and US plugs. Check the power adapter: if it says 100–240 V, a plug adapter is enough; otherwise you need a voltage converter.',
        'Pick the colour, size and configuration on the Amazon page and check that the Atlas estimate shows the same option.',
      ],
      mistakes: [
        'Not checking how many units the offer includes: one Amazon page often combines Pack of 1, Pack of 2 and larger options, and the price changes with the selected option.',
        'Missing that a third-party seller in another country sells and ships the item: it can take much longer to reach the warehouse.',
        'Expecting one box. Amazon often ships the items of one order in separate packages on different days, and the last one sets the arrival at the warehouse.',
      ],
      cheaper: [
        'The big US sales: Black Friday and Cyber Monday at the end of November, and the clearance after Christmas.',
        'Amazon Resale (formerly Warehouse Deals): opened and used items checked by Amazon, each with a stated condition from Like New to Acceptable.',
        'Today’s Deals are one-day prices. The price may go back up before the purchase: the Atlas estimate is not final, and we check the price when buying.',
      ],
      faq: [
        { q: 'Can I order from a third-party seller on Amazon?', a: 'Yes: the Atlas estimate is made from the product page. But when a third-party seller sells and ships the item, dispatch time and service depend on that seller, and an item coming from another country takes longer to reach the warehouse. If Amazon itself sells and ships the same item, that is the safer choice.' },
        { q: 'Why is the weight in the estimate higher than on Amazon?', a: 'Amazon often states the weight of the item itself, while Atlas counts it with the box. A large, light box is counted by volume, and you pay for the greater of the two weights, actual or volumetric. After warehouse weighing we recalculate: if it comes out lower, the difference returns to your balance.' },
        { q: 'Will US electronics work in Tashkent?', a: 'The US uses 120 V and a different plug type; Uzbekistan uses 220 V. Phone and laptop chargers are usually rated 100–240 V and only need a plug adapter. Hair dryers, kitchen appliances and other devices rated 120 V only will not work without a voltage converter. Check the specifications before ordering.' },
        { q: 'Why do items from one order reach the warehouse on different days?', a: 'Amazon ships items from different warehouses in separate packages, even when you placed one order. The last package sets the arrival at our warehouse.' },
      ],
    },
  },

  ebay: {
    ru: {
      lead: 'eBay — площадка, где продают и магазины, и частные лица: новые вещи, остатки коллекций, б/у и восстановленную технику. Многое зависит от конкретного продавца и объявления.',
      fit: [
        'Размер в объявлении пишет продавец, и сетки бывают разные: ищите в описании таблицу размеров или мерки вещи в сантиметрах или дюймах.',
        'У кроссовок продавцы обычно указывают US-размер. Мужская и женская сетки различаются, поэтому проверьте, для кого пара.',
        'В объявлении с вариантами (несколько размеров и цветов) проверьте, что в расчёте Atlas выбран нужный вам вариант.',
        'Б/у одежда могла сесть после стирки: если продавец даёт мерки, сравните их со своей вещью.',
      ],
      before: [
        'Посмотрите процент положительных отзывов и число продаж под именем продавца: у новичка с парой отзывов риск выше.',
        'Проверьте состояние: New with tags — новое с бирками, New without tags — новое без бирок, New with defects — новое с дефектом, Pre-owned — б/у.',
        'Посмотрите, где находится товар: если не в США, до склада он идёт дольше. И прочитайте в объявлении условия возврата.',
        'Выбирайте объявления с фиксированной ценой (Buy It Now): у аукциона итоговая цена известна только после окончания торгов.',
      ],
      mistakes: [
        'Принять New without tags или Open box за новое в упаковке: такую вещь могли примерять или вскрывать.',
        'Не дочитать описание: о дефектах, отсутствии коробки или комплектующих продавцы часто пишут ниже фотографий.',
        'Довериться фото из каталога бренда: реальное состояние б/у вещи видно только на собственных фото продавца.',
      ],
      cheaper: [
        'Официальные магазины брендов на eBay, например adidas: новые товары, часто со скидкой к исходной цене. В каталоге Atlas они отмечены «Официальный adidas».',
        'Восстановленная техника (Refurbished) дешевле новой; состояние указано в объявлении.',
      ],
      faq: [
        { q: 'Чем Buy It Now отличается от аукциона?', a: 'У Buy It Now цена фиксированная, и расчёт Atlas опирается на неё. У аукциона итоговая цена известна только после окончания торгов, поэтому расчёт по такому объявлению — лишь ориентир. Для заказа через Atlas выбирайте объявления с фиксированной ценой.' },
        { q: 'Что такое официальный магазин бренда на eBay?', a: 'Это магазин, который ведёт сам бренд. Например, у adidas на eBay есть официальный магазин с новыми товарами, часто со скидкой к исходной цене. В каталоге Atlas такие товары отмечены «Официальный adidas»: продавца мы сверили со страницей самого магазина.' },
        { q: 'Что значит отметка Authenticity Guarantee?', a: 'Это проверка подлинности от eBay для кроссовок, часов, сумок, уличной одежды, украшений и некоторых других категорий. Продавец отправляет такой товар не покупателю, а в центр проверки eBay, и дальше он едет только после проверки. Если подлинность не подтвердится, покупку отменят. Из-за проверки товар может идти до склада дольше.' },
        { q: 'Можно ли вернуть товар с eBay?', a: 'Это зависит от продавца: условия возврата указаны в объявлении. Если продавец возвраты не принимает, вещь, которая просто не подошла, вернуть не получится. Если принимает, мы поможем оформить возврат; деньги вернём на баланс Atlas или на карту, с которой вы платили.' },
      ],
    },
    uz: {
      lead: 'eBay — do‘konlar ham, xususiy shaxslar ham sotadigan maydoncha: yangi buyumlar, kolleksiya qoldiqlari, ishlatilgan buyumlar va qayta tiklangan texnika. Ko‘p narsa aniq sotuvchi va e’longa bog‘liq.',
      fit: [
        'E’londagi o‘lchamni sotuvchi yozadi, shkalalar esa har xil bo‘ladi: tavsifdan o‘lcham jadvalini yoki buyumning santimetr yoki dyuymdagi o‘lchamlarini qidiring.',
        'Krossovkalarda sotuvchilar odatda US o‘lchamini ko‘rsatadi. Erkaklar va ayollar o‘lchamlari farq qiladi, shuning uchun juft kim uchunligini tekshiring.',
        'Bir nechta o‘lcham va rangli e’londa Atlas hisobida sizga kerakli variant tanlanganini tekshiring.',
        'Ishlatilgan kiyim yuvilgandan keyin kirishib qolgan bo‘lishi mumkin: sotuvchi o‘lchamlarini bergan bo‘lsa, o‘z kiyimingiz bilan solishtiring.',
      ],
      before: [
        'Sotuvchi nomi ostidagi ijobiy baholar ulushi va sotuvlar soniga qarang: bir-ikki bahosi bor yangi sotuvchida xavf yuqoriroq.',
        'Holatini tekshiring: yorlig‘i bilan yangi, yorliqsiz yangi, nuqsonli yangi yoki ishlatilgan — bu e’lonning boshida yozilgan.',
        'Tovar qayerda turganiga qarang: AQShda bo‘lmasa, omborgacha uzoqroq keladi. E’londagi qaytarish shartlarini ham o‘qing.',
        'Qat’iy narxli e’lonlarni tanlang: auksionda yakuniy narx savdo tugagandan keyingina ma’lum bo‘ladi.',
      ],
      mistakes: [
        'Yorliqsiz yangi yoki ochilgan qutidagi tovarni qadoqlangan yangi deb o‘ylash: uni kiyib ko‘rgan yoki ochgan bo‘lishlari mumkin.',
        'Tavsifni oxirigacha o‘qimaslik: nuqsonlar, quti yoki qismlar yo‘qligi haqida sotuvchilar ko‘pincha rasmlar ostida yozadi.',
        'Brend katalogidagi rasmga ishonish: ishlatilgan buyumning haqiqiy holati faqat sotuvchining o‘z rasmlarida ko‘rinadi.',
      ],
      cheaper: [
        'eBay’dagi brendlarning rasmiy do‘konlari, masalan adidas: yangi tovarlar, ko‘pincha boshlang‘ich narxdan chegirma bilan. Atlas katalogida ular «adidas rasmiy» deb belgilangan.',
        'Qayta tiklangan texnika yangisidan arzon; holati e’londa ko‘rsatilgan.',
      ],
      faq: [
        { q: 'Qat’iy narx va auksion qanday farq qiladi?', a: 'Qat’iy narxli e’londa narx o‘zgarmaydi va Atlas hisobi shunga tayanadi. Auksionda yakuniy narx savdo tugagandan keyingina ma’lum, shuning uchun bunday e’lon bo‘yicha hisob faqat mo‘ljal. Atlas orqali buyurtma uchun qat’iy narxli e’lonlarni tanlang.' },
        { q: 'eBay’dagi brendning rasmiy do‘koni nima?', a: 'Bu do‘konni brendning o‘zi yuritadi. Masalan, adidas’ning eBay’da rasmiy do‘koni bor, unda yangi tovarlar ko‘pincha boshlang‘ich narxdan chegirma bilan sotiladi. Atlas katalogida bunday tovarlar «adidas rasmiy» deb belgilangan: sotuvchini do‘konning o‘z sahifasi bilan solishtirib tekshirganmiz.' },
        { q: 'eBay’ning haqiqiylik kafolati nimani anglatadi?', a: 'Bu krossovka, soat, sumka, ko‘cha kiyimi, zargarlik buyumlari va boshqa ba’zi toifalar uchun eBay tekshiruvi. Sotuvchi bunday tovarni xaridorga emas, eBay tekshiruv markaziga jo‘natadi va u tekshiruvdan keyingina yo‘lga chiqadi. Haqiqiyligi tasdiqlanmasa, xarid bekor qilinadi. Tekshiruv tufayli omborgacha yetkazish uzoqroq bo‘lishi mumkin.' },
        { q: 'eBay’dan olingan tovarni qaytarish mumkinmi?', a: 'Bu sotuvchiga bog‘liq: qaytarish shartlari e’londa yozilgan. Sotuvchi qaytarishni qabul qilmasa, shunchaki to‘g‘ri kelmagan buyumni qaytarib bo‘lmaydi. Qabul qilsa, rasmiylashtirishga yordam beramiz; pul Atlas balansiga yoki siz to‘lagan kartaga qaytariladi.' },
      ],
    },
    en: {
      lead: 'eBay is a marketplace where both shops and private sellers sell: new items, end-of-line stock, used goods and refurbished electronics. A lot depends on the particular seller and listing.',
      fit: [
        'The seller writes the size in the listing, and size scales vary: look in the description for a size chart or the item’s measurements in centimetres or inches.',
        'Sneaker sellers usually state the US size. Men’s and women’s sizes differ, so check who the pair is made for.',
        'In a listing with options (several sizes and colours), check that the Atlas estimate shows the option you need.',
        'Used clothing may have shrunk in the wash: if the seller gives measurements, compare them with a garment of your own.',
      ],
      before: [
        'Check the positive feedback percentage and the number of sales under the seller’s name: a new seller with a couple of ratings is a higher risk.',
        'Check the condition: New with tags, New without tags, New with defects or Pre-owned (used).',
        'Check where the item is located: if it is outside the US, it takes longer to reach the warehouse. And read the return policy in the listing.',
        'Choose fixed-price (Buy It Now) listings: an auction’s final price is known only when bidding ends.',
      ],
      mistakes: [
        'Taking New without tags or Open box for new in its packaging: the item may have been tried on or opened.',
        'Not reading the description to the end: sellers often mention defects, a missing box or missing parts below the photos.',
        'Trusting the brand’s catalogue photo: the real condition of a used item shows only in the seller’s own photos.',
      ],
      cheaper: [
        'Official brand stores on eBay, such as adidas: new items, often discounted from the original price. In the Atlas catalog they are marked Official adidas.',
        'Refurbished electronics cost less than new; the condition is stated in the listing.',
      ],
      faq: [
        { q: 'How is Buy It Now different from an auction?', a: 'A Buy It Now listing has a fixed price, and the Atlas estimate is based on it. An auction’s final price is known only when bidding ends, so an estimate for such a listing is only a guide. To order through Atlas, choose fixed-price listings.' },
        { q: 'What is an official brand store on eBay?', a: 'It is a store run by the brand itself. For example, adidas has an official store on eBay with new items, often discounted from the original price. In the Atlas catalog these items are marked Official adidas: we checked the seller against the store’s own page.' },
        { q: 'What does the Authenticity Guarantee mark mean?', a: 'It is eBay’s authenticity check for sneakers, watches, handbags, streetwear, jewellery and some other categories. The seller ships such an item to an eBay authentication centre instead of the buyer, and it travels on only after the check. If it cannot be authenticated, the purchase is cancelled. The check can make delivery to the warehouse longer.' },
        { q: 'Can I return an item bought on eBay?', a: 'It depends on the seller: the return policy is stated in the listing. If the seller does not accept returns, an item that simply does not fit cannot be returned. If they do, we help arrange the return; the money goes back to your Atlas balance or to the card you paid with.' },
      ],
    },
  },

  nike: {
    ru: {
      lead: 'Nike — кроссовки и одежда для спорта и на каждый день. Главное при заказе — точный размер: обмен или возврат издалека занимает недели.',
      fit: [
        'Размер выбирайте по длине стопы: измерьте её в сантиметрах от пятки до самого длинного пальца и найдите строку длины стопы в таблице Nike. Число CM на ярлыке — не длина стопы.',
        'Мужской US-размер у Nike на 1,5 меньше женского: мужской 8 — это женский 9,5. Унисекс-модели обычно указаны по мужской сетке.',
        'На странице модели есть блок Size & Fit. Например, про Air Force 1 ’07 Nike пишет, что модель большемерит, и советует брать на полразмера меньше.',
        'Детские размеры с буквой Y пересекаются с небольшими взрослыми: 7Y — это мужской 7 и женский 8,5. Материалы детской версии могут отличаться — сравните описание.',
      ],
      before: [
        'Проверьте, что в расчёте Atlas тот же размер и та же сетка — мужская, женская или детская, — что вы выбрали на сайте Nike.',
        'Кроссовки едут в фирменной коробке, и вес считается вместе с ней. Если коробка большая, её объёмный вес может оказаться больше фактического.',
        'Дорогая пара или несколько пар за месяц могут выйти за лимит без пошлины — смотрите строку таможни в расчёте.',
        'Лимитированные релизы в приложении SNKRS часто разыгрываются: участие в розыгрыше не означает покупку.',
      ],
      mistakes: [
        'Перепутать мужскую и женскую сетку: разница — полтора размера, и пара окажется велика или мала.',
        'Принять число CM в таблице или на ярлыке за длину стопы и взять пару не того размера.',
        'Не указать запасной размер: на распродажах ходовые размеры заканчиваются быстро. Напишите допустимую замену в «Комментарии к заказу».',
      ],
      cheaper: [
        'Раздел Sale на nike.com: прошлые расцветки и коллекции со скидкой. Заметнее всего цены обычно снижают в конце сезона, на Чёрную пятницу и после Рождества.',
        'Детская (Y) версия той же модели обычно дешевле взрослой. Если стопа небольшая, сверьте размер по таблице и материалы в описании.',
      ],
      faq: [
        { q: 'Как выбрать размер Nike, если я ношу EU 42?', a: 'Надёжнее ориентироваться не на EU, а на длину стопы: у разных брендов один и тот же EU означает разную длину. Измерьте стопу вечером, стоя, от пятки до самого длинного пальца, и найдите эту длину в таблице Nike. Если стопа между размерами, берите больший.' },
        { q: 'Подойдёт ли взрослому детский размер Nike?', a: 'Если совпадает длина стопы, то по размеру да: самый большой детский размер, 7Y, равен мужскому 7 и женскому 8,5. Но детская версия модели может отличаться материалами и деталями, поэтому сравните описание со взрослой версией.' },
        { q: 'Почему вес кроссовок в расчёте больше веса пары?', a: 'Atlas считает вес вместе с коробкой Nike. Для большой коробки склад сравнивает фактический вес с объёмным и берёт больший. После взвешивания на складе мы пересчитаем: если вышло меньше, разницу вернём на баланс; если больше — попросим согласовать доплату.' },
        { q: 'Что если моего размера не окажется при выкупе?', a: 'Расчёт Atlas — оценка, и размер может закончиться до выкупа. Чтобы не терять время, напишите в «Комментарии к заказу» допустимый запасной размер или цвет: этот комментарий видит только Atlas.' },
      ],
    },
    uz: {
      lead: 'Nike — sport va har kungi krossovkalar hamda kiyimlar. Buyurtmada eng muhimi — aniq o‘lcham: uzoqdan almashtirish yoki qaytarish haftalab vaqt oladi.',
      fit: [
        'O‘lchamni oyoq uzunligi bo‘yicha tanlang: tovondan eng uzun barmoq uchigacha santimetrda o‘lchang va Nike jadvalidan oyoq uzunligi qatorini toping. Yorliqdagi CM raqami oyoq uzunligi emas.',
        'Nike’da erkaklar US o‘lchami ayollarnikidan 1,5 ga kichik: erkaklar 8 — bu ayollar 9,5. Uniseks modellar odatda erkaklar shkalasi bo‘yicha ko‘rsatiladi.',
        'Model sahifasida o‘lcham va bichim bo‘limi bor. Masalan, Nike ba’zi modellar katta chiqishini yozadi va yarim o‘lcham kichigini olishni maslahat beradi.',
        'Katta bolalar o‘lchamlari kattalarning kichik o‘lchamlariga to‘g‘ri keladi: eng kattasi erkaklar US 7 va ayollar US 8,5 ga teng. Bolalar versiyasining materiallari farq qilishi mumkin — tavsifni solishtiring.',
      ],
      before: [
        'Atlas hisobida Nike saytida tanlagan o‘lcham va shkala — erkaklar, ayollar yoki bolalar — turganini tekshiring.',
        'Krossovkalar brend qutisida keladi va vazn u bilan birga hisoblanadi. Quti katta bo‘lsa, uning hajmiy vazni haqiqiy vaznidan ko‘p chiqishi mumkin.',
        'Qimmat juft yoki bir oydagi bir nechta juft bojsiz limitdan oshishi mumkin — hisobdagi bojxona qatoriga qarang.',
        'Nike ilovasidagi cheklangan relizlar ko‘pincha qur’a orqali sotiladi: qur’ada qatnashish xarid degani emas.',
      ],
      mistakes: [
        'Erkaklar va ayollar shkalasini adashtirish: farq — bir yarim o‘lcham, juft katta yoki kichik chiqadi.',
        'Jadvaldagi yoki yorliqdagi CM raqamini oyoq uzunligi deb o‘ylab, noto‘g‘ri o‘lcham olish.',
        'Muqobil o‘lchamni ko‘rsatmaslik: chegirmalarda ommabop o‘lchamlar tez tugaydi. Sizga mos almashtirishni «Buyurtmaga izoh»ga yozing.',
      ],
      cheaper: [
        'nike.com saytidagi chegirmalar bo‘limi: o‘tgan ranglar va kolleksiyalar arzonroq. Narxlar odatda mavsum oxirida, Qora jumada va Rojdestvodan keyin sezilarli tushadi.',
        'Xuddi shu modelning bolalar versiyasi odatda kattalarnikidan arzon. Oyog‘ingiz kichik bo‘lsa, jadvaldagi o‘lchamni va tavsifdagi materiallarni solishtiring.',
      ],
      faq: [
        { q: 'EU 42 kiysam, Nike’da qaysi o‘lchamni olay?', a: 'EU emas, oyoq uzunligiga tayanish ishonchliroq: turli brendlarda bir xil EU turli uzunlikni bildiradi. Oyog‘ingizni kechqurun, tik turib, tovondan eng uzun barmoqqacha o‘lchang va shu uzunlikni Nike jadvalidan toping. Oyoq ikki o‘lcham orasida bo‘lsa, kattasini oling.' },
        { q: 'Nike’ning bolalar o‘lchami kattalarga to‘g‘ri keladimi?', a: 'Oyoq uzunligi mos kelsa, o‘lcham bo‘yicha ha: bolalar jadvalidagi eng katta o‘lcham erkaklarning US 7 va ayollarning US 8,5 o‘lchamiga teng. Ammo bolalar versiyasi materiallari va detallari bilan farq qilishi mumkin, shuning uchun tavsifni kattalar versiyasi bilan solishtiring.' },
        { q: 'Nega hisobdagi krossovka vazni juftning vaznidan ko‘p?', a: 'Atlas vaznni Nike qutisi bilan birga hisoblaydi. Katta qutida ombor haqiqiy vaznni hajmiy vazn bilan solishtiradi va kattasini oladi. Omborda tortilgach qayta hisoblaymiz: kam chiqsa, farqni balansga qaytaramiz; ko‘p chiqsa — qo‘shimcha to‘lovni kelishib olamiz.' },
        { q: 'Xaridda o‘lchamim bo‘lmasa-chi?', a: 'Atlas hisobi taxminiy, o‘lcham xariddan oldin tugab qolishi mumkin. Vaqtni yo‘qotmaslik uchun «Buyurtmaga izoh»ga sizga mos muqobil o‘lcham yoki rangni yozing: bu izohni faqat Atlas ko‘radi.' },
      ],
    },
    en: {
      lead: 'Nike sells sneakers and clothing for sport and every day. The key thing is the exact size: an exchange or return from this far away takes weeks.',
      fit: [
        'Choose by foot length: measure your foot in centimetres from heel to longest toe and find the foot-length row in Nike’s chart. The CM number on the label is not your foot length.',
        'Nike men’s US sizes are 1.5 below women’s: men’s 8 is women’s 9.5. Unisex models are usually listed in men’s sizes.',
        'The product page has a Size & Fit section. For the Air Force 1 ’07, for example, Nike says it fits large and recommends ordering half a size down.',
        'Kids’ Y sizes overlap with small adult sizes: 7Y equals men’s 7 and women’s 8.5. The kids’ version may use different materials, so compare the descriptions.',
      ],
      before: [
        'Check that the Atlas estimate shows the size and the scale (men’s, women’s or kids’) you chose on the Nike site.',
        'Sneakers travel in the brand’s box, and the weight is counted with it. A large box’s volumetric weight can be higher than its actual weight.',
        'An expensive pair, or several pairs in one month, can go over the duty-free allowance: see the customs line in the estimate.',
        'Limited releases in the SNKRS app are often sold by draw: entering a draw does not mean you can buy.',
      ],
      mistakes: [
        'Mixing up men’s and women’s sizes: the difference is one and a half sizes, so the pair ends up too big or too small.',
        'Taking the CM number in the chart or on the label for your foot length and choosing the wrong size.',
        'Not naming a back-up size: in sales the popular sizes go fast. Write an acceptable alternative in the Order comment.',
      ],
      cheaper: [
        'The Sale section on nike.com: past colourways and collections at a discount. Prices usually drop most at the end of a season, on Black Friday and after Christmas.',
        'The kids’ (Y) version of the same model usually costs less than the adult one. If your feet are small, check the size in the chart and the materials in the description.',
      ],
      faq: [
        { q: 'Which Nike size should I take if I wear EU 42?', a: 'Foot length is a safer guide than EU sizes: the same EU number means different lengths at different brands. Measure your foot in the evening, standing, from heel to longest toe, and find that length in Nike’s chart. If you fall between two sizes, take the larger one.' },
        { q: 'Can an adult wear a Nike kids’ size?', a: 'If the foot length matches, size-wise yes: the largest kids’ size, 7Y, equals men’s 7 and women’s 8.5. But the kids’ version of a model may differ in materials and details, so compare its description with the adult version.' },
        { q: 'Why is the sneaker weight in the estimate higher than the pair’s?', a: 'Atlas counts the weight with the Nike box. For a large box the warehouse compares the actual and volumetric weight and takes the greater. After warehouse weighing we recalculate: if it comes out lower, the difference returns to your balance; if higher, we ask you to approve the extra.' },
        { q: 'What if my size is gone when Atlas buys?', a: 'The Atlas estimate is not final, and a size can sell out before the purchase. To save time, write an acceptable back-up size or colour in the Order comment: only Atlas sees it.' },
      ],
    },
  },

  adidas: {
    ru: {
      lead: 'adidas — кроссовки, спортивная одежда и классические модели бренда. В каталоге Atlas есть и товары официального магазина adidas на eBay.',
      fit: [
        'Женский US-размер у adidas на 1 больше мужского: мужской 7 — это женский 8. У Nike иначе: там разница полтора размера.',
        'EU-размеры adidas идут с шагом в треть: 40, 40 2/3, 41 1/3. EU-размер другого бренда сюда не переносите — сверяйте сантиметры в таблице adidas.',
        'Один и тот же US у Nike и adidas может означать разную длину: проверяйте каждую модель по таблице её бренда.',
        'Посадка зависит от модели: в отзывах на странице товара покупатели часто пишут, маломерит пара или нет.',
      ],
      before: [
        'Сверьте, по какой сетке указан размер — мужской или женской, — и что в расчёте Atlas выбран тот же.',
        'Вес кроссовок считается с коробкой; у большой коробки объёмный вес может быть больше фактического.',
        'У одежды adidas своя таблица размеров: сравните обхваты груди и талии в сантиметрах со своими, а не только букву.',
        'Товары официального магазина adidas на eBay отмечены в каталоге Atlas: проверьте, что перед вами такое объявление, а не перепродавец.',
      ],
      mistakes: [
        'Взять женскую модель по мужскому размеру (или наоборот) без пересчёта: у adidas разница — один размер.',
        'Перенести EU-размер с другого бренда: у adidas трети размеров, и «42» может не совпасть с привычным.',
        'Не написать запасной размер: в разделах распродаж ходовые размеры уходят быстро. Укажите допустимую замену в «Комментарии к заказу».',
      ],
      cheaper: [
        'Разделы Sale на adidas.com (например, мужской и Originals): прошлые сезоны и расцветки со скидкой.',
        'Официальный магазин adidas на eBay: новые товары, часто со скидкой к исходной цене. В каталоге Atlas они отмечены «Официальный adidas».',
        'Крупные снижения цен в США — Чёрная пятница, Киберпонедельник и распродажи после Рождества.',
      ],
      faq: [
        { q: 'Как перевести женский размер adidas в мужской?', a: 'Отнимите единицу: женский US 8 — это мужской US 7. У Nike разница другая — полтора размера, поэтому размер одного бренда на другой не переносите. Надёжнее всего сверить длину стопы с таблицей adidas.' },
        { q: 'Почему у adidas размеры вроде 42 2/3?', a: 'adidas делит европейскую шкалу на трети: 42, 42 2/3, 43 1/3. Поэтому EU-размер adidas может не совпасть с EU-размером другого бренда. Выбирайте по US-размеру или по сантиметрам из таблицы adidas и проверьте, что в расчёте Atlas выбран тот же размер.' },
        { q: 'Чем официальный магазин adidas на eBay отличается от adidas.com?', a: 'Этот магазин ведёт сам adidas, товары в нём новые и часто продаются со скидкой к исходной цене. Ассортимент и наличие размеров там свои, поэтому модели с adidas.com там может не оказаться. В каталоге Atlas такие товары отмечены «Официальный adidas».' },
      ],
    },
    uz: {
      lead: 'adidas — krossovkalar, sport kiyimlari va brendning klassik modellari. Atlas katalogida adidas’ning eBay’dagi rasmiy do‘koni tovarlari ham bor.',
      fit: [
        'adidas’da ayollar US o‘lchami erkaklarnikidan 1 ga katta: erkaklar 7 — bu ayollar 8. Nike’da boshqacha: u yerda farq bir yarim o‘lcham.',
        'adidas EU o‘lchamlari uchdan bir qadam bilan boradi: 40, 40 2/3, 41 1/3. Boshqa brendning EU o‘lchamini bu yerga ko‘chirmang — adidas jadvalidagi santimetrlarni solishtiring.',
        'Nike va adidas’da bir xil US turli uzunlikni bildirishi mumkin: har bir modelni o‘z brendining jadvali bo‘yicha tekshiring.',
        'Bichim modelga bog‘liq: tovar sahifasidagi fikrlarda xaridorlar ko‘pincha juft kichik chiqqan-chiqmaganini yozadi.',
      ],
      before: [
        'O‘lcham qaysi shkalada — erkaklar yoki ayollar — ko‘rsatilganini va Atlas hisobida xuddi shu tanlanganini tekshiring.',
        'Krossovka vazni quti bilan hisoblanadi; katta qutining hajmiy vazni haqiqiy vaznidan ko‘p bo‘lishi mumkin.',
        'adidas kiyimlarining o‘z o‘lcham jadvali bor: faqat harfga qaramang, ko‘krak va bel aylanasini santimetrda o‘zingiznikiga solishtiring.',
        'adidas’ning eBay’dagi rasmiy do‘koni tovarlari Atlas katalogida belgilangan: oldingizda aynan shunday e’lon turganini, qayta sotuvchiniki emasligini tekshiring.',
      ],
      mistakes: [
        'Ayollar modelini erkaklar o‘lchami bo‘yicha (yoki aksincha) qayta hisoblamasdan olish: adidas’da farq — bitta o‘lcham.',
        'Boshqa brenddagi EU o‘lchamini ko‘chirish: adidas’da o‘lchamlar uchdan bir qadam bilan, «42» odatdagingizga mos kelmasligi mumkin.',
        'Muqobil o‘lchamni yozmaslik: chegirma bo‘limlarida ommabop o‘lchamlar tez tugaydi. Sizga mos almashtirishni «Buyurtmaga izoh»ga yozing.',
      ],
      cheaper: [
        'adidas.com saytidagi chegirmalar bo‘limlari (masalan, erkaklar uchun): o‘tgan mavsum va ranglar arzonroq.',
        'adidas’ning eBay’dagi rasmiy do‘koni: yangi tovarlar, ko‘pincha boshlang‘ich narxdan chegirma bilan. Atlas katalogida ular «adidas rasmiy» deb belgilangan.',
        'AQShdagi yirik chegirmalar — Qora juma, Kiberdushanba va Rojdestvodan keyingi savdo.',
      ],
      faq: [
        { q: 'adidas’ning ayollar o‘lchamini erkaklarnikiga qanday o‘tkazaman?', a: 'Bittasini ayiring: ayollar US 8 — bu erkaklar US 7. Nike’da farq boshqacha — bir yarim o‘lcham, shuning uchun bir brend o‘lchamini boshqasiga ko‘chirmang. Eng ishonchlisi — oyoq uzunligini adidas jadvali bilan solishtirish.' },
        { q: 'Nega adidas’da 42 2/3 kabi o‘lchamlar bor?', a: 'adidas Yevropa shkalasini uchdan birlarga bo‘ladi: 42, 42 2/3, 43 1/3. Shuning uchun adidas’ning EU o‘lchami boshqa brendnikiga mos kelmasligi mumkin. US o‘lchami yoki adidas jadvalidagi santimetrlar bo‘yicha tanlang va Atlas hisobida xuddi shu o‘lcham tanlanganini tekshiring.' },
        { q: 'adidas’ning eBay’dagi rasmiy do‘koni adidas.com’dan nimasi bilan farq qiladi?', a: 'Bu do‘konni adidas’ning o‘zi yuritadi, undagi tovarlar yangi va ko‘pincha boshlang‘ich narxdan chegirma bilan sotiladi. Assortiment va o‘lchamlar u yerda o‘ziga xos, shuning uchun adidas.com’dagi model u yerda bo‘lmasligi mumkin. Atlas katalogida bunday tovarlar «adidas rasmiy» deb belgilangan.' },
      ],
    },
    en: {
      lead: 'adidas sells sneakers, sportswear and the brand’s classic models. The Atlas catalog also carries items from the official adidas store on eBay.',
      fit: [
        'adidas women’s US sizes are 1 above men’s: men’s 7 is women’s 8. Nike is different: there the gap is one and a half sizes.',
        'adidas EU sizes go in thirds: 40, 40 2/3, 41 1/3. Do not carry over an EU size from another brand; check the centimetres in the adidas chart.',
        'The same US size can mean a different length at Nike and adidas: check each model against its own brand’s chart.',
        'Fit depends on the model: in the reviews on the product page, buyers often say whether the pair runs small.',
      ],
      before: [
        'Check which scale the size is in (men’s or women’s) and that the Atlas estimate shows the same one.',
        'Sneaker weight is counted with the box; a large box’s volumetric weight can exceed its actual weight.',
        'adidas clothing has its own size chart: compare chest and waist measurements in centimetres with yours, not just the letter.',
        'Items from the official adidas store on eBay are marked in the Atlas catalog: check that you are looking at such a listing and not a reseller.',
      ],
      mistakes: [
        'Taking a women’s model in your men’s size (or the other way round) without converting: at adidas the gap is one size.',
        'Carrying over an EU size from another brand: adidas uses thirds, and “42” may not match what you are used to.',
        'Not naming a back-up size: in the sale sections popular sizes go fast. Write an acceptable alternative in the Order comment.',
      ],
      cheaper: [
        'The Sale sections on adidas.com (men’s and Originals, for example): past seasons and colourways at a discount.',
        'The official adidas store on eBay: new items, often discounted from the original price. In the Atlas catalog they are marked Official adidas.',
        'The big US price drops: Black Friday, Cyber Monday and the sales after Christmas.',
      ],
      faq: [
        { q: 'How do I convert an adidas women’s size to men’s?', a: 'Subtract one: women’s US 8 is men’s US 7. At Nike the gap is different, one and a half sizes, so do not carry a size over from one brand to the other. The safest way is to check your foot length against the adidas chart.' },
        { q: 'Why does adidas have sizes like 42 2/3?', a: 'adidas splits the European scale into thirds: 42, 42 2/3, 43 1/3. So an adidas EU size may not match another brand’s EU size. Choose by the US size or by the centimetres in the adidas chart, and check that the Atlas estimate shows the same size.' },
        { q: 'How is the official adidas store on eBay different from adidas.com?', a: 'The store is run by adidas itself; its items are new and are often sold at a discount from the original price. It has its own range and sizes in stock, so a model from adidas.com may not be there. In the Atlas catalog these items are marked Official adidas.' },
      ],
    },
  },

  zara: {
    ru: {
      lead: 'Zara — одежда, обувь и аксессуары, коллекции обновляются часто. Atlas может выкупать Zara с испанской или американской витрины — страну отправки показывает расчёт.',
      fit: [
        'У каждой вещи на странице есть таблица мерок: сравнивайте сантиметры с вещью, которая вам хорошо сидит, а не только привычную букву.',
        'Размеры Zara строятся на европейской сетке, обувь размечена по EU (36, 37, 38…). Числовые размеры одежды на разных витринах могут отличаться — сверяйте сантиметры.',
        'Посадка сильно зависит от модели: в описании часто сказано, свободный это крой (oversize) или облегающий. Оверсайз-вещь в своём размере будет просторной намеренно.',
      ],
      before: [
        'Проверьте цвет в расчёте Atlas: у Zara свои названия оттенков (ecru, mink, oyster white), и похожие цвета легко перепутать. Сверяйте с фото выбранного цвета.',
        'Цена, наличие и валюта на испанской и американской витринах разные; страну отправки и итог показывает расчёт Atlas.',
        'Ходовые размеры заканчиваются быстро. Напишите в «Комментарии к заказу» допустимый запасной размер или цвет.',
        'Пальто, пуховики и сапоги тяжёлые: вес считается с коробкой и упаковкой — посмотрите строку веса в расчёте.',
      ],
      mistakes: [
        'Брать размер по привычке, не глядя в таблицу мерок: в разных линиях Zara один и тот же размер сидит по-разному.',
        'Перепутать оттенки с похожими названиями и получить не тот цвет.',
        'Рассчитывать, что вещь со скидкой будет в наличии и через несколько дней: в распродажу размеры заканчиваются быстро, а наличие проверяется только при выкупе.',
      ],
      cheaper: [
        'Раздел Special prices в меню сайта — вещи со сниженной ценой.',
        'Скидки у Zara в основном бывают в сезонные распродажи — обычно зимой и летом. Выбор размеров больше всего в первые дни.',
      ],
      faq: [
        { q: 'С какой витрины Atlas покупает Zara?', a: 'Atlas может выкупить Zara с испанской или американской витрины — это зависит от витрины, по которой сделан расчёт. Страну отправки, цену и срок показывает расчёт. Наличие и цены на витринах разные, поэтому заранее обещать конкретную витрину мы не можем.' },
        { q: 'Как выбрать размер Zara?', a: 'Откройте таблицу мерок на странице вещи и сравните сантиметры с вещью, которая вам хорошо сидит: ширину по груди, длину, длину рукава или брюк. Обувь Zara размечена по европейской шкале. Если сомневаетесь между двумя размерами, учтите крой: оверсайз-вещь задумана свободной.' },
        { q: 'Что делать, если размер закончился?', a: 'Расчёт Atlas — оценка, а вещи Zara раскупают быстро. Напишите в «Комментарии к заказу» допустимый запасной размер или цвет — этот комментарий видит только Atlas.' },
      ],
    },
    uz: {
      lead: 'Zara — kiyim, poyabzal va aksessuarlar, kolleksiyalar tez-tez yangilanadi. Atlas Zara’ni Ispaniya yoki AQSh saytidan xarid qilishi mumkin — jo‘natish mamlakatini hisob ko‘rsatadi.',
      fit: [
        'Har bir buyum sahifasida o‘lchamlar jadvali bor: odatdagi harfga emas, sizga yaxshi tushadigan kiyimning santimetrlariga qarab solishtiring.',
        'Zara o‘lchamlari Yevropa shkalasiga asoslangan, poyabzal EU bo‘yicha belgilanadi (36, 37, 38…). Kiyimning raqamli o‘lchamlari turli saytlarda farq qilishi mumkin — santimetrlarni solishtiring.',
        'Bichim modelga qattiq bog‘liq: tavsifda ko‘pincha erkin yoki tor bichim ekani yozilgan. Erkin bichimli kiyim o‘z o‘lchamingizda ataylab keng bo‘ladi.',
      ],
      before: [
        'Atlas hisobidagi rangni tekshiring: Zara ranglarni o‘zicha nomlaydi va o‘xshash ranglarni adashtirish oson. Tanlangan rang rasmi bilan solishtiring.',
        'Ispaniya va AQSh saytlarida narx, mavjudlik va valyuta har xil; jo‘natish mamlakati va yakuniy summani Atlas hisobi ko‘rsatadi.',
        'Ommabop o‘lchamlar tez tugaydi. «Buyurtmaga izoh»ga sizga mos muqobil o‘lcham yoki rangni yozing.',
        'Palto, puxovik va etiklar og‘ir: vazn quti va qadoq bilan hisoblanadi — hisobdagi vazn qatoriga qarang.',
      ],
      mistakes: [
        'O‘lchamni jadvalga qaramay, odat bo‘yicha olish: Zara’ning turli liniyalarida bir xil o‘lcham turlicha tushadi.',
        'Nomi o‘xshash ranglarni adashtirib, boshqa rang olish.',
        'Chegirmadagi buyum bir necha kundan keyin ham bo‘ladi deb o‘ylash: chegirmada o‘lchamlar tez tugaydi, mavjudlik esa faqat xaridda tekshiriladi.',
      ],
      cheaper: [
        'Sayt menyusidagi maxsus narxlar bo‘limi — narxi tushirilgan buyumlar.',
        'Zara’da chegirmalar asosan mavsumiy savdolarda bo‘ladi — odatda qishda va yozda. O‘lcham tanlovi dastlabki kunlarda eng katta bo‘ladi.',
      ],
      faq: [
        { q: 'Atlas Zara’ni qaysi saytdan xarid qiladi?', a: 'Atlas Zara’ni Ispaniya yoki AQSh saytidan xarid qilishi mumkin — bu hisob qaysi sayt bo‘yicha tuzilganiga bog‘liq. Jo‘natish mamlakati, narx va muddatni hisob ko‘rsatadi. Saytlarda mavjudlik va narxlar har xil, shuning uchun aniq saytni oldindan va’da qila olmaymiz.' },
        { q: 'Zara’da o‘lchamni qanday tanlash kerak?', a: 'Buyum sahifasidagi o‘lchamlar jadvalini oching va santimetrlarni sizga yaxshi tushadigan kiyim bilan solishtiring: ko‘krak kengligi, uzunlik, yeng yoki shim uzunligi. Zara poyabzali Yevropa shkalasi bo‘yicha. Ikki o‘lcham orasida ikkilansangiz, bichimni hisobga oling: erkin bichimli kiyim ataylab keng tikilgan.' },
        { q: 'O‘lcham tugab qolsa-chi?', a: 'Atlas hisobi taxminiy, Zara buyumlari esa tez sotilib ketadi. «Buyurtmaga izoh»ga sizga mos muqobil o‘lcham yoki rangni yozing — bu izohni faqat Atlas ko‘radi.' },
      ],
    },
    en: {
      lead: 'Zara sells clothing, shoes and accessories, and its collections change often. Atlas may buy Zara from the Spanish or the US storefront; the estimate shows the dispatch country.',
      fit: [
        'Every item page has a measurement guide: compare the centimetres with a garment that fits you well rather than going by the usual letter.',
        'Zara sizes are based on the European scale, and shoes use EU sizes (36, 37, 38…). Numeric clothing sizes can differ between storefronts, so check the centimetres.',
        'Fit varies a lot by model: the description often says whether the cut is loose (oversize) or close-fitting. An oversize item in your size is meant to be roomy.',
      ],
      before: [
        'Check the colour in the Atlas estimate: Zara names its shades its own way (ecru, mink, oyster white), and similar colours are easy to mix up. Compare with the photo of the chosen colour.',
        'Price, stock and currency differ between the Spanish and US storefronts; the Atlas estimate shows the dispatch country and the total.',
        'Popular sizes sell out fast. Write an acceptable back-up size or colour in the Order comment.',
        'Coats, puffer jackets and boots are heavy: weight is counted with the box and packaging, so check the weight line in the estimate.',
      ],
      mistakes: [
        'Choosing your usual size without the measurement guide: the same size fits differently across Zara’s lines.',
        'Mixing up shades with similar names and getting the wrong colour.',
        'Expecting a discounted item to still be there a few days later: in a sale sizes go fast, and stock is checked only at purchase.',
      ],
      cheaper: [
        'The Special prices section in the site menu: items at reduced prices.',
        'Zara discounts mostly come in its seasonal sales, usually in winter and summer. The choice of sizes is widest in the first days.',
      ],
      faq: [
        { q: 'Which storefront does Atlas buy Zara from?', a: 'Atlas may buy Zara from the Spanish or the US storefront, depending on the storefront the estimate is made for. The estimate shows the dispatch country, price and delivery time. Stock and prices differ between storefronts, so we cannot promise a particular one in advance.' },
        { q: 'How do I choose a Zara size?', a: 'Open the measurement guide on the item page and compare the centimetres with a garment that fits you well: chest width, length, sleeve or leg length. Zara shoes use the European scale. If you are between two sizes, consider the cut: an oversize item is meant to be loose.' },
        { q: 'What if my size sells out?', a: 'The Atlas estimate is not final, and Zara items sell fast. Write an acceptable back-up size or colour in the Order comment: only Atlas sees it.' },
      ],
    },
  },

  iherb: {
    ru: {
      lead: 'iHerb — витамины, БАДы, спортивное питание, уход и товары для здоровья. На странице товара есть почти всё для расчёта: вес для доставки, размеры и срок годности.',
      fit: [],
      before: [
        'Смотрите срок годности (Best by) в блоке основной информации: доставка занимает время, а курс приёма может растянуться на месяцы.',
        'Сравните вес для доставки и размеры на странице: стеклянные банки, жидкости и большие банки протеина весят заметно больше капсул в пластике.',
        'Препараты, оборот которых в Узбекистане ограничен или запрещён, отправить нельзя. Если сомневаетесь в составе, спросите поддержку Atlas до заказа.',
        'Спреи и аэрозоли — не больше 100 мл на коробку. Средства на спирту и эфирные масла тоже могут считаться легковоспламеняющимися — уточните заранее.',
      ],
      mistakes: [
        'Взять стекло или жидкую форму, когда та же добавка есть в капсулах в пластике: из-за веса доставка выйдет дороже.',
        'Заказать товар с коротким сроком годности на долгий курс.',
        'Заказать несколько спреев, которые вместе превышают допустимый объём на коробку.',
      ],
      cheaper: [
        'Раздел Deals на iHerb — товары со сниженной ценой.',
        'Большая упаковка часто дешевле за порцию, но и тяжелее: сравнивайте итог расчёта Atlas вместе с доставкой, а не только цену на сайте.',
        'California Gold Nutrition — собственная марка iHerb: сравните её с аналогами по цене за порцию.',
      ],
      faq: [
        { q: 'Можно ли заказать витамины и БАДы с iHerb?', a: 'Для себя — да, кроме препаратов, оборот которых в Узбекистане ограничен или запрещён. Количество держите в пределах личного пользования и проверьте нормы ввоза. Если сомневаетесь в конкретном товаре, спросите поддержку Atlas до оплаты.' },
        { q: 'Почему вес в расчёте больше, чем на iHerb?', a: 'iHerb указывает свой вес для доставки, а Atlas считает вес с коробкой и упаковкой посылки. Стекло, жидкости и большие банки заметно добавляют веса, а объёмную коробку могут посчитать по размерам. После взвешивания на складе мы пересчитаем: если вышло меньше, разницу вернём на баланс.' },
        { q: 'Можно ли заказать спреи, эфирные масла и средства на спирту?', a: 'Спреи и аэрозоли — только если их общий объём не больше 100 мл на коробку: таковы правила перевозки легковоспламеняющегося. Эфирные масла и средства на спирту тоже могут попасть под это ограничение. Перед заказом таких товаров уточните в поддержке Atlas.' },
      ],
    },
    uz: {
      lead: 'iHerb — vitaminlar, BFQ, sport ovqatlanishi, parvarish vositalari va salomatlik mahsulotlari. Tovar sahifasida hisob uchun deyarli hamma narsa bor: yetkazish vazni, o‘lchamlari va yaroqlilik muddati.',
      fit: [],
      before: [
        'Asosiy ma’lumotlar blokidagi yaroqlilik muddatiga qarang: yetkazish vaqt oladi, qabul qilish kursi esa oylarga cho‘zilishi mumkin.',
        'Sahifadagi yetkazish vazni va o‘lchamlarini solishtiring: shisha idishlar, suyuqliklar va katta protein bankalari plastikdagi kapsulalardan ancha og‘ir.',
        'O‘zbekistonda muomalasi cheklangan yoki taqiqlangan preparatlarni jo‘natib bo‘lmaydi. Tarkibiga shubhangiz bo‘lsa, buyurtmadan oldin Atlas yordam xizmatidan so‘rang.',
        'Sprey va aerozollar — bir qutiga 100 ml dan oshmasin. Spirtli vositalar va efir moylari ham tez alangalanuvchi hisoblanishi mumkin — oldindan aniqlang.',
      ],
      mistakes: [
        'Xuddi shu qo‘shimchaning plastikdagi kapsulasi bo‘la turib, shisha yoki suyuq shaklini olish: vazn sababli yetkazish qimmatroq chiqadi.',
        'Uzoq kurs uchun yaroqlilik muddati qisqa tovarni buyurtma qilish.',
        'Birgalikda bir qutiga ruxsat etilgan hajmdan oshadigan bir nechta sprey buyurtma qilish.',
      ],
      cheaper: [
        'iHerb’dagi chegirmalar bo‘limi — narxi tushirilgan tovarlar.',
        'Katta qadoq ko‘pincha bir porsiyasi bo‘yicha arzonroq, lekin og‘irroq ham: saytdagi narxni emas, Atlas hisobidagi yetkazish bilan birga yakuniy summani solishtiring.',
        'iHerb’ning o‘z brendi bor — uni o‘xshash mahsulotlar bilan bir porsiya narxi bo‘yicha solishtiring.',
      ],
      faq: [
        { q: 'iHerb’dan vitamin va BFQ buyurtma qilsa bo‘ladimi?', a: 'O‘zingiz uchun — ha, O‘zbekistonda muomalasi cheklangan yoki taqiqlangan preparatlardan tashqari. Miqdorni shaxsiy foydalanish doirasida saqlang va olib kirish me’yorlarini tekshiring. Muayyan tovarga shubhangiz bo‘lsa, to‘lovdan oldin Atlas yordam xizmatidan so‘rang.' },
        { q: 'Nega hisobdagi vazn iHerb ko‘rsatganidan ko‘p?', a: 'iHerb o‘zining yetkazish vaznini ko‘rsatadi, Atlas esa vaznni quti va posilka qadog‘i bilan hisoblaydi. Shisha, suyuqliklar va katta bankalar vaznni sezilarli oshiradi, hajmli quti esa o‘lchamlari bo‘yicha hisoblanishi mumkin. Omborda tortilgach qayta hisoblaymiz: kam chiqsa, farqni balansga qaytaramiz.' },
        { q: 'Sprey, efir moylari va spirtli vositalarni buyurtma qilish mumkinmi?', a: 'Sprey va aerozollar — faqat umumiy hajmi bir qutiga 100 ml dan oshmasa: tez alangalanuvchi buyumlarni tashish qoidasi shunday. Efir moylari va spirtli vositalar ham shu cheklovga tushishi mumkin. Bunday tovarlarni buyurtma qilishdan oldin Atlas yordam xizmatidan aniqlang.' },
      ],
    },
    en: {
      lead: 'iHerb sells vitamins, supplements, sports nutrition, skincare and health products. The product page has almost everything the estimate needs: shipping weight, dimensions and the best-by date.',
      fit: [],
      before: [
        'Check the Best by date in the key information block: delivery takes time, and a course can last for months.',
        'Compare the shipping weight and dimensions on the page: glass jars, liquids and large tubs of protein weigh much more than capsules in plastic.',
        'Medicines restricted or prohibited in Uzbekistan cannot be shipped. If you are unsure about the ingredients, ask Atlas support before ordering.',
        'Sprays and aerosols: no more than 100 ml per box. Alcohol-based products and essential oils may also count as flammable, so check in advance.',
      ],
      mistakes: [
        'Choosing glass or a liquid form when the same supplement comes in capsules in plastic: the weight makes delivery cost more.',
        'Ordering an item with a short best-by date for a long course.',
        'Ordering several sprays that together exceed the volume allowed per box.',
      ],
      cheaper: [
        'The Deals section on iHerb: items at reduced prices.',
        'A larger pack is often cheaper per serving but also heavier: compare the Atlas total with delivery, not just the price on the site.',
        'California Gold Nutrition is iHerb’s own brand: compare it with similar products by price per serving.',
      ],
      faq: [
        { q: 'Can I order vitamins and supplements from iHerb?', a: 'For yourself, yes, except medicines whose circulation is restricted or prohibited in Uzbekistan. Keep quantities within personal use and check the import allowances. If you are unsure about a particular product, ask Atlas support before paying.' },
        { q: 'Why is the weight in the estimate higher than on iHerb?', a: 'iHerb states its own shipping weight, while Atlas counts the weight with the box and the parcel packaging. Glass, liquids and large tubs add noticeable weight, and a bulky box may be counted by its dimensions. After warehouse weighing we recalculate: if it comes out lower, the difference returns to your balance.' },
        { q: 'Can I order sprays, essential oils and alcohol-based products?', a: 'Sprays and aerosols only if their total volume is no more than 100 ml per box: that is the rule for carrying flammable goods. Essential oils and alcohol-based products may fall under the same restriction. Check with Atlas support before ordering such items.' },
      ],
    },
  },

  sephora: {
    ru: {
      lead: 'Sephora — косметика, уход и парфюмерия многих брендов, включая собственную марку Sephora Collection. Главное при заказе — точный оттенок и правила для парфюма и спреев.',
      fit: [],
      before: [
        'Продублируйте оттенок текстом в «Комментарии к заказу»: название и номер. Ссылка не всегда сохраняет выбранный оттенок.',
        'На американском сайте объём указан в унциях и миллилитрах: 1 fl oz — около 30 мл, флакон 3.4 oz — это 100 мл.',
        'Парфюм и спреи — не больше 100 мл на одну коробку. Если флаконов несколько, считайте общий объём, в том числе в наборах с мини-ароматами.',
        'Стеклянные флаконы, тональные средства и палетки тяжелее, чем кажутся: вес считается с коробкой — смотрите строку веса в расчёте.',
      ],
      mistakes: [
        'Выбрать оттенок только на сайте и не написать его текстом: при выкупе может оказаться не тот тон.',
        'Заказать несколько ароматов или набор, где парфюма в сумме больше 100 мл на коробку.',
        'Рассчитывать на бесплатные пробники и подарки к заказу: они зависят от магазина и в расчёт Atlas не входят.',
      ],
      cheaper: [
        'Раздел Sale на sephora.com — уход и косметика со сниженной ценой.',
        'Подарочные наборы (Value & Gift Sets) часто выгоднее по цене за миллилитр, особенно перед праздниками. Проверьте, нет ли в наборе парфюма сверх допустимого объёма.',
        'Sephora Collection — собственная марка магазина: сравните её с аналогами других брендов по цене.',
      ],
      faq: [
        { q: 'Можно ли заказать духи с Sephora?', a: 'Да, если парфюм и спреи укладываются в 100 мл на одну коробку — таковы правила перевозки легковоспламеняющегося. Флакон 3.4 oz уже равен 100 мл, поэтому два таких флакона в одной коробке или флакон больше не пройдут. Если сомневаетесь, уточните в поддержке Atlas до оплаты.' },
        { q: 'Как не ошибиться с оттенком?', a: 'Выберите оттенок на странице товара и продублируйте его текстом в «Комментарии к заказу»: название и номер. Если берёте тон впервые, сравните фото свотчей и описание со средством, которым пользуетесь сейчас.' },
        { q: 'Что значит oz на странице?', a: 'Это унции. Для жидкостей пишут fl oz: 1 fl oz — около 30 мл, 1.7 oz — около 50 мл, 3.4 oz — 100 мл. Обычно рядом Sephora указывает и миллилитры. Объём важен для парфюма и спреев: в одной коробке их может быть не больше 100 мл.' },
        { q: 'Будут ли бесплатные пробники?', a: 'Sephora позволяет добавить к онлайн-заказу бесплатные пробники, но Atlas их не обещает: они зависят от магазина и в расчёт не входят. Рассчитывайте на сам товар.' },
      ],
    },
    uz: {
      lead: 'Sephora — ko‘plab brendlarning kosmetikasi, parvarish vositalari va parfyumeriyasi, jumladan do‘konning o‘z brendi. Buyurtmada eng muhimi — aniq tus hamda parfyum va spreylar qoidalari.',
      fit: [],
      before: [
        'Tusni «Buyurtmaga izoh»da matn bilan takrorlang: nomi va raqami. Havola tanlangan tusni har doim ham saqlamaydi.',
        'AQSh saytida hajm unsiya va millilitrda ko‘rsatilgan: 1 fl oz — taxminan 30 ml, 3.4 oz flakon — 100 ml.',
        'Parfyum va spreylar — bir qutiga 100 ml dan oshmasin. Flakonlar bir nechta bo‘lsa, umumiy hajmni hisoblang, mini parfyumli to‘plamlarda ham.',
        'Shisha flakonlar, tonal vositalar va paletkalar ko‘ringanidan og‘irroq: vazn quti bilan hisoblanadi — hisobdagi vazn qatoriga qarang.',
      ],
      mistakes: [
        'Tusni faqat saytda tanlab, uni matn bilan yozmaslik: xaridda boshqa ton chiqib qolishi mumkin.',
        'Bir qutida jami 100 ml dan ortiq parfyum bo‘ladigan bir nechta atir yoki to‘plamni buyurtma qilish.',
        'Bepul namunalar va sovg‘alarga umid qilish: ular do‘konga bog‘liq va Atlas hisobiga kirmaydi.',
      ],
      cheaper: [
        'sephora.com saytidagi chegirmalar bo‘limi — narxi tushirilgan parvarish vositalari va kosmetika.',
        'Sovg‘a to‘plamlari ko‘pincha bir millilitr narxi bo‘yicha foydaliroq, ayniqsa bayramlar oldidan. To‘plamda ruxsat etilgan hajmdan ortiq parfyum yo‘qligini tekshiring.',
        'Do‘konning o‘z brendi — uni boshqa brendlarning o‘xshash mahsulotlari bilan narx bo‘yicha solishtiring.',
      ],
      faq: [
        { q: 'Sephora’dan parfyum buyurtma qilsa bo‘ladimi?', a: 'Ha, agar parfyum va spreylar bir qutiga 100 ml dan oshmasa — tez alangalanuvchi buyumlarni tashish qoidasi shunday. 3.4 oz flakon allaqachon 100 ml, shuning uchun bir qutida ikkita shunday flakon yoki undan katta flakon o‘tmaydi. Ikkilansangiz, to‘lovdan oldin Atlas yordam xizmatidan aniqlang.' },
        { q: 'Tusda adashmaslik uchun nima qilish kerak?', a: 'Tovar sahifasida tusni tanlang va uni «Buyurtmaga izoh»da matn bilan takrorlang: nomi va raqami. Tusni birinchi marta olayotgan bo‘lsangiz, namuna rasmlari va tavsifni hozir ishlatayotgan vositangiz bilan solishtiring.' },
        { q: 'Sahifadagi oz nimani bildiradi?', a: 'Bu unsiya. Suyuqliklar uchun fl oz yoziladi: 1 fl oz — taxminan 30 ml, 1.7 oz — taxminan 50 ml, 3.4 oz — 100 ml. Sephora odatda yonida millilitrni ham ko‘rsatadi. Hajm parfyum va spreylar uchun muhim: bir qutida ular 100 ml dan oshmasligi kerak.' },
        { q: 'Bepul namunalar bo‘ladimi?', a: 'Sephora onlayn buyurtmaga bepul namunalar qo‘shishga imkon beradi, ammo Atlas ularni va’da qilmaydi: ular do‘konga bog‘liq va hisobga kirmaydi. Tovarning o‘ziga tayaning.' },
      ],
    },
    en: {
      lead: 'Sephora sells makeup, skincare and fragrance from many brands, including its own Sephora Collection. What matters most is the exact shade and the rules for perfume and sprays.',
      fit: [],
      before: [
        'Repeat the shade in words in the Order comment: its name and number. A link does not always keep the selected shade.',
        'The US site gives sizes in ounces and millilitres: 1 fl oz is about 30 ml, and a 3.4 oz bottle is 100 ml.',
        'Perfume and sprays: no more than 100 ml per box. With several bottles, count the total volume, including sets with mini fragrances.',
        'Glass bottles, foundations and palettes are heavier than they look: weight is counted with the box, so check the weight line in the estimate.',
      ],
      mistakes: [
        'Choosing a shade only on the site without writing it down: the wrong tone may be bought.',
        'Ordering several fragrances or a set that adds up to more than 100 ml of perfume per box.',
        'Counting on free samples and gifts with purchase: they depend on the store and are not part of the Atlas estimate.',
      ],
      cheaper: [
        'The Sale section on sephora.com: skincare and makeup at reduced prices.',
        'Value & Gift Sets often cost less per millilitre, especially before the holidays. Check that a set does not contain more perfume than allowed.',
        'Sephora Collection is the store’s own brand: compare its prices with similar products from other brands.',
      ],
      faq: [
        { q: 'Can I order perfume from Sephora?', a: 'Yes, if the perfume and sprays stay within 100 ml per box: that is the rule for carrying flammable goods. A 3.4 oz bottle is already 100 ml, so two such bottles in one box, or a larger bottle, will not go. If in doubt, check with Atlas support before paying.' },
        { q: 'How do I get the shade right?', a: 'Choose the shade on the product page and repeat it in words in the Order comment: its name and number. If it is a new shade for you, compare the swatch photos and description with the product you use now.' },
        { q: 'What does oz on the page mean?', a: 'Ounces. For liquids it is fl oz: 1 fl oz is about 30 ml, 1.7 oz about 50 ml, 3.4 oz is 100 ml. Sephora usually shows millilitres next to it. Volume matters for perfume and sprays: one box can hold no more than 100 ml of them.' },
        { q: 'Will there be free samples?', a: 'Sephora lets you add free samples to an online order, but Atlas does not promise them: they depend on the store and are not part of the estimate. Count on the product itself.' },
      ],
    },
  },

  hm: {
    ru: {
      lead: 'H&M — базовая и модная одежда для всей семьи, много детских вещей и наборов из нескольких штук. Главное — разобраться с сеткой размеров.',
      fit: [
        'На американской витрине одежда размечена по шкале США — числами 2, 4, 6, 8 и буквами. В таблице H&M женский US 2 соответствует EU 32, US 4 — EU 34, US 6 — EU 36.',
        'Тип посадки обычно указан в названии или описании: Regular fit, Slim fit, Relaxed fit, Oversized. От него зависит, насколько свободно сядет вещь.',
        'У некоторых вещей рядом с размерами H&M показывает подсказку, например взять на размер меньше (Go down a size). Учитывайте её.',
        'Детские вещи выбирайте по росту ребёнка из таблицы размеров: возраст на бирке — только ориентир.',
      ],
      before: [
        'Проверьте цвет в расчёте Atlas: у одной модели H&M бывает много оттенков с похожими названиями — сверяйте с фото.',
        'Если вещь продаётся набором (2-pack, 3-pack), количество указано в названии — проверьте, что выбран нужный набор.',
        'Сравните мерки в таблице H&M со своими: обхват груди, талии и бёдер в сантиметрах.',
        'Лёгкие вещи выгоднее собирать в одну посылку: минимальный вес считается один раз на посылку из одного магазина. Следите за лимитом без пошлины.',
      ],
      mistakes: [
        'Перепутать шкалы: на американской витрине число — это US-размер. Привычный EU 36 там называется US 6.',
        'Не учесть тип посадки: Oversized в своём размере сядет свободно, Slim fit — плотно.',
        'Выбрать детский размер только по возрасту: дети одного возраста носят разные размеры, надёжнее ориентироваться на рост.',
      ],
      cheaper: [
        'Раздел Sale на сайте H&M и сезонные распродажи: в конце сезона цены обычно снижают.',
        'Наборы из нескольких штук (футболки, носки, детские боди) обычно дешевле за штуку, чем вещи по одной.',
        'Крупные снижения цен в США — Чёрная пятница, Киберпонедельник и после Рождества.',
      ],
      faq: [
        { q: 'Какие размеры на американском сайте H&M?', a: 'Одежда размечена по шкале США — числами (2, 4, 6, 8…) и буквами. В таблице H&M для женской одежды US 2 соответствует EU 32, US 4 — EU 34, US 6 — EU 36, US 8 — EU 38. Надёжнее всего сравнить сантиметры из таблицы со своей вещью.' },
        { q: 'Как понять, большемерит ли вещь?', a: 'Смотрите тип посадки в названии или описании (Regular, Slim, Relaxed, Oversized) и подсказку рядом с размерами: у некоторых вещей H&M советует взять размер меньше или больше. И сравните мерки из таблицы с вещью, которая вам хорошо сидит.' },
        { q: 'Как выбрать детский размер?', a: 'Ориентируйтесь на рост ребёнка и таблицу размеров H&M: возраст на бирке — только ориентир. Если ребёнок между размерами, берите больший — пока посылка в пути, он может подрасти.' },
      ],
    },
    uz: {
      lead: 'Bu yerda butun oila uchun oddiy va zamonaviy kiyimlar bor, bolalar buyumlari va bir nechta donali to‘plamlar ayniqsa ko‘p. Eng muhimi — o‘lchamlar shkalasini tushunib olish.',
      fit: [
        'AQSh saytida kiyim AQSh shkalasi bo‘yicha belgilanadi — 2, 4, 6, 8 raqamlari va harflar bilan. Do‘kon jadvalida ayollar US 2 — EU 32, US 4 — EU 34, US 6 — EU 36 ga to‘g‘ri keladi.',
        'Bichim turi odatda nomida yoki tavsifida yozilgan: oddiy, tor, erkin yoki juda keng. Kiyim qanchalik erkin tushishi shunga bog‘liq.',
        'Ba’zi buyumlarda o‘lchamlar yonida do‘kon maslahat beradi, masalan, bir o‘lcham kichigini olishni. Uni hisobga oling.',
        'Bolalar kiyimini o‘lchamlar jadvalidagi bo‘y bo‘yicha tanlang: yorliqdagi yosh — faqat mo‘ljal.',
      ],
      before: [
        'Atlas hisobidagi rangni tekshiring: bitta modelning nomi o‘xshash ko‘p ranglari bo‘ladi — rasm bilan solishtiring.',
        'Buyum to‘plam bo‘lib sotilsa, donalar soni nomida yozilgan — kerakli to‘plam tanlanganini tekshiring.',
        'Jadvaldagi o‘lchamlarni o‘zingiznikiga solishtiring: ko‘krak, bel va bo‘ksa aylanasi santimetrda.',
        'Yengil buyumlarni bitta posilkaga yig‘ish foydaliroq: eng kam vazn bitta do‘kon posilkasiga bir marta hisoblanadi. Bojsiz limitga e’tibor bering.',
      ],
      mistakes: [
        'Shkalalarni adashtirish: AQSh saytidagi raqam — bu US o‘lchami. Odatdagi EU 36 u yerda US 6 deb ataladi.',
        'Bichim turini hisobga olmaslik: juda keng bichim o‘z o‘lchamingizda erkin, tor bichim esa zich tushadi.',
        'Bola o‘lchamini faqat yoshiga qarab tanlash: bir yoshdagi bolalar turli o‘lcham kiyadi, bo‘yga tayanish ishonchliroq.',
      ],
      cheaper: [
        'Saytdagi chegirmalar bo‘limi va mavsumiy savdolar: mavsum oxirida narxlar odatda pasayadi.',
        'Bir nechta donali to‘plamlar (futbolka, paypoq, bolalar bodisi) odatda donasiga hisoblaganda alohida buyumlardan arzon.',
        'AQShdagi yirik chegirmalar — Qora juma, Kiberdushanba va Rojdestvodan keyin.',
      ],
      faq: [
        { q: 'AQSh saytida qanday o‘lchamlar?', a: 'Kiyim AQSh shkalasi bo‘yicha — raqamlar (2, 4, 6, 8…) va harflar bilan belgilanadi. Do‘kon jadvalida ayollar kiyimi uchun US 2 — EU 32, US 4 — EU 34, US 6 — EU 36, US 8 — EU 38 ga to‘g‘ri keladi. Eng ishonchlisi — jadvaldagi santimetrlarni o‘z kiyimingiz bilan solishtirish.' },
        { q: 'Buyum katta chiqishini qanday bilaman?', a: 'Nomi yoki tavsifidagi bichim turiga va o‘lchamlar yonidagi maslahatga qarang: ba’zi buyumlarda do‘kon bir o‘lcham kichik yoki katta olishni tavsiya qiladi. Jadvaldagi o‘lchamlarni sizga yaxshi tushadigan kiyim bilan ham solishtiring.' },
        { q: 'Bolalar o‘lchamini qanday tanlash kerak?', a: 'Bolaning bo‘yi va do‘kon jadvaliga tayaning: yorliqdagi yosh — faqat mo‘ljal. Bola ikki o‘lcham orasida bo‘lsa, kattasini oling — posilka yo‘lda ekan, u o‘sishi mumkin.' },
      ],
    },
    en: {
      lead: 'H&M sells basic and fashion clothing for the whole family, with many kids’ items and multipacks. The main thing is to get the size scale right.',
      fit: [
        'The US storefront uses US sizes: the numbers 2, 4, 6, 8 and letters. In H&M’s chart, women’s US 2 equals EU 32, US 4 is EU 34 and US 6 is EU 36.',
        'The fit type is usually in the name or description: Regular fit, Slim fit, Relaxed fit, Oversized. It decides how loose the item will be.',
        'For some items H&M shows a hint next to the sizes, such as Go down a size. Take it into account.',
        'Choose kids’ clothing by the child’s height in the size chart: the age on the label is only a guide.',
      ],
      before: [
        'Check the colour in the Atlas estimate: one H&M model often comes in many shades with similar names, so compare with the photo.',
        'If an item is sold as a set (2-pack, 3-pack), the quantity is in the name: check that the right set is selected.',
        'Compare the measurements in H&M’s chart with yours: chest, waist and hips in centimetres.',
        'Light items are better grouped in one parcel: the minimum weight is counted once per parcel from one store. Watch the duty-free allowance.',
      ],
      mistakes: [
        'Mixing up scales: on the US storefront the number is a US size. Your usual EU 36 is called US 6 there.',
        'Ignoring the fit type: Oversized in your size fits loose, Slim fit fits close.',
        'Choosing a kids’ size by age alone: children of the same age wear different sizes, so height is a safer guide.',
      ],
      cheaper: [
        'The Sale section on the H&M site and seasonal sales: prices usually drop at the end of a season.',
        'Multipacks (T-shirts, socks, baby bodysuits) usually cost less per piece than single items.',
        'The big US price drops: Black Friday, Cyber Monday and after Christmas.',
      ],
      faq: [
        { q: 'What sizes does the H&M US site use?', a: 'Clothing uses the US scale, with numbers (2, 4, 6, 8…) and letters. In H&M’s chart for women’s clothing, US 2 equals EU 32, US 4 is EU 34, US 6 is EU 36 and US 8 is EU 38. The safest way is to compare the centimetres in the chart with a garment of your own.' },
        { q: 'How can I tell whether an item runs large?', a: 'Look at the fit type in the name or description (Regular, Slim, Relaxed, Oversized) and at the hint next to the sizes: for some items H&M suggests going a size down or up. Also compare the chart measurements with a garment that fits you well.' },
        { q: 'How do I choose a kids’ size?', a: 'Go by the child’s height and H&M’s size chart: the age on the label is only a guide. If the child is between sizes, take the larger one: they may grow while the parcel is on its way.' },
      ],
    },
  },

  uniqlo: {
    ru: {
      lead: 'Uniqlo — базовая одежда: футболки, термобельё HEATTECH, лёгкие пуховики, джинсы. Несколько простых вещей удобно собрать в одну посылку.',
      fit: [
        'Uniqlo даёт мерки тела для каждого размера, а на странице вещи — мерки самой вещи: длину, ширину, длину по внутреннему шву. Сравнивайте их со своей вещью.',
        'Часть размеров продаётся только онлайн: у женских моделей от XXS до XXL, у мужских — от XXS до 3XL, а также удлинённые брюки.',
        'Джинсы и брюки бывают в отдельных версиях Tall (длиннее) и Short (короче) — это отдельные товары со своими ссылками.',
        'Посадка зависит от модели и указана в карточке, например Loose — свободная. Выбирайте по сантиметрам, а не по привычной букве.',
      ],
      before: [
        'Цвет у Uniqlo обозначен номером и названием (например, 09 BLACK) — проверьте, что в расчёте Atlas выбран тот же.',
        'Лёгкий пуховик весит меньше обычного. Если оценка веса в расчёте кажется завышенной, её можно исправить; после взвешивания на складе разницу вернём на баланс.',
        'Размеры, которые продаются только онлайн, быстро заканчиваются — напишите запасной размер в «Комментарии к заказу».',
      ],
      mistakes: [
        'Брать привычную букву без сверки мерок: у разных моделей один и тот же размер сидит по-разному.',
        'Набрать много базовых вещей и выйти за лимит без пошлины — смотрите строку таможни в расчёте.',
        'Заказать обычную длину брюк, когда нужна Tall или Short: это отдельные товары, и выбрать их нужно заранее.',
      ],
      cheaper: [
        'Раздел Sale на сайте Uniqlo и временные снижения цен на отдельные модели.',
        'Сезонные вещи — пуховики, термобельё, лён — дешевеют в конце своего сезона.',
        'Крупные снижения цен в США — Чёрная пятница, Киберпонедельник и после Рождества.',
      ],
      faq: [
        { q: 'Есть ли у Uniqlo большие и маленькие размеры?', a: 'Да, часть размеров продаётся только онлайн: у женских моделей от XXS до XXL, у мужских — от XXS до 3XL, а у брюк есть удлинённые версии. Наличие зависит от модели и цвета, а расчёт Atlas — оценка: размер проверяется при выкупе.' },
        { q: 'Как подобрать длину брюк?', a: 'Посмотрите длину по внутреннему шву в мерках вещи и сравните со своими брюками. Если нужна другая длина, ищите версию той же модели с пометкой Tall или Short — это отдельный товар с отдельной ссылкой.' },
        { q: 'Маломерит ли Uniqlo?', a: 'Общего правила нет: посадка зависит от модели и указана в карточке вещи. Надёжнее всего сравнить мерки из таблицы с вещью, которая вам хорошо сидит. Если сомневаетесь, напишите запасной размер в «Комментарии к заказу».' },
      ],
    },
    uz: {
      lead: 'Uniqlo — oddiy kundalik kiyimlar: futbolkalar, termo ichki kiyimlar, yengil puxoviklar, jinsi shimlar. Bir nechta oddiy buyumni bitta posilkaga yig‘ish qulay.',
      fit: [
        'Uniqlo har bir o‘lcham uchun tana o‘lchamlarini, buyum sahifasida esa buyumning o‘z o‘lchamlarini beradi: uzunlik, kenglik, shimning ichki chok uzunligi. Ularni o‘z kiyimingiz bilan solishtiring.',
        'Ba’zi o‘lchamlar faqat onlayn sotiladi: ayollar va erkaklar modellarining eng kichik va eng katta o‘lchamlari, shuningdek uzaytirilgan shimlar.',
        'Jinsi va oddiy shimlarning alohida uzun va qisqa versiyalari bor — bular o‘z havolasiga ega alohida tovarlar.',
        'Bichim modelga bog‘liq va buyum sahifasida ko‘rsatilgan, masalan, erkin bichim. Odatdagi harf bo‘yicha emas, santimetrlar bo‘yicha tanlang.',
      ],
      before: [
        'Uniqlo saytida rang raqam va nom bilan belgilanadi — Atlas hisobida xuddi shu rang tanlanganini tekshiring.',
        'Yengil puxovik odatdagisidan kam tortadi. Hisobdagi vazn bahosi oshirib yuborilgandek tuyulsa, uni tuzatish mumkin; omborda tortilgach farqni balansga qaytaramiz.',
        'Faqat onlayn sotiladigan o‘lchamlar tez tugaydi — «Buyurtmaga izoh»ga muqobil o‘lchamni yozing.',
      ],
      mistakes: [
        'Buyum o‘lchamlarini tekshirmay, odatdagi harfni olish: turli modellarda bir xil o‘lcham turlicha tushadi.',
        'Ko‘p oddiy buyumlarni yig‘ib, bojsiz limitdan oshib ketish — hisobdagi bojxona qatoriga qarang.',
        'Uzun yoki qisqa shim kerak bo‘lganda oddiy uzunlikdagisini buyurtma qilish: ular alohida tovarlar, ularni oldindan tanlash kerak.',
      ],
      cheaper: [
        'Uniqlo saytidagi chegirmalar bo‘limi va ayrim modellarning vaqtinchalik arzonlashuvi.',
        'Mavsumiy buyumlar — puxoviklar, termo ichki kiyimlar, zig‘ir matodan kiyimlar — o‘z mavsumi oxirida arzonlashadi.',
        'AQShdagi yirik chegirmalar — Qora juma, Kiberdushanba va Rojdestvodan keyin.',
      ],
      faq: [
        { q: 'Uniqlo saytida katta va kichik o‘lchamlar bormi?', a: 'Ha, ba’zi o‘lchamlar faqat onlayn sotiladi: ayollar va erkaklar modellarining eng kichik va eng katta o‘lchamlari, shimlarning esa uzaytirilgan versiyalari. Mavjudlik model va rangga bog‘liq, Atlas hisobi esa taxminiy: o‘lcham xaridda tekshiriladi.' },
        { q: 'Shim uzunligini qanday tanlash kerak?', a: 'Buyum o‘lchamlaridagi ichki chok uzunligiga qarang va o‘z shimingiz bilan solishtiring. Boshqa uzunlik kerak bo‘lsa, shu modelning uzun yoki qisqa versiyasini qidiring — bu alohida havolali alohida tovar.' },
        { q: 'Uniqlo kiyimlari kichik chiqadimi?', a: 'Umumiy qoida yo‘q: bichim modelga bog‘liq va buyum sahifasida ko‘rsatilgan. Eng ishonchlisi — jadvaldagi o‘lchamlarni sizga yaxshi tushadigan kiyim bilan solishtirish. Ikkilansangiz, «Buyurtmaga izoh»ga muqobil o‘lchamni yozing.' },
      ],
    },
    en: {
      lead: 'Uniqlo sells basics: T-shirts, HEATTECH thermals, light down jackets, jeans. Several simple items group easily into one parcel.',
      fit: [
        'Uniqlo gives body measurements for each size, and the item page gives the garment’s own measurements: length, width, inseam. Compare them with a garment of your own.',
        'Some sizes are sold online only: XXS to XXL for women, XXS to 3XL for men, and longer lengths for bottoms.',
        'Jeans and trousers come in separate Tall (longer) and Short versions, which are separate products with their own links.',
        'Fit depends on the model and is shown on the item page, for example Loose. Choose by centimetres, not by your usual letter.',
      ],
      before: [
        'Uniqlo marks colours with a number and a name (09 BLACK, for example): check that the Atlas estimate shows the same one.',
        'A light down jacket weighs less than a regular one. If the weight estimate looks too high, you can correct it; after warehouse weighing the difference returns to your balance.',
        'Online-only sizes sell out fast: write a back-up size in the Order comment.',
      ],
      mistakes: [
        'Taking your usual letter without checking the measurements: the same size fits differently across models.',
        'Piling up basics and going over the duty-free allowance: see the customs line in the estimate.',
        'Ordering regular-length trousers when you need Tall or Short: these are separate products and have to be chosen in advance.',
      ],
      cheaper: [
        'The Sale section on the Uniqlo site and temporary price cuts on individual models.',
        'Seasonal items such as down jackets, thermals and linen get cheaper at the end of their season.',
        'The big US price drops: Black Friday, Cyber Monday and after Christmas.',
      ],
      faq: [
        { q: 'Does Uniqlo have larger and smaller sizes?', a: 'Yes, some sizes are sold online only: XXS to XXL for women, XXS to 3XL for men, and longer versions of trousers. Availability depends on the model and colour, and the Atlas estimate is not final: the size is checked at purchase.' },
        { q: 'How do I choose the trouser length?', a: 'Check the inseam in the item’s measurements and compare it with trousers of your own. If you need a different length, look for the Tall or Short version of the same model: it is a separate product with its own link.' },
        { q: 'Does Uniqlo run small?', a: 'There is no general rule: fit depends on the model and is shown on the item page. The safest way is to compare the chart measurements with a garment that fits you well. If in doubt, write a back-up size in the Order comment.' },
      ],
    },
  },

  newbalance: {
    ru: {
      lead: 'New Balance — беговые и повседневные кроссовки. Многие модели выпускаются в нескольких полнотах, поэтому при заказе важна не только длина, но и ширина.',
      fit: [
        'Полнота у New Balance обозначается буквами. Мужская: B — узкая, D — стандартная, 2E — широкая, 4E — очень широкая.',
        'Женская полнота: 2A — узкая, B — стандартная, D — широкая, 2E — очень широкая. Одна и та же буква D у мужских и женских моделей означает разную ширину.',
        'Длину выбирайте по стопе: измерьте её в сантиметрах и сверьте с таблицей New Balance. Мужская и женская сетки различаются — смотрите таблицу для своей модели.',
        'Не все модели и расцветки выпускаются во всех полнотах: широкие варианты есть не у каждой пары.',
      ],
      before: [
        'Проверьте, что в расчёте Atlas выбрана та же полнота, что на сайте. Если её в варианте не видно, напишите размер и полноту в «Комментарии к заказу».',
        'Смотрите версию модели в названии (например, v13 или v14): посадка между версиями может отличаться, а прошлая версия обычно стоит дешевле.',
        'Вес считается вместе с коробкой; у большой коробки объёмный вес может быть больше фактического.',
        'Дорогая пара может выйти за лимит без пошлины — смотрите строку таможни в расчёте.',
      ],
      mistakes: [
        'Выбрать только длину и забыть про полноту: при широкой стопе стандартная ширина будет давить.',
        'Перепутать мужскую D (стандартную) с женской D (широкой).',
        'Перенести размер с Nike или adidas: колодки у брендов разные — сверяйте длину стопы с таблицей New Balance.',
      ],
      cheaper: [
        'Раздел Sale на newbalance.com: прошлые расцветки и модели со скидкой.',
        'После выхода новой версии модели прошлую часто продают дешевле.',
        'Крупные снижения цен в США — Чёрная пятница, Киберпонедельник и распродажи после Рождества.',
      ],
      faq: [
        { q: 'Что означают буквы D, 2E, 4E у New Balance?', a: 'Это полнота — ширина колодки. У мужских моделей B — узкая, D — стандартная, 2E — широкая, 4E — очень широкая. У женских 2A — узкая, B — стандартная, D — широкая, 2E — очень широкая. Буква не связана с длиной: размер и полноту выбирают отдельно.' },
        { q: 'У меня широкая стопа — что выбрать?', a: 'Смотрите широкие полноты: у мужских моделей это 2E и 4E, у женских — D и 2E. Широкие варианты есть не у каждой модели и расцветки, поэтому проверьте выбор на странице товара и в расчёте Atlas.' },
        { q: 'Что делать, если нужной полноты нет среди вариантов в Atlas?', a: 'Напишите размер и полноту в «Комментарии к заказу» — его видит только Atlas. Если на сайте New Balance такой полноты у модели нет, выберите другую модель или расцветку: расчёт Atlas — оценка, наличие проверяется при выкупе.' },
      ],
    },
    uz: {
      lead: 'Bu — yugurish va har kungi krossovkalar brendi. Ko‘p modellar bir nechta kenglikda chiqariladi, shuning uchun buyurtmada uzunlikdan tashqari kenglik ham muhim.',
      fit: [
        'Kenglik harflar bilan belgilanadi. Erkaklar uchun: B — tor, D — standart, 2E — keng, 4E — juda keng.',
        'Ayollar uchun: 2A — tor, B — standart, D — keng, 2E — juda keng. Bir xil D harfi erkaklar va ayollar modellarida turli kenglikni bildiradi.',
        'Uzunlikni oyoq bo‘yicha tanlang: uni santimetrda o‘lchab, brend jadvali bilan solishtiring. Erkaklar va ayollar shkalalari farq qiladi — modelingiz jadvaliga qarang.',
        'Hamma modellar va ranglar barcha kengliklarda chiqarilmaydi: keng variantlar har bir juftda bo‘lavermaydi.',
      ],
      before: [
        'Atlas hisobida saytdagi kenglik tanlanganini tekshiring. Variantda ko‘rinmasa, o‘lcham va kenglikni «Buyurtmaga izoh»ga yozing.',
        'Nomidagi model versiyasiga qarang (masalan, v13 yoki v14): versiyalar orasida bichim farq qilishi mumkin, o‘tgan versiya esa odatda arzonroq.',
        'Vazn quti bilan birga hisoblanadi; katta qutining hajmiy vazni haqiqiy vaznidan ko‘p bo‘lishi mumkin.',
        'Qimmat juft bojsiz limitdan oshishi mumkin — hisobdagi bojxona qatoriga qarang.',
      ],
      mistakes: [
        'Faqat uzunlikni tanlab, kenglikni unutish: keng oyoqni standart kenglik siqadi.',
        'Erkaklar D (standart) va ayollar D (keng) kengligini adashtirish.',
        'O‘lchamni Nike yoki adidas’dan ko‘chirish: brendlarning qoliplari har xil — oyoq uzunligini shu brend jadvali bilan solishtiring.',
      ],
      cheaper: [
        'Brend saytidagi chegirmalar bo‘limi: o‘tgan ranglar va modellar arzonroq.',
        'Modelning yangi versiyasi chiqqach, oldingisi ko‘pincha arzonroq sotiladi.',
        'AQShdagi yirik chegirmalar — Qora juma, Kiberdushanba va Rojdestvodan keyingi savdo.',
      ],
      faq: [
        { q: 'D, 2E, 4E harflari nimani bildiradi?', a: 'Bu kenglik — qolipning eni. Erkaklar modellarida B — tor, D — standart, 2E — keng, 4E — juda keng. Ayollar modellarida 2A — tor, B — standart, D — keng, 2E — juda keng. Harf uzunlik bilan bog‘liq emas: o‘lcham va kenglik alohida tanlanadi.' },
        { q: 'Oyog‘im keng — qaysini tanlay?', a: 'Keng variantlarga qarang: erkaklar modellarida bu 2E va 4E, ayollarnikida — D va 2E. Keng variant har bir model va rangda bo‘lavermaydi, shuning uchun tanlovni tovar sahifasida va Atlas hisobida tekshiring.' },
        { q: 'Kerakli kenglik Atlas variantlarida bo‘lmasa-chi?', a: 'O‘lcham va kenglikni «Buyurtmaga izoh»ga yozing — uni faqat Atlas ko‘radi. Brend saytida modelning bunday kengligi bo‘lmasa, boshqa model yoki rangni tanlang: Atlas hisobi taxminiy, mavjudlik xaridda tekshiriladi.' },
      ],
    },
    en: {
      lead: 'New Balance makes running and everyday sneakers. Many models come in several widths, so when ordering, the width matters as much as the length.',
      fit: [
        'New Balance marks width with letters. Men’s: B narrow, D standard, 2E wide, 4E extra wide.',
        'Women’s: 2A narrow, B standard, D wide, 2E extra wide. The same letter D means a different width on men’s and women’s models.',
        'Choose the length by your foot: measure it in centimetres and check it against the New Balance chart. Men’s and women’s scales differ, so use the chart for your model.',
        'Not every model and colourway comes in every width: wide options are not available for every pair.',
      ],
      before: [
        'Check that the Atlas estimate shows the same width as the site. If the option does not show it, write the size and width in the Order comment.',
        'Check the model version in the name (v13 or v14, for example): fit can change between versions, and the previous version usually costs less.',
        'Weight is counted with the box; a large box’s volumetric weight can exceed its actual weight.',
        'An expensive pair can go over the duty-free allowance: see the customs line in the estimate.',
      ],
      mistakes: [
        'Choosing only the length and forgetting the width: a standard width will pinch a wide foot.',
        'Confusing men’s D (standard) with women’s D (wide).',
        'Carrying over your size from Nike or adidas: brands use different lasts, so check your foot length against the New Balance chart.',
      ],
      cheaper: [
        'The Sale section on newbalance.com: past colourways and models at a discount.',
        'Once a new version of a model comes out, the previous one is often sold for less.',
        'The big US price drops: Black Friday, Cyber Monday and the sales after Christmas.',
      ],
      faq: [
        { q: 'What do the letters D, 2E, 4E mean at New Balance?', a: 'They are the width of the shoe. On men’s models B is narrow, D standard, 2E wide and 4E extra wide. On women’s models 2A is narrow, B standard, D wide and 2E extra wide. The letter has nothing to do with length: size and width are chosen separately.' },
        { q: 'I have wide feet. What should I choose?', a: 'Look at the wide options: 2E and 4E on men’s models, D and 2E on women’s. Not every model and colourway comes in a wide fit, so check your choice on the product page and in the Atlas estimate.' },
        { q: 'What if the width I need is not among the options in Atlas?', a: 'Write the size and width in the Order comment: only Atlas sees it. If the New Balance site does not offer that width for the model, choose another model or colourway: the Atlas estimate is not final, and stock is checked at purchase.' },
      ],
    },
  },
};
