// Script errors for the anonymous speed beacon (app/performance-probe.tsx, /api/telemetry).
// Since 14.10.2026 the beacon arrives in a chunk loaded after hydration (app/shell-extras.tsx), so the layout starts
// listening as soon as its code runs and hands what it caught to the beacon when that mounts. Same five-error cap.

export type ReportedError = { kind: 'error' | 'rejection'; message: string; source?: string; line?: number };

/** At most this many errors per page view reach the beacon. */
export const reportedErrorLimit = 5;

/** React's hydration refusals (#418 text, #419–#425): on /stores 8 a day in December 2026 that never reproduced
 *  locally. A page the browser translated, or an in-app browser that edits the page, changes the server HTML before
 *  React reads it; the report says which, so a real mismatch can be told from one a visitor's browser made. */
const hydrationError = /Minified React error #4(1[89]|2[0-5])|Hydration failed|hydrat/i;
export function hydrationContext(doc: Pick<Document, 'documentElement' | 'querySelector'> | undefined, userAgent = ''): string {
  if (!doc) return '';
  const html = doc.documentElement, marks: string[] = [];
  if (html.classList.contains('translated-ltr') || html.classList.contains('translated-rtl') || doc.querySelector('font[style*="vertical-align"]')) marks.push('translated');
  if (html.lang) marks.push('lang=' + html.lang.slice(0, 12));
  const app = userAgent.match(/Instagram|FBAN|FBAV|Telegram|YaBrowser|SamsungBrowser|UCBrowser|OPR|MiuiBrowser/)?.[0];
  if (app) marks.push(app);
  return marks.length ? ' [' + marks.join(' ') + ']' : '';
}

export function errorFromEvent(event: ErrorEvent): ReportedError {
  const text = event.message || String(event.error ?? '');
  // A browser notice, not a fault: layout settles on the next frame. An empty message is not reported.
  if (/^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(text)) return { kind: 'error', message: '' };
  const context = hydrationError.test(text) && typeof document !== 'undefined' ? hydrationContext(document, navigator.userAgent) : '';
  return { kind: 'error', message: (text.slice(0, 480) + context).slice(0, 500), ...(event.filename ? { source: event.filename.split(/[?#]/)[0].slice(0, 300) } : {}), ...(event.lineno ? { line: event.lineno } : {}) };
}

export function errorFromRejection(event: PromiseRejectionEvent): ReportedError {
  return { kind: 'rejection', message: (event.reason instanceof Error ? `${event.reason.name}: ${event.reason.message}` : String(event.reason ?? '')).slice(0, 500) };
}

let early: ReportedError[] = [];
let stopEarly: (() => void) | null = null;

/** Starts collecting errors before the beacon is mounted (browser only, once). */
export function listenEarlyErrors(): void {
  if (stopEarly || typeof window === 'undefined') return;
  const keep = (error: ReportedError) => { if (early.length < reportedErrorLimit && error.message.trim()) early.push(error); };
  const onError = (event: ErrorEvent) => keep(errorFromEvent(event));
  const onRejection = (event: PromiseRejectionEvent) => keep(errorFromRejection(event));
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  stopEarly = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

/** The beacon listens from here on: stops the early listener and returns what it caught. */
export function takeEarlyErrors(): ReportedError[] {
  stopEarly?.();
  stopEarly = () => {};
  const caught = early;
  early = [];
  return caught;
}
