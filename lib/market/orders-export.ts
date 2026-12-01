import { normalizeEmail, normalizeUzPhone } from '../auth/core.ts';
import { telegramPublicProfile } from '../auth/telegram-contact.ts';
import { csvOf } from './admin-dashboard.ts';
import { deliveryAddressLine, parcelStageOf, parcelStages, type Payment, type TransitStage } from './domain.ts';

type OrderExportRow = {
  id: string;
  createdAt: number | null;
  loginSubject: string | null;
  buyerName: string;
  recipient: string | null;
  phone: string | null;
  region: string | null;
  city: string | null;
  address: string | null;
  postalCode: string | null;
  telegramUsername: string | null;
  product: string | null;
  variant: string | null;
  quantity: number;
  status: number | null;
  transitStage: TransitStage | null;
  cancelled: number | null;
  paymentAmount: number | null;
  paymentStatus: Payment['status'] | null;
  onReceipt: number | null;
  trackingNumber: string | null;
};

const value = (path: string) => `json_extract(o.value,'$.${path}')`;
const orderExportSql = `WITH account_telegram AS (
  SELECT user_id, MIN(subject) AS subject, COUNT(*) AS link_count
  FROM market_auth_links WHERE substr(subject,1,3)='tg:' GROUP BY user_id
), latest_contact AS (
  SELECT subject, username, ROW_NUMBER() OVER (
    PARTITION BY username COLLATE NOCASE ORDER BY updated_at DESC, subject DESC
  ) AS position
  FROM market_telegram_contacts WHERE username IS NOT NULL
)
SELECT ${value('id')} AS id, ${value('createdAt')} AS createdAt,
  CASE WHEN substr(a.user_id,1,6) IN ('email:','phone:') AND own_link.subject IS NULL THEN a.user_id
  ELSE (SELECT l.subject FROM market_auth_links l WHERE l.user_id=a.user_id
    AND substr(l.subject,1,6) IN ('email:','phone:')
    ORDER BY substr(l.subject,1,6),l.created_at,l.subject LIMIT 1) END AS loginSubject,
  a.name AS buyerName, ${value('delivery.recipient')} AS recipient, ${value('delivery.phone')} AS phone,
  ${value('delivery.region')} AS region, ${value('delivery.city')} AS city, ${value('delivery.address')} AS address,
  ${value('delivery.postalCode')} AS postalCode, c.username AS telegramUsername,
  ${value('product.name')} AS product, ${value('variant')} AS variant, COALESCE(${value('quantity')},1) AS quantity,
  ${value('status')} AS status, ${value('transitStage')} AS transitStage, ${value('cancelled')} AS cancelled,
  ${value('payment.amount')} AS paymentAmount, ${value('payment.status')} AS paymentStatus,
  ${value('payment.onReceipt')} AS onReceipt, ${value('parcel.trackingNumber')} AS trackingNumber
FROM market_accounts a JOIN json_each(a.state,'$.orders') o
LEFT JOIN market_auth_links own_link ON own_link.subject=a.user_id
LEFT JOIN account_telegram t ON t.user_id=a.user_id
LEFT JOIN market_order_requests r ON r.account_id=a.user_id AND r.batch_id=${value('batchId')}
LEFT JOIN market_auth_links proof_link ON proof_link.subject=r.telegram_subject
LEFT JOIN latest_contact c ON c.position=1 AND c.subject=CASE
  WHEN substr(a.user_id,1,3)='tg:' THEN CASE WHEN own_link.subject IS NULL THEN a.user_id END
  WHEN t.link_count=1 THEN t.subject
  WHEN t.link_count IS NULL AND proof_link.subject IS NULL AND r.confirmed_at IS NOT NULL
    AND r.contact_proof_at=COALESCE(json_extract(a.state,'$.launchContact.savedAt'),0) THEN r.telegram_subject
END
WHERE json_type(o.value,'$.id')='text'
ORDER BY createdAt DESC,a.user_id,id`;

// Escape formula prefixes even after whitespace or invisible controls. Keep long or zero-padded identifiers as text.
function spreadsheetText(value: string | null, identifier = false) {
  if (!value) return '';
  const formula = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(value);
  return formula || (identifier && /^\d+$/.test(value)) ? "'" + value : value;
}

const paymentLabels: Record<Payment['status'], string> = {
  pending: 'Ожидает оплаты',
  paid: 'Оплата отмечена',
  refunded: 'Возврат отмечен',
};

function exportRow(row: OrderExportRow) {
  const login = row.loginSubject?.startsWith('email:') ? normalizeEmail(row.loginSubject.slice(6))
    : normalizeUzPhone(row.loginSubject?.slice(6));
  const address = deliveryAddressLine({
    region: row.region ?? '', city: row.city ?? '', address: row.address ?? '', postalCode: row.postalCode ?? '',
  });
  const date = new Date(row.createdAt ?? NaN);
  const orderStatus = row.cancelled ? 'Отменён' : row.status == null ? ''
    : parcelStages[parcelStageOf({status: row.status, transitStage: row.transitStage ?? undefined})];
  const paymentStatus = row.cancelled && row.paymentStatus === 'pending' ? 'Отмена до оплаты'
    : row.paymentStatus === 'pending' && row.onReceipt ? 'Оплата при получении'
    : row.paymentStatus ? paymentLabels[row.paymentStatus] : 'Нет записи об оплате';
  return [
    spreadsheetText(row.id, true), Number.isNaN(date.valueOf()) ? '' : date.toISOString(),
    spreadsheetText(login ?? row.buyerName, true), spreadsheetText(row.buyerName),
    spreadsheetText(row.recipient), spreadsheetText(row.phone, true), spreadsheetText(address),
    telegramPublicProfile(row.telegramUsername), spreadsheetText(row.product), spreadsheetText(row.variant),
    row.quantity, orderStatus, row.paymentAmount, paymentStatus, spreadsheetText(row.trackingNumber, true),
  ];
}

/** One SQLite snapshot, one row for each order line, including legacy orders without payment or delivery. */
export async function exportOrdersCsv(db: D1Database) {
  const {results} = await db.prepare(orderExportSql).all<OrderExportRow>();
  const payload = csvOf([[
    'ID заказа', 'Дата создания (UTC)', 'Логин или имя аккаунта', 'Имя покупателя', 'Имя получателя',
    'Телефон получателя', 'Адрес доставки', 'Подтверждённый Telegram', 'Товар', 'Вариант', 'Количество',
    'Статус заказа', 'Сумма в записи оплаты (UZS)', 'Статус оплаты в Atlas', 'Трек-номер',
  ], ...results.map(exportRow)]);
  return {payload, count: results.length};
}
