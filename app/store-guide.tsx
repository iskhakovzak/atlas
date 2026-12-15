import type { Locale } from '@/lib/market/i18n';
import { storeGuides, type StoreGuideText } from '@/lib/market/store-guides';
import { deep, verbatim, withCyrillic } from '@/lib/market/uz-cyrl';
import { faqPage } from '@/lib/seo/structured-data';
import { JsonLd } from './json-ld';

// A buying guide on a popular store's page (owner, 15.12.2026: «гиды с самых популярных и лучших магазинов», from the
// Pochtoy review): the brand's sizes and fit, what to check before ordering, common mistakes, when it is cheaper and
// questions with answers (also FAQPage data). A server component: only this store's guide in the page's language goes
// to the browser, never the whole dictionary (lib/market/store-guides.ts).

const copy = /*@__PURE__*/withCyrillic({
  ru: {
    title: (name: string) => `${name} через Atlas: что знать перед заказом`,
    fit: 'Размеры и посадка', before: 'Перед заказом', mistakes: 'Частые ошибки', cheaper: 'Когда дешевле', faq: 'Вопросы и ответы',
  },
  uz: {
    title: (name: string) => `${name} Atlas orqali: buyurtmadan oldin nimani bilish kerak`,
    fit: 'O‘lcham va bichim', before: 'Buyurtmadan oldin', mistakes: 'Ko‘p uchraydigan xatolar', cheaper: 'Qachon arzonroq', faq: 'Savol va javoblar',
  },
  en: {
    title: (name: string) => `${name} through Atlas: what to know before you order`,
    fit: 'Sizes and fit', before: 'Before you order', mistakes: 'Common mistakes', cheaper: 'When it is cheaper', faq: 'Questions and answers',
  },
});

/**
 * Size and model codes stay Latin in Uzbek Cyrillic: US, EU, CM, letter sizes, New Balance widths (B, D, 2E, 4E, 2A) and
 * model versions (v13). Without this the transliteration would print «Б, Д, 2Э».
 */
const sizeCodes = /\b(?:US|EU|UK|CM|XXS|XS|XL|XXL|3XL|v\d+|\d?[A-E])\b/g;
const keepCodes = (text: StoreGuideText): StoreGuideText => {
  const mark = (value: string) => value.replace(sizeCodes, (code) => verbatim(code));
  return { ...text, lead: mark(text.lead), fit: text.fit.map(mark), before: text.before.map(mark), mistakes: text.mistakes.map(mark),
    cheaper: text.cheaper.map(mark), faq: text.faq.map((item) => ({ q: mark(item.q), a: mark(item.a) })) };
};

/** The store's guide in a language (Uzbek Cyrillic from the Latin text), or undefined for a store without one. */
export function storeGuideFor(slug: string, locale: Locale): StoreGuideText | undefined {
  const guide = storeGuides[slug];
  if (!guide) return undefined;
  return locale === 'oz' ? deep(keepCodes(guide.uz)) : guide[locale];
}

const blockKeys = ['fit', 'before', 'mistakes', 'cheaper'] as const;

export function StoreGuide({ slug, name, locale }: { slug: string; name: string; locale: Locale }) {
  const guide = storeGuideFor(slug, locale);
  if (!guide) return null;
  const c = copy[locale];
  // A block with nothing to say (sizes at iHerb or Sephora) is left out.
  const blocks = blockKeys.filter((key) => guide[key].length > 0);
  return <section className="store-guide" aria-labelledby="store-guide-title">
    <h2 id="store-guide-title">{c.title(name)}</h2>
    <p className="store-guide-lead">{guide.lead}</p>
    <div className="store-guide-grid">{blocks.map((key) => <section key={key} className="store-guide-card" data-kind={key} aria-labelledby={`store-guide-${key}`}>
      <h3 id={`store-guide-${key}`}>{c[key]}</h3>
      <ul>{guide[key].map((item) => <li key={item}>{item}</li>)}</ul>
    </section>)}</div>
    {guide.faq.length > 0 && <>
      <h3 className="store-guide-faq-title">{c.faq}</h3>
      <JsonLd data={faqPage(guide.faq)} />
      {/* The home page's question list (app/home.css), one answer open at a time. */}
      <div className="home-faq store-guide-faq">{guide.faq.map((item) => <details key={item.q} name="store-guide-faq"><summary>{item.q}</summary><div><p>{item.a}</p></div></details>)}</div>
    </>}
  </section>;
}
