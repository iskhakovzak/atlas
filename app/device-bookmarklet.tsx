'use client';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { bookmarkletHref } from '@/lib/market/device-page';
import { isNative } from '@/lib/native/bridge';

/**
 * Desktop only: the "Atlas" bookmarklet for stores that refuse Atlas's servers (lib/market/device-page.ts). The customer
 * drags it to the bookmarks bar once; on a store's product page a click opens this form with the page their own browser
 * drew. Hidden in the apps (they load the page themselves) and on touch screens (no bookmarks bar to drag to).
 */
const noChanges = () => () => undefined;
const desktopBrowser = () => !isNative() && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);

export function DeviceBookmarklet({ tx }: { tx: (ru: string, uz: string, en: string) => string }) {
  const link = useRef<HTMLAnchorElement>(null);
  const shown = useSyncExternalStore(noChanges, desktopBrowser, () => false);
  // React refuses a javascript: href in markup; the attribute is set on the element itself.
  useEffect(() => { if (shown) link.current?.setAttribute('href', bookmarkletHref(window.location.origin)); }, [shown]);
  if (!shown) return null;
  return <p className="lo-device-bookmarklet">
    {tx('Магазин не пускает серверы Atlas, но откроется в вашем браузере. Перетащите кнопку на панель закладок, откройте товар в магазине и нажмите её — данные заполнятся сами.',
      'Do‘kon Atlas serverlarini kiritmaydi, lekin brauzeringizda ochiladi. Tugmani xatchoʻplar paneliga torting, tovarni do‘konda oching va uni bosing — ma’lumotlar o‘zi to‘ladi.',
      'The store blocks Atlas’s servers but opens in your browser. Drag the button to your bookmarks bar, open the item in the store and click it — the details fill in by themselves.')}{' '}
    <a ref={link} className="btn secondary" draggable onClick={event => event.preventDefault()} title={tx('Перетащите на панель закладок', 'Xatchoʻplar paneliga torting', 'Drag to the bookmarks bar')}>Atlas ↗</a>
  </p>;
}
