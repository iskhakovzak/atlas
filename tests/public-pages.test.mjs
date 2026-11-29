import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { siteContent } from '../lib/market/site-content.ts';
import { routeTitle } from '../lib/market/i18n.ts';
import { buildSitemap, publicPageEntries } from '../lib/seo/sitemap.ts';

// The pages the app stores require: privacy policy, terms, support, app landing and deletion instructions.
const pages = ['/privacy', '/terms', '/support', '/app', '/delete-account'];

test('sitemap lists each store-required page at its canonical language URLs', () => {
  const xml = buildSitemap(publicPageEntries());
  for (const path of pages) {
    if (path === '/privacy' || path === '/terms') {
      // Russian-only documents: one address, canonical everywhere (lib/seo/locales.ts russianOnlyPaths).
      assert.match(xml, new RegExp(`<loc>https://atlasmarket.uz${path}\\?lang=ru</loc>`), path);
      assert.doesNotMatch(xml, new RegExp(`<loc>https://atlasmarket.uz${path}(\\?lang=(uz|oz|en))?</loc>`), path);
      continue;
    }
    assert.match(xml, new RegExp(`<loc>https://atlasmarket.uz${path}</loc>`), path);
    assert.match(xml, new RegExp(`hreflang="uz" href="https://atlasmarket.uz${path}"`));
    assert.doesNotMatch(xml, new RegExp(`<loc>https://atlasmarket.uz${path}\\?lang=uz</loc>`), path);
    for (const [lang, hreflang] of [['oz', 'uz-Cyrl'], ['ru', 'ru'], ['en', 'en']]) {
      assert.match(xml, new RegExp(`<loc>https://atlasmarket.uz${path}\\?lang=${lang}</loc>`), `${path} ${lang}`);
      assert.match(xml, new RegExp(`hreflang="${hreflang}" href="https://atlasmarket.uz${path}\\?lang=${lang}"`));
    }
    assert.match(xml, new RegExp(`hreflang="x-default" href="https://atlasmarket.uz${path}"`));
  }
});

test('robots allows the public pages for every agent and keeps /api/ and /auth/ blocked', async () => {
  const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
  const groups = robots.replace(/\r\n/g, '\n').split(/\n\n/).filter((block) => /^User-agent:/m.test(block));
  assert.equal(groups.length, 3);
  for (const block of groups) {
    for (const path of pages) assert.match(block, new RegExp(`^Allow: ${path.replace('-', '\\-')}$`, 'm'), path);
    assert.match(block, /^Disallow: \/api\/$/m);
    assert.match(block, /^Disallow: \/auth\/$/m);
    assert.match(block, /^Disallow: \/account$/m);
  }
});

test('store links and the support mailbox stay null until the owner fills them', () => {
  assert.deepEqual(siteContent.apps, { appStoreUrl: null, playStoreUrl: null });
  assert.equal(siteContent.contacts.supportEmail, null);
});

test('route titles exist for the new public pages in all three locales without ASCII apostrophes', () => {
  for (const view of ['privacy', 'terms', 'support', 'app', 'delete-account']) {
    for (const locale of ['ru', 'uz', 'en']) {
      const title = routeTitle(locale, view);
      assert.notEqual(title, view, `${locale} ${view}`);
      if (locale === 'uz') assert.doesNotMatch(title, /o'|g'|O'|G'/);
    }
  }
});
