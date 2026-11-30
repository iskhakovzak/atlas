'use client';
import { useEffect } from 'react';
import { deliverDevicePage, devicePageKey, expectDevicePage, unpackDevicePage } from '@/lib/market/device-page';

/**
 * /order-by-link opened by the Atlas bookmarklet (lib/market/device-page.ts): the store page the customer's browser
 * drew arrives in the fragment, which never reaches a server. It is unpacked here, the fragment is removed from the
 * address bar and history, and the page waits for the import of the same link (lib/market/import-client.ts), which uses
 * it only when Atlas's servers could not read the store. Renders nothing.
 */
export function DevicePageReceiver() {
  useEffect(() => {
    const prefix = '#' + devicePageKey + '=';
    if (!window.location.hash.startsWith(prefix)) return;
    const packed = window.location.hash.slice(prefix.length);
    expectDevicePage();
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    const linked = new URLSearchParams(window.location.search).get('url') ?? '';
    void unpackDevicePage(packed).then(page => {
      if (!page) return;
      try {
        // Only the page of the link this address names: the bookmarklet puts both there from the same tab.
        if (new URL(page.url).hostname !== new URL(linked).hostname) return;
      } catch { return; }
      deliverDevicePage(page.url, page.html);
    });
  }, []);
  return null;
}
