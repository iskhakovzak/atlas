import { checkoutLines, customsDutySoum, customsHelpChosen, inCheckout, repriceCart, statuses, type CartCustoms, type CartItem, type CustomsEstimate, type IdentityProfile, type Order, type Pricing, type SavedDeliveryProfile, type State } from './domain.ts';
import { allowanceLeftUsd, courierAllowanceUsd, customsCheckedOn, customsDutyUsd, customsParams } from './customs.ts';
import { tashkentDay, tashkentMonth } from './world.ts';

/**
 * `parts`: each counted checkout this month as one piece (all its lines together), for the cabinet meter: `id` is the
 * batch or the lone line, `at` the earliest line's time (owner, 12 October 2026: whole orders, not lines).
 */
export type RecipientAllowance = { key: string; name: string; usedUsd: number; orders: number; parts?: AllowancePart[] };
export type AllowancePart = { id: string; usd: number; at?: number };
/** One person for the allowance: a normalized name, and the masked passport when one is linked. */
export type AllowancePerson = { name: string; passport?: string };

const normalizedName = (name: string | undefined) => (name ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');

/** The duty-free allowance belongs to a person, so it is grouped by the recipient's name (not the address). */
export function recipientKey(name: string | undefined, passport?: string) {
  const normalized = normalizedName(name);
  return normalized ? `name:${normalized}${passport ? `|${passport}` : ''}` : 'unknown';
}

export function orderRecipientName(state: State, order: Order) {
  const profile = order.deliveryProfileId ? state.deliveryProfiles.find((item) => item.id === order.deliveryProfileId) : undefined;
  return profile?.recipient ?? order.delivery?.recipient ?? '';
}

const identities = (state: State): IdentityProfile[] => state.identityProfiles ?? (state.identityProfile ? [state.identityProfile] : []);

/** The person a saved recipient stands for: their name and, when confirmed, their passport. */
export function profilePerson(state: State, profile: SavedDeliveryProfile): AllowancePerson {
  const passport = identities(state).find((identity) => identity.recipientProfileId === profile.id)?.passportMasked;
  return { name: normalizedName(profile.recipient), passport };
}

export function orderPerson(state: State, order: Order): AllowancePerson {
  const profile = order.deliveryProfileId ? state.deliveryProfiles.find((item) => item.id === order.deliveryProfileId) : undefined;
  const passport = order.identity?.passportMasked ?? (profile ? profilePerson(state, profile).passport : undefined);
  return { name: normalizedName(orderRecipientName(state, order)), passport };
}

/** Same person: the same name, and the same passport whenever both sides have one. */
export function samePerson(a: AllowancePerson, b: AllowancePerson) {
  return Boolean(a.name) && a.name === b.name && (!a.passport || !b.passport || a.passport === b.passport);
}

/**
 * Orders that use the allowance: paid and not cancelled. A paid order counts at once, while it still waits to be
 * bought, so the cabinet does not show the money as free (owner, 12 October 2026; before that only bought orders
 * counted). An order the operator reconciles in Telegram (manualCheckout) counts while its payment waits too, and so does
 * one paid on delivery (8.12.2026, audit): it is placed and will be bought, so two such checkouts of one month no longer
 * each get the whole allowance. An unpaid order paid in Atlas, a refunded and a cancelled one do not count. An old order
 * without a payment record counts once bought.
 */
export function countsTowardAllowance(order: Order) {
  if (order.cancelled) return false;
  if (!order.payment) return order.status >= 1;
  return order.payment.status === 'paid' || (order.manualCheckout === true && order.payment.status === 'pending');
}

/** "2026-10" for a moment in Tashkent time (UTC+5): the calendar month the allowance is counted in, whatever the
 * time zone of the Worker or the browser, and the same calendar as accounting. */
export const monthOf = tashkentMonth;

/**
 * The calendar month the order uses the allowance in. CM resolution No. 244 §3(b) applies the norm "within one
 * calendar month" to goods imported for a person, so it is the month of import. Atlas does not record the customs
 * date: a delivered order counts in the month it was delivered, one still on its way counts in the current month.
 */
export function allowanceMonth(order: Order, now = Date.now()) {
  if (order.status >= 5) {
    const delivered = [...order.history].reverse().find((event) => event.text === statuses[5]);
    return monthOf(delivered?.at ?? order.createdAt);
  }
  return monthOf(now);
}

const orderUsd = (order: Order, fallbackFx: number) => order.quote.merchandise / (order.quote.fx ?? fallbackFx);
const cents = (value: number) => Math.round(value * 100) / 100;

export function cartGoodsUsd(lines: readonly Pick<CartItem, 'product' | 'quantity'>[]) {
  return cents(lines.reduce((sum, item) => sum + item.product.usd * item.quantity, 0));
}

/** This month's counted merchandise (USD) per person. */
export function monthlyAllowance(state: State, fallbackFx: number, now = Date.now()): RecipientAllowance[] {
  const month = monthOf(now);
  const groups: (RecipientAllowance & { person: AllowancePerson })[] = [];
  for (const order of state.orders) {
    if (!countsTowardAllowance(order) || allowanceMonth(order, now) !== month) continue;
    const person = orderPerson(state, order);
    if (!person.name) continue;
    let group = groups.find((item) => samePerson(item.person, person));
    if (!group) {
      group = { key: recipientKey(person.name, person.passport), name: orderRecipientName(state, order).trim(), usedUsd: 0, orders: 0, parts: [], person };
      groups.push(group);
    } else if (!group.person.passport && person.passport) group.person = person;
    const usd = orderUsd(order, fallbackFx);
    group.usedUsd += usd;
    group.orders += 1;
    const id = order.batchId ? `batch:${order.batchId}` : order.id;
    const part = group.parts!.find((item) => item.id === id);
    if (part) { part.usd += usd; part.at = Math.min(part.at ?? order.createdAt, order.createdAt); }
    else group.parts!.push({ id, usd, at: order.createdAt });
  }
  return groups.map((group) => ({
    key: group.key, name: group.name, orders: group.orders, usedUsd: Math.round(group.usedUsd),
    parts: group.parts!.map((part) => ({ ...part, usd: Math.round(part.usd * 100) / 100 })),
  })).sort((a, b) => b.usedUsd - a.usedUsd);
}

/** This month's counted USD for one person (0 when there is nothing yet). */
export function monthlyUsedFor(state: State, who: string | AllowancePerson | undefined, fallbackFx: number, now = Date.now()) {
  const person = typeof who === 'object' ? who : { name: normalizedName(who) };
  if (!person.name) return 0;
  const month = monthOf(now);
  const used = state.orders
    .filter((order) => countsTowardAllowance(order) && allowanceMonth(order, now) === month && samePerson(orderPerson(state, order), person))
    .reduce((sum, order) => sum + orderUsd(order, fallbackFx), 0);
  return Math.round(used);
}

/** The allowance the catalog shows: for the primary saved recipient, else the first saved one,
 * else the recipient of the latest order. Null when the account has no recipient yet. */
export function catalogAllowance(state: State, pricing: Pick<Pricing, 'fx' | 'customsAllowanceUsd'>, now = Date.now()) {
  const profile = state.deliveryProfiles.find((item) => item.primary) ?? state.deliveryProfiles[0];
  const latest = [...state.orders].sort((a, b) => b.createdAt - a.createdAt)[0];
  const name = (profile?.recipient ?? (latest ? orderRecipientName(state, latest) : '')).trim();
  if (!name) return null;
  const usedUsd = monthlyUsedFor(state, profile ? profilePerson(state, profile) : name, pricing.fx, now);
  const external = state.cartCustoms;
  const remainingUsd = allowanceLeftUsd({ allowanceUsd: pricing.customsAllowanceUsd ?? courierAllowanceUsd, atlasUsedUsd: usedUsd,
    outsideUsedUsd: external?.outsideUsed ? cents(external.outsideUsd ?? 0) : undefined, outsideUnknown: external?.outsideUsed && external.outsideUsd === undefined });
  return { name, usedUsd, remainingUsd };
}

/**
 * The customs estimate for this cart and one recipient: the allowance left this month after counted Atlas orders
 * and what the customer used elsewhere, the dutiable part of the cart, the estimated payment and the optional
 * "Atlas helps pay customs" fee. The checkout uses this estimate to calculate its duty advance.
 */
export function cartCustomsEstimate(
  state: State,
  pricing: Pricing,
  recipient: { profile?: SavedDeliveryProfile; name?: string },
  choices: CartCustoms | undefined = state.cartCustoms,
  now = Date.now(),
): CustomsEstimate {
  const person: AllowancePerson = recipient.profile ? profilePerson(state, recipient.profile) : { name: normalizedName(recipient.name) };
  const params = customsParams(pricing, tashkentDay(now));
  const lines = checkoutLines(state.cart);
  const valueUsd = cartGoodsUsd(lines);
  const atlasUsedUsd = monthlyUsedFor(state, person, pricing.fx, now);
  const outsideUnknown = Boolean(choices?.outsideUsed) && choices?.outsideUsd === undefined;
  const outsideUsedUsd = choices?.outsideUsed ? cents(choices.outsideUsd ?? 0) : 0;
  const remaining = outsideUnknown ? 0 : Math.max(0, params.allowanceUsd - atlasUsedUsd - outsideUsedUsd);
  const dutiableUsd = cents(Math.max(0, valueUsd - remaining));
  // The parcel's estimated weight (the one the bill charges delivery on), for the per-kg minimum of the duty.
  const weightKg = cents(lines.reduce((sum, item) => sum + item.quote.weight, 0));
  const estimateUsd = customsDutyUsd({ excessUsd: dutiableUsd, rate: params.rate, minimumPerKg: params.minimumPerKg, weightKg });
  // Owner's rule (7.10.2026): with no duty there is nothing for Atlas to pay, so no fee and no request on record.
  const helpRequested = Boolean(choices ? choices.help : customsHelpChosen(state)) && customsDutySoum({ estimateUsd }, pricing.fx) > 0;
  // The fee is a line of the bill (repriceCart); here only its USD equivalent for the order's customs record.
  const helpFee = lines.reduce((sum, item) => sum + (item.quote.customsHelp ?? 0), 0);
  return {
    recipientKey: recipientKey(person.name, person.passport),
    recipientName: (recipient.profile?.recipient ?? recipient.name ?? '').trim().slice(0, 100) || undefined,
    month: monthOf(now),
    allowanceUsd: params.allowanceUsd,
    atlasUsedUsd,
    ...(choices?.outsideUsed ? { outsideUsedUsd } : {}),
    ...(outsideUnknown ? { outsideUnknown } : {}),
    valueUsd,
    ...(weightKg > 0 ? { weightKg } : {}),
    dutiableUsd,
    rate: params.rate,
    minimumPerKg: params.minimumPerKg,
    estimateUsd,
    // Owner's rule (5.10.2026): Atlas pays customs for 4.98% of the goods; offered when the cart has duty to pay.
    ...(helpRequested ? { helpRequested, helpFeeUsd: cents(helpFee / pricing.fx) } : {}),
    checkedOn: customsCheckedOn,
  };
}

/** A standalone product estimate and, when applicable, a separate forecast for the selected cart after adding it. */
export function productCustomsPreview(state: State, pricing: Pricing, selection: CartItem[], now = Date.now()) {
  const profile = state.deliveryProfiles.find(item => item.primary) ?? state.deliveryProfiles[0];
  const recipient = { profile, name: state.deliveryProfile?.recipient };
  const choices = { ...state.cartCustoms, outsideUsed: state.cartCustoms?.outsideUsed ?? false, help: false };
  const estimate = (cart: CartItem[]) => cartCustomsEstimate({ ...state, cart }, pricing, recipient, choices, now);
  const product = estimate(selection);
  if (!selection.length || !state.cart.some(inCheckout)) return { product, cartAfterAdd: null };

  // The real cart merges the same product ID and variant. Increasing its quantity preserves "saved for later".
  const unmatched = [...selection];
  let addsToSelection = false;
  const merged = state.cart.map(item => {
    const index = unmatched.findIndex(line => line.product.id === item.product.id && line.variant === item.variant);
    if (index < 0) return item;
    const [incoming] = unmatched.splice(index, 1);
    if (inCheckout(item)) addsToSelection = true;
    return { ...item, product: incoming.product, quantity: item.quantity + incoming.quantity };
  });
  if (!addsToSelection && !unmatched.length) return { product, cartAfterAdd: null };

  // Requote the selected parcels together. The same store can share packaging and the minimum chargeable weight.
  try {
    const cart = repriceCart(checkoutLines(merged).concat(unmatched), now, pricing);
    return { product, cartAfterAdd: estimate(cart) };
  } catch {
    return { product, cartAfterAdd: null };
  }
}
