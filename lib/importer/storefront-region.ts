/**
 * The country a storefront sells from, read from its address alone (owner, 8.12.2026). Customers paste one store in
 * many regional forms: a country domain (zalando.nl, adidas.co.uk, koton.com.tr), a country subdomain (de.tommy.com,
 * uk.puma.com) or a region in the path (/de-DE/, /de/de/, /en-gb/, /fr_be/, /de/). The country picks the tariff; the
 * currency is that storefront's usual one, for the hand-filled form and for checks. An imported price still takes its
 * currency from the page itself, never from this table.
 *
 * Precedence: a country domain, then a country subdomain, then the path. A generic domain (.com, .eu, .net) with no
 * region anywhere has no country here (the caller keeps its own default).
 */
export type RegionCode = 'us' | 'uk' | 'de' | 'fr' | 'it' | 'es' | 'nl' | 'be' | 'at' | 'ie' | 'ch' | 'pl' | 'se' | 'dk' | 'cz'
  | 'tr' | 'ro' | 'cn' | 'jp' | 'kr' | 'ae' | 'ca' | 'au';
export type StorefrontRegion = {code: RegionCode; country: string; currency: string; from: 'domain' | 'subdomain' | 'path'};

const regions: Record<RegionCode, {country: string; currency: string}> = {
  us: {country: 'США', currency: 'USD'}, uk: {country: 'Великобритания', currency: 'GBP'},
  de: {country: 'Германия', currency: 'EUR'}, fr: {country: 'Франция', currency: 'EUR'}, it: {country: 'Италия', currency: 'EUR'},
  es: {country: 'Испания', currency: 'EUR'}, nl: {country: 'Нидерланды', currency: 'EUR'}, be: {country: 'Бельгия', currency: 'EUR'},
  at: {country: 'Австрия', currency: 'EUR'}, ie: {country: 'Ирландия', currency: 'EUR'}, ch: {country: 'Швейцария', currency: 'CHF'},
  pl: {country: 'Польша', currency: 'PLN'}, se: {country: 'Швеция', currency: 'SEK'}, dk: {country: 'Дания', currency: 'DKK'},
  cz: {country: 'Чехия', currency: 'CZK'}, tr: {country: 'Турция', currency: 'TRY'}, ro: {country: 'Румыния', currency: 'RON'},
  cn: {country: 'Китай', currency: 'CNY'}, jp: {country: 'Япония', currency: 'JPY'}, kr: {country: 'Южная Корея', currency: 'KRW'},
  ae: {country: 'ОАЭ', currency: 'AED'}, ca: {country: 'Канада', currency: 'CAD'}, au: {country: 'Австралия', currency: 'AUD'},
};

/** Two-letter codes a path or subdomain uses for a country ("gb" and "uk" are both Britain). */
const codeOf = (value: string): RegionCode | undefined => {
  const code = value.toLowerCase();
  if (code === 'gb' || code === 'uk') return 'uk';
  return code !== 'en' && Object.hasOwn(regions, code) ? code as RegionCode : undefined;
};

// Longest first: ".com.de" (gomez.com.de) and ".co.uk" before ".de" and ".uk".
const domainSuffixes: [string, RegionCode][] = [
  ['.co.uk', 'uk'], ['.com.tr', 'tr'], ['.com.au', 'au'], ['.co.jp', 'jp'], ['.com.de', 'de'], ['.co.kr', 'kr'],
  ['.de', 'de'], ['.fr', 'fr'], ['.it', 'it'], ['.es', 'es'], ['.nl', 'nl'], ['.be', 'be'], ['.at', 'at'], ['.ie', 'ie'],
  ['.ch', 'ch'], ['.pl', 'pl'], ['.se', 'se'], ['.dk', 'dk'], ['.cz', 'cz'], ['.ro', 'ro'], ['.cn', 'cn'], ['.kr', 'kr'],
  ['.ae', 'ae'], ['.ca', 'ca'], ['.uk', 'uk'], ['.us', 'us'],
];
/** Subdomains that name a country although they are not its two-letter code. */
const namedSubdomains: Record<string, RegionCode> = {usa: 'us'};

function region(code: RegionCode, from: StorefrontRegion['from']): StorefrontRegion {
  return {code, ...regions[code], from};
}

/** The region in a path: lang-COUNTRY or lang_country (/de-DE/, /en-gb/, /fr_be/), country/lang (/de/de/, /ch/fr/), /de/. */
export function pathRegion(pathname: string): RegionCode | undefined {
  const [first = '', second = ''] = pathname.toLowerCase().split('/').filter(Boolean);
  const pair = first.match(/^([a-z]{2})[-_]([a-z]{2,3})$/);
  // lang-COUNTRY is the usual order; COUNTRY-lang (/gb-en/) when the second part is only a language.
  if (pair) return codeOf(pair[2]) ?? codeOf(pair[1]);
  if (!/^[a-z]{2}$/.test(first)) return undefined;
  return codeOf(first) ?? (first === 'en' && /^[a-z]{2}$/.test(second) ? codeOf(second) : undefined);
}

export function storefrontRegion(value: string | URL): StorefrontRegion | undefined {
  let url: URL;
  try { url = typeof value === 'string' ? new URL(value) : value; } catch { return undefined; }
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\d?\./, '');
  const domain = domainSuffixes.find(([suffix]) => host.endsWith(suffix))?.[1];
  if (domain) return region(domain, 'domain');
  const labels = host.split('.');
  // Only a host with a label before the store's own domain ("de.tommy.com", not "tommy.com"); "www.usa.philips.com" too.
  const sub = labels.length >= 3 ? labels.at(-3)! : '';
  const subCode = namedSubdomains[sub] ?? codeOf(sub);
  if (subCode) return region(subCode, 'subdomain');
  const path = pathRegion(url.pathname);
  return path ? region(path, 'path') : undefined;
}

/** The Russian country label for a region code, as Product.country stores it. */
export function regionCountry(code: RegionCode) {
  return regions[code].country;
}
