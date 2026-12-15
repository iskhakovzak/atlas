export type ScanLine = { name: string; qty: string; amount: string; currency: string; url: string };
export const blankScan = (): ScanLine => ({ name: '', qty: '1', amount: '', currency: 'USD', url: '' });
const money =
  /(US\$|USD|EUR|GBP|[$€£])\s*(\d{1,6}(?:[.,]\d{1,2})?)(?![\d.,])|(?<![\d.,])(\d{1,6}(?:[.,]\d{1,2})?)\s*(USD|EUR|GBP|[$€£])(?!\s*\d)/i;
const skip =
  /^(?:(?:sub\s*)?total|grand total|shipping|tax|vat|sales tax|order total|discount|delivery|fees?|balance|promo|итого|скидка|доставка|всего)\b/i;
const qty = /(?:\b(?:qty|quantity)[:. ]*|(?<!\p{L})[×x]\s*)(\d{1,2})\b|\b(\d{1,2})\s*[×x](?:\s|$)/iu;
export function scanLines(raw: string) {
  const lines: ScanLine[] = [];
  let previous = '';
  for (const line of raw.slice(0, 15000).split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    if (skip.test(s) || /^(итого|скидка|доставка|всего)/i.test(s)) {
      previous = '';
      continue;
    }
    const price = s.match(money);
    if (!price) {
      previous = previous && qty.test(s) && !s.replace(qty, '').trim() ? previous + ' ' + s : s;
      continue;
    }
    if (/[-−]\s*$/.test(s.slice(0, price.index))) {
      previous = '';
      continue;
    }
    const rest = s.replace(money, '').trim();
    const label = /\p{L}/u.test(rest.replace(qty, '')) ? rest : previous + ' ' + rest;
    const count = label.match(qty);
    const name = label
      .replace(qty, '')
      .replace(/\(\s*\)/g, '')
      .replace(/\s+@\s*$/, '')
      .trim()
      .slice(0, 150);
    previous = '';
    if (!name || skip.test(name) || money.test(name) || /@|https?:|^\+?\d{7}/.test(name)) continue;
    const sign = (price[1] || price[4]).toUpperCase();
    lines.push({
      ...blankScan(),
      name,
      qty: count?.[1] || count?.[2] || '1',
      amount: (price[2] || price[3]).replace(',', '.'),
      currency: /€|EUR/.test(sign) ? 'EUR' : /£|GBP/.test(sign) ? 'GBP' : 'USD',
    });
    if (lines.length >= 30) break;
  }
  return lines;
}
export function lineCents(row: ScanLine) {
  if (!row.name.trim() || !/^[1-9]\d?$/.test(row.qty) || !/^\d{1,6}([.,]\d{1,2})?$/.test(row.amount)) return 0;
  return Math.round(Number(row.amount.replace(',', '.')) * 100) * Number(row.qty);
}
export function totals(rows: ScanLine[]) {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(row.currency, (sums.get(row.currency) ?? 0) + lineCents(row));
  return Array.from(sums, ([currency, n]) => currency + ' ' + (n / 100).toFixed(2)).join(' · ');
}
