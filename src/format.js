// Display formatting. Values stay unrounded everywhere else.

export const CURRENCIES = [
  { code: 'USD', name: 'US dollar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'GBP', name: 'British pound' },
  { code: 'CAD', name: 'Canadian dollar' },
  { code: 'AUD', name: 'Australian dollar' },
  { code: 'NZD', name: 'New Zealand dollar' },
  { code: 'INR', name: 'Indian rupee' },
  { code: 'JPY', name: 'Japanese yen' },
  { code: 'CHF', name: 'Swiss franc' },
  { code: 'SGD', name: 'Singapore dollar' },
  { code: 'ZAR', name: 'South African rand' },
  { code: 'MXN', name: 'Mexican peso' },
  { code: 'BRL', name: 'Brazilian real' },
];

const cache = new Map();
function nf(key, opts) {
  if (!cache.has(key)) cache.set(key, new Intl.NumberFormat('en-US', opts));
  return cache.get(key);
}

/** "$1,234,568" (decimals = 0) or "$1,234,567.89" (decimals = 2). */
export function money(value, currency = 'USD', decimals = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  // Avoid "-$0" from tiny negative rounding noise.
  const v = Math.abs(value) < 0.5 / 10 ** decimals ? 0 : value;
  return nf(`m-${currency}-${decimals}`, {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(v);
}

/** "$1.2M" for chart axes. */
export function moneyCompact(value, currency = 'USD') {
  return nf(`c-${currency}`, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

/** The bare currency symbol, e.g. "$", "€", "CA$". */
export function currencySymbol(currency = 'USD') {
  const part = nf(`m-${currency}-0`, { style: 'currency', currency, maximumFractionDigits: 0 })
    .formatToParts(0)
    .find((p) => p.type === 'currency');
  return part ? part.value : currency;
}

/** Plain number with commas: 1234.5 -> "1,234.5". */
export function number(value, maxDecimals = 2) {
  return nf(`n-${maxDecimals}`, { maximumFractionDigits: maxDecimals }).format(value);
}

/** "3.2×" */
export function multiple(value) {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${number(value, value >= 100 ? 0 : 2)}×`;
}

/** 25 -> "2 years 1 month"; 0 -> "0 months". */
export function duration(totalMonths) {
  const y = Math.floor(totalMonths / 12);
  const m = Math.round(totalMonths % 12);
  const parts = [];
  if (y) parts.push(`${y} ${y === 1 ? 'year' : 'years'}`);
  if (m || !y) parts.push(`${m} ${m === 1 ? 'month' : 'months'}`);
  return parts.join(' ');
}

/** Year label for tables and charts: 3 -> "3", 2.5 -> "2y 6m". */
export function yearLabel(year) {
  const whole = Math.floor(year + 1e-9);
  const m = Math.round((year - whole) * 12);
  if (m === 0) return String(whole);
  if (m === 12) return String(whole + 1);
  return `${whole}y ${m}m`;
}
