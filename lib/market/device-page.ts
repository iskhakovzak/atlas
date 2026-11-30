// Loading a store page from the customer's own device (30.11.2026): stores whose bot walls refuse every Atlas server
// (Akamai on Sephora, Chanel, Lululemon…) still open for the customer. Two ways bring that page to Atlas:
// - the apps: the phone loads it with native HTTP (lib/native/bridge.ts nativeStorePage), not bound by CORS;
// - a desktop bookmarklet: on the store page it packs the page into the fragment of an Atlas link and opens
//   /order-by-link (app/device-page-receiver.tsx). A fragment never reaches any server log, and the Atlas page sends
//   it to its own API same-origin, with the customer's cookies, never cross-origin.
// Either way the server only extracts it and prefills the form the customer confirms (POST /api/import/device).
// Keep this module free of React and server code.

/** Pages longer than this are not packed whole: the bookmarklet keeps only the product data (scripts and meta tags). */
export const maxPackedPageChars = 1_500_000;
export const devicePageKey = 'atlas-page';

type Packed = {v: 1; url: string; html: string};

function base64url(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The same packing the bookmarklet does, for tests and the operator's tools. */
export async function packDevicePage(url: string, html: string) {
  const stream = new Blob([JSON.stringify({v: 1, url, html} satisfies Packed)]).stream().pipeThrough(new CompressionStream('gzip'));
  return base64url(new Uint8Array(await new Response(stream).arrayBuffer()));
}

/** Reads a packed page; undefined for anything malformed, oversized or not a https page. */
export async function unpackDevicePage(value: string, maxChars = 3_000_000): Promise<{url: string; html: string} | undefined> {
  if (!/^[A-Za-z0-9_-]{16,4000000}$/.test(value)) return undefined;
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const {done, value: chunk} = await reader.read();
      if (done) break;
      text += decoder.decode(chunk, {stream: true});
      if (text.length > maxChars + 10_000) { await reader.cancel(); return undefined; }
    }
    const data = JSON.parse(text + decoder.decode()) as Partial<Packed>;
    if (data?.v !== 1 || typeof data.url !== 'string' || typeof data.html !== 'string' || !data.html || data.html.length > maxChars) return undefined;
    const page = new URL(data.url);
    if (page.protocol !== 'https:' || page.username || page.password) return undefined;
    page.hash = '';
    return {url: page.href, html: data.html};
  } catch { return undefined; }
}

/**
 * The bookmarklet the customer drags to the bookmarks bar. On the store page it takes the page as the browser drew it
 * (or, when that is too long, only its product data: JSON-LD, page-state scripts and meta tags), packs it and opens
 * Atlas in the same tab. It sends nothing anywhere itself.
 */
export function bookmarkletHref(origin: string) {
  const atlas = new URL('/order-by-link', origin).href;
  const source = `(async()=>{
const max=${maxPackedPageChars};
let html=document.documentElement.outerHTML;
if(html.length>max){
const keep=[...document.querySelectorAll('script[type="application/ld+json"],script#linkStore,script#__NEXT_DATA__,script#__NUXT_DATA__,meta[property],meta[name],meta[itemprop],link[rel=canonical],title')].map(n=>n.outerHTML).join('');
html='<html><head>'+keep.slice(0,max)+'</head></html>';
}
const blob=new Blob([JSON.stringify({v:1,url:location.href,html})]).stream().pipeThrough(new CompressionStream('gzip'));
const bytes=new Uint8Array(await new Response(blob).arrayBuffer());
let bin='';for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));
const packed=btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
location.href=${JSON.stringify(atlas)}+'?url='+encodeURIComponent(location.href)+'#${devicePageKey}='+packed;
})().catch(()=>alert('Atlas: не удалось прочитать страницу'))`;
  return 'javascript:' + encodeURIComponent(source.replace(/\n/g, ''));
}

// Pages handed over on this page load (the bookmarklet's fragment), waiting for the import of the same link.
const delivered = new Map<string, {html: string; at: number}>();
const waiting = new Map<string, Array<(html: string | undefined) => void>>();
let expected = 0;
const pageKey = (value: string) => { try { const page = new URL(value); return page.hostname.replace(/^www2?\./, '') + page.pathname.replace(/\/$/, ''); } catch { return ''; } };

/** The receiver saw a fragment and is unpacking it: an import that fails meanwhile waits a moment for it. */
export function expectDevicePage() { expected = Date.now(); }
export function deliverDevicePage(url: string, html: string) {
  const key = pageKey(url);
  if (!key) return;
  delivered.set(key, {html, at: Date.now()});
  for (const resolve of waiting.get(key) ?? []) resolve(html);
  waiting.delete(key);
}
/** A page this tab was handed for the link (within 10 minutes), waiting up to waitMs while one is being unpacked. */
export async function takeDevicePage(url: string, waitMs = 4_000): Promise<string | undefined> {
  const key = pageKey(url);
  const ready = delivered.get(key);
  if (ready && Date.now() - ready.at < 10 * 60_000) return ready.html;
  if (!key || Date.now() - expected > 15_000) return undefined;
  return await new Promise<string | undefined>(resolve => {
    const list = waiting.get(key) ?? [];
    const timer = setTimeout(() => resolve(undefined), waitMs);
    list.push(html => { clearTimeout(timer); resolve(html); });
    waiting.set(key, list);
  });
}

export type DevicePageSource = (url: string) => Promise<string | undefined>;

/** The bookmarklet's page first; then, in the apps, the phone's own request. */
export const defaultDevicePage: DevicePageSource = async url => {
  const handed = await takeDevicePage(url);
  if (handed) return handed;
  const {nativeStorePage} = await import('../native/bridge.ts');
  return (await nativeStorePage(url))?.html;
};

/** POST /api/import/device for a page the device read; the server's answer (always the prefilled form, 422). */
export function importFromDevice(url: string, html: string, fetcher: typeof fetch = fetch, signal?: AbortSignal) {
  return fetcher('/api/import/device', {method: 'POST', headers: {'Content-Type': 'application/json'}, credentials: 'same-origin', body: JSON.stringify({url, html}), signal});
}
