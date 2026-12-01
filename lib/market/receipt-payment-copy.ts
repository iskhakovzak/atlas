import { isPaymentDueOnReceipt, pendingBatchPaymentAmount, type Order, type State } from './domain.ts';
import { withCyrillic } from './uz-cyrl.ts';

export const receiptPaymentCopy = withCyrillic({
  ru: {
    label: 'Оплата при получении', amount: 'К оплате при получении', address: 'Адрес доставки',
    pending: 'Оплата предусмотрена при выдаче заказа.', assign: 'Назначить оплату при получении',
    confirm: 'Назначить оплату при получении по всей заявке?', assigned: 'Оплата при получении назначена',
  },
  uz: {
    label: 'Qabul qilganda to‘lov', amount: 'Qabul qilganda to‘lanadigan summa', address: 'Yetkazish manzili',
    pending: 'To‘lov buyurtmani olishda amalga oshiriladi.', assign: 'Qabul qilganda to‘lovni belgilash',
    confirm: 'Butun buyurtma uchun qabul qilganda to‘lov belgilansinmi?', assigned: 'Qabul qilganda to‘lov belgilandi',
  },
  en: {
    label: 'Payment on receipt', amount: 'Due on receipt', address: 'Delivery address',
    pending: 'Payment is due when the order is handed over.', assign: 'Assign payment on receipt',
    confirm: 'Assign payment on receipt for this entire order?', assigned: 'Payment on receipt assigned',
  },
});

export function receiptPaymentAmount(orders: Order[], entries: State['entries']): number {
  const batches = new Set(orders.flatMap(order => order.batchId && isPaymentDueOnReceipt(order) ? [order.batchId] : []));
  return [...batches].reduce((total, batchId) => total + pendingBatchPaymentAmount({orders, entries}, batchId), 0);
}
