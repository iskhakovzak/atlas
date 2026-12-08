import {env} from 'cloudflare:workers';
import {fetchAnyStoreProduct, nodeTransport, type AnyStoreResult, type HopTransport} from './any-store.ts';

// The server side of "any store" (lib/importer/any-store.ts): on unless ATLAS_ANY_STORE=0, and only where the Node
// transport with the guarded DNS lookup exists (the VPS server; never a Worker, never the gateway or a proxy).

let transport: Promise<HopTransport | undefined> | undefined;

/** The read for the hand-filled form, or undefined when the mode is off here. */
export async function readUnverifiedStore(url: string): Promise<AnyStoreResult | undefined> {
  if ((env as unknown as {ATLAS_ANY_STORE?: string}).ATLAS_ANY_STORE?.trim() === '0') return undefined;
  transport ??= nodeTransport();
  const hop = await transport;
  if (!hop) return undefined;
  try { return await fetchAnyStoreProduct(url, hop); }
  catch { return undefined; }
}

/** «Магазин не проверен Atlas», in the customer's language, above the prefilled form. */
export const unverifiedStoreNotes = {
  ru: 'Магазин не проверен Atlas: данные прочитаны со страницы автоматически. Сверьте название, цену, валюту и вариант и подтвердите — оператор Atlas подтвердит цену перед выкупом.',
  uz: 'Do‘kon Atlas tomonidan tekshirilmagan: ma’lumotlar sahifadan avtomatik o‘qildi. Nomi, narxi, valyutasi va variantini solishtirib tasdiqlang — Atlas operatori xariddan oldin narxni tasdiqlaydi.',
  en: 'This store is not verified by Atlas: the details were read from its page automatically. Check the name, price, currency and option and confirm — an Atlas operator confirms the price before buying.',
};
