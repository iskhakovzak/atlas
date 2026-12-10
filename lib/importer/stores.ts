// Public product pages from the most requested international stores. The list
// is deliberately explicit: it keeps server-side importing away from internal
// addresses while letting the catalogue grow without changing the fetch logic.
export const ebayStoreRoots = [
  'ebay.com','ebay.ca','ebay.co.uk','ebay.com.au','ebay.de','ebay.es','ebay.fr','ebay.it','ebay.us',
  'ebay.at','ebay.be','ebay.ch','ebay.ie','ebay.nl','ebay.pl','ebay.ph','ebay.com.hk','ebay.com.my',
  'ebay.com.sg','ebay.co.nz','ebay.co.in','ebay.com.mx','ebay.com.br','ebay.com.ar','ebay.com.tw',
] as const;

export function isEbayStoreHost(host: string) {
  return (ebayStoreRoots as readonly string[]).includes(host.toLowerCase().replace(/^www\./, ''));
}

export const supportedStoreRoots = [
  'shop.simon.com',
  'carters.com','tommy.com','ralphlauren.com','thenorthface.com','casio.com',
  'allbirds.com','kyliecosmetics.com','colourpop.com','fashionnova.com','stevemadden.com','bombas.com',
  'aloyoga.com','rarebeauty.com','rhodeskin.com','glossier.com','summerfridays.com','fentybeauty.com',
  'kith.com','cncpts.com','sneakersnstuff.com','satechi.com','satechi.net','spigen.com',
  '3ina.com','abercrombie.com','adorama.com','ae.com','aboutyou.de','aboutyou.es','aboutyou.fr','aboutyou.it',
  'adidas.com','aeropostale.com','aliexpress.com','amazon.ae','amazon.ca','amazon.com','amazon.com.au','amazon.com.tr','amazon.co.jp','amazon.co.uk','amazon.de','amazon.es','amazon.fr','amazon.it','anker.com','anthropologie.com','apple.com','arenal.com','aritzia.com','arket.com','asos.com','asics.com','bestbuy.com','bershka.com','bhphotovideo.com','birkenstock.com','bloomingdales.com','boohoo.com','bose.com','brooksrunning.com','burberry.com','calvinklein.us','carhartt.com','chanel.com','columbia.com','converse.com','costco.com','cos.com','crocs.com','cultbeauty.com','dell.com','dior.com','drmartens.com','dyson.com',...ebayStoreRoots,'elcorteingles.es','etsy.com','farfetch.com','fnac.es','freepeople.com','gap.com','google.com','gopro.com','gucci.com','gymshark.com','hm.com','hoka.com','hollisterco.com','hp.com','iherb.com','ikea.com','jbl.com','lacoste.com','lenovo.com','levi.com','lg.com','logitech.com','lookfantastic.com','lululemon.com','louisvuitton.com','macys.com','mango.com','marksandspencer.com','massimodutti.com','merrell.com','mi.com','microcenter.com','microsoft.com','moncler.com','mytheresa.com','newegg.com','newbalance.com','next.co.uk','nike.com','nikon.com','nothing.tech','nordstrom.com','northface.com','on.com','oneplus.com','oysho.com','pandora.net','patagonia.com','philips.com','prada.com','pullandbear.com','puma.com','razer.com','reebok.com','reserved.com','salomon.com','samsung.com','sephora.com','sephora.es','skechers.com','sony.com','ssense.com','stradivarius.com','swarovski.com','target.com','tiffany.com','timberland.com','ugg.com','underarmour.com','uniqlo.com','urbanoutfitters.com','ulta.com','valentino.com','vans.com','victoriassecret.com','walmart.com','wayfair.com','xiaomi.com','zara.com','zarahome.com','zalando.com'
  ,'backmarket.com','bananarepublic.gap.com','beautylish.com','bimbaylola.com','bluebananabrand.com','breuninger.com',
  'carrefour.es','champssports.com','charlottetilbury.com','coolblue.nl','cortefiel.com','credobeauty.com','decathlon.de','decathlon.es','decathlon.fr','decathlon.it','dermstore.com','desigual.com','douglas.de','douglas.es','douglas.fr','douglas.it','druni.es','dsw.com',
  'elfcosmetics.com','endclothing.com','fahertybrand.com','finishline.com','footdistrict.com','footlocker.com','footlocker.es','es.victoriassecret.com','galaxus.de','gamestop.com','goat.com','goodamerican.com',
  'jcpenney.com','jcrew.com','jdsports.com','jdsports.es','kiabi.es','kikomilano.com','kohls.com','kosas.com','laredoute.fr','lefties.com','lounge.com','luisaviaroma.com',
  'maccosmetics.com','madewell.com','mediamarkt.de','mediamarkt.es','mediamarkt.it','meritbeauty.com','milkmakeup.com','monoprice.com','morphe.com','nakedcph.com','neimanmarcus.com','nordstromrack.com','notino.de','notino.es','notino.fr','notino.it','nude-project.com',
  'ohpolly.com','oldnavy.gap.com','otto.de','patrickta.com','pccomponentes.com','pdpaola.com','perfumeriasprimor.eu','primor.eu','representclo.com','revolve.com','saigucosmetics.com','saksfifthavenue.com','saturn.de','scalperscompany.com','shopbop.com','sivasdescalzo.com','slamjam.com','spacenk.com','springfield.com','stockx.com','tartecosmetics.com','tower28beauty.com','womensecret.com','yoox.com','zalando.de','zalando.es','zalando.fr','zalando.it','zappos.com',
  // European stores of 8.12.2026, each read live from a product page (ARCHITECTURE.md, 8.12.2026): Geox, HUGO BOSS,
  // ECCO, SNIPES, Solebox, 43einhalb, Boozt, Peek & Cloppenburg, notebooksbilliger.de and Koton (Turkey).
  'geox.com','hugoboss.com','ecco.com','snipes.com','solebox.com','43einhalb.com','boozt.com','peek-cloppenburg.de','peek-cloppenburg.at',
  'notebooksbilliger.de','koton.com',
  // Country domains of stores already on the list: one brand, its regional storefronts (the same reader for each).
  'zalando.nl','zalando.at','zalando.be','zalando.ch','zalando.pl','zalando.se','zalando.dk','zalando.ie','zalando.cz',
  'calvinklein.de','calvinklein.co.uk','calvinklein.fr','calvinklein.it','calvinklein.es','calvinklein.nl','calvinklein.be','calvinklein.at',
  'calvinklein.ch','calvinklein.pl','calvinklein.se','calvinklein.dk','calvinklein.ie','calvinklein.cz',
  'footlocker.de','footlocker.co.uk','footlocker.fr','footlocker.it','footlocker.nl','footlocker.at','footlocker.be','footlocker.pl',
  'footlocker.se','footlocker.dk','footlocker.ie','footlocker.cz',
  'aboutyou.nl','aboutyou.at','aboutyou.be','aboutyou.ch','aboutyou.pl','aboutyou.cz',
  'douglas.at','douglas.nl','douglas.pl','douglas.be',
  'notino.co.uk','notino.nl','notino.at','notino.pl','notino.cz','notino.be',
  'lookfantastic.de','lookfantastic.fr','lookfantastic.it','lookfantastic.es','lookfantastic.nl',
  'decathlon.co.uk',
] as const;

/** Zalando's country storefronts (lib/importer/zalando.ts reads every one the same way). */
export const zalandoCountryRoots = ['zalando.de','zalando.es','zalando.fr','zalando.it','zalando.nl','zalando.at','zalando.be','zalando.ch','zalando.pl','zalando.se','zalando.dk','zalando.ie','zalando.cz'] as const;

/**
 * Stores whose regional storefronts are country subdomains of the brand's own domain (de.tommy.com, gb.ecco.com,
 * eu.puma.com). Each one is an exact host in the allowlist, never a wildcard; the country comes from the subdomain or,
 * for eu.puma.com, from the path (lib/importer/storefront-region.ts). Checked live 8.12.2026: de.tommy.com, de.ecco.com,
 * gb.ecco.com, eu.puma.com (/de/de, /fr/fr), uk.puma.com; the rest by the same rule.
 */
export const regionalSubdomains: Record<string, readonly string[]> = {
  'tommy.com': ['de','fr','nl','uk','it','es','at','be','ch','pl','se','dk','ie','cz'],
  'ecco.com': ['de','gb','at','fr','nl','it','es','ch','be','dk','se','pl','ie','cz'],
  'puma.com': ['eu','uk'],
};
/** The brand domain of an allowed host ("de.tommy.com" → "tommy.com"), or the host itself without www. */
export function storeFamilyRoot(host: string) {
  const name = host.toLowerCase().replace(/\.$/, '').replace(/^www2?\./, '');
  const dot = name.indexOf('.');
  const parent = dot > 0 ? name.slice(dot + 1) : '';
  return regionalSubdomains[parent]?.includes(name.slice(0, dot)) ? parent : name;
}

export type StoreRegion = 'Испания' | 'Европа' | 'США';
export type StoreFocus = 'Одежда' | 'Кроссовки' | 'Красота' | 'Техника' | 'Универмаг';

/** The owner's 33 storefronts, including the separate Zara Spain locale. */
export const linkImportStorefronts = [
  {name: 'Amazon', url: 'https://www.amazon.com'},
  {name: 'eBay', url: 'https://www.ebay.com'},
  {name: 'Walmart', url: 'https://www.walmart.com'},
  {name: 'Target', url: 'https://www.target.com'},
  {name: 'Nike', url: 'https://www.nike.com'},
  {name: 'adidas', url: 'https://www.adidas.com/us'},
  {name: 'Zara', url: 'https://www.zara.com/us'},
  {name: 'H&M', url: 'https://www2.hm.com/en_us/index.html'},
  {name: 'New Balance', url: 'https://www.newbalance.com'},
  {name: 'PUMA', url: 'https://us.puma.com/us/en'},
  {name: 'UNIQLO', url: 'https://www.uniqlo.com/us/en'},
  {name: 'Mango', url: 'https://shop.mango.com/us/en'},
  {name: 'Bershka', url: 'https://www.bershka.com/us'},
  {name: 'Zalando', url: 'https://www.zalando.de'},
  {name: 'Gap', url: 'https://www.gap.com'},
  {name: 'Converse', url: 'https://www.converse.com'},
  {name: 'Vans', url: 'https://www.vans.com/en-us'},
  {name: 'Skechers', url: 'https://www.skechers.com'},
  {name: 'Crocs', url: 'https://www.crocs.com'},
  {name: 'Columbia', url: 'https://www.columbia.com'},
  {name: 'The North Face', url: 'https://www.thenorthface.com/en-us'},
  {name: 'Under Armour', url: 'https://www.underarmour.com/en-us'},
  {name: 'Sephora', url: 'https://www.sephora.com'},
  {name: 'Ulta Beauty', url: 'https://www.ulta.com'},
  {name: 'Victoria’s Secret', url: 'https://www.victoriassecret.com/us'},
  {name: 'Best Buy', url: 'https://www.bestbuy.com'},
  {name: 'Levi’s', url: 'https://www.levi.com/US/en_US'},
  {name: 'Pull&Bear', url: 'https://www.pullandbear.com/us'},
  {name: 'Tommy Hilfiger', url: 'https://usa.tommy.com'},
  {name: 'Ralph Lauren', url: 'https://www.ralphlauren.com'},
  {name: 'Carter’s', url: 'https://www.carters.com'},
  {name: 'Zara Spain', url: 'https://www.zara.com/es'},
  {name: 'ShopSimon', url: 'https://shop.simon.com'},
] as const;

export type FeaturedStoreGroup = {
  region: StoreRegion;
  hint: string;
  stores: { root: (typeof supportedStoreRoots)[number]; name: string; focus: StoreFocus }[];
};

// A short, useful directory rather than a claim that one country is always
// cheapest. The quote still uses the exact regional product URL supplied by
// the customer and never substitutes a different storefront silently.
export const featuredStoreGroups: FeaturedStoreGroup[] = [
  { region: 'Испания', hint: 'Масс-маркет, сезонные распродажи, косметика и техника в EUR.', stores: [
    {root:'zara.com',name:'Zara',focus:'Одежда'},{root:'mango.com',name:'Mango',focus:'Одежда'},{root:'bershka.com',name:'Bershka',focus:'Одежда'},
    {root:'pullandbear.com',name:'Pull&Bear',focus:'Одежда'},{root:'massimodutti.com',name:'Massimo Dutti',focus:'Одежда'},{root:'stradivarius.com',name:'Stradivarius',focus:'Одежда'},
    {root:'footdistrict.com',name:'FOOTDISTRICT',focus:'Кроссовки'},{root:'sivasdescalzo.com',name:'SVD',focus:'Кроссовки'},{root:'jdsports.es',name:'JD Sports España',focus:'Кроссовки'},
    {root:'druni.es',name:'Druni',focus:'Красота'},{root:'perfumeriasprimor.eu',name:'Primor',focus:'Красота'},{root:'douglas.es',name:'Douglas España',focus:'Красота'},
    {root:'sephora.es',name:'Sephora España',focus:'Красота'},{root:'arenal.com',name:'Perfumerías Arenal',focus:'Красота'},{root:'es.victoriassecret.com',name:"Victoria's Secret España",focus:'Одежда'},
    {root:'pccomponentes.com',name:'PcComponentes',focus:'Техника'},{root:'mediamarkt.es',name:'MediaMarkt España',focus:'Техника'},{root:'elcorteingles.es',name:'El Corte Inglés',focus:'Универмаг'},
  ]},
  { region: 'Европа', hint: 'Сравнивайте витрины по стране: цена, НДС и распродажи могут отличаться.', stores: [
    {root:'zalando.com',name:'Zalando',focus:'Одежда'},{root:'zalando.es',name:'Zalando España',focus:'Одежда'},{root:'zalando.de',name:'Zalando Deutschland',focus:'Одежда'},{root:'asos.com',name:'ASOS',focus:'Одежда'},{root:'zara.com',name:'Zara',focus:'Одежда'},{root:'aboutyou.de',name:'ABOUT YOU',focus:'Одежда'},
    {root:'nakedcph.com',name:'NAKED Copenhagen',focus:'Кроссовки'},{root:'sneakersnstuff.com',name:'SNS',focus:'Кроссовки'},{root:'endclothing.com',name:'END.',focus:'Кроссовки'},
    {root:'primor.eu',name:'Primor',focus:'Красота'},{root:'druni.es',name:'Druni',focus:'Красота'},{root:'notino.de',name:'Notino',focus:'Красота'},{root:'cultbeauty.com',name:'Cult Beauty',focus:'Красота'},{root:'lookfantastic.com',name:'LOOKFANTASTIC',focus:'Красота'},
    {root:'mediamarkt.de',name:'MediaMarkt Deutschland',focus:'Техника'},{root:'galaxus.de',name:'Galaxus',focus:'Техника'},{root:'fnac.es',name:'Fnac España',focus:'Универмаг'},
  ]},
  { region: 'США', hint: 'Самый широкий выбор брендов, outlet-разделов и крупных сезонных скидок.', stores: [
    {root:'shop.simon.com',name:'ShopSimon',focus:'Универмаг'},
    {root:'amazon.com',name:'Amazon US',focus:'Универмаг'},{root:'nike.com',name:'Nike',focus:'Кроссовки'},{root:'adidas.com',name:'adidas',focus:'Кроссовки'},{root:'nordstrom.com',name:'Nordstrom',focus:'Одежда'},{root:'nordstromrack.com',name:'Nordstrom Rack',focus:'Одежда'},{root:'macys.com',name:"Macy's",focus:'Универмаг'},
    {root:'ebay.com',name:'eBay',focus:'Универмаг'},{root:'walmart.com',name:'Walmart',focus:'Универмаг'},{root:'target.com',name:'Target',focus:'Универмаг'},
    {root:'footlocker.com',name:'Foot Locker',focus:'Кроссовки'},{root:'dsw.com',name:'DSW',focus:'Кроссовки'},{root:'zappos.com',name:'Zappos',focus:'Кроссовки'},
    {root:'sephora.com',name:'Sephora US',focus:'Красота'},{root:'victoriassecret.com',name:"Victoria's Secret US",focus:'Одежда'},{root:'newbalance.com',name:'New Balance US',focus:'Кроссовки'},{root:'ulta.com',name:'Ulta Beauty',focus:'Красота'},{root:'dermstore.com',name:'Dermstore',focus:'Красота'},{root:'maccosmetics.com',name:'MAC Cosmetics',focus:'Красота'},{root:'elfcosmetics.com',name:'e.l.f. Cosmetics',focus:'Красота'},{root:'morphe.com',name:'Morphe',focus:'Красота'},{root:'charlottetilbury.com',name:'Charlotte Tilbury US',focus:'Красота'},
    {root:'bestbuy.com',name:'Best Buy',focus:'Техника'},{root:'bhphotovideo.com',name:'B&H Photo',focus:'Техника'},{root:'adorama.com',name:'Adorama',focus:'Техника'},{root:'apple.com',name:'Apple US',focus:'Техника'},
  ]},
];

const shopSubdomains = new Set(['mango.com','hm.com','uniqlo.com','nike.com','adidas.com','on.com']);
// Zalando's German storefront sends English-language requests to this exact
// same-country host, and H&M serves every US product page from www2. Keep the
// exceptions explicit instead of allowing arbitrary merchant subdomains through
// the SSRF boundary.
// The US storefronts of these brands live on their own subdomain (found by the live store check, 10 October 2026).
const localizedHosts = new Set(['en.zalando.de', 'usa.tommy.com', 'us.puma.com', 'www2.hm.com',
  'en.aboutyou.de', 'us.burberry.com', 'store.google.com', 'shop.lululemon.com', 'us.louisvuitton.com', 'us.nothing.tech', 'us.ohpolly.com', 'us.pandora.net', 'www.usa.philips.com', 'electronics.sony.com']);
// Public product documents some storefronts load from a separate API host (no credentials, exact product id).
const storeApiHosts = new Set(['api.victoriassecret.com', 'redsky.target.com', 'api.hm.com']);

// Precompute the explicit allowlist for constant-time URL validation.
const allowedHostsCache = new Set<string>([...localizedHosts, ...storeApiHosts]);
for (const [root, subdomains] of Object.entries(regionalSubdomains)) for (const sub of subdomains) allowedHostsCache.add(`${sub}.${root}`);
for (const root of supportedStoreRoots) {
  allowedHostsCache.add(root);
  if (root !== 'shop.simon.com') allowedHostsCache.add('www.' + root);
  if (shopSubdomains.has(root)) allowedHostsCache.add('shop.' + root);
}

/** Exact hostnames accepted by the source fetcher; shared with the isolated egress proxy. */
export const supportedStoreHosts = [...allowedHostsCache].sort();

export function isSupportedStoreHost(host:string){
  return allowedHostsCache.has(host.toLowerCase());
}

export const supportedStoreCount=supportedStoreRoots.length;

/**
 * Stores whose product pages Atlas cannot read at all (403 to every route, the desktop Chrome included; checked
 * 10 October 2026): Atlas does not try them. The customer fills in the name, price, option and store delivery from
 * the store page and confirms them; the server accepts that confirmed snapshot without a store check, and the
 * operator compares it with the store before buying. Removing a root here turns automatic import back on.
 */
export const manualEntryStoreRoots = [
  'columbia.com','bestbuy.com',
] as const;
const manualEntryHosts = new Set<string>();
for (const root of manualEntryStoreRoots) {
  manualEntryHosts.add(root);
  manualEntryHosts.add('www.' + root);
  if (shopSubdomains.has(root)) manualEntryHosts.add('shop.' + root);
}

/**
 * Stores that refuse every server client but open in an ordinary desktop browser: only the Tashkent gateway's own
 * Chrome reads them (deploy/upcloud/browser-engine.mjs, checked 10 October 2026). The gateway gets a longer turn for
 * them, and when it cannot answer (the computer is off) the customer enters the details by hand and confirms them,
 * as for manualEntryStoreRoots; a confirmed line is still checked live when the store answers.
 * Walmart is here too (checked 10 October 2026, ~3.5 s); Bright Data stays its paid fallback (lib/importer/fetch.ts).
 * The second row came from the live check of the whole store list on 10 October 2026: fetch and impersonate got a
 * wall or an empty shell from the Tashkent address, the gateway's Chrome read the product.
 */
export const browserStoreRoots = [
  'sephora.com','hm.com','macys.com','levi.com','newbalance.com','victoriassecret.com','walmart.com',
  'next.co.uk','stradivarius.com','cos.com','farfetch.com','hoka.com','microcenter.com','mytheresa.com','oysho.com',
  'nordstrom.com','nordstromrack.com','jdsports.com','laredoute.fr','monoprice.com','luisaviaroma.com','neimanmarcus.com',
  'notino.de','notino.fr','notino.it','otto.de',
  // 30.11.2026, from the import monitor: fetch and impersonate get 403 or Akamai's interstitial from the Tashkent
  // address, the gateway's Chrome reads the product (Chanel US 3.6 s, Lululemon 1.6 s, Pull&Bear 2 s).
  'chanel.com','lululemon.com','pullandbear.com',
  // 8.12.2026: fetch and the Chrome fingerprint get 403 or Cloudflare from the Tashkent address; Chrome reads the product
  // (43einhalb 7.6 s, notebooksbilliger.de 1.5 s; Decathlon UK: its home page, the product by the same rule).
  '43einhalb.com','notebooksbilliger.de','decathlon.co.uk',
] as const;
const browserHosts = new Set<string>(['www2.hm.com','api.victoriassecret.com','shop.lululemon.com']);
for (const root of browserStoreRoots) {
  browserHosts.add(root);
  browserHosts.add('www.' + root);
}

/**
 * Stores whose pages answer a Chrome-fingerprint client (impit) but wall plain server fetch (live check of 10 October
 * 2026). With browserStoreRoots they become the gateway's engine hints (scripts/export-importer-hosts.mjs): after a
 * restart the proxy starts these hosts on the engine that worked instead of spending a turn on a known wall.
 */
export const impersonateStoreRoots = [
  'bombas.com','coolblue.nl','douglas.de','drmartens.com','dyson.com','gamestop.com','jdsports.es','nakedcph.com',
  'sivasdescalzo.com','slamjam.com','underarmour.com',
  // 30.11.2026: Mango US answers plain fetch 429, the Chrome fingerprint reads it.
  'shop.mango.com',
  // 8.12.2026: plain fetch gets 403 (Peek & Cloppenburg) or 429 (ECCO, every country subdomain); the Chrome fingerprint reads them.
  'peek-cloppenburg.de','peek-cloppenburg.at',
] as const;
/** Brand domains whose every country subdomain starts on the Chrome fingerprint (ECCO answers plain fetch 429). */
const impersonateFamilies = new Set(['ecco.com']);

/** Host → first engine for the importer proxy's planner; only hosts in the store allowlist. */
export function importerEngineHints(): Record<string,'impersonate'|'browser'> {
  const hints: Record<string,'impersonate'|'browser'> = {};
  for (const host of supportedStoreHosts) {
    const root = host.replace(/^www2?\./, '');
    if (isBrowserStoreHost(host)) hints[host] = 'browser';
    else if ((impersonateStoreRoots as readonly string[]).includes(root) || impersonateFamilies.has(storeFamilyRoot(host)) && host !== storeFamilyRoot(host)) hints[host] = 'impersonate';
  }
  return hints;
}

export function isBrowserStoreHost(host:string){
  return browserHosts.has(host.toLowerCase().replace(/\.$/, ''));
}
/** Plain-request stores whose pages are slow from the gateway's address (Amazon: 2-10 s for a 1.5 MB page): the gateway
 *  gets the long turn browser stores get, instead of 3 s and a second route that may not answer at all. PUMA US
 *  (10.12.2026): 0.5–6 s from the gateway, half of the week's imports timed out on the 3 s turn. */
const slowGatewayHosts = new Set(['www.amazon.com', 'amazon.com', 'www.amazon.de', 'amazon.de', 'us.puma.com']);
export function needsLongGatewayTurn(host:string){
  const name = host.toLowerCase().replace(/\.$/, '');
  return browserHosts.has(name) || slowGatewayHosts.has(name);
}

export function isManualEntryStoreHost(host:string){
  return manualEntryHosts.has(host.toLowerCase().replace(/\.$/, ''));
}
