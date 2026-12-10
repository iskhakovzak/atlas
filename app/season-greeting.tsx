'use client';

import { ArrowRight, Gift, Snowflake } from 'lucide-react';
import Link from '@/components/site-link';
import { formatSum } from '@/lib/market/format';
import type { Locale } from '@/lib/market/i18n';
import { seasonGiftBudget, seasonGiftLinks } from '@/lib/market/season';
import { withCyrillic } from '@/lib/market/uz-cyrl';
import { useSeason } from './season-context';

// The New Year season on the home page (lib/market/season.ts, 10 December – 14 January): a greeting over the headline,
// snow behind the first screen and a gift card after it. The header's string of lights is CSS (app/ambient.css).
// Nothing here promises a delivery date: the card says holidays slow stores and warehouses down.

const copy = /*@__PURE__*/withCyrillic({
  ru: {
    greeting: (year: number, before: boolean) => before ? `С наступающим ${year} годом` : `С Новым ${year} годом`,
    title: 'Новогодние подарки из-за рубежа',
    text: 'В магазинах США и Европы праздничные распродажи. Заказывайте подарки заранее: в праздники магазины и склады отправляют посылки дольше обычного.',
    under: (sum: string) => `Подарки до ${sum}`,
    deals: 'Скидки от 30 %',
  },
  uz: {
    greeting: (year: number) => `Yangi ${year}-yil muborak!`,
    title: 'Chet eldan Yangi yil sovg‘alari',
    text: 'AQSh va Yevropa do‘konlarida bayram chegirmalari. Sovg‘alarni oldindan buyurtma qiling: bayramlarda do‘konlar va omborlar jo‘natmalarni odatdagidan sekinroq yuboradi.',
    under: (sum: string) => `${sum} gacha sovg‘alar`,
    deals: '30 % dan chegirmalar',
  },
  en: {
    greeting: (year: number) => `Happy New Year ${year}`,
    title: 'New Year gifts from abroad',
    text: 'Holiday sales are on in US and European stores. Order gifts early: over the holidays, stores and warehouses ship more slowly than usual.',
    under: (sum: string) => `Gifts under ${sum}`,
    deals: 'Deals from 30% off',
  },
});

export function SeasonGreeting({ locale }: { locale: Locale }) {
  const season = useSeason();
  if (!season) return null;
  return <p className="season-pill"><Snowflake size={14} aria-hidden="true"/>{copy[locale].greeting(season.year, season.before)}</p>;
}

/** Slow snow behind the first screen of the home page: CSS only, still under reduced motion. */
export function SeasonSnow() {
  return useSeason() ? <div className="season-snow" aria-hidden="true"/> : null;
}

export function SeasonGifts({ locale }: { locale: Locale }) {
  const season = useSeason();
  if (!season) return null;
  const c = copy[locale];
  return <section className="season-gifts" aria-labelledby="season-gifts-title">
    <span className="season-gifts-icon" aria-hidden="true"><Gift size={24}/></span>
    <div className="season-gifts-text">
      <h2 id="season-gifts-title">{c.title}</h2>
      <p>{c.text}</p>
    </div>
    <div className="season-gifts-links">
      <Link className="btn secondary" href={seasonGiftLinks.budget}>{c.under(formatSum(seasonGiftBudget, locale))}<ArrowRight size={16} aria-hidden="true"/></Link>
      <Link className="btn secondary" href={seasonGiftLinks.deals}>{c.deals}<ArrowRight size={16} aria-hidden="true"/></Link>
    </div>
  </section>;
}
