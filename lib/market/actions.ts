import { z } from "zod";
import {
  productSchema,
  addToCart,
  changeQuantity,
  renewCart,
  repriceCart,
  customsHelpChosen,
  withCustomsHelpFor,
  confirmCustomsDuty,
  approveCustomsExtra,
  checkoutCart,
  advanceOrder,
  markPickupReady,
  receiveOrder,
  approveExtra,
  confirmStoreShipping,
  approveStoreShippingExtra,
  requestExtraCharge,
  cancelExtraCharge,
  payExtraCharge,
  reportParcelClaim,
  decideParcelClaim,
  parcelClaimKindSchema,
  cancelOrder,
  cancelOrderByStaff,
  deliverySpeedSchema,
  setCartDeliverySpeed,
  balanceOf,
  totalOf,
  orderBill,
  validateSource,
  tariff,
  markNotificationsRead,
  deliveryProfileSchema,
  assertDeliveryAddress,
  storeDiscount,
  clientCommunicationSchema,
  confirmDemoPayment,
  confirmDemoBatchPayment,
  setBatchPaymentOnReceipt,
  updateCommunication,
  supportAnswered,
  assignOrder,
  addStaffNote,
  updateOrderIssueCase,
  sendCustomerNotification,
  setParcel,
  confirmIdentity,
  clearIdentity,
  saveDeliveryProfile,
  submitDeclarationPreview,
  createChangeRequest,
  respondToChangeRequest,
  inspectWarehouseOrder,
  setCartServices,
  requestWarehouseService,
  completeWarehouseService,
  declineWarehouseService,
  changeRequestKindSchema,
  warehouseConditionSchema,
  warehouseServiceSchema,
  orderIssueCategorySchema,
  orderIssueStatusSchema,
  cartCustomsSchema,
  setCartNote,
  setCartSelection,
  checkoutLines,
  setCartCustoms,
  acceptConsents,
  setCookieConsent,
  products,
  consentKeySchema,
  type Pricing,
  type Product,
  type State,
} from "./domain.ts";
import { cartCustomsEstimate } from "./allowance.ts";
import { assertCartPolicy, defaultPolicy, productRestriction, type Policy } from "./policy.ts";
import { customsVersion, paddedWeight, toUsd } from "./world.ts";
import { safeImage } from "../importer/extract.ts";
import { cookieConsentVersion } from "./cookie-consent.ts";
import { launchContactFields } from "./launch-contact.ts";
import { normalizePromoCode, promoDiscount, promoErrors, promoOrderSum, promoProblem, type PromoRule } from "./promo.ts";

/** How long the server keeps removed cart lines for «Вернуть»: the toast shows for 8 s, the rest covers a slow network. */
export const cartRestoreMs = 60_000;
const id = z.string().max(5000),
  amount = z.number().finite().nonnegative();
export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("favorite"), id }),
  z.object({ type: z.literal("contact-profile"), value: launchContactFields }),
  z.object({ type: z.literal("manual-payment-record"), id, batchId: z.string().min(1).max(80), amount: z.number().int().nonnegative() }),
  z.object({ type: z.literal("manual-payment-on-receipt"), id, batchId: z.string().min(1).max(80), amount: z.number().int().nonnegative(), enabled: z.boolean().optional() }),
  z.object({ type: z.literal("manual-extra-record"), id, chargeId: id, amount: z.number().int().positive() }),
  z.object({ type: z.literal("order-image"), id, image: z.string().max(5000) }),
  z.object({
    type: z.literal("cart-add"),
    product: productSchema,
    variant: z.string(),
    quantity: z.number().int().min(1).max(10).optional(),
    note: z.string().max(500).optional(),
    // A line of a guest's browser cart moved into the account after sign-in (redesign stage 6): the server checks it with
    // the store like any add, but a moved store price is taken (and shown on the line) instead of refusing the line.
    merge: z.boolean().optional(),
  }),
  // Several options of one product at once (sizes, colors), each with its own quantity; one store check covers them.
  z.object({
    type: z.literal("cart-add-many"),
    items: z.array(z.object({ product: productSchema, variant: z.string(), quantity: z.number().int().min(1).max(10) })).min(1).max(20),
    note: z.string().max(500).optional(),
  }),
  // `ids`: one product in several sizes shares one note and one set of services, written to each of its lines at once.
  z.object({ type: z.literal("cart-note"), id, note: z.string().max(500), ids: z.array(id).min(1).max(20).optional() }),
  z.object({ type: z.literal("cart-customs"), value: cartCustomsSchema }),
  z.object({
    type: z.literal("cart-quantity"),
    id,
    quantity: z.number().int().min(1).max(10),
  }),
  // `ids`: every option of one product at once ("remove all", "save for later"): one request, one repricing.
  z.object({ type: z.literal("cart-remove"), id, ids: z.array(id).min(1).max(20).optional() }),
  // «Вернуть» in the toast after a removal: the server's own copy of those lines, never one sent by the browser.
  z.object({ type: z.literal("cart-restore"), ids: z.array(id).min(1).max(20) }),
  z.object({ type: z.literal("cart-services"), id, serviceIds: z.array(z.string().min(2).max(80)).max(40), serviceUnits: z.record(z.string().min(2).max(80), z.number().int().min(1).max(100)).optional(), ids: z.array(id).min(1).max(20).optional() }),
  // Checkboxes in the cart: unticked lines stay in the cart for later and are left out of the next checkout.
  z.object({ type: z.literal("cart-select"), ids: z.array(id).min(1).max(20), selected: z.boolean() }),
  z.object({ type: z.literal("cart-renew") }),
  // Before checkout: the server checks prices with the stores and reprices the cart (app/api/actions/route.ts).
  z.object({ type: z.literal("cart-check") }),
  z.object({
    type: z.literal("checkout"),
    key: z.string().min(1).max(80),
    signature: z.string().max(100000),
    useBalance: z.boolean(),
    expectedCredit: amount,
    consentVersion: z.literal(customsVersion),
    // Older demo clients omit this. Only a checkout that presents the draft offer sends it.
    purchaseConfirmation: z.object({ version: z.string().trim().min(1).max(40), payable: amount }).optional(),
    delivery: deliveryProfileSchema.optional(),
    deliveryProfileId: z.string().min(1).max(80).optional(),
    identityProfileId: z.string().min(1).max(100).optional(),
    // Keeps an address typed at checkout as a saved recipient; the orders then refer to it.
    saveRecipientLabel: z.string().trim().min(1).max(60).optional(),
    // The postal code for a recipient saved before it was required; saved into that recipient.
    postalCode: z.string().trim().max(20).optional(),
    // "Atlas pays customs for me": the duty the confirmation step showed for this recipient (soum).
    customsDuty: amount.optional(),
    // A promo code (any case) and the discount the checkout page showed for it; the server finds, checks and counts it.
    promoCode: z.string().trim().min(1).max(40).optional(),
    promoDiscount: amount.optional(),
  }),
  z.object({ type: z.literal("payment-demo"), id }),
  z.object({ type: z.literal("payment-demo-batch"), batchId: z.string().min(1).max(80), amount: z.number().int().nonnegative() }),
  // Email/SMS settings and language only: the Telegram fields are the server's (see "telegram-notify").
  z.object({ type: z.literal("communication-save"), value: clientCommunicationSchema }),
  // `id` edits a saved recipient; `primary` chooses the default one. Older clients send neither.
  z.object({ type: z.literal("delivery-profile-save"), value: deliveryProfileSchema, label: z.string().trim().min(1).max(60), id: z.string().min(1).max(80).optional(), primary: z.boolean().optional() }),
  z.object({ type: z.literal("delivery-profile-remove"), id: z.string().min(1).max(80) }),
  z.object({ type: z.literal("support-create"), subject: z.string().trim().min(3).max(120), text: z.string().trim().min(1).max(1000) }),
  z.object({ type: z.literal("support-reply"), id: z.string().min(1).max(80), text: z.string().trim().min(1).max(1000) }),
  z.object({
    type: z.literal("assign-order"),
    id,
    team: z.enum(["Закупки", "Склад", "Поддержка", "Финансы"]),
    priority: z.enum(["Обычный", "Высокий", "Срочный"]),
  }),
  z.object({ type: z.literal("staff-note"), id, text: z.string().min(1).max(500) }),
  z.object({ type: z.literal("customer-notification"), id, title: z.string().trim().min(2).max(120), message: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal("order-issue-update"), id, category: orderIssueCategorySchema, status: orderIssueStatusSchema, proposedRefund: z.number().int().min(0).max(100_000_000).optional() }),
  z.object({
    type: z.literal("change-request-create"),
    id,
    kind: changeRequestKindSchema,
    title: z.string().trim().min(2).max(120),
    reason: z.string().trim().min(2).max(500),
    previousValue: z.string().trim().max(240).optional(),
    proposedValue: z.string().trim().max(240).optional(),
    warehouseServiceRequestId: z.string().min(1).max(100).optional(),
    resolvesWarehouseIssue: z.boolean().optional(),
    amountDelta: z.number().int().min(-100_000_000).max(100_000_000),
  }),
  z.object({
    type: z.literal("change-request-respond"),
    id,
    requestId: z.string().min(1).max(100),
    decision: z.enum(["approved", "declined"]),
    expectedAmountDelta: z.number().int().min(-100_000_000).max(100_000_000),
  }),
  z.object({
    type: z.literal("warehouse-inspect"),
    id,
    condition: warehouseConditionSchema,
    quantityReceived: z.number().int().min(0).max(100),
    notes: z.string().trim().max(500),
    services: z.array(warehouseServiceSchema).max(5),
    packageGroup: z.string().trim().max(80),
  }),
  z.object({ type: z.literal("warehouse-service-request"), id, serviceId: z.string().min(2).max(80), units: z.number().int().min(1).max(100).default(1), customerNote: z.string().trim().max(500).optional() }),
  z.object({ type: z.literal("warehouse-service-complete"), id, requestId: z.string().min(1).max(100) }),
  z.object({ type: z.literal("warehouse-service-decline"), id, requestId: z.string().min(1).max(100), reason: z.string().trim().min(2).max(500) }),
  z.object({
    type: z.literal("parcel-set"),
    id,
    carrier: z.string().min(2).max(80),
    trackingNumber: z.string().min(3).max(100),
    warehouseCode: z.string().max(80),
  }),
  z.object({ type: z.literal("advance"), id, expected: z.number().int() }),
  z.object({ type: z.literal("pickup-ready"), id }),
  z.object({
    type: z.literal("receive"),
    id,
    dimensions: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    /** Bought orders of the same store parcel that have not reached the warehouse: weigh the rest without them. */
    without: z.array(id).max(200).optional(),
  }),
  z.object({ type: z.literal("approve-extra"), id, amount }),
  z.object({ type: z.literal("confirm-store-shipping"), id, actualUsd: amount }),
  z.object({ type: z.literal("approve-store-shipping-extra"), id, amount }),
  z.object({ type: z.literal("confirm-customs-duty"), id, actualUsd: amount }),
  z.object({ type: z.literal("approve-customs-extra"), id, amount }),
  // An extra invoice on a paid order: the operator issues or withdraws it, the customer pays it (marked in Atlas).
  z.object({ type: z.literal("extra-charge-request"), id, amountUsd: z.number().finite().positive().max(10000), reason: z.string().trim().min(2).max(300), goods: z.boolean().optional() }),
  // A lost or damaged parcel: the customer files a claim, the operator approves an amount (to the balance) or declines.
  z.object({ type: z.literal("parcel-claim-report"), id, kind: parcelClaimKindSchema, description: z.string().trim().min(10).max(1000) }),
  z.object({ type: z.literal("parcel-claim-decide"), id, claimId: z.string().min(1).max(40), decision: z.enum(["approved", "declined"]), amount: z.number().int().min(0).max(1_000_000_000).optional(), note: z.string().trim().max(500).default("") }),
  z.object({ type: z.literal("extra-charge-cancel"), id, chargeId: z.string().min(1).max(40) }),
  z.object({ type: z.literal("extra-charge-pay"), id, chargeId: z.string().min(1).max(40), amount }),
  z.object({ type: z.literal("cancel"), id }),
  // Staff can cancel a line or explicitly select the remaining pre-purchase lines in this request.
  z.object({ type: z.literal("operator-cancel"), id, byStaff: z.literal(true).optional(), batchSize: z.number().int().min(2).optional(), reason: z.string().trim().max(200).optional() }),
  z.object({ type: z.literal("cart-delivery-speed"), speed: deliverySpeedSchema }),
  z.object({ type: z.literal("notifications-read") }),
  // Passport details are typed as text (13.10.2026: no scans); `documentId` only names an older scan, the server assigns one otherwise.
  z.object({ type: z.literal("identity-confirm"), documentId: z.string().min(1).max(100).optional(), recipientProfileId: z.string().min(1).max(80).optional(), firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), birthDate: z.string(), passportNumber: z.string().min(6).max(24), pinfl: z.string().trim().max(24).optional(), nationality: z.string().trim().max(80) }),
  z.object({ type: z.literal("identity-clear"), documentId: z.string().min(1).max(100) }),
  z.object({ type: z.literal("declaration-preview"), orderIds: z.array(z.string().max(100)).min(1).max(30) }),
  // Data-processing consent (privacy policy, terms of use) at a document version; the server also writes it to market_legal_consents.
  z.object({ type: z.literal("consent-accept"), documents: z.array(consentKeySchema).min(1).max(2), version: z.string().trim().min(1).max(40) }),
  // Optional cookies (analytics, partner links) at the current version; the server also writes proof to market_legal_consents.
  z.object({ type: z.literal("cookie-consent"), version: z.literal(cookieConsentVersion), analytics: z.boolean(), partners: z.boolean() }),
  // Order notices in Telegram, the customer's own consent. Handled whole by POST /api/actions (link check,
  // test message, consent record); `language` is the screen's, so messages arrive in it. No Telegram id is sent.
  z.object({ type: z.literal("telegram-notify"), enabled: z.boolean(), language: z.enum(["ru", "uz", "en", "oz"]).optional() }),
  // No action may replace the account document wholesale: the former "import-legacy" took client JSON
  // as the whole state, so a customer could write their own balance, paid orders and staff fields.
]);
export type Action = z.infer<typeof actionSchema>;
/** A product as the server accepts it into the cart: USD, store delivery and weight recomputed from the store data. */
function checkedCartProduct(sent: Product, pricing: Pricing, policy: Policy): Product {
  // The "before the discount" price is display only; one that is not above the price is dropped.
  const product: Product = storeDiscount(sent) ? sent : { ...sent, sourceReferencePrice: undefined };
  const restriction = productRestriction(product, policy);
  if (restriction) throw Error(restriction);
  if (!product.sourceUrl) {
    // Without a store link there is nothing to re-check: price, weight, photo and options come only from the
    // server's own product list; the client chooses just the option (addToCart checks it against these variants).
    const known = products.find((item) => item.id === sent.id);
    if (!known) throw Object.assign(new Error("Товар не найден в каталоге. Добавьте его по ссылке на магазин."), { code: "err_73" });
    const knownRestriction = productRestriction(known, policy);
    if (knownRestriction) throw Error(knownRestriction);
    return structuredClone(known);
  }
  if (product.boxedWeight === undefined || !product.country || !product.shippingKnown)
    throw Error("Укажите страну, вес с коробкой и доставку магазина.");
  const sourceUrl = validateSource(product.sourceUrl);
  if (product.sourcePrice === undefined || product.sourceShipping === undefined || !product.sourceCurrency)
    throw Error("Укажите цену, валюту и доставку магазина.");
  if (product.image && !safeImage(product.image, sourceUrl)) throw Error("Некорректная ссылка на изображение.");
  if (product.sourceImages?.some((image) => !safeImage(image, sourceUrl))) throw Error("Некорректная ссылка на изображение.");
  return {
    ...product,
    sourceUrl,
    usd: toUsd(product.sourcePrice, product.sourceCurrency, pricing.rates),
    sourceShippingUsd: toUsd(product.sourceShipping, product.sourceShippingCurrency ?? product.sourceCurrency, pricing.rates),
    weight: paddedWeight(product.boxedWeight),
  };
}
export function applyAction(
  s: State,
  a: Action,
  isOperator: boolean,
  pricing: Pricing = tariff,
  policy: Policy = defaultPolicy,
  /** Server data an action needs besides the account: the promo code a checkout names, as stored (null: none such). */
  extras: { promo?: PromoRule | null; now?: number; manualCheckout?: boolean } = {},
): State {
  if (
    (a.type === "manual-payment-record" || a.type === "manual-extra-record" || a.type === "manual-payment-on-receipt" ||
      a.type === "advance" ||
      a.type === "operator-cancel" ||
      a.type === "pickup-ready" ||
      a.type === "receive" ||
      a.type === "confirm-store-shipping" ||
      a.type === "confirm-customs-duty" ||
      a.type === "extra-charge-request" ||
      a.type === "extra-charge-cancel" ||
      a.type === "parcel-claim-decide" ||
      a.type === "assign-order" ||
      a.type === "staff-note" ||
      a.type === "customer-notification" ||
      a.type === "order-issue-update" ||
      a.type === "parcel-set" ||
      a.type === "change-request-create" ||
      a.type === "warehouse-inspect" ||
      a.type === "warehouse-service-complete" ||
      a.type === "warehouse-service-decline") &&
    !isOperator
  )
    throw Error("Доступно только оператору.");
  if (a.type === "warehouse-service-request" && isOperator)
    throw Error("Запросить дополнительную услугу может владелец заказа.");
  switch (a.type) {
    case "order-image": {
      const o = s.orders.find((o) => o.id === a.id);
      if (!o?.product.sourceUrl)
        throw Error("У заказа нет ссылки на источник.");
      const image = safeImage(a.image, o.product.sourceUrl);
      if (!image) throw Error("Изображение недоступно.");
      return {
        ...s,
        orders: s.orders.map((x) =>
          x.id === a.id
            ? {
                ...x,
                product: {
                  ...x.product,
                  image,
                  imageOrigin: "страница магазина",
                },
                history: [
                  ...x.history,
                  {
                    at: Date.now(),
                    text: "Обновлено фото товара из источника.",
                  },
                ],
              }
            : x,
        ),
      };
    }
    case "favorite":
      return {
        ...s,
        favorites: s.favorites.includes(a.id)
          ? s.favorites.filter((i) => i !== a.id)
          : [...s.favorites, a.id],
      };
    case "cart-add": {
      const next = addToCart(s, checkedCartProduct(a.product, pricing, policy), a.variant, Date.now(), pricing, a.quantity ?? 1, a.note);
      assertCartPolicy(next.cart, policy);
      return next;
    }
    case "cart-add-many": {
      const now = Date.now();
      // One revision: either every chosen option is added, or none.
      const next = a.items.reduce((state, item) => addToCart(state, checkedCartProduct(item.product, pricing, policy), item.variant, now, pricing, item.quantity, a.note), s);
      assertCartPolicy(next.cart, policy);
      return next;
    }
    case "cart-note":
      return (a.ids ?? [a.id]).reduce((state, line) => setCartNote(state, line, a.note), s);
    case "cart-customs":
      return setCartCustoms(s, a.value, Date.now(), pricing);
    case "cart-quantity":
      { const next = changeQuantity(s, a.id, a.quantity, Date.now(), pricing); assertCartPolicy(next.cart, policy); return next; }
    case "cart-remove":
      // The rest of that store's parcel is priced again: its shipping share and store-delivery reserve change.
      { const gone = new Set(a.ids ?? [a.id]), now = Date.now();
        const removed = s.cart.flatMap((item, index) => gone.has(item.id) ? [{ at: now, index, item }] : []);
        // Earlier removals stay restorable while their toast can still be pressed; the newest twenty lines are kept.
        const kept = (s.cartRemoved ?? []).filter((entry) => now - entry.at <= cartRestoreMs && !gone.has(entry.item.id));
        const held = [...kept, ...removed].slice(-20);
        return { ...s, cart: repriceCart(s.cart.filter((i) => !gone.has(i.id)), now, pricing, customsHelpChosen(s)),
          cartRemoved: held.length ? held : undefined }; }
    case "cart-restore": {
      // Only lines the server removed itself, only for a short while, each back at its old place in the cart.
      const now = Date.now(), wanted = new Set(a.ids), inCart = new Set(s.cart.map((i) => i.id));
      // A repeated tap after a successful restore changes nothing and is not an error.
      if (a.ids.every((line) => inCart.has(line))) return s;
      const fresh = (s.cartRemoved ?? []).filter((entry) => now - entry.at <= cartRestoreMs);
      const back = fresh.filter((entry) => wanted.has(entry.item.id) && !inCart.has(entry.item.id)).sort((x, y) => x.index - y.index);
      if (!back.length) throw Object.assign(new Error("Вернуть товар уже нельзя. Добавьте его снова со страницы товара."), { code: "err_85" });
      const cart = [...s.cart];
      for (const entry of back) cart.splice(Math.min(entry.index, cart.length), 0, entry.item);
      const left = fresh.filter((entry) => !back.includes(entry));
      const next = { ...s, cart: repriceCart(cart, now, pricing, customsHelpChosen(s)), cartRemoved: left.length ? left : undefined };
      assertCartPolicy(next.cart, policy);
      return next;
    }
    case "cart-services":
      return (a.ids ?? [a.id]).reduce((state, line) => setCartServices(state, line, a.serviceIds, pricing, a.serviceUnits), s);
    case "cart-select":
      return setCartSelection(s, a.ids, a.selected, Date.now(), pricing);
    case "cart-renew":
    case "cart-check":
      return renewCart(s, Date.now(), pricing);
    case "checkout": {
      if (s.checkoutKeys.includes(a.key)) return s;
      assertCartPolicy(checkoutLines(s.cart), policy);
      // Saved in the same revision as the orders, so a failed checkout saves nothing.
      let next = s, deliveryProfileId = a.deliveryProfileId;
      if (a.saveRecipientLabel && !deliveryProfileId && a.delivery) {
        const value = deliveryProfileSchema.parse(a.delivery);
        next = saveDeliveryProfile(s, value, a.saveRecipientLabel, undefined, !s.deliveryProfiles.length);
        deliveryProfileId = next.deliveryProfiles.find((profile) => JSON.stringify(deliveryProfileSchema.parse(profile)) === JSON.stringify(value))?.id;
      }
      if (deliveryProfileId && a.postalCode) {
        const stored = next.deliveryProfiles.find((profile) => profile.id === deliveryProfileId);
        if (stored) next = saveDeliveryProfile(next, { ...deliveryProfileSchema.parse(stored), postalCode: a.postalCode }, stored.label, stored.id, stored.primary);
      }
      // An order needs the street address and a six-digit postal code. A missing saved recipient is reported by checkoutCart.
      const address = deliveryProfileId ? next.deliveryProfiles.find((profile) => profile.id === deliveryProfileId) : a.delivery ?? next.deliveryProfile;
      if (!deliveryProfileId || address) assertDeliveryAddress(address);
      // The server works out the customs estimate for the chosen recipient; the browser's figures are not used.
      const recipientProfile = deliveryProfileId ? next.deliveryProfiles.find((profile) => profile.id === deliveryProfileId) : undefined;
      const customs = cartCustomsEstimate(next, pricing, { profile: recipientProfile, name: a.delivery?.recipient });
      // The prepaid duty (checked against the server's figure in checkoutCart) is part of what the balance can pay;
      // with no duty for this recipient the customs fee is not in the bill.
      const billed = withCustomsHelpFor(checkoutLines(s.cart), customs, pricing.fx);
      // A promo code: the stored one with this text, on, in its dates, under its cap and above its minimum. The count
      // is recorded by the route in the same transaction as the order (lib/market/promo-store.ts).
      let promo: Parameters<typeof checkoutCart>[12];
      if (a.promoCode) {
        const rule = extras.promo;
        if (!rule || rule.code !== normalizePromoCode(a.promoCode)) throw Object.assign(new Error("Промокод не найден."), { code: promoErrors.unknown });
        // Dates, cap, minimum and a recalculated discount are conflicts with newer data (409, like a stale revision);
        // an unknown or switched-off code stays a plain refusal (400).
        const problem = promoProblem(rule, extras.now ?? Date.now(), promoOrderSum(billed));
        if (problem) throw Object.assign(new Error("Промокод сейчас не действует."), { code: problem, status: problem === promoErrors.unknown ? 400 : 409 });
        const discount = promoDiscount(rule, billed).total;
        if (!discount || discount !== a.promoDiscount) throw Object.assign(new Error("Скидка по промокоду пересчитана."), { code: promoErrors.changed, status: 409 });
        promo = { rule: { id: rule.id, code: rule.code, kind: rule.kind, value: rule.value }, expected: discount };
      }
      if (
        (a.useBalance
          ? Math.min(orderBill(totalOf(billed) - (promo?.expected ?? 0), customsHelpChosen(s) ? a.customsDuty ?? 0 : 0).total, Math.max(0, balanceOf(s)))
          : 0) !== a.expectedCredit
      )
        throw Error("Баланс изменился. Проверьте итог заново.");
      return checkoutCart(
        next,
        a.key,
        a.signature,
        a.useBalance,
        extras.now ?? Date.now(),
        a.consentVersion,
        a.delivery,
        deliveryProfileId,
        a.identityProfileId,
        pricing,
        customs,
        a.customsDuty,
        promo,
        a.purchaseConfirmation,
        extras.manualCheckout,
      );
    }
    case "contact-profile":
      return {...s, launchContact:{...a.value,savedAt:extras.now ?? Date.now()}};
    case "manual-payment-record":
      return confirmDemoBatchPayment(s, a.batchId, a.amount, extras.now, true);
    case "manual-payment-on-receipt":
      return setBatchPaymentOnReceipt(s, a.id, a.batchId, a.amount, a.enabled, extras.now);
    case "payment-demo":
      return confirmDemoPayment(s, a.id);
    case "payment-demo-batch":
      return confirmDemoBatchPayment(s, a.batchId, a.amount);
    case "communication-save":
      return updateCommunication(s, a.value);
    case "delivery-profile-save": {
      const value = deliveryProfileSchema.parse(a.value);
      const stored = a.id ? s.deliveryProfiles.find((profile) => profile.id === a.id) : undefined;
      // Making an older recipient the default does not ask for the postal code it was saved without; any edit does.
      const unchanged = stored && JSON.stringify(deliveryProfileSchema.parse(stored)) === JSON.stringify(value);
      if (!unchanged) assertDeliveryAddress(value);
      return saveDeliveryProfile(s, value, a.label, a.id, a.primary);
    }
    case "delivery-profile-remove": {
      const rest = s.deliveryProfiles.filter((item) => item.id !== a.id);
      const remaining = rest.length && !rest.some((item) => item.primary) ? rest.map((item, index) => ({ ...item, primary: index === 0 })) : rest;
      // The removed recipient's passport goes too: an orphaned one would be offered as ready for someone else's declaration.
      // Orders keep their own identity snapshots; D1 document rows and R2 scans are removed with the account.
      const profiles = s.identityProfiles ?? (s.identityProfile ? [s.identityProfile] : []);
      const removed = new Set(profiles.filter((profile) => profile.recipientProfileId === a.id).map((profile) => profile.documentId));
      const ownIdentity = s.identityProfile && (s.identityProfile.recipientProfileId === a.id || removed.has(s.identityProfile.documentId));
      return { ...s, deliveryProfiles: remaining, deliveryProfile: remaining.find((item) => item.primary) ?? remaining[0], identityProfile: ownIdentity ? undefined : s.identityProfile, identityProfiles: s.identityProfiles ? s.identityProfiles.filter((profile) => profile.recipientProfileId !== a.id) : s.identityProfiles };
    }
    case "support-create": {
      const now = Date.now();
      const ticket = { id: `SUP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, subject: a.subject, status: "open" as const, createdAt: now, updatedAt: now, replies: [{ id: crypto.randomUUID(), at: now, author: "customer" as const, text: a.text }] };
      return { ...s, supportTickets: [ticket, ...s.supportTickets] };
    }
    case "support-reply": {
      const replied = { ...s, supportTickets: s.supportTickets.map((ticket) => ticket.id === a.id ? { ...ticket, status: isOperator ? "answered" as const : "open" as const, updatedAt: Date.now(), replies: [...ticket.replies, { id: crypto.randomUUID(), at: Date.now(), author: isOperator ? "support" as const : "customer" as const, text: a.text }] } : ticket) };
      // The customer is told an answer is waiting (bell, and Telegram when they turned it on).
      return isOperator ? supportAnswered(replied, a.id) : replied;
    }
    case "telegram-notify":
      // Never applied from client data: the route checks the link to Telegram and writes the consent itself.
      throw Error("Настройка Telegram сохраняется только сервером.");
    case "assign-order":
      return assignOrder(s, a.id, a.team, a.priority);
    case "staff-note":
      return addStaffNote(s, a.id, a.text, "Оператор");
    case "customer-notification":
      return sendCustomerNotification(s, a.id, a.title, a.message);
    case "order-issue-update":
      return updateOrderIssueCase(s, a.id, a.category, a.status, a.proposedRefund);
    case "change-request-create":
      return createChangeRequest(s, a.id, a);
    case "change-request-respond":
      return respondToChangeRequest(s, a.id, a.requestId, a.decision, a.expectedAmountDelta);
    case "warehouse-inspect":
      return inspectWarehouseOrder(s, a.id, a);
    case "warehouse-service-request":
      return requestWarehouseService(s, a.id, a.serviceId, a.units, pricing, Date.now(), a.customerNote);
    case "warehouse-service-complete":
      return completeWarehouseService(s, a.id, a.requestId);
    case "warehouse-service-decline":
      return declineWarehouseService(s, a.id, a.requestId, a.reason);
    case "parcel-set":
      return setParcel(s, a.id, a.carrier, a.trackingNumber, a.warehouseCode);
    case "advance":
      return advanceOrder(s, a.id, a.expected);
    case "pickup-ready":
      return markPickupReady(s, a.id);
    case "receive":
      return receiveOrder(s, a.id, a.dimensions, Date.now(), a.without ?? []);
    case "approve-extra":
      return approveExtra(s, a.id, a.amount);
    case "confirm-customs-duty":
      return confirmCustomsDuty(s, a.id, a.actualUsd);
    case "approve-customs-extra":
      return approveCustomsExtra(s, a.id, a.amount);
    case "confirm-store-shipping":
      return confirmStoreShipping(s, a.id, a.actualUsd);
    case "approve-store-shipping-extra":
      return approveStoreShippingExtra(s, a.id, a.amount);
    case "extra-charge-request":
      return requestExtraCharge(s, a.id, a.amountUsd, a.reason, Date.now(), a.goods ?? true);
    case "parcel-claim-report":
      return reportParcelClaim(s, a.id, a.kind, a.description);
    case "parcel-claim-decide":
      return decideParcelClaim(s, a.id, a.claimId, a.decision, a.amount, a.note);
    case "extra-charge-cancel":
      return cancelExtraCharge(s, a.id, a.chargeId);
    case "manual-extra-record":
      return payExtraCharge(s, a.id, a.chargeId, a.amount, extras.now, true);
    case "extra-charge-pay":
      return payExtraCharge(s, a.id, a.chargeId, a.amount);
    case "cancel":
      return cancelOrder(s, a.id);
    case "operator-cancel":
      return cancelOrderByStaff(s, a.id, a.reason, Date.now(), a.byStaff, a.batchSize);
    case "cart-delivery-speed":
      return setCartDeliverySpeed(s, a.speed, Date.now(), pricing);
    case "notifications-read":
      return markNotificationsRead(s);
    case "identity-confirm":
      if (!a.documentId) throw Error("Документ паспорта не указан.");
      return confirmIdentity(s, { ...a, documentId: a.documentId });
    case "identity-clear":
      return clearIdentity(s, a.documentId);
    case "declaration-preview":
      return submitDeclarationPreview(s, a.orderIds);
    case "consent-accept":
      return acceptConsents(s, a.documents, a.version);
    case "cookie-consent":
      return setCookieConsent(s, a);
  }
}
