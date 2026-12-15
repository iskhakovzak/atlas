// Storefront seasons (owner, 10.12.2026: «новогоднюю версию на сайте»). The server reads the date once per page and
// hands the result to the browser (app/season-context.tsx), so the page is drawn the same on both sides and the season
// ends by itself: nothing to remove after the holidays.

/**
 * What the pages draw during the New Year season. `at` is the moment the server read it (the arrival estimate counts
 * from it on both sides); `afterChristmas` is true from 26 December, when the gift card turns into the after-Christmas
 * sales (owner, 15.12.2026, from the Pochtoy review: no promise of gifts that cannot arrive in time).
 */
export type SeasonInfo = { kind: 'new-year'; year: number; before: boolean; afterChristmas: boolean; at: number };

const tashkentOffsetMs = 5 * 3_600_000, dayMs = 86_400_000;

/** Gifts up to this delivered total, in soum (a boundary of the catalog's price bands). */
export const seasonGiftBudget = 600_000;

/** The catalog pages the gift card opens (lib/market/catalog-query.ts reads these parameters). */
export const seasonGiftLinks = {
  budget: `/catalog?price=-${seasonGiftBudget}`,
  deals: '/catalog?off=30&sort=discount',
} as const;

/**
 * The New Year season in Tashkent time: from 10 December to 14 January inclusive. `year` is the year it greets (2027
 * from 10.12.2026 to 14.01.2027); `before` is true until 1 January (Russian «С наступающим», then «С Новым годом»).
 */
export function seasonAt(now = Date.now()): SeasonInfo | null {
  const tashkent = new Date(now + tashkentOffsetMs);
  const month = tashkent.getUTCMonth(), day = tashkent.getUTCDate();
  if (month === 11 && day >= 10) return { kind: 'new-year', year: tashkent.getUTCFullYear() + 1, before: true, afterChristmas: day >= 26, at: now };
  if (month === 0 && day <= 14) return { kind: 'new-year', year: tashkent.getUTCFullYear(), before: false, afterChristmas: true, at: now };
  return null;
}

/**
 * Calendar days from the order to the store's package at the Atlas warehouse in the holidays: the purchase and the
 * store's own delivery inside its country (an estimate; stores ship slower in December). The warehouse's days to
 * Tashkent come from the tariff (site-content.ts deliveryDaysFor) and are business days.
 */
export const seasonStoreLegDays = [4, 8] as const;

/** `days` business days (Monday to Friday, Tashkent calendar) after `at`. */
function addBusinessDays(at: number, days: number) {
  let next = at, left = days;
  while (left > 0) {
    next += dayMs;
    const weekday = new Date(next + tashkentOffsetMs).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return next;
}

/** When an order placed at `at` reaches Tashkent at the earliest and at the latest, for the warehouse's day window. */
export function seasonArrival(at: number, days: readonly [number, number]): readonly [number, number] {
  return [addBusinessDays(at + seasonStoreLegDays[0] * dayMs, days[0]), addBusinessDays(at + seasonStoreLegDays[1] * dayMs, days[1])];
}

/** Whether that window ends before the New Year in Tashkent ('yes'), starts after it ('no'), or straddles it. */
export function newYearReach(arrival: readonly [number, number], year: number): 'yes' | 'maybe' | 'no' {
  const midnight = Date.UTC(year, 0, 1) - tashkentOffsetMs;
  return arrival[1] < midnight ? 'yes' : arrival[0] >= midnight ? 'no' : 'maybe';
}

const months = {
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  uz: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

/**
 * A day as the copy writes it, in Tashkent time: «5 января», «5-yanvar», «January 5». Written by hand, not with Intl,
 * so the server and the browser print the same letters (ICU builds differ on Uzbek).
 */
export function seasonDay(at: number, locale: 'ru' | 'uz' | 'en') {
  const day = new Date(at + tashkentOffsetMs), date = day.getUTCDate(), month = day.getUTCMonth();
  return locale === 'ru' ? `${date} ${months.ru[month]}` : locale === 'uz' ? `${date}-${months.uz[month]}` : `${months.en[month]} ${date}`;
}

/** The arrival window as one phrase: «29 декабря – 8 января». */
export const seasonRange = (arrival: readonly [number, number], locale: 'ru' | 'uz' | 'en') =>
  `${seasonDay(arrival[0], locale)} – ${seasonDay(arrival[1], locale)}`;
