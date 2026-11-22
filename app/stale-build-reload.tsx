'use client';

import { useEffect } from 'react';
import { reloadForStaleBuild, rememberImportNavigation } from '@/lib/market/stale-build';

// The lazy parts use loadChunk themselves; this catches the rest: a script part of an older build that nobody
// handled (a client component from a page payload, a part React failed to render). See lib/market/stale-build.ts.
export function StaleBuildReload() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => { reloadForStaleBuild(event.error ?? event.message); };
    const onRejection = (event: PromiseRejectionEvent) => { if (reloadForStaleBuild(event.reason)) event.preventDefault(); };
    // Capture native submits too. React may still be hydrating the form while the global guard is already active.
    const onImportSubmit = (event: SubmitEvent) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.matches('#home-link-form, .lo-link')) return;
      const destination = new URL(form.action);
      for (const [name, value] of new FormData(form)) {
        if (typeof value === 'string' && (name === 'url' || name === 'lang')) destination.searchParams.set(name, value);
      }
      rememberImportNavigation(destination);
    };
    window.addEventListener('submit', onImportSubmit, true);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('submit', onImportSubmit, true);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
