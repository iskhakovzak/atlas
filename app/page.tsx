import Marketplace from './marketplace';
import { HomeCatalog } from './home-catalog';
import type { Metadata } from 'next';
import { pageLocale } from './page-locale';
import { publicMetadata } from './route-metadata';
import { preconnect, preload } from 'react-dom';
import { loadPublicCatalogList } from '@/lib/market/public-catalog-server';
import { homeCatalogPreview, homeRailLeadPhoto, homeRailPhotoOrigins, type HomeCatalogPreview } from '@/lib/market/catalog-teaser';
// The home page's own styles (app/styles/home-only.css): the build links them with the page's CSS, so other pages do
// not load them (tests/css-split.test.mjs).
import './styles/home-only.css';
// The rail's cards come in the server's HTML (11.12.2026), so their styles are linked with the page; the rail's chunk
// finds the same file already linked and does not fetch it again (vite.config.ts, catalog-cards group).
import './styles/catalog-cards.css';

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { lang } = await searchParams;
  return publicMetadata('home', typeof lang === 'string' ? lang : undefined, await pageLocale());
}

// The rail's products come with the page (11.12.2026): no request after hydration waits for them (a round trip, about
// 0.3–0.4 s from Tashkent), and the browser connects to the stores' photo servers while the page loads (Lighthouse:
// ~0.46 s on a phone, the first rail photo being the phone's largest paint). Without them the page asks as before.
async function homePreview(): Promise<HomeCatalogPreview | null> {
  try { const { products, pricing } = await loadPublicCatalogList(); return homeCatalogPreview(products, pricing); } catch { return null; }
}

export default async function Page() {
  const preview = await homePreview();
  for (const origin of homeRailPhotoOrigins(preview)) preconnect(origin);
  // On a phone the first rail photo is the largest paint, and its card renders only after hydration: the page asks for
  // the very file the card's <img> picks (same srcset, sizes and referrer policy), so it is there when the card arrives.
  const lead = homeRailLeadPhoto(preview);
  if (lead) preload(lead.href, { as: 'image', imageSrcSet: lead.imageSrcSet, imageSizes: lead.imageSizes, fetchPriority: 'high', referrerPolicy: 'no-referrer' });
  return <Marketplace view="catalog"><HomeCatalog initialPreview={preview}/></Marketplace>;
}
