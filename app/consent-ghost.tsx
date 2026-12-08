import { cookies } from "next/headers";
import { pageLocale } from "./page-locale";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { ConsentCardView, consentCopy } from "./consent-card";
import { consentAskScript } from "@/lib/market/cookie-consent";
import "./consent.css";

/**
 * The cookie card in a page's slot, drawn by the server (8 December 2026; app/marketplace.tsx). The script before it
 * marks <html> while this device has no choice yet (lib/market/cookie-consent.ts), so the stand-in is part of the
 * first paint exactly then and is hidden for everyone who already chose. The live card (app/storage-notice.tsx, loaded
 * after hydration) takes its place at the same height: the page no longer moves down when it appears (mobile CLS
 * 0.24–0.27, desktop ~0.11 before). A server component, so neither its words nor its styles reach the shared bundle;
 * its CSS is the card's own (app/consent.css). With a session cookie it also carries the line about the terms, as the live
 * card does for an account that has not accepted them yet (the usual case for someone signed in who has not chosen here).
 */
export async function ConsentGhost() {
  const [locale, jar] = await Promise.all([pageLocale(), cookies()]);
  return <>
    <script dangerouslySetInnerHTML={{ __html: consentAskScript }} />
    <ConsentCardView c={consentCopy[locale]} titleId="" panelId="" phase="shown" settings={false} docsMissing={jar.has(SESSION_COOKIE)} inline ghost />
  </>;
}
