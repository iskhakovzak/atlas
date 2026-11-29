import type { TextLocale } from './i18n.ts';

// Business facts for the home page and footer. The owner fills them in the admin panel
// (app/site-content-admin.tsx → POST /api/site-content → market_settings 'site-content'); the
// constant below is the code default merged under the stored document (lib/market/site-content-schema.ts).
// An empty value hides its block in production builds (dev builds show a placeholder),
// so the site never shows invented contacts, reviews, delivery times or payment methods.
export type DeliveryRegion = 'us' | 'uk' | 'cn' | 'de' | 'it' | 'es';
export type PaymentMethod = 'click' | 'payme' | 'uzcard' | 'humo' | 'visa' | 'mastercard' | 'crypto';
export type Review = { name: string; city?: string; text: Record<TextLocale, string>; /** The customer agreed to publication (required by the admin form). */ consent?: true };
export type ParcelPhoto = { src: string; alt: Record<TextLocale, string> };

export type SiteContent = {
  contacts: {
    /** Support bot username without @ (not the login bot). */
    telegramSupport: string | null;
    /** Channel username without @. */
    telegramChannel: string | null;
    /** Phone in international format, e.g. +998901234567. */
    phone: string | null;
    /** Instagram username without @. */
    instagram: string | null;
    /** Support mailbox shown on /support; null until the owner has one. */
    supportEmail: string | null;
    /** Support working hours as the owner writes them ("Du–Sha 9:00–18:00"); null hides the line. */
    supportHours: Record<TextLocale, string> | null;
    pickupAddress: Record<TextLocale, string> | null;
  };
  legal: { entityName: string | null; inn: string | null; address: Record<TextLocale, string> | null };
  /** Store listings of the Atlas apps; null until published, so /app never shows a dead store button. */
  apps: { appStoreUrl: string | null; playStoreUrl: string | null };
  /** Approximate express delivery in business days per dispatch region; null until confirmed with the carrier. */
  deliveryDays: Record<DeliveryRegion, readonly [number, number] | null>;
  /** Approximate standard (slower, cheaper) delivery in business days per dispatch region. */
  standardDeliveryDays: Record<DeliveryRegion, readonly [number, number] | null>;
  /** Courier delivery in Tashkent, price and coverage as the owner states them; null hides the line on the home page. */
  courierNote: Record<TextLocale, string> | null;
  /** Only methods that are actually connected. Payments are simulated until a provider is live. */
  paymentMethods: PaymentMethod[];
  /** Real customer reviews only, with the customer's consent (`consent: true` is enforced on save). */
  reviews: Review[];
  /** Photos of real parcels; files go to public/. */
  parcelPhotos: ParcelPhoto[];
  /** Real count of delivered orders; simulated orders must not be counted. */
  completedOrders: number | null;
  /** Official list of goods prohibited for import, if one is published. */
  prohibitedListUrl: string | null;
};

/** Delivery days for a region and speed: the admin's setting (pricing.deliveryDays / standardDeliveryDays), else the value below. */
export function deliveryDaysFor(
  pricing: { deliveryDays?: Partial<Record<DeliveryRegion, readonly [number, number]>>; standardDeliveryDays?: Partial<Record<DeliveryRegion, readonly [number, number]>> },
  region: DeliveryRegion,
  speed: 'express' | 'standard' = 'express',
): readonly [number, number] | null {
  if (speed === 'standard') return pricing.standardDeliveryDays?.[region] ?? siteContent.standardDeliveryDays[region];
  return pricing.deliveryDays?.[region] ?? siteContent.deliveryDays[region];
}

export function instagramProfileUrl(username: string): string {
  return `https://www.instagram.com/${username}/`;
}

/** Code defaults for public business details. Published settings can provide a different handle. */
export const siteContent: SiteContent = {
  contacts: { telegramSupport: null, telegramChannel: null, phone: null, instagram: 'atlasmarket.uzb', supportEmail: null, supportHours: null, pickupAddress: null },
  legal: { entityName: null, inn: null, address: null },
  apps: { appStoreUrl: null, playStoreUrl: null },
  // Express routes and approximate times from the owner (6 October 2026): 5–9 business days from the US, 7–9 elsewhere,
  // $15.98 per kg; standard delivery is 9–14 business days at $13.98 per kg (lib/market/domain.ts).
  deliveryDays: { us: [5, 9], uk: [7, 9], cn: [7, 9], de: [7, 9], it: [7, 9], es: [7, 9] },
  standardDeliveryDays: { us: [9, 14], uk: [9, 14], cn: [9, 14], de: [9, 14], it: [9, 14], es: [9, 14] },
  courierNote: null,
  paymentMethods: [],
  reviews: [],
  parcelPhotos: [],
  completedOrders: null,
  prohibitedListUrl: null,
};
export const defaultSiteContent = siteContent;

export const paymentLabels: Record<PaymentMethod, string> = {
  click: 'Click', payme: 'Payme', uzcard: 'Uzcard', humo: 'Humo', visa: 'Visa', mastercard: 'Mastercard', crypto: 'Crypto',
};

/** Dispatch regions in table order, with the Product.country labels used by pricing overrides. */
/**
 * Dispatch countries with an Atlas tariff, in the order /delivery shows them (deliveryRegions below), then «Другая страна»:
 * the manual product form offers only these (owner, 2 November 2026). A country an import names without a tariff
 * (Франция, Япония…) shows as «Другая страна» with its name kept; the server prices it as today (the base tariff,
 * pricingForCountry) and the page says Atlas confirms the delivery cost before buying.
 */
export const otherCountry = 'Другая страна';
export function tariffCountries(): string[] { return deliveryRegions.flatMap((region) => region.countries); }
export function formCountries(): string[] { return [...tariffCountries(), otherCountry]; }
/** The option of the form's country list a stored country shows as. */
export function formCountryOption(country: string): string { return tariffCountries().includes(country) ? country : otherCountry; }
/** True when Atlas has a tariff for this dispatch country (else the delivery is an estimate to confirm). */
export function hasCountryTariff(country: string): boolean { return tariffCountries().includes(country); }

export const deliveryRegions: { id: DeliveryRegion; countries: string[] }[] = [
  { id: 'us', countries: ['США'] },
  { id: 'uk', countries: ['Великобритания'] },
  { id: 'cn', countries: ['Китай'] },
  { id: 'de', countries: ['Германия'] },
  { id: 'it', countries: ['Италия'] },
  { id: 'es', countries: ['Испания'] },
];
