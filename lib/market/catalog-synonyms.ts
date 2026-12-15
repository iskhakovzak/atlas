import type { Locale } from './i18n.ts';
import { brandForHost, storefrontLabel } from './store-brands.ts';
import { facetValueLabel, type CatalogFacets, type FacetKey } from './catalog-facets.ts';

/**
 * Catalog search in the customer's own words: category synonyms in Russian, Uzbek and English,
 * Russian spellings of brand and store names ("найк" → Nike) and a plain Cyrillic → Latin
 * transliteration for everything the dictionary does not list ("пума" → "puma"), a word typed on the
 * wrong keyboard layout ("тшлу" → "nike") and, from five letters, a typo or two ("adiads" → "adidas").
 * Pure; the catalog query passes the extra words through `CatalogContext.words`.
 */

/** Words customers type for a catalog category, in all three languages (lower case). */
export const categorySynonyms: Record<string, string[]> = {
  'Обувь': ['обувь', 'кроссовки', 'кеды', 'ботинки', 'sneakers', 'shoes', 'poyabzal', 'krossovka'],
  'Одежда': ['одежда', 'худи', 'футболка', 'джинсы', 'clothing', 'hoodie', 'kiyim'],
  'Электроника': ['техника', 'электроника', 'гаджет', 'electronics', 'telefon', 'texnika'],
  'Красота и уход': ['косметика', 'уход', 'парфюм', 'beauty', 'cosmetics', 'kosmetika'],
  'Дом и быт': ['дом', 'кухня', 'home'],
  'Аксессуары': ['аксессуары', 'сумка', 'accessories'],
  'Спорт': ['спорт', 'sport'],
};

/**
 * Everyday words for a product type beyond its filter label (owner, 15.12.2026: «поиск по смыслу»): singular and
 * colloquial Russian, Uzbek Latin spellings without the turned comma, English. The catalog's names are the stores'
 * English titles ("adidas men M C CUSHIONED 3 3-PACK QUARTER"), so «носки» or «paypoq» find socks only through these.
 */
export const typeSynonyms: Record<string, string[]> = {
  sneakers: ['кроссовки', 'кроссовок', 'кеды', 'кросы', 'krossovka', 'krossovkalar', 'krasovka', 'kedi', 'trainers', 'running shoes'],
  cleats: ['бутсы', 'бутсы футбольные', 'сороконожки', 'butsa', 'butsalar', 'football boots', 'soccer cleats'],
  slides: ['шлёпанцы', 'шлепанцы', 'шлепки', 'сланцы', 'сандалии', 'тапочки', 'shippak', 'shippaklar', 'sandal', 'sandals', 'flip flops'],
  boots: ['ботинки', 'сапоги', 'botinka', 'etik', 'etiklar'],
  tshirts: ['футболка', 'футболки', 'поло', 'futbolka', 'futbolkalar', 'tee', 't-shirt', 'polo'],
  tanks: ['майка', 'майки', 'топ', 'mayka', 'tank top'],
  shirts: ['рубашка', 'лонгслив', 'koylak', "ko'ylak", 'longsliv', 'long sleeve'],
  jerseys: ['форма', 'джерси', 'футбольная форма', 'forma', 'jersi', 'kit'],
  hoodies: ['худи', 'толстовка', 'свитшот', 'кофта', 'xudi', 'hudi', 'kofta', 'sweatshirt'],
  sweaters: ['свитер', 'кардиган', 'sviter', 'kardigan', 'jumper'],
  jackets: ['куртка', 'ветровка', 'олимпийка', 'kurtka', 'olimpiyka', 'jacket', 'windbreaker', 'track jacket'],
  coats: ['пуховик', 'пальто', 'парка', 'puxovik', 'puhovik', 'palto', 'puffer', 'down jacket', 'parka'],
  pants: ['брюки', 'штаны', 'джоггеры', 'спортивки', 'shim', 'shimlar', 'shtan', 'jogger', 'joggers', 'trousers', 'track pants'],
  jeans: ['джинсы', 'jinsi', 'denim'],
  shorts: ['шорты', 'шортики', 'shorti', 'shortik'],
  leggings: ['леггинсы', 'лосины', 'тайтсы', 'leggins', 'losin', 'tights'],
  skirts: ['юбка', 'yubka'],
  dresses: ['платье', "ko'ylak", 'libos', 'dress'],
  sets: ['костюм', 'спортивный костюм', 'комплект', 'kostyum', "to'plam", 'tracksuit', 'set'],
  underwear: ['трусы', 'боксеры', 'бельё', 'белье', 'trusik', 'boxers', 'briefs'],
  bras: ['бра', 'бюстгальтер', 'спортивный топ', 'sports bra'],
  socks: ['носки', 'носок', 'носочки', 'paypoq', 'paypoqlar', 'noski'],
  caps: ['кепка', 'бейсболка', 'панама', 'kepka', 'panama', 'cap', 'hat'],
  beanies: ['шапка', 'шапочка', 'shapka', 'beanie'],
  gloves: ['перчатки', "qo'lqop", 'qolqop', 'gloves'],
  scarves: ['шарф', 'sharf', 'scarf'],
  belts: ['ремень', 'пояс', 'kamar', 'belt'],
  bags: ['сумка', 'сумочка', 'sumka', 'bag'],
  backpacks: ['рюкзак', 'портфель', 'ryukzak', 'portfel', 'backpack'],
  'shin-guards': ['щитки', 'shitki', 'shin pads'],
  balls: ['мяч', "to'p", 'ball'],
};

/** Words for whom a product is ("мужские кроссовки", "ayollar uchun"): the filter label is a noun ("Мужское"). */
export const departmentSynonyms: Record<string, string[]> = {
  men: ['мужские', 'мужской', 'мужская', 'для мужчин', 'erkak', 'erkaklar', 'erkaklar uchun', "men's"],
  women: ['женские', 'женский', 'женская', 'для женщин', 'ayol', 'ayollar', 'ayollar uchun', "women's"],
  kids: ['детские', 'детский', 'детская', 'для детей', 'ребенку', 'bolalar', 'bola', 'bolalar uchun', 'children'],
  baby: ['малышам', 'для малышей', 'chaqaloq', 'chaqaloqlar'],
  unisex: ['унисекс', 'uniseks'],
};

/** Facets whose filter labels (in all three languages) are search words for a product. */
const labelledFacets: FacetKey[] = ['type', 'department', 'sport', 'material', 'fit', 'sleeve', 'closure'];
/** The words a product's facets add: their labels in Russian, Uzbek and English and the everyday synonyms. */
function facetWords(facets: Partial<CatalogFacets> | undefined): string[] {
  if (!facets || typeof facets !== 'object') return [];
  const words: string[] = [];
  const add = (key: FacetKey, value: string) => { for (const locale of ['ru', 'uz', 'en'] as const) words.push(normalizeSearch(facetValueLabel(key, value, locale))); };
  for (const key of labelledFacets) {
    const value = (facets as Record<string, unknown>)[key];
    if (typeof value === 'string' && value) add(key, value);
  }
  for (const color of Array.isArray(facets.colors) ? facets.colors : []) if (typeof color === 'string') add('color', color);
  if (typeof facets.type === 'string') words.push(...(typeSynonyms[facets.type] ?? []));
  if (typeof facets.department === 'string') words.push(...(departmentSynonyms[facets.department] ?? []));
  return words;
}

/** The categories' own names among their synonyms (the rest are type words: «кроссовки», «худи», «телефон»). */
const categoryNames = new Set(['обувь', 'poyabzal', 'shoes', 'одежда', 'kiyim', 'clothing', 'техника', 'электроника', 'electronics', 'texnika',
  'косметика', 'уход', 'beauty', 'cosmetics', 'kosmetika', 'дом', 'home', 'аксессуары', 'accessories', 'спорт', 'sport']);

/** Russian spellings of brand and store names → the Latin name as the store writes it (lower case). */
export const brandAliases: [cyrillic: string, latin: string][] = [
  ['найк', 'nike'], ['адидас', 'adidas'], ['зара', 'zara'], ['эпл', 'apple'], ['эппл', 'apple'], ['самсунг', 'samsung'],
  ['нью бэланс', 'new balance'], ['нью баланс', 'new balance'], ['виктория сикрет', "victoria's secret"],
  ['амазон', 'amazon'], ['ибей', 'ebay'], ['ебей', 'ebay'], ['таргет', 'target'], ['волмарт', 'walmart'], ['сефора', 'sephora'],
  ['айхерб', 'iherb'], ['манго', 'mango'], ['юникло', 'uniqlo'], ['пума', 'puma'], ['рибок', 'reebok'], ['конверс', 'converse'],
  ['ванс', 'vans'], ['левис', "levi's"], ['лего', 'lego'], ['анкер', 'anker'], ['меррелл', 'merrell'], ['брукс', 'brooks'],
  ['асикс', 'asics'], ['хока', 'hoka'], ['крокс', 'crocs'], ['угг', 'ugg'], ['тимберленд', 'timberland'], ['саломон', 'salomon'],
  ['скечерс', 'skechers'], ['сони', 'sony'], ['дайсон', 'dyson'], ['сяоми', 'xiaomi'], ['икея', 'ikea'], ['лакост', 'lacoste'],
  ['гуччи', 'gucci'], ['прада', 'prada'], ['диор', 'dior'], ['шанель', 'chanel'], ['луи виттон', 'louis vuitton'],
  ['гэп', 'gap'], ['колумбия', 'columbia'], ['патагония', 'patagonia'], ['андер армор', 'under armour'],
];

const cyrillicToLatin: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

/** A search string as compared: lower case, "ё" as "е", one kind of apostrophe, single spaces. */
export function normalizeSearch(q: string): string {
  return q.toLocaleLowerCase().replace(/ё/g, 'е').replace(/[’‘ʼ`´]/g, "'").replace(/\s+/g, ' ').trim();
}

/** Plain Cyrillic → Latin transliteration of a normalized string; Latin letters and digits pass through. */
export function transliterate(ru: string): string {
  return normalizeSearch(ru).replace(/[а-яёўқғҳ]/g, (letter) => cyrillicToLatin[letter] ?? letter);
}

/** Letters and digits only, so the host "victoriassecret.com" matches "victoria's secret". */
const squash = (text: string) => text.replace(/[^a-z0-9а-яё]+/g, '');
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The Latin name as whole words in the text: "gap" never matches "megapixel", "ugg" never "rugged". */
const hasWord = (text: string, word: string) => new RegExp(`(^|[^a-z0-9])${escapeRegExp(word)}(?![a-z0-9])`).test(text);

/** One product's words per language, kept while the product object lives: the search runs on every keystroke. */
const wordCache = new WeakMap<object, Map<string, string>>();

/**
 * Extra words the search should match for a product: category synonyms, the Russian spellings of
 * its brand and store, the localized store label ("Amazon · Germany") and its facets in three languages with
 * everyday synonyms («носки», «kurtka», «мужские»). Lower case, space separated.
 */
export function searchWords(item: { product: { name: string; brand: string; category: string; facets?: Partial<CatalogFacets> }; store: string }, locale: Locale = 'ru'): string {
  const cached = wordCache.get(item.product)?.get(item.store + '|' + locale);
  if (cached !== undefined) return cached;
  const result = buildSearchWords(item, locale);
  const perProduct = wordCache.get(item.product) ?? new Map<string, string>();
  perProduct.set(item.store + '|' + locale, result);
  wordCache.set(item.product, perProduct);
  return result;
}

function buildSearchWords(item: { product: { name: string; brand: string; category: string; facets?: Partial<CatalogFacets> }; store: string }, locale: Locale): string {
  const label = brandForHost(item.store) ? storefrontLabel(item.store, locale) : '';
  const own = normalizeSearch([item.product.name, item.product.brand, label].join(' '));
  // The store host has no word breaks ("newbalance.com"), so it is compared squashed; the text by whole words.
  const host = squash(normalizeSearch(item.store));
  // A product with a known type takes only the category's own name in three languages, never the type words listed
  // under the category («худи» under «Одежда» made every one of 330 clothing items match «худи»): its type words come
  // from facetWords. A product without a type keeps the whole list.
  const synonyms = categorySynonyms[item.product.category] ?? [];
  const typed = typeof item.product.facets?.type === 'string' && item.product.facets.type !== '';
  const words = typed ? synonyms.filter((word) => categoryNames.has(word)) : [...synonyms];
  for (const [cyrillic, latin] of brandAliases) {
    if (hasWord(own, latin) || host.includes(squash(latin))) words.push(cyrillic);
  }
  if (label) words.push(normalizeSearch(label));
  words.push(...facetWords(item.product.facets));
  return [...new Set(words)].join(' ');
}

// The same physical keys on the Russian ЙЦУКЕН and the US QWERTY layouts.
const russianKeys = 'йцукенгшщзхъфывапролджэячсмитьбюё';
const latinKeys = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const keyToLatin = new Map([...russianKeys].map((key, i) => [key, latinKeys[i]]));
const keyToRussian = new Map([...latinKeys].map((key, i) => [key, russianKeys[i]]));

/**
 * The word as it was meant when typed with the wrong keyboard layout: "тшлу" → "nike",
 * "rhjccjdrb" → "кроссовки". Undefined when the word has no letters on the other layout.
 */
export function switchLayout(word: string): string | undefined {
  const toLatin = /[а-яё]/.test(word), map = toLatin ? keyToLatin : keyToRussian;
  if (!toLatin && !/[a-z]/.test(word)) return undefined;
  const switched = [...word].map((key) => map.get(key) ?? key).join('');
  return switched === word ? undefined : switched;
}

/** Edits allowed for a mistyped word: none below five letters, then one, and two from eight letters. */
const typoBudget = (length: number) => (length < 5 ? 0 : length < 8 ? 1 : 2);

/** Optimal-string-alignment distance (insert, delete, replace, swap of neighbours), stopping early above `max`. */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [], previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    before = previous;
    previous = row;
  }
  return previous[b.length];
}

/** A word of the text within the typo budget of the query word ("adiads" → "adidas", "кросовки" → "кроссовки"). */
function closeWord(text: string, word: string): boolean {
  const budget = typoBudget(word.length);
  if (!budget || /\s/.test(word)) return false;
  return text.split(/[^a-z0-9а-яёўқғҳ']+/).some((token) => token.length >= 4 && editDistance(token, word, budget) <= budget);
}

/**
 * Whether one normalized query word occurs in the normalized text: as typed, transliterated (from three letters),
 * typed on the other keyboard layout, or, for longer words, with a typo or two.
 */
export function wordMatches(text: string, word: string): boolean {
  if (text.includes(word)) return true;
  if (word.length < 3) return false;
  const latin = transliterate(word);
  if (latin !== word && text.includes(latin)) return true;
  const switched = switchLayout(word);
  if (switched && (text.includes(switched) || text.includes(transliterate(switched)))) return true;
  return closeWord(text, word) || (latin !== word && closeWord(text, latin));
}
