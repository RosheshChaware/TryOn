const formatters = new Map();

/** Locale-aware price, e.g. { amount: 1799, currency: 'INR' } → "₹1,799". */
export function formatPrice(price, locale = 'en-IN') {
  if (!price || typeof price.amount !== 'number') return '';
  const key = `${locale}:${price.currency}`;
  if (!formatters.has(key)) {
    formatters.set(
      key,
      new Intl.NumberFormat(locale, { style: 'currency', currency: price.currency, maximumFractionDigits: price.amount % 1 ? 2 : 0 }),
    );
  }
  return formatters.get(key).format(price.amount);
}

/** 75 → "1:15" */
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
