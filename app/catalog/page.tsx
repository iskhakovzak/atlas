import Marketplace from '../marketplace';
import { CatalogView } from '../catalog-view';
import type { Metadata } from 'next';
import { cache } from 'react';
import { pageLocale } from '../page-locale';
import { initialCatalogPage } from '@/lib/market/initial-data';
import { publicMetadata } from '../route-metadata';
import { catalogQueryString, readCatalogQuery } from '@/lib/market/catalog-query';
import type {Locale} from '@/lib/market/i18n';
import {catalogPagingSeo} from '@/lib/seo/catalog-paging';
// Rules split out of the layout CSS for the routes that use them. Each is shared by several pages, so the build links it
// after this page's own CSS: a page rule that must beat one of its rules needs a more specific selector, not a later
// place (tests/css-split.test.mjs).
import '../styles/catalog-pages.css';
import '../styles/catalog-cards.css';

type Search = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const loadPage=cache((query:string,locale:Locale)=>initialCatalogPage(readCatalogQuery(query),locale));

export async function generateMetadata({ searchParams }: Search): Promise<Metadata> {
  const [params,locale]=await Promise.all([searchParams,pageLocale()]);
  const query=readCatalogQuery(params);
  const indexCandidate=catalogPagingSeo(params,true);
  const data=indexCandidate.indexable&&query.page>1?await loadPage(catalogQueryString(query),locale):null;
  const {indexable,path}=catalogPagingSeo(params,data?.range?.page===query.page&&Boolean(data?.items?.length));
  const metadata=publicMetadata('catalog',typeof params.lang==='string'?params.lang:undefined,locale,path);
  if(indexable)return metadata;
  const robots={index:false,follow:true};
  return {...metadata,robots:{...robots,googleBot:robots},alternates:{canonical:metadata.alternates?.canonical}};
}
// No whole-catalog seed here, unlike /stores (lib/market/catalog-seed.ts): inlining every product cost the mobile lab
// score (85 → 79, 14.10.2026). Render the requested page's compact cards and pager. The full feed still loads once.
export default async function Page({ searchParams }: Search) {
  const [params,locale] = await Promise.all([searchParams,pageLocale()]);
  const initial = readCatalogQuery(params);
  const firstPage = await loadPage(catalogQueryString(initial),locale);
  return <Marketplace view="products"><CatalogView mode="catalog" initial={initial} firstPage={firstPage} lang={typeof params.lang === 'string' ? params.lang : undefined} /></Marketplace>;
}
