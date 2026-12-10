'use client';

import { useEffect, useMemo } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import Link from '@/components/site-link';
import type { Locale } from '@/lib/market/i18n';
import { catalogSearchFor, storeNamedIn } from '@/lib/market/shared-link';
import { useMarket } from '@/lib/market/store';
import { storeBrands, storefrontUrl } from '@/lib/market/store-brands';
import { withCyrillic } from '@/lib/market/uz-cyrl';
import { StoreLogo } from './store-logo';

// Words typed where a store link belongs («кроссовки nike»), on the home page and on /order-by-link: usually a product
// someone wants. Under the error, the store's own site when the words name one, and Atlas's catalog once it has a match.
// A page that holds no catalog yet (the home page has only its rail) fetches it here; the offer appears when it comes.
const copy = /*@__PURE__*/withCyrillic({
  ru: { notLink: 'Это не ссылка на товар. Откройте товар в магазине, скопируйте адрес страницы и вставьте сюда.', searchCatalog: (q: string) => `Найти «${q}» в каталоге Atlas`, openStoreNamed: (store: string) => `Открыть ${store}`, openStore: 'откроется в новой вкладке' },
  uz: { notLink: 'Bu tovar havolasi emas. Tovarni do‘konda oching, sahifa manzilini nusxalab, shu yerga qo‘ying.', searchCatalog: (q: string) => `Atlas katalogida qidirish: «${q}»`, openStoreNamed: (store: string) => `${store} saytini ochish`, openStore: 'yangi oynada ochiladi' },
  en: { notLink: 'That’s not a product link. Open the item in the store, copy the page address and paste it here.', searchCatalog: (q: string) => `Search the Atlas catalog for “${q}”`, openStoreNamed: (store: string) => `Open ${store}`, openStore: 'opens in a new tab' },
});

/** The error for words in a link field (not for a broken link: that one says a link starts with https://). */
export const wordsNotLink = (locale: Locale) => copy[locale].notLink;

/** `onLeave`: a sheet that has to close when the catalog opens (app/link-sheet.tsx). */
export function WordsHelp({ text, locale, onLeave }: { text: string; locale: Locale; onLeave?: () => void }) {
  const { catalogProducts, loadCatalog } = useMarket();
  const c = copy[locale];
  useEffect(() => { if (!catalogProducts.length) void loadCatalog(); }, [catalogProducts.length, loadCatalog]);
  const store = useMemo(() => storeNamedIn(text, storeBrands), [text]);
  const search = useMemo(() => catalogSearchFor(text, catalogProducts, locale), [text, catalogProducts, locale]);
  if (!store && !search) return null;
  return <div className="words-help">
    {store && <a className="btn secondary" href={storefrontUrl(store)} target="_blank" rel="noopener noreferrer"><StoreLogo brand={store} size={18} />{c.openStoreNamed(store.name)}<ArrowUpRight size={16} aria-hidden="true" /><span className="sr-only"> ({c.openStore})</span></a>}
    {search && <Link className="btn secondary" href={'/catalog?q=' + encodeURIComponent(search)} onClick={onLeave}><Search size={16} aria-hidden="true" />{c.searchCatalog(search)}</Link>}
  </div>;
}
