/**
 * Formats a minor-unit amount (a bigint serialized as a decimal string by the
 * backend) as a currency string, e.g. "RWF 5,000". Grouping is done on the
 * digit string directly — never via `Number()`/`parseFloat` — so this stays
 * correct for amounts beyond JS's safe-integer range.
 */
export function formatCoinPrice(priceMinor: string, currency: string): string {
  const negative = priceMinor.trim().startsWith("-");
  const digits = priceMinor.replace(/[^0-9]/g, "") || "0";
  const trimmed = digits.replace(/^0+(?=\d)/, "");
  const grouped = trimmed.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${currency} ${negative ? "-" : ""}${grouped}`;
}
