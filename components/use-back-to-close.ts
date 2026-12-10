'use client';

import { useEffect, useRef } from 'react';

// Android's back (the gesture or the button) and the browser's back close an open sheet instead of leaving the page, as
// they already do in the app (app/native-shell.tsx). While a sheet is open its own history entry with the same address
// sits on top; back takes it away and closes the sheet. Closed any other way (its cross, a swipe, Escape, a choice) the
// sheet takes the entry away itself; a page opened from inside the sheet replaces the entry instead (components/site-link.tsx
// and the link sheet ask leaveSheetEntry), so back from that page goes to the page under the sheet, not to a dead step.

const marker = 'atlasSheet';

const sheetEntry = () => Boolean((window.history.state as Record<string, unknown> | null)?.[marker]);

/**
 * For a navigation started inside an open sheet: true when it should replace the sheet's entry rather than push. The mark
 * leaves the entry first, so the page that replaces it does not inherit it and the closing sheet does not step back.
 */
export function leaveSheetEntry(): boolean {
  if (typeof window === 'undefined' || !sheetEntry()) return false;
  const rest = { ...(window.history.state as Record<string, unknown>) };
  delete rest[marker];
  window.history.replaceState(rest, '');
  return true;
}

export function useBackToClose(open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; }, [close]);
  useEffect(() => {
    if (!open) return;
    let mine = false, address = '';
    // A tick later, so React's development double mount does not push and pop an entry around the real one.
    const timer = window.setTimeout(() => {
      address = window.location.href;
      // The router restores the scroll kept in the entry it comes back to; keep the current one there first.
      window.history.replaceState({ ...(window.history.state ?? {}), __vinext_scrollX: window.scrollX, __vinext_scrollY: window.scrollY }, '');
      window.history.pushState({ ...(window.history.state ?? {}), [marker]: true }, '');
      mine = true;
    }, 0);
    const back = () => { if (!mine) return; mine = false; latest.current(); };
    window.addEventListener('popstate', back);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', back);
      if (mine && window.location.href === address && sheetEntry()) window.history.back();
      mine = false;
    };
  }, [open]);
}
