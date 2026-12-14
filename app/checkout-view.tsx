"use client";
import { productTitle } from "@/lib/market/product-name";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Link from "@/components/site-link";
import { ArrowLeft, ArrowRight, BadgeCheck, Check, CircleCheck, ClipboardPaste, IdCard, Info, Loader2, Lock, MapPin, Plus, ShoppingBag, Tag, TriangleAlert, UserRound, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useMarket } from "@/lib/market/store";
import { toast } from "@/lib/market/toast";
import { receiptPaymentAmount, receiptPaymentCopy } from "@/lib/market/receipt-payment-copy";
import { isPaymentDueOnReceipt, balanceOf, blockingSourceIssue, cartDeliverySpeed, defaultDeliverySpeed, cartSignature, checkoutLines, customsHelpChosen, deliveryAddressLine, isPostalCode, totalOf, orderBill, withCustomsHelpFor, type CartItem, type Product, type DeliveryProfile, type DeliverySpeed, type Order } from "@/lib/market/domain";
import { cartCustomsEstimate, cartGoodsUsd } from "@/lib/market/allowance";
import { courierAllowanceUsd } from "@/lib/market/customs";
import { capitalizeFirst, capitalizeWords } from "@/lib/market/text-case";
import { isServedRegion, onlyServedCity, regionLabel, streets, suggestions, uzPhone, uzPhoneDigits } from "@/lib/market/addresses";
import { cartCopy } from "@/lib/market/customer-copy";
import { recipientCopy } from "@/lib/market/account-copy";
import { checkoutCopy, promoCodeText } from "@/lib/market/checkout-copy";
import { calcCopy } from "@/lib/market/calc-copy";
import { deliverySpeedOptions, fasterText } from "@/lib/market/delivery-speed";
import { countryName, customsVersion } from "@/lib/market/world";
import { formatSum } from "@/lib/market/format";
import { normalizePromoCode, promoDiscount, promoOrderSum, type PromoPreview } from "@/lib/market/promo";
import { estimateGuestCart, pendingGuestLines } from "@/lib/market/guest-cart";
import { serverError, type Locale } from "@/lib/market/i18n";
import { orderIntakePausedCode } from "@/lib/market/order-intake";
import { documentsPath } from "@/lib/market/profile-strip";
import { CustomsPanel, DeliverySpeedSwitch, customsDutyAmount, sumQuotes, usdText } from "./calc-summary";
import { ProductImage } from "./market-ui";
import { Money } from "./money";
import { UzPhoneInput } from "./phone-input";
import { CheckoutSignIn } from "./checkout-signin";
import { OrderTelegramLink } from "./order-telegram-link";
import { launchCopy } from "@/lib/market/launch-copy";
import { shownVariant } from "./checkout-review";
import { LazyProductSheet, preloadProductSheet } from "./product-sheet-lazy";
import { catalogUrlKey } from "@/lib/market/catalog-query";
import { purchaseOfferVersion } from "@/lib/market/legal-toc";
import { useGuestCart, useGuestMerging } from "./use-guest-cart";

/*
 * The one-page checkout (redesign stage 6, 1 November 2026; /cart/checkout). From top to bottom: Вход (inline, every
 * method) → Получатель (the last one used, others one tap away) → Доставка (standard unless changed) → Таможня (only
 * when a duty applies) → Из чего сумма → Промокод → the pinned «Оплатить N сум». Every amount here is the server's
 * pricing (lib/market/domain.ts); the server checks the stores, the tariff, the customs duty, the promo code and the
 * balance again when the order is placed, and refuses with the new total rather than taking an old one.
 * Atlas saves the requests before opening Telegram. The operator confirms the total and payment arrangements.
 */

const emptyDelivery: DeliveryProfile = { recipient: "", phone: "", region: "Ташкент", city: "Ташкент", address: "", postalCode: "", comment: "" };
type Field = "savedPostal" | "recipient" | "phone" | "address" | "postal";
const fieldIds: Record<Field, string> = { savedPostal: "co-saved-postal", recipient: "co-recipient", phone: "co-phone", address: "co-address", postal: "co-postal" };
/** Phones: the keyboard's key reads «Далее» and goes to the next field (the fields are not a form, so Enter did nothing);
 *  on the last one it puts the keyboard away. Not while a word is still being composed. */
const enterTo = (next: string | null) => (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  if (next) document.getElementById(next)?.focus(); else event.currentTarget.blur();
};

function showPlacedCheckout(key: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("placed", key);
  const historyState = { ...window.history.state };
  delete historyState.atlasCheckoutAttempt;
  window.history.replaceState(historyState, "", url);
}
/** Store refusals that repriced or marked the cart: the page shows what changed instead of an error. */
const repricedCodes = new Set(["err_35", "err_36", "err_37", "err_38"]);
const promoCodes = new Set(["err_87", "err_88", "err_89", "err_90", "err_91", "err_96"]);

function focusCheckoutField(id: string) {
  const field = document.getElementById(id);
  if (!field) return;
  field.focus({ preventScroll: true });
  field.scrollIntoView({
    block: "center",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

const storeMoney = (amount: number, currency: string, locale: Locale) => {
  if (currency === "USD") return usdText(amount, locale);
  // Uzbek in both scripts writes numbers as Russian does ("129,90 RON"), like the dollars beside them (usdText).
  try { return new Intl.NumberFormat(locale === "en" ? "en-US" : "ru-RU", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); } catch { return `${amount} ${currency}`; }
};
/** A line's quote is past its 15 minutes (read when «Оплатить» is pressed, not during render). */
const quoteExpired = (lines: CartItem[]) => lines.length > 0 && Date.now() >= Math.min(...lines.map((item) => item.quote.expiresAt));
const kgText = (kg: number, locale: Locale) => kg ? new Intl.NumberFormat(locale === "en" ? "en-US" : "ru-RU", { maximumFractionDigits: 2 }).format(kg) : "";

/** One numbered block of the page; a locked one (before sign-in) shows only its title. */
function Block({ index, title, done, locked, lockedText, aside, children, id }: { index: number; title: string; done?: boolean; locked?: boolean; lockedText?: string; aside?: ReactNode; children?: ReactNode; id: string }) {
  return <section className={"co-block" + (locked ? " is-locked" : "") + (done ? " is-done" : "")} aria-labelledby={id}>
    <header className="co-block-head">
      <span className="co-step" aria-hidden="true">{done ? <CircleCheck size={18} /> : index}</span>
      <h2 id={id} tabIndex={-1}>{title}</h2>
      {aside}
    </header>
    {locked ? <p className="co-locked">{lockedText}</p> : children}
  </section>;
}

export function CheckoutView({initiallyPaused}:{initiallyPaused:boolean}) {
  const { status, ready, state, act, pricing, user, refresh, lastActionError, catalogProducts, catalogReady, loadCatalog } = useMarket();
  const [sheetProduct, setSheetProduct] = useState<Product | null>(null);
  // The tapped line's option: the sheet opens with it chosen.
  const [sheetVariant, setSheetVariant] = useState<string | undefined>();
  const [opening, setOpening] = useState("");
  // The catalog arrived after a tap: open what was tapped, or its link page when it is not in the catalog.
  useEffect(() => {
    if (!opening || !catalogReady) return;
    const match = catalogProducts.find((product) => product.sourceUrl && catalogUrlKey(product.sourceUrl) === catalogUrlKey(opening));
    queueMicrotask(() => { setOpening(""); if (match) setSheetProduct(match); else window.location.assign(`/order-by-link?url=${encodeURIComponent(opening)}`); });
  }, [opening, catalogReady, catalogProducts]);
  const locale = state.communication.language;
  const t = checkoutCopy[locale], k = calcCopy[locale], cc = cartCopy[locale], rc = recipientCopy[locale];
  const [orderIntakePaused, setOrderIntakePaused] = useState(initiallyPaused);
  const [checkingIntake, setCheckingIntake] = useState(false);
  async function recheckIntake() {
    setCheckingIntake(true);
    try {
      const response = await fetch("/api/checkout/status", {cache: "no-store"});
      if (!response.ok) throw Error();
      const {paused} = await response.json() as {paused?:unknown};
      if (typeof paused !== "boolean") throw Error();
      if (!paused) {
        flushSync(() => setOrderIntakePaused(false));
        document.getElementById("co-checkout-heading")?.focus({preventScroll:true});
        toast.success(t.checkout.pause.reopened);
      }
    } catch { toast.error(t.checkout.pause.failed); }
    finally { setCheckingIntake(false); }
  }
  const guest = useGuestCart();
  const merging = useGuestMerging();
  // «Заказ принят»: the checkout key in the address, so a reload shows the same screen.
  const [placed, setPlaced] = useState("");
  const [openTelegramFor,setOpenTelegramFor]=useState('');
  useEffect(() => { const key = new URLSearchParams(window.location.search).get("placed"); if (key) queueMicrotask(() => setPlaced(key.slice(0, 80))); }, []);

  const lines = checkoutLines(state.cart);
  const waitingGuest = pendingGuestLines(guest.cart).length > 0;
  // ---- Сверка цены: once the account (and a guest's moved cart) is here, the stores are asked before anything is shown as final.
  const [check, setCheck] = useState<"idle" | "running" | "done" | "failed">("idle");
  const checkStarted = useRef(false);
  const runCheck = async () => {
    setCheck("running");
    const ok = await act({ type: "cart-check" }, { queue: true });
    // A store that changed the price or the item answers with the repriced cart: the page shows what changed.
    const result = ok || repricedCodes.has(lastActionError()?.code ?? "") ? "done" : "failed";
    setCheck(result);
    return result;
  };
  useEffect(() => {
    if (!ready || merging || waitingGuest || placed || orderIntakePaused || checkStarted.current || !lines.length) return;
    checkStarted.current = true;
    queueMicrotask(() => void runCheck());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, merging, waitingGuest, placed, orderIntakePaused, lines.length]);

  // ---- Получатель: the one used last (the latest order's), else the main one, else the first in Tashkent; or a new one.
  const served = state.deliveryProfiles.filter((profile) => isServedRegion(profile.region));
  const lastUsed = useMemo(() => {
    const order = [...state.orders].sort((a, b) => b.createdAt - a.createdAt).find((item) => item.deliveryProfileId && served.some((profile) => profile.id === item.deliveryProfileId));
    return order?.deliveryProfileId ?? served.find((profile) => profile.primary)?.id ?? served[0]?.id ?? "";
  }, [state.orders, served]);
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = chosen ?? (lastUsed || "manual");
  const [draft, setDraft] = useState<DeliveryProfile | null>(null);
  const personName = (() => { const name = user?.name?.trim() ?? ""; return name && !name.includes("@") && !/^[+\d\s()-]+$/.test(name) ? name : ""; })();
  const manual = selected === "manual";
  const savedProfile = manual ? undefined : state.deliveryProfiles.find((profile) => profile.id === selected);
  const delivery: DeliveryProfile = manual ? draft ?? { ...emptyDelivery, recipient: personName, phone: state.launchContact?.phone ?? state.communication.phone } : savedProfile ?? emptyDelivery;
  const setDelivery = (next: DeliveryProfile) => setDraft(next);
  const savedNeedsPostal = Boolean(savedProfile && !isPostalCode(savedProfile.postalCode));
  const [savedPostal, setSavedPostal] = useState("");
  const [saveRecipient, setSaveRecipient] = useState(true);
  const [commentOpen, setCommentOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Partial<Record<Field, boolean>>>({});
  const errors: Record<Field, boolean> = {
    savedPostal: savedNeedsPostal && !isPostalCode(savedPostal),
    recipient: manual && delivery.recipient.trim().length < 2,
    phone: manual && uzPhoneDigits(delivery.phone).length !== 9,
    address: manual && delivery.address.trim().length < 5,
    postal: manual && !isPostalCode(delivery.postalCode),
  };
  const invalid = (field: Field) => (touched || Boolean(touchedFields[field])) && errors[field];
  const touch = (field: Field, value: string) => { if (value.trim() && !touchedFields[field]) setTouchedFields((fields) => ({ ...fields, [field]: true })); };
  const errorText = (field: Field) => field === "phone" ? rc.phoneError : field === "postal" || field === "savedPostal" ? rc.postalError : field === "recipient" ? cc.checkout.errors.recipient : cc.checkout.errors.address;
  const hint = (field: Field, text?: string) => invalid(field)
    ? <small id={fieldIds[field] + "-hint"} className="rf-error co-error">{errorText(field)}</small>
    : text ? <small id={fieldIds[field] + "-hint"}>{text}</small> : null;
  const describedBy = (field: Field, text?: string) => invalid(field) || text ? fieldIds[field] + "-hint" : undefined;

  // ---- Доставка, таможня, сумма: the same pricing as the cart and the server.
  const speed = cartDeliverySpeed(state.cart);
  const speedCountries = state.cart.map((item) => countryName(item.product));
  const [speedBusy, setSpeedBusy] = useState(false);
  const changeSpeed = async (next: DeliverySpeed) => { if (speedBusy) return; setSpeedBusy(true); try { await act({ type: "cart-delivery-speed", speed: next }); } finally { setSpeedBusy(false); } };
  const customsChoices = state.cartCustoms ?? { outsideUsed: false, help: customsHelpChosen(state) };
  const customsRemembered = !state.cartCustoms && state.customsPreference !== undefined;
  const [customsRemember, setCustomsRemember] = useState(true);
  const [customsBusy, setCustomsBusy] = useState(false);
  const customs = cartCustomsEstimate(state, pricing, { profile: savedProfile, name: delivery.recipient }, customsChoices);
  const dutyDue = customsDutyAmount(customs, pricing), duty = customsChoices.help ? dutyDue : 0;
  // With no choice yet, «Atlas pays customs» is the starting choice on the server (customsHelpChosen, 29.11.2026).
  const saveCustoms = async (next: typeof customsChoices) => { setCustomsBusy(true); try { await act({ type: "cart-customs", value: next }); } finally { setCustomsBusy(false); } };
  const customsHelpAmount = customsChoices.help ? lines.reduce((sum, item) => sum + (item.quote.customsHelp ?? 0), 0) : lines.reduce((sum, item) => sum + Math.round(item.quote.merchandise * pricing.customsHelpFee), 0);
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const billed = withCustomsHelpFor(lines, customs, pricing.fx);
  const sums = sumQuotes(billed.map((item) => item.quote));
  const weight = Math.round(lines.reduce((sum, item) => sum + item.quote.weight, 0) * 100) / 100;

  // ---- Промокод: the server's answer for the code, the discount worked out here the same way the server does.
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoText, setPromoText] = useState("");
  const [promo, setPromo] = useState<PromoPreview | null>(null);
  const [promoError, setPromoError] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const orderSum = promoOrderSum(billed);
  const promoBelowMin = Boolean(promo?.minOrder && orderSum < promo.minOrder);
  const discount = promo && !promoBelowMin ? promoDiscount(promo, billed).total : 0;
  async function applyPromo(typed = promoText) {
    const code = normalizePromoCode(typed);
    if (!code || promoBusy) return;
    setPromoBusy(true); setPromoError("");
    try {
      const response = await fetch("/api/promo", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ code }) });
      const data = await response.json().catch(() => ({})) as { promo?: PromoPreview; error?: string; errorCode?: string };
      if (!response.ok || !data.promo) { setPromo(null); setPromoError(data.errorCode ? serverError(locale, data.errorCode) : data.error ?? serverError(locale, "err_87")); return; }
      // The field gives way to the applied code: focus moves to that line at once (not to the top of the page or the skip link).
      flushSync(() => { setPromo(data.promo!); setPromoText(data.promo!.code); });
      document.getElementById("co-promo-applied")?.focus();
    } catch { setPromoError(serverError(locale, "err_87")); }
    finally { setPromoBusy(false); }
  }

  const balance = balanceOf(state);
  const [useBalance, setUseBalance] = useState(false);
  const goods = totalOf(billed) - discount;
  const bill = orderBill(goods, duty);
  const credit = useBalance ? Math.min(bill.total, Math.max(0, balance)) : 0;
  const payable = bill.total - credit;

  // ---- Оплатить
  const checkoutKey = useRef<{ signature: string; key: string } | null>(null);
  const placing = useRef(false);
  const [paying, setPaying] = useState(false);
  const blocked = lines.some(blockingSourceIssue);
  async function pay() {
    if (placing.current || orderIntakePaused || !ready || !lines.length || check === "running" || merging) return;
    const first = (Object.keys(errors) as Field[]).find((field) => errors[field]);
    if (first) {
      // The field's error and its accessible description must exist before it receives focus.
      flushSync(() => setTouched(true));
      focusCheckoutField(fieldIds[first]);
      return;
    }
    if (dutyDue > 0 && !consent) {
      flushSync(() => setConsentError(true));
      focusCheckoutField("co-consent");
      return;
    }
    if (blocked) { document.getElementById("co-changes")?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    // The quote lives 15 minutes (lib/market/domain.ts): an older one is checked with the stores again first, so the
    // server never answers «Расчёт истёк» to a page that cannot renew it. The customer sees the new total, then pays.
    if (quoteExpired(lines)) { await recheck(); return; }
    placing.current = true; setPaying(true);
    try {
      const signature = cartSignature(state.cart);
      if (checkoutKey.current?.signature !== signature) checkoutKey.current = { signature, key: crypto.randomUUID() };
      const key = checkoutKey.current.key;
      // Keep only the idempotency key on this history entry. A reload can use it to find a saved request.
      window.history.replaceState({ ...window.history.state, atlasCheckoutAttempt: key }, "");
      const sentDelivery = manual && onlyServedCity ? { ...delivery, region: onlyServedCity, city: onlyServedCity } : delivery;
      const ok = await act({
        type: "checkout", key, signature, useBalance, expectedCredit: credit, consentVersion: customsVersion,
        purchaseConfirmation: { version: purchaseOfferVersion, payable },
        customsDuty: customsChoices.help ? duty : undefined,
        delivery: sentDelivery, deliveryProfileId: manual ? undefined : selected,
        identityProfileId: manual ? undefined : (state.identityProfiles ?? (state.identityProfile ? [state.identityProfile] : [])).find((identity) => identity.recipientProfileId === selected)?.documentId,
        postalCode: savedNeedsPostal ? savedPostal : undefined,
        saveRecipientLabel: manual && saveRecipient ? (state.deliveryProfiles.length ? delivery.recipient.trim().slice(0, 60) : rc.labels.home) : undefined,
        ...(promo && discount ? { promoCode: promo.code, promoDiscount: discount } : {}),
      }, { queue: true });
      if (!ok) {
        const code = lastActionError()?.code ?? "";
        if (code === orderIntakePausedCode) {
          flushSync(() => setOrderIntakePaused(true));
          focusCheckoutField("co-intake-message");
          return;
        }
        // The quote ran out or the tariff changed meanwhile: the stores are asked again and the new total is shown.
        if (code === "err_75" || code === "err_76") { await recheck(); return; }
        if (promoCodes.has(code)) {
          flushSync(() => {
            setPromo(null);
            setPromoOpen(true);
            setPromoError(serverError(locale, code));
          });
          focusCheckoutField("co-promo-input");
        } else if (repricedCodes.has(code)) { setCheck("done"); window.scrollTo({ top: 0, behavior: "smooth" }); }
        return;
      }
      checkoutKey.current = null;
      showPlacedCheckout(key);
      flushSync(() => {setOpenTelegramFor(key);setPlaced(key)});
      window.scrollTo({ top: 0, behavior: "instant" });
    } finally { placing.current = false; setPaying(false); }
  }
  async function recheck() {
    if ((await runCheck()) === "done") toast.message(t.checkout.check.rechecked);
  }
  // A lost response or a refresh can leave the browser without an acknowledgement. Only a matching order in
  // the authenticated account confirms that the request was saved.
  useEffect(() => {
    if (!ready || placed || placing.current) return;
    const tried = checkoutKey.current?.key ?? window.history.state?.atlasCheckoutAttempt;
    if (typeof tried !== "string" || !state.orders.some((order) => order.batchId === tried)) return;
    checkoutKey.current = null;
    queueMicrotask(() => {
      setPlaced(tried);
      showPlacedCheckout(tried);
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  }, [state.orders, placed, paying, ready]);
  const placedOrders = placed ? state.orders.filter((order) => order.batchId === placed) : [];

  // Signed in on this page (a code, Telegram): focus moves to the next step, Получатель, instead of falling to the page.
  const signedInHere = useRef(false);
  useEffect(() => {
    if (status === "guest") { signedInHere.current = true; return; }
    if (!ready || !signedInHere.current) return;
    signedInHere.current = false;
    window.requestAnimationFrame(() => document.getElementById("co-recipient-title")?.focus());
  }, [status, ready]);

  if (placed) return <PlacedView orders={placedOrders} loading={!ready && status !== "guest"} guest={status === "guest"} auto={openTelegramFor===placed} locale={locale} onSignedIn={() => void refresh()} />;

  // ---- An item tapped in the summary: its catalog card in the product sheet (the catalog is read on the first tap).
  function openItem(item: CartItem) {
    const url = item.product.sourceUrl;
    if (!url) return;
    setSheetVariant(item.variant);
    const match = catalogProducts.find((product) => product.sourceUrl && catalogUrlKey(product.sourceUrl) === catalogUrlKey(url));
    if (match) { setSheetProduct(match); return; }
    if (catalogReady) { window.location.assign(`/order-by-link?url=${encodeURIComponent(url)}`); return; }
    setOpening(url); void loadCatalog();
  }

  // ---- Who is here
  const loadingAccount = status === "loading";
  // Steps are numbered from the recipient for a signed-in customer (no sign-in step on the page).
  const step = (n: number) => signedIn ? n - 1 : n;
  const signedIn = ready;
  const guestItems = !signedIn ? estimateGuestCart(guest.cart, pricing) : [];
  const shownLines: CartItem[] = signedIn ? lines : guestItems;
  const shownSums = signedIn ? sums : sumQuotes(guestItems.map((item) => item.quote));
  const shownBill = signedIn ? bill : orderBill(shownSums.total);
  const shownWeight = signedIn ? weight : Math.round(guestItems.reduce((sum, item) => sum + item.quote.weight, 0) * 100) / 100;
  const nothing = signedIn ? !lines.length && !merging && !waitingGuest : !guestItems.length && status === "guest";
  const changes = signedIn ? lines.filter((item) => item.priceChange || item.sourceIssue) : [];
  const later = state.cart.filter((item) => item.selected === false).reduce((sum, item) => sum + item.quantity, 0);
  const guestDuty = !signedIn && cartGoodsUsd(guestItems) > (pricing.customsAllowanceUsd ?? courierAllowanceUsd);

  const pauseNotice = orderIntakePaused && <section className="co-notice warn co-intake-notice" aria-labelledby="co-intake-message">
    <TriangleAlert size={16} aria-hidden="true" />
    <p id="co-intake-message" role="status" tabIndex={-1}>{serverError(locale, orderIntakePausedCode)}</p>
    <button type="button" className="text-button" disabled={checkingIntake} aria-busy={checkingIntake || undefined} onClick={() => void recheckIntake()}>{checkingIntake ? t.checkout.pause.checking : t.checkout.pause.recheck}</button>
  </section>;
  if (nothing && !loadingAccount) return <div className="co-page">
    <header className="co-head"><h1 id="co-checkout-heading" tabIndex={-1}>{t.checkout.title}</h1></header>
    {pauseNotice}
    <section className="co-empty basket-empty"><span className="basket-empty-icon" aria-hidden="true"><ShoppingBag size={28} /></span><h2>{t.checkout.empty}</h2><p>{cc.empty.text}</p>
      <div className="basket-empty-actions"><Link className="btn primary" href="/catalog">{t.checkout.emptyAction}<ArrowRight size={18} aria-hidden="true" /></Link><Link className="btn secondary" href="/order-by-link"><ClipboardPaste size={18} aria-hidden="true" />{cc.empty.paste}</Link></div>
    </section>
  </div>;

  const busyNow = paying || check === "running" || merging || waitingGuest && signedIn;
  const canPay = signedIn && lines.length > 0 && !busyNow && !blocked && !customsBusy && !orderIntakePaused;
  const payLabel = paying ? t.checkout.pay.busy : merging || (waitingGuest && signedIn) ? t.merge.moving : check === "running" ? t.checkout.check.running : launchCopy[locale].proceed;

  const purchaseNotice = (id: string) => <p id={id} className="co-demo co-purchase-notice">
    {t.checkout.purchase.before}<Link href="/terms#offer" target="_blank">{t.checkout.purchase.link}</Link>{t.checkout.purchase.after}
  </p>;
  const payButton = (short = false) => orderIntakePaused
    ? <button type="button" className="btn secondary co-pay" disabled aria-describedby="co-intake-message">{t.checkout.pause.label}</button>
    : signedIn
    ? <button type="button" className="btn primary co-pay" disabled={!canPay} aria-busy={busyNow || undefined} aria-describedby={short ? "co-purchase-mobile" : "co-purchase-desktop"} onClick={() => void pay()}>{busyNow ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}<span>{payLabel}</span></button>
    : <a className="btn primary co-pay" href="#co-signin-title" onClick={(event) => { event.preventDefault(); const title = document.getElementById("co-signin-title"); title?.scrollIntoView({ block: "start", behavior: "smooth" }); title?.focus({ preventScroll: true }); }}><UserRound size={16} aria-hidden="true" /><span>{t.checkout.pay.signinFirst}</span></a>;

  // Until the account answers, the blocks keep their room unseen: a member's page no longer shows the guest's layout first
  // and then jumps (layout shift 0.27 on computers, 0.68 on phones before, polish 1.11.2026).
  return <div className={"co-page" + (loadingAccount ? " is-loading" : "")} aria-busy={loadingAccount || undefined}>
    <header className="co-head">
      <Link className="co-back" href="/cart"><ArrowLeft size={16} aria-hidden="true" />{t.checkout.back}</Link>
      <h1 id="co-checkout-heading" tabIndex={-1}>{t.checkout.title}</h1>
    </header>
    {pauseNotice}
    <div className="co-layout">
      <div className="co-main">
        <div id="checkout-consent-slot" className="co-consent-slot inline-consent-slot" />
        {/* 1 · Вход — only for a guest: a signed-in customer starts at the recipient (owner, 2 November 2026). */}
        {!signedIn && <Block index={1} id="co-signin-title" title={t.checkout.signin.title}>
          {loadingAccount ? <div className="login-skeleton" role="status"><span className="sr-only">{t.merge.moving}</span><i aria-hidden="true" /><b aria-hidden="true" /></div>
            : <><p className="co-hint">{t.checkout.signin.hint}</p><CheckoutSignIn locale={locale} onDone={() => void refresh()} /></>}
        </Block>}

        {/* What changed at the store since the item was added (Сверка цены), and anything blocking the order. The live
            region is on the page from the start, so a screen reader announces the change when the check brings it. */}
        <p className="sr-only" aria-live="polite">{signedIn && changes.length > 0 ? (blocked ? cc.item.issues.variant : t.checkout.check.changedTitle) : ""}</p>
        {/* Сверка цены has one row of a fixed height from the first paint to the answer: «Сверяем…», then «сверены» (or the
            failure with «Повторить» in the same place), so the blocks below never move when the stores answer (layout
            shift 0.08 on phones before, owner 2 November 2026). */}
        {signedIn && (lines.length > 0 || merging || waitingGuest) && (check === "failed"
          ? <p className="co-checking co-notice warn" role="alert"><TriangleAlert size={16} aria-hidden="true" /><span>{t.checkout.check.failed}</span><button type="button" className="text-button" onClick={() => void runCheck()}>{t.checkout.check.retry}</button></p>
          : <p className={"co-checking" + (check === "done" && !merging && !waitingGuest ? " is-done" : "")} role="status">{check === "done" && !merging && !waitingGuest ? <CircleCheck size={16} aria-hidden="true" /> : <Loader2 size={16} className="spin" aria-hidden="true" />}<span>{merging || waitingGuest ? t.merge.moving : check === "done" ? t.checkout.check.done : t.checkout.check.running}</span></p>)}
        {signedIn && changes.length > 0 && <section id="co-changes" className={"co-changes" + (blocked ? " is-blocked" : "")} aria-labelledby="co-changes-title">
          <h2 id="co-changes-title"><Info size={16} aria-hidden="true" />{blocked ? cc.item.issues.variant : t.checkout.check.changedTitle}</h2>
          <ul>{changes.map((item) => {
            const change = item.priceChange, currency = change?.currency ?? item.product.sourceCurrency ?? "USD";
            return <li key={item.id}><b>{productTitle(item.product.name, item.product.brand)}</b>
              {change && change.price !== change.previousPrice && <span>{(change.price > change.previousPrice ? cc.item.priceUp : cc.item.priceDown)(storeMoney(change.previousPrice, currency, locale), storeMoney(change.price, currency, locale))}</span>}
              {change?.shipping !== undefined && change.shipping !== change.previousShipping && <span>{cc.item.shippingChanged(storeMoney(change.previousShipping ?? 0, item.product.sourceShippingCurrency ?? currency, locale), storeMoney(change.shipping, item.product.sourceShippingCurrency ?? currency, locale))}</span>}
              {item.sourceIssue && <span className={blockingSourceIssue(item) ? "co-issue" : ""}>{cc.item.issues[item.sourceIssue.kind]}</span>}
            </li>;
          })}</ul>
          <p className="co-hint">{blocked ? <Link href="/cart">{t.checkout.back}</Link> : t.checkout.check.changedHint}</p>
        </section>}

        {/* 2 · Получатель */}
        <Block index={step(2)} id="co-recipient-title" title={t.checkout.recipient.title} locked={!signedIn} lockedText={t.checkout.signin.locked}
>
          {signedIn && <>
            {/* Saved recipients as radio cards, the chosen one ticked; «+ Новый получатель» is the last, dashed card and opens
                the form below (2 November 2026). Choosing a saved one again always shows it exactly as before. */}
            {state.deliveryProfiles.length > 0 && <fieldset className="co-recipients co-rcards"><legend className="sr-only">{t.checkout.recipient.list}</legend>
              {state.deliveryProfiles.map((profile) => {
                const ok = isServedRegion(profile.region);
                return <label key={profile.id} className={"co-rcard" + (selected === profile.id ? " selected" : "") + (ok ? "" : " unavailable")}>
                  <input type="radio" className="sr-only" name="co-recipient" value={profile.id} disabled={!ok} checked={selected === profile.id} onChange={() => { setChosen(profile.id); setTouched(false); setTouchedFields({}); }} />
                  <span className="co-rcard-text"><b>{profile.recipient}{profile.primary && <em>{cc.checkout.primary}</em>}</b><small>{[profile.phone, ok ? deliveryAddressLine(profile) : cc.checkout.outsideServed].filter(Boolean).join(" · ")}</small></span>
                  <span className="co-rcard-mark" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
                </label>;
              })}
              <label className={"co-rcard co-rcard-new" + (manual ? " selected" : "")}>
                <input type="radio" className="sr-only" name="co-recipient" value="manual" checked={manual} onChange={() => { flushSync(() => { setChosen("manual"); setDraft(draft ?? { ...emptyDelivery }); setTouched(false); setTouchedFields({}); }); document.getElementById(fieldIds.recipient)?.focus(); }} />
                <span className="co-rcard-text"><b><Plus size={16} aria-hidden="true" />{t.checkout.recipient.add}</b></span>
                <span className="co-rcard-mark" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
              </label>
            </fieldset>}
            {savedNeedsPostal && <div className={"field" + (invalid("savedPostal") ? " invalid" : "")}><label htmlFor={fieldIds.savedPostal}>{cc.checkout.postal}</label><input id={fieldIds.savedPostal} enterKeyHint="done" onKeyDown={enterTo(null)} autoComplete="postal-code" inputMode="numeric" maxLength={6} required aria-invalid={invalid("savedPostal")} aria-describedby={describedBy("savedPostal", cc.checkout.postalMissing)} value={savedPostal} onBlur={(event) => touch("savedPostal", event.currentTarget.value)} onChange={(event) => setSavedPostal(event.target.value.replace(/\D/g, "").slice(0, 6))} />{hint("savedPostal", cc.checkout.postalMissing)}</div>}
            {manual && <div className="co-form">
              <div className="co-two">
                <div className={"field" + (invalid("recipient") ? " invalid" : "")}><label htmlFor={fieldIds.recipient}>{cc.checkout.recipient}</label><input id={fieldIds.recipient} enterKeyHint="next" onKeyDown={enterTo(fieldIds.phone)} autoComplete="name" autoCapitalize="words" required minLength={2} maxLength={100} aria-invalid={invalid("recipient")} aria-describedby={describedBy("recipient")} value={delivery.recipient} onBlur={(event) => touch("recipient", event.currentTarget.value)} onChange={(event) => setDelivery({ ...delivery, recipient: capitalizeWords(event.target.value) })} />{hint("recipient")}</div>
                <div className={"field" + (invalid("phone") ? " invalid" : "")}><label htmlFor={fieldIds.phone}>{cc.checkout.phone}<span className="sr-only"> +998</span></label><span className="rf-phone"><span aria-hidden="true">+998</span><UzPhoneInput id={fieldIds.phone} enterKeyHint="next" onKeyDown={enterTo(fieldIds.address)} required aria-invalid={invalid("phone")} aria-describedby={describedBy("phone")} digits={uzPhoneDigits(delivery.phone)} onBlur={(event) => touch("phone", event.currentTarget.value)} onDigits={(digits) => setDelivery({ ...delivery, phone: uzPhone(digits) })} /></span>{hint("phone")}</div>
              </div>
              {onlyServedCity && <p className="co-served"><MapPin size={16} aria-hidden="true" /><span><b>{cc.checkout.city}: {regionLabel(onlyServedCity, locale)}</b><small>{cc.checkout.servedOnly}</small></span></p>}
              <div className={"field" + (invalid("address") ? " invalid" : "")}><label htmlFor={fieldIds.address}>{cc.checkout.street}</label><input id={fieldIds.address} enterKeyHint="next" onKeyDown={enterTo(fieldIds.postal)} list="co-streets" autoComplete="street-address" autoCapitalize="sentences" required minLength={5} maxLength={220} aria-invalid={invalid("address")} aria-describedby={describedBy("address")} placeholder={cc.checkout.streetPlaceholder} value={delivery.address} onBlur={(event) => touch("address", event.currentTarget.value)} onChange={(event) => setDelivery({ ...delivery, address: capitalizeFirst(event.target.value) })} /><datalist id="co-streets">{suggestions(streets, delivery.address).map((value) => <option key={value} value={value} />)}</datalist>{hint("address")}</div>
              <div className="co-two">
                <div className={"field" + (invalid("postal") ? " invalid" : "")}><label htmlFor={fieldIds.postal}>{cc.checkout.postal}</label><input id={fieldIds.postal} enterKeyHint="done" onKeyDown={enterTo(null)} autoComplete="postal-code" inputMode="numeric" required maxLength={6} aria-invalid={invalid("postal")} aria-describedby={describedBy("postal", cc.checkout.postalHint)} value={delivery.postalCode} onBlur={(event) => touch("postal", event.currentTarget.value)} onChange={(event) => setDelivery({ ...delivery, postalCode: event.target.value.replace(/\D/g, "").slice(0, 6) })} />{hint("postal", cc.checkout.postalHint)}</div>
                {commentOpen || delivery.comment.trim()
                  ? <div className="field"><label htmlFor="co-comment">{cc.checkout.comment} <span className="rf-optional">({rc.optional})</span></label><input id="co-comment" maxLength={300} value={delivery.comment} onChange={(event) => setDelivery({ ...delivery, comment: event.target.value })} /></div>
                  : <button type="button" className="text-button co-add-comment" onClick={() => { flushSync(() => setCommentOpen(true)); document.getElementById("co-comment")?.focus(); }}><Plus size={16} aria-hidden="true" />{cc.checkout.addComment}</button>}
              </div>
              <div className="co-check"><Checkbox id="co-save-recipient" checked={saveRecipient} onCheckedChange={(value) => setSaveRecipient(value === true)} /><label htmlFor="co-save-recipient">{cc.checkout.saveRecipient}</label></div>
            </div>}
            <p className="co-note"><IdCard size={16} aria-hidden="true" />{t.checkout.recipient.passportLater}</p>
          </>}
        </Block>

        {/* 3 · Доставка */}
        <Block index={step(3)} id="co-speed-title" title={t.checkout.speed.title} locked={!signedIn} lockedText={t.checkout.signin.locked}>
          {signedIn && <DeliverySpeedSwitch value={speed} options={deliverySpeedOptions(pricing, speedCountries, locale)} locale={locale} busy={speedBusy} note={fasterText(pricing, speedCountries, locale)} onChange={(next) => void changeSpeed(next)} />}
        </Block>

        {/* 4 · Таможня: only when this recipient owes a duty; otherwise one line in the sum says there is none. */}
        {signedIn && dutyDue > 0 && <Block index={step(4)} id="co-customs-title" title={t.checkout.customs.title}>
          <CustomsPanel estimate={customs} choices={customsChoices} locale={locale} pricing={pricing} profiles={[]} onChoices={(next) => void saveCustoms(next)} net={goods} helpAmount={customsHelpAmount} remembered={customsRemembered} busy={customsBusy} remember={customsRemember} onRemember={setCustomsRemember} />
          <div className={"co-check co-consent" + (consentError ? " invalid" : "")}>
            <Checkbox id="co-consent" aria-label={cc.checkout.consent.before + cc.checkout.consent.link + cc.checkout.consent.after} checked={consent} aria-invalid={consentError} aria-describedby={consentError ? "co-consent-error" : undefined} onCheckedChange={(value) => { setConsent(value === true); if (value === true) setConsentError(false); }} />
            <label htmlFor="co-consent">{cc.checkout.consent.before}<Link href="/customs" target="_blank">{cc.checkout.consent.link}</Link>{cc.checkout.consent.after}</label>
          </div>
          {consentError && <p id="co-consent-error" className="co-error" role="alert">{cc.checkout.consentRequired}</p>}
        </Block>}
      </div>

      {/* 5 · Из чего сумма, promo code and the pay button; stays in view on a wide screen. */}
      <aside className="co-summary" aria-labelledby="co-sum-title">
        <h2 id="co-sum-title">{t.checkout.sum.title}</h2>
        {/* Each item opens its product in the sheet (the catalog card behind it), or its link page (2 November 2026). */}
        <ul className="co-items">{shownLines.map((item) => <li key={item.id}>
          <button type="button" className="co-item-open" onPointerEnter={preloadProductSheet} onFocus={preloadProductSheet} onClick={() => openItem(item)} aria-label={productTitle(item.product.name, item.product.brand)}>
            <span className="co-item-photo"><ProductImage product={item.product} locale={locale} decorative size={120} /></span>
            <span className="co-item-text"><b>{productTitle(item.product.name, item.product.brand)}</b><small>{[shownVariant(item.variant, item.product.sourceOptions), item.quantity > 1 ? `× ${item.quantity}` : ""].filter(Boolean).join(" · ")}</small></span>
          </button>
          <span className="co-item-sum">{formatSum(item.quote.merchandise, locale)}</span>
        </li>)}</ul>
        {later > 0 && <p className="co-hint">{t.checkout.sum.later(later)}</p>}
        <dl className="co-lines">
          {/* The same lines as the cart (app/calc-summary.tsx CalcLines): items · Сервис Atlas · delivery · duty (owner, 2 November 2026). */}
          <div><dt>{k.lines.items}</dt><dd><Money value={shownSums.merchandise} locale={locale} /></dd></div>
          {/* Just the line and its amount (owner, 29.11.2026), as in the cart summary. */}
          <div><dt>{k.lines.service}</dt><dd><Money value={shownSums.service + shownSums.buyout + shownSums.conversion + shownSums.customsHelp} locale={locale} /></dd></div>
          {discount > 0 && promo && <div className="co-line-promo"><dt><span><Tag size={14} aria-hidden="true" />{t.checkout.sum.promo(promoCodeText(promo.code, locale))}</span><small>{t.checkout.sum.promoBase}</small></dt><dd>−<Money value={discount} locale={locale} /></dd></div>}
          <div><dt>{k.lines.delivery(kgText(shownWeight, locale), k.speeds[signedIn ? speed : guest.cart.speed ?? defaultDeliverySpeed])}</dt><dd><Money value={shownSums.shipping + shownSums.deliveryMargin} locale={locale} /></dd></div>
          {shownSums.reserve > 0 && <div><dt>{k.lines.intlReserve}</dt><dd><Money value={shownSums.reserve} locale={locale} /></dd></div>}
          {shownSums.sourceShipping > 0 && <div><dt>{k.lines.storeShipping}</dt><dd><Money value={shownSums.sourceShipping} locale={locale} /></dd></div>}
          {shownSums.insurance > 0 && <div><dt>{t.checkout.sum.guarantee}</dt><dd><Money value={shownSums.insurance} locale={locale} /></dd></div>}
          {shownSums.optionalServices > 0 && <div><dt>{k.lines.optional}</dt><dd><Money value={shownSums.optionalServices} locale={locale} /></dd></div>}
          {signedIn && (duty > 0
            ? <div><dt>{t.checkout.sum.duty}</dt><dd><Money value={duty} locale={locale} /></dd></div>
            : dutyDue > 0 ? <div className="co-line-apart"><dt>{t.checkout.sum.duty} ≈</dt><dd>{formatSum(dutyDue, locale)}</dd></div>
            : <div className="co-line-zero"><dt>{t.checkout.sum.duty}</dt><dd><span className="co-pill">{t.checkout.customs.noneShort}</span></dd></div>)}
          {guestDuty && <div className="co-line-apart"><dt>{t.checkout.sum.dutyLater}</dt><dd>—</dd></div>}
          {shownBill.vat > 0 && <div><dt>{k.vat}</dt><dd><Money value={shownBill.vat} locale={locale} /></dd></div>}
          {credit > 0 && <div><dt>{t.checkout.sum.balance}</dt><dd>−<Money value={credit} locale={locale} /></dd></div>}
          <div className="co-total"><dt>{t.checkout.sum.total}</dt><dd>{!signedIn && "≈ "}<Money value={signedIn ? payable : shownBill.total} locale={locale} animate /></dd></div>
        </dl>
        {!signedIn && <p className="co-hint">{t.guest.estimate}</p>}
        {signedIn && balance > 0 && <div className="co-check"><Checkbox id="co-balance" checked={useBalance} onCheckedChange={(value) => setUseBalance(value === true)} /><label htmlFor="co-balance">{cc.summary.balance}<small>{cc.summary.available}: {formatSum(balance, locale)}</small></label></div>}

        {/* 6 · Промокод */}
        {signedIn && <div className="co-promo">
          {promo && discount > 0 ? <p id="co-promo-applied" className="co-promo-applied" role="status" tabIndex={-1}><BadgeCheck size={16} aria-hidden="true" /><span>{t.checkout.promo.applied(promoCodeText(promo.code, locale), formatSum(discount, locale))}<small>{t.checkout.promo.onlyService}</small></span><button type="button" className="icon-btn" aria-label={t.checkout.promo.remove} onClick={() => { setPromo(null); setPromoText(""); setPromoError(""); }}><X size={16} aria-hidden="true" /></button></p>
            : promoOpen || promoText || promoError ? <form className="co-promo-form" noValidate onSubmit={(event) => { event.preventDefault(); void applyPromo(); }}>
              <label htmlFor="co-promo-input">{t.checkout.promo.label}</label>
              <div className="co-promo-row">
                <input id="co-promo-input" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} placeholder={t.checkout.promo.placeholder} aria-invalid={Boolean(promoError || promoBelowMin) || undefined} aria-describedby="co-promo-hint" value={promoText} onChange={(event) => { setPromoText(event.target.value); setPromoError(""); if (promo) setPromo(null); }} />
                <button type="submit" className="btn secondary" disabled={promoBusy || !promoText.trim()} aria-busy={promoBusy || undefined}>{promoBusy ? <Loader2 size={16} className="spin" aria-label={t.checkout.promo.checking} /> : t.checkout.promo.apply}</button>
              </div>
              <small id="co-promo-hint" className={promoError || promoBelowMin ? "co-error" : ""} role={promoError || promoBelowMin ? "alert" : undefined}>{promoError || (promoBelowMin && promo?.minOrder ? serverError(locale, "err_90") + " " + t.checkout.promo.minOrder(formatSum(promo.minOrder, locale)) : t.checkout.promo.onlyService)}</small>
            </form>
            : <button type="button" className="text-button co-promo-open" onClick={() => { flushSync(() => setPromoOpen(true)); document.getElementById("co-promo-input")?.focus(); }}><Tag size={16} aria-hidden="true" />{t.checkout.promo.open}</button>}
        </div>}
        {signedIn && dutyDue <= 0 && <p className="co-hint">{cc.checkout.consentImplied.before}<Link href="/customs" target="_blank">{cc.checkout.consentImplied.link}</Link>{cc.checkout.consentImplied.after}</p>}
        {/* On a wide screen the button stands under the sum it pays (the aside stays in view); on a phone it is in the pinned bar. */}
        <div className="co-summary-pay">{payButton()}{signedIn && !orderIntakePaused && purchaseNotice("co-purchase-desktop")}</div>
        <p className="co-hint">{launchCopy[locale].review}</p>
      </aside>
    </div>

    {/* The pay bar: pinned to the bottom on every screen, above the phone's home indicator (safe area). */}
    <div className="co-paybar" role="region" aria-label={t.checkout.sum.total}>
      <div className="co-paybar-inner">
        <div className="co-paybar-sum"><span>{signedIn ? t.checkout.sum.total : t.checkout.sum.items(shownLines.reduce((sum, item) => sum + item.quantity, 0))}</span><strong>{!signedIn && "≈ "}<Money value={signedIn ? payable : shownBill.total} locale={locale} /></strong></div>
        {payButton(true)}
      </div>
      {signedIn && !orderIntakePaused && purchaseNotice("co-purchase-mobile")}
    </div>
    <LazyProductSheet product={sheetProduct} variant={sheetVariant} onClose={() => setSheetProduct(null)} />
  </div>;
}

/** The saved request survives leaving the browser or opening Telegram on another device. */
function PlacedView({ orders, loading, guest, auto, locale, onSignedIn }: { orders: Order[]; loading: boolean; guest: boolean; auto: boolean; locale: Locale; onSignedIn: () => void }) {
  const { state } = useMarket();
  const t = checkoutCopy[locale].success;
  const launch=launchCopy[locale];
  const first = orders[0];
  const manual=orders.some(order=>order.manualCheckout);
  const receipt=receiptPaymentCopy[locale], receiptDue=receiptPaymentAmount(orders,state.entries);
  const activeManual=orders.find(order=>order.manualCheckout&&!order.cancelled&&((order.payment?.status==='pending'&&!isPaymentDueOnReceipt(order))||order.extraCharges?.some(charge=>charge.status==='pending')));
  const title=first?(manual?launch.saved:t.title):checkoutCopy[locale].checkout.title;
  const recipientId = first?.deliveryProfileId;
  const identities = state.identityProfiles ?? (state.identityProfile ? [state.identityProfile] : []);
  const passportReady = Boolean(first?.identity || (recipientId && identities.some((identity) => identity.recipientProfileId === recipientId)));
  const paid = orders.length > 0 && orders.every((order) => order.payment?.status === "paid");
  // The screen says what happened: the heading takes the focus (a screen reader reads it) and the tab is named after it.
  useEffect(() => {
    document.getElementById("co-placed-title")?.focus();
    const before = document.title;
    document.title = title + " · Atlas";
    return () => { document.title = before; };
  }, [title]);
  return <div className="co-page co-placed-page">
    <section className="co-placed" aria-labelledby="co-placed-title">
      {first && <svg className="co-placed-mark" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" /><path d="M20 33.5l8 8 16-17" /></svg>}
      <h1 id="co-placed-title" tabIndex={-1}>{title}</h1>
      {guest ? <div className="co-placed-signin"><p>{t.signin}</p><CheckoutSignIn locale={locale} onDone={onSignedIn} /></div>
        : loading ? <p className="co-hint"><Loader2 size={16} className="spin" aria-hidden="true" /></p> : !first ? <p>{launch.checkoutMissing}</p> : <>
        {!manual&&paid&&<p>{t.text(orders.length)}</p>}
        <dl className="co-placed-facts">
          <div><dt>{t.numbers}</dt><dd>{orders.map((order) => <Link key={order.id} href={"/orders#" + encodeURIComponent(order.id)}>{order.id}</Link>)}</dd></div>
          <div><dt>{manual?launch.amount:t.total}</dt><dd><Money value={orders.reduce((sum, order) => sum + order.quote.total, 0)} locale={locale} />{paid && <em className="co-paid"><CircleCheck size={14} aria-hidden="true" />{t.paid}</em>}</dd></div>
          {receiptDue>0&&<div><dt>{receipt.amount}</dt><dd><Money value={receiptDue} locale={locale}/></dd></div>}
          {first.delivery&&<div><dt>{receipt.address}</dt><dd>{[first.delivery.recipient,deliveryAddressLine(first.delivery)].filter(Boolean).join(' · ')}</dd></div>}
        </dl>
        {activeManual?.batchId&&<OrderTelegramLink key={activeManual.batchId} batchId={activeManual.batchId} locale={locale} auto={auto}/>}
        {!manual&&!paid&&<p className="co-hint">{launch.payment}</p>}
      </>}
      {/* Only the paid mark is announced when it arrives, not the whole screen again. */}
      <p className="sr-only" aria-live="polite">{paid ? t.paidNow : ""}</p>
    </section>
    {first && paid && <section className="co-passport" aria-labelledby="co-passport-title">
      <IdCard size={22} aria-hidden="true" />
      <div>
        <h2 id="co-passport-title">{t.passportTitle}</h2>
        <p>{passportReady ? t.passportReady : t.passportText(first.delivery?.recipient ?? "")}</p>
      </div>
      {!passportReady && <Link className="btn primary" href={documentsPath(recipientId || undefined)}>{t.addPassport}<ArrowRight size={18} aria-hidden="true" /></Link>}
    </section>}
    {!guest && <div className="co-placed-links"><Link className="btn secondary" href={first ? "/orders#" + encodeURIComponent(first.id) : "/orders"}>{t.orders}</Link><Link className="text-button" href="/catalog">{t.catalog}</Link></div>}
  </div>;
}
