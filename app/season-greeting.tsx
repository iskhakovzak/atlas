'use client';

import { ArrowRight, Gift, Snowflake } from 'lucide-react';
import Link from '@/components/site-link';
import { formatSum } from '@/lib/market/format';
import type { Locale } from '@/lib/market/i18n';
import { defaultDeliverySpeed } from '@/lib/market/domain';
import { deliveryDaysFor } from '@/lib/market/site-content';
import { newYearReach, seasonArrival, seasonGiftBudget, seasonGiftLinks, seasonRange } from '@/lib/market/season';
import { useMarket } from '@/lib/market/store';
import { toCyrillic, withCyrillic } from '@/lib/market/uz-cyrl';
import { useSeason } from './season-context';

// The New Year season on the home page (lib/market/season.ts, 10 December – 14 January): a greeting over the headline,
// snow behind the first screen and a gift card after it. The header's string of lights is CSS (app/ambient.css).
// The card says honestly when an order placed today arrives (owner, 15.12.2026): the store's leg in the holidays and the
// tariff's express days from the US, counted from the moment the server read the season; from 26 December it is the
// after-Christmas sales card.

const copy = /*@__PURE__*/withCyrillic({
  ru: {
    greeting: (year: number, before: boolean) => before ? `С наступающим ${year} годом` : `С Новым ${year} годом`,
    title: 'Новогодние подарки из-за рубежа',
    text: {
      yes: (range: string) => `В магазинах США и Европы праздничные распродажи. Заказ сегодня приедет примерно ${range} — к Новому году успевает.`,
      maybe: (range: string) => `В магазинах США и Европы праздничные распродажи. Заказ сегодня приедет примерно ${range}: к 31 декабря — только если магазин и склад отправят быстро, в праздники они работают медленнее.`,
      no: (range: string) => `К Новому году заказ из-за рубежа уже не успеет: сегодня он приедет примерно ${range}. Зато в магазинах США и Европы праздничные распродажи.`,
    },
    afterTitle: 'Распродажи после Рождества',
    afterText: (range: string) => `В магазинах США и Европы снижают цены на зимнюю одежду, обувь и подарочные наборы. Заказ сегодня приедет примерно ${range}.`,
    under: (sum: string) => `Подарки до ${sum}`,
    deals: 'Скидки от 30 %',
  },
  uz: {
    greeting: (year: number) => `Yangi ${year}-yil muborak!`,
    title: 'Chet eldan Yangi yil sovg‘alari',
    text: {
      yes: (range: string) => `AQSh va Yevropa do‘konlarida bayram chegirmalari. Bugungi buyurtma taxminan ${range} kuni yetib keladi — Yangi yilga ulguradi.`,
      maybe: (range: string) => `AQSh va Yevropa do‘konlarida bayram chegirmalari. Bugungi buyurtma taxminan ${range} kuni yetib keladi: 31-dekabrgacha — faqat do‘kon va ombor tez jo‘natsa, bayramlarda ular sekinroq ishlaydi.`,
      no: (range: string) => `Chet eldan buyurtma Yangi yilga endi ulgurmaydi: bugun buyurtma qilsangiz, taxminan ${range} kuni yetib keladi. Ammo AQSh va Yevropa do‘konlarida bayram chegirmalari.`,
    },
    afterTitle: 'Rojdestvodan keyingi chegirmalar',
    afterText: (range: string) => `AQSh va Yevropa do‘konlarida qishki kiyim, poyabzal va sovg‘a to‘plamlari arzonlashmoqda. Bugungi buyurtma taxminan ${range} kuni yetib keladi.`,
    under: (sum: string) => `${sum} gacha sovg‘alar`,
    deals: '30 % dan chegirmalar',
  },
  en: {
    greeting: (year: number) => `Happy New Year ${year}`,
    title: 'New Year gifts from abroad',
    text: {
      yes: (range: string) => `Holiday sales are on in US and European stores. An order placed today arrives around ${range}, in time for New Year.`,
      maybe: (range: string) => `Holiday sales are on in US and European stores. An order placed today arrives around ${range}: by 31 December only if the store and the warehouse ship fast, and over the holidays they are slower.`,
      no: (range: string) => `An order from abroad will no longer make it by New Year: placed today, it arrives around ${range}. Holiday sales are on in US and European stores, though.`,
    },
    afterTitle: 'After-Christmas sales',
    afterText: (range: string) => `US and European stores are cutting prices on winter clothes, shoes and gift sets. An order placed today arrives around ${range}.`,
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
  const { pricing } = useMarket();
  if (!season) return null;
  const c = copy[locale];
  // A US order at the speed a new cart starts with (express), from the moment the server read the season.
  const days = deliveryDaysFor(pricing, 'us', defaultDeliverySpeed);
  const arrival = days ? seasonArrival(season.at, days) : null;
  const latin = arrival ? seasonRange(arrival, locale === 'oz' ? 'uz' : locale) : '';
  // The copy keeps its arguments as passed: in Uzbek Cyrillic the dates are written in Cyrillic here.
  const range = locale === 'oz' ? toCyrillic(latin) : latin;
  const title = season.afterChristmas ? c.afterTitle : c.title;
  const text = !arrival ? null : season.afterChristmas ? c.afterText(range) : c.text[newYearReach(arrival, season.year)](range);
  const budget = <Link className="btn secondary" href={seasonGiftLinks.budget}>{c.under(formatSum(seasonGiftBudget, locale))}<ArrowRight size={16} aria-hidden="true"/></Link>;
  const deals = <Link className="btn secondary" href={seasonGiftLinks.deals}>{c.deals}<ArrowRight size={16} aria-hidden="true"/></Link>;
  return <section className="season-gifts" aria-labelledby="season-gifts-title">
    <span className="season-gifts-icon" aria-hidden="true"><Gift size={24}/></span>
    <div className="season-gifts-text">
      <h2 id="season-gifts-title">{title}</h2>
      {text && <p>{text}</p>}
    </div>
    {/* After Christmas the sales lead; before it, the gifts under a budget. */}
    <div className="season-gifts-links">{season.afterChristmas ? <>{deals}{budget}</> : <>{budget}{deals}</>}</div>
  </section>;
}
