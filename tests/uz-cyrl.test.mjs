import test from 'node:test';
import assert from 'node:assert/strict';
import { toCyrillic, verbatim, withCyrillic, pickLocale, uzText, htmlLang, intlLocale } from '../lib/market/uz-cyrl.ts';
import { supportedLocale, isUzbek, locales } from '../lib/market/i18n.ts';

test('Uzbek letters map to Cyrillic', () => {
  assert.equal(toCyrillic('O‘zbekiston bo‘ylab yetkazib berish'), 'Ўзбекистон бўйлаб етказиб бериш');
  assert.equal(toCyrillic('G‘alla, ma’lumot'), 'Ғалла, маълумот');
  assert.equal(toCyrillic('Choy va shokolad'), 'Чой ва шоколад');
  assert.equal(toCyrillic('yo‘l, Yangi yil'), 'йўл, Янги йил');
  assert.equal(toCyrillic('Elektron'), 'Электрон');
});

test('brands keep Latin, their Uzbek suffix and the words around them do not', () => {
  assert.equal(toCyrillic('Biz cookie-fayllardan foydalanamiz'), 'Биз cookie-файллардан фойдаланамиз');
  assert.equal(toCyrillic('eBay’dagi rasmiy adidas do‘koni'), 'eBay’даги расмий adidas дўкони');
  assert.equal(toCyrillic('iHerb’dan, Atlasda'), 'iHerb’дан, Atlasда');
  assert.equal(toCyrillic('eBay va iHerb'), 'eBay ва iHerb');
});

test('loanwords keep the soft sign and hard forms', () => {
  assert.equal(toCyrillic('Profil, profilda'), 'Профиль, профильда');
  assert.equal(toCyrillic('Sentabr, 1-sentabrdagi'), 'Сентябрь, 1-сентябрьдаги');
  assert.equal(toCyrillic('Kompyuter, kuryer'), 'Компьютер, курьер');
  assert.equal(toCyrillic('aksiya'), 'акция');
  // Audit 8.12.2026: the footer read «Дастур литсензиялари».
  assert.equal(toCyrillic('Dastur litsenziyalari'), 'Дастур лицензиялари');
  assert.equal(toCyrillic('Litsenziya va bildirishnomalar'), 'Лицензия ва билдиришномалар');
});

test('brands, codes, placeholders, URLs and e-mails stay Latin', () => {
  assert.equal(toCyrillic('Zara buyurtmasi ATL-123'), 'Zara буюртмаси ATL-123');
  assert.equal(toCyrillic('Narx 25 USD'), 'Нарх 25 USD');
  assert.equal(toCyrillic('{count} ta xabar'), '{count} та хабар');
  assert.equal(toCyrillic('pochta: test@example.com'), 'почта: test@example.com');
  assert.equal(toCyrillic('https://atlasmarket.uz/orders'), 'https://atlasmarket.uz/orders');
  assert.equal(toCyrillic('AQSH va BAA'), 'АҚШ ва БАА');
});

test('brands keep Latin before an Uzbek ending; look-alike words do not', () => {
  assert.equal(toCyrillic('Atlasda saqlandi'), 'Atlasда сақланди');
  assert.equal(toCyrillic('Telegram’ga yozing'), 'Telegram’га ёзинг');
  assert.equal(toCyrillic('zarar, Temur'), 'зарар, Темур');
});

test('verbatim values are not transliterated', () => {
  assert.equal(toCyrillic(`${verbatim('Nike Air shoes')} mahsuloti`), 'Nike Air shoes маҳсулоти');
});

test('derived dictionaries and helpers', () => {
  const dict = withCyrillic({ ru: { hi: 'Привет', n: (name) => `Salom, ${name}` }, uz: { hi: 'Salom', n: (name) => `Salom, ${name}` }, en: { hi: 'Hi', n: (name) => `Hi, ${name}` } });
  assert.equal(dict.oz.hi, 'Салом');
  assert.equal(dict.oz.n('Bobur'), 'Салом, Bobur', 'function arguments are user data');
  assert.equal(pickLocale({ ru: 'а', uz: 'xabar', en: 'b' }, 'oz'), 'хабар');
  assert.equal(uzText('uz', 'xabar'), 'xabar');
  assert.equal(uzText('oz', 'xabar'), 'хабар');
  assert.equal(htmlLang('oz'), 'uz-Cyrl');
  assert.equal(intlLocale('oz'), 'uz-Cyrl-UZ');
  assert.equal(supportedLocale('oz'), 'oz');
  assert.ok(isUzbek('oz') && isUzbek('uz') && !isUzbek('ru'));
  assert.deepEqual([...locales].sort(), ['en', 'oz', 'ru', 'uz']);
});

// Audit 8.12.2026: the "from" suffix on a catalog card with a price range ($17 dan) is Cyrillic in Uzbek Cyrillic.
test('the catalog card writes the price-from suffix in the visitor\'s script', async () => {
  assert.equal(uzText('oz', ' dan'), ' дан');
  assert.equal(uzText('uz', ' dan'), ' dan');
  const { readFileSync } = await import('node:fs');
  const card = readFileSync(new URL('../app/catalog-card.tsx', import.meta.url), 'utf8');
  assert.match(card, /\?uzText\(locale,' dan'\):''\)/);
  assert.doesNotMatch(card, /\?' dan':''/);
});

// Audit 8.12.2026: "/kg" (and any "x/y") stayed Latin because every "/…" was kept as a path.
test('a unit or an x/y pair after a slash is transliterated; site paths, commands and domains keep Latin', () => {
  assert.equal(toCyrillic('/kg'), '/кг');
  assert.equal(toCyrillic('$15,98/kg'), '$15,98/кг');
  assert.equal(toCyrillic('1 kg narxi, $2/kg'), '1 кг нархи, $2/кг');
  assert.equal(toCyrillic('xarid/qaytarish'), 'харид/қайтариш');
  assert.equal(toCyrillic('Oyiga $200/oy'), 'Ойига $200/ой');
  // A rate passed to a copy function is shielded, the unit after it is not.
  const perKg = withCyrillic({ ru: { perKg: (rate) => `${rate}/kg` }, uz: { perKg: (rate) => `${rate}/kg` }, en: { perKg: (rate) => `${rate}/kg` } });
  assert.equal(perKg.oz.perKg('$13,98'), '$13,98/кг');
  // Paths, bot commands and domains with a path stay as written.
  assert.equal(toCyrillic('Telegram botda /stop buyrug‘i'), 'Telegram ботда /stop буйруғи');
  assert.equal(toCyrillic('/account/settings sahifasi'), '/account/settings саҳифаси');
  assert.equal(toCyrillic('Buyurtmalar (/orders)'), 'Буюртмалар (/orders)');
  assert.equal(toCyrillic('/orders'), '/orders');
  assert.equal(toCyrillic('ebay.com/str/adidas sahifasi'), 'ebay.com/str/adidas саҳифаси');
  assert.equal(toCyrillic('atlasmarket.uz/delivery'), 'atlasmarket.uz/delivery');
  assert.equal(toCyrillic('https://atlasmarket.uz/orders?tab=all'), 'https://atlasmarket.uz/orders?tab=all');
  assert.equal(toCyrillic('/login?return=/cart'), '/login?return=/cart');
  assert.equal(toCyrillic('nike.com/t/…/CW2288-111 havolasi'), 'nike.com/t/…/CW2288-111 ҳаволаси');
});
