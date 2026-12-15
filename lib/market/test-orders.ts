import { z } from 'zod';
import { stateSchema, type Order, type State } from './domain.ts';

export const testOrderPayload = stateSchema.pick({orders:true,entries:true,notifications:true,messageDeliveries:true});
export type TestOrderPayload = z.infer<typeof testOrderPayload>;

export function testOrderGroup(state: State, order: Order) {
  return order.batchId ? state.orders.filter(line => line.batchId === order.batchId) : [order];
}

/** Only orders before buyout. Archived trials must leave the account's available balance unchanged. */
export function canArchiveTestOrders(state: Pick<State,'entries'>, orders: Order[]) {
  if (!orders.length || orders.some(order => order.status !== 0 || order.parcel || order.balanceUsed > 0 || order.payment?.method === 'balance')) return false;
  const ids = new Set(orders.map(order => order.id));
  return !state.entries.some(entry => entry.orderId && ids.has(entry.orderId) &&
    (entry.debit === 'customer-credit' || entry.credit === 'customer-credit'));
}

// Cancellation does not imply a payment. A refunded or manually paid line still has a financial history.
export function removableRequest(state: Pick<State,'entries'>, orders: Order[], ownTest=false) {
  if (!canArchiveTestOrders(state,orders)) return false;
  const ids = new Set(orders.map(order=>order.id));
  if (orders.some(order=>order.extraCharges?.some(charge=>charge.status==='paid'))) return false;
  if (ownTest && orders.every(order=>!order.manualCheckout)) return true;
  return orders.every(order=>!order.payment || order.payment.status==='pending')
    && !state.entries.some(entry=>entry.orderId && ids.has(entry.orderId));
}

export function splitTestOrders(state: State, orders: Order[]) {
  const ids = new Set(orders.map(order => order.id));
  const take = <T extends {orderId?:string}>(records: T[]) =>
    records.filter(record => record.orderId && ids.has(record.orderId));
  const keep = <T extends {orderId?:string}>(records: T[]) =>
    records.filter(record => !record.orderId || !ids.has(record.orderId));
  return {
    payload: {orders,entries:take(state.entries),notifications:take(state.notifications),messageDeliveries:take(state.messageDeliveries)},
    next: {...state,orders:state.orders.filter(order => !ids.has(order.id)),entries:keep(state.entries),
      notifications:keep(state.notifications),messageDeliveries:keep(state.messageDeliveries)},
  };
}

export function mergeTestOrders(state: State, saved: TestOrderPayload): State | null {
  const orderIds = new Set(state.orders.map(order => order.id));
  const entryIds = new Set(state.entries.map(entry => entry.id));
  const noticeIds = new Set(state.notifications.map(notice => notice.id));
  const deliveryIds = new Set(state.messageDeliveries.map(delivery => delivery.id));
  if (saved.orders.some(order => orderIds.has(order.id)) || saved.entries.some(entry => entryIds.has(entry.id)) ||
      saved.notifications.some(notice => noticeIds.has(notice.id)) || saved.messageDeliveries.some(delivery => deliveryIds.has(delivery.id))) return null;
  return {...state,orders:[...state.orders,...saved.orders].sort((a,b) => b.createdAt-a.createdAt),
    entries:[...state.entries,...saved.entries].sort((a,b) => a.at-b.at),
    notifications:[...state.notifications,...saved.notifications].sort((a,b) => b.at-a.at),
    messageDeliveries:[...state.messageDeliveries,...saved.messageDeliveries].sort((a,b) => b.at-a.at)};
}
