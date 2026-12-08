"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useMarket } from "@/lib/market/store";
import { consentDocuments, consentVersion, missingConsents } from "@/lib/market/account-delete";
import { consentAskAttribute, consentChangeEvent, consentOpenEvent, cookieConsentVersion, makeCookieChoice, writeCookieChoice, type CookieChoice } from "@/lib/market/cookie-consent";
import { ConsentCardView, consentCopy as copy } from "./consent-card";
import "./consent.css";

type Phase = "hidden" | "shown" | "leaving";
const deviceStorage = () => { try { return window.localStorage; } catch { return null; } };
const reducedMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
/** The server drew the card in this page's slot (app/consent-ghost.tsx) and it is showing. */
const ghostShown = () => document.documentElement.hasAttribute(consentAskAttribute) && Boolean(document.querySelector("#main .consent-ghost"));

/**
 * Cookie consent card (2 November 2026; web and the apps). Asks once per `cookieConsentVersion`: "Accept all" and
 * "Necessary only" side by side at the same size, "Customise" opens the switches (optional ones start off). It comes
 * back with the switches from the footer link "Data settings" and from /account/settings (`consentOpenEvent`).
 * A signed-in customer's choice is also saved in the account (action `cookie-consent`). While the account still lacks
 * the current privacy policy and terms (state.consents), the card says so and either choice records them — never
 * automatically from a device flag, which may belong to someone else. Not shown on /login; nothing is blocked while open.
 */
/** What the card never covers on a phone: the bottom bar (with its raised centre button) and the pinned bars above it. */
const keepClearOf = ".mobile-nav, .mobile-nav a, .mobile-nav a > *, .co-paybar, .basket-sticky:not(.is-hidden), main[data-view=\"link\"] .lo-sticky";

export function StorageNotice({ choice, known }: { choice: CookieChoice | null; known: boolean }) {
  const { state, status, ready, act } = useMarket();
  const pathname = usePathname() ?? "";
  const [phase, setPhase] = useState<Phase>("hidden");
  const [settings, setSettings] = useState(false);
  const [noticeSlot, setNoticeSlot] = useState<HTMLElement | null>(null);
  const [draft, setDraft] = useState({ analytics: false, partners: false });
  const panelId = useId();
  const titleId = useId();
  const card = useRef<HTMLElement>(null);
  const leaveTimer = useRef<number | undefined>(undefined);
  const missingKey = ready ? missingConsents(state).join(",") : "";
  const accountChoice = state.cookieConsent?.version === cookieConsentVersion ? state.cookieConsent : null;
  const confirmAnalytics = status === "authenticated" && ready && choice?.analytics === true && !accountChoice?.analytics;
  const needed = known && (choice === null || missingKey.length > 0 || confirmAnalytics);
  const onLogin = pathname.startsWith("/login");

  // The order flow provides a slot so the notice cannot cover the controls the customer needs.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setNoticeSlot(document.querySelector<HTMLElement>("#main .inline-consent-slot")));
    return () => window.cancelAnimationFrame(frame);
  }, [pathname, phase]);
  const inlineSlot = noticeSlot?.isConnected ? noticeSlot : null;

  // Asked by itself: after the first paint and a short pause, so the card is never the page's largest paint. Where the
  // server already drew it in the page's slot (app/consent-ghost.tsx), the live card takes that place as soon as the
  // slot is found, with no pause: the same boxes at the same height, so nothing on the page moves.
  useEffect(() => {
    if (!needed || onLogin || phase !== "hidden") return;
    const ghost = ghostShown();
    if (ghost && !inlineSlot) return;
    let frame = 0;
    const timer = window.setTimeout(() => { frame = window.requestAnimationFrame(() => setPhase("shown")); }, ghost ? 0 : 700);
    return () => { window.clearTimeout(timer); window.cancelAnimationFrame(frame); };
  }, [needed, onLogin, phase, inlineSlot]);

  // The stand-in leaves in the commit that brings the live card (before the paint), or once nothing needs asking.
  useLayoutEffect(() => {
    if (phase !== "hidden" || (known && !needed)) document.documentElement.removeAttribute(consentAskAttribute);
  }, [phase, known, needed]);

  // The footer link and the settings page open it with the switches, showing the choice in force.
  useEffect(() => {
    const open = () => {
      window.clearTimeout(leaveTimer.current);
      setDraft({ analytics: choice?.analytics === true, partners: choice?.partners === true });
      setSettings(true);
      setPhase("shown");
      window.requestAnimationFrame(() => {
        const element = card.current;
        element?.querySelector<HTMLElement>("[role=switch]:not(:disabled)")?.focus({ preventScroll: !element.closest(".inline-consent-slot") });
      });
    };
    window.addEventListener(consentOpenEvent, open);
    return () => window.removeEventListener(consentOpenEvent, open);
  }, [choice]);

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  // Phones: the stylesheet places the card above the bottom bar and the pinned pay/cart/product bars by their usual
  // heights; a bar that grew (a two-line button in Uzbek, a 360 px screen) would still reach under it. While the card is
  // up it is lifted, when needed, to 12 px above the highest of those bars as measured.
  useEffect(() => {
    if (phase === "hidden" || inlineSlot) return;
    const place = () => {
      const element = card.current;
      if (!element) return;
      element.style.removeProperty("bottom");
      if (!window.matchMedia("(max-width: 760px)").matches) return;
      const height = window.innerHeight;
      let top = height;
      for (const bar of document.querySelectorAll<HTMLElement>(keepClearOf)) {
        const box = bar.getBoundingClientRect();
        if (!box.height || box.top < height * 0.4 || getComputedStyle(bar).visibility === "hidden") continue;
        top = Math.min(top, box.top);
      }
      const needed = Math.ceil(height - top + 12), current = parseFloat(getComputedStyle(element).bottom) || 0;
      if (needed > current) element.style.bottom = `${needed}px`;
    };
    place();
    const timer = window.setInterval(place, 400);
    window.addEventListener("resize", place);
    return () => { window.clearInterval(timer); window.removeEventListener("resize", place); };
  }, [phase, inlineSlot]);

  if (phase === "hidden" || (onLogin && phase === "shown" && !settings)) return null;
  const c = copy[state.communication.language];
  const docsMissing = missingKey.length > 0;

  function decide(allow: { analytics: boolean; partners: boolean }) {
    const next = makeCookieChoice(allow);
    writeCookieChoice(deviceStorage(), next);
    window.dispatchEvent(new Event(consentChangeEvent));
    if (ready) {
      void act({ type: "cookie-consent", version: cookieConsentVersion, analytics: next.analytics, partners: next.partners }, { queue: true });
      if (missingConsents(state).length) void act({ type: "consent-accept", documents: [...consentDocuments], version: consentVersion }, { queue: true });
    }
    setPhase("leaving");
    leaveTimer.current = window.setTimeout(() => { setPhase("hidden"); setSettings(false); }, reducedMotion() ? 120 : 200);
  }

  const toggle = (key: "analytics" | "partners") => setDraft((value) => ({ ...value, [key]: !value[key] }));
  const row = (key: "necessary" | "analytics" | "partners") => {
    const [name, text] = c.categories[key];
    const fixed = key === "necessary";
    const on = fixed || draft[key];
    return <li key={key} className="consent-row">
      <div className="consent-row-text"><span id={`${panelId}-${key}`}>{name}</span><small>{text}</small></div>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={`${panelId}-${key}`} disabled={fixed} className="consent-switch" onClick={fixed ? undefined : () => toggle(key)}>
        <span aria-hidden="true" />{fixed && <em>{c.always}</em>}
      </button>
    </li>;
  };

  const notice = <ConsentCardView c={c} titleId={titleId} panelId={panelId} phase={phase} settings={settings} docsMissing={docsMissing} inline={Boolean(inlineSlot)}
    cardRef={card} rows={<>{row("necessary")}{row("analytics")}{row("partners")}</>}
    onAll={() => decide({ analytics: true, partners: true })} onNecessary={() => decide({ analytics: false, partners: false })} onSave={() => decide(draft)}
    onCustomise={() => setSettings((value) => !value)} />;
  return inlineSlot ? createPortal(notice, inlineSlot) : notice;
}
