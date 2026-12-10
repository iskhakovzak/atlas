// Storefront seasons (owner, 10.12.2026: «новогоднюю версию на сайте»). The server reads the date once per page and
// hands the result to the browser (app/season-context.tsx), so the page is drawn the same on both sides and the season
// ends by itself: nothing to remove after the holidays.

/** What the pages draw during the New Year season. */
export type SeasonInfo = { kind: 'new-year'; year: number; before: boolean };

const tashkentOffsetMs = 5 * 3_600_000;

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
  if (month === 11 && day >= 10) return { kind: 'new-year', year: tashkent.getUTCFullYear() + 1, before: true };
  if (month === 0 && day <= 14) return { kind: 'new-year', year: tashkent.getUTCFullYear(), before: false };
  return null;
}
