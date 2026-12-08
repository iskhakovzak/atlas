/**
 * A text cell that a spreadsheet must not read as a formula (CSV injection): escape formula prefixes even after
 * whitespace or invisible controls. Keep long or zero-padded identifiers as text. Shared by the orders export
 * (orders-export.ts) and the accountant's CSV (finance.ts).
 */
export function spreadsheetText(value: string | null, identifier = false) {
  if (!value) return '';
  const formula = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(value);
  return formula || (identifier && /^\d+$/.test(value)) ? "'" + value : value;
}
