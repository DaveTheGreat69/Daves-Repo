// Turn what someone typed into a safe number, with a friendly message when needed.

/**
 * Parse a user-entered number. Accepts commas, spaces, currency symbols and a % sign.
 * Returns NaN for anything that isn't a number, and null for an empty field.
 */
export function parseNumber(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace(/[,\s$€£¥₹%]/g, '');
  if (cleaned === '') return null;
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return NaN;
  return Number(cleaned);
}

/**
 * Validate a field.
 * rule: { min = 0, max, integer = false, fallback = 0, invalidFallback = fallback, format }
 * Returns { value, message, level } where level is '' | 'note' | 'error'.
 *  - empty            -> fallback, gentle note
 *  - not a number     -> invalidFallback, error
 *  - negative / < min -> min, error
 *  - above max        -> max, note ("capped")
 */
export function validateField(raw, rule = {}) {
  const { min = 0, max = Infinity, integer = false, fallback = 0, invalidFallback = fallback, format = String } = rule;
  const n = parseNumber(raw);

  if (n === null) {
    return { value: fallback, message: `Empty, so we're using ${format(fallback)}.`, level: 'note' };
  }
  if (Number.isNaN(n)) {
    return {
      value: invalidFallback,
      message: `Please enter a number, like 1,000 or 7.5. Using ${format(invalidFallback)} for now.`,
      level: 'error',
    };
  }
  if (n < 0 && min >= 0) {
    return { value: Math.max(0, min), message: "This can't be negative.", level: 'error' };
  }
  if (n < min) {
    return { value: min, message: `The smallest value is ${format(min)}.`, level: 'error' };
  }
  if (integer && !Number.isInteger(n)) {
    const v = Math.min(max, Math.round(n));
    return { value: v, message: `Whole numbers only, so we're using ${format(v)}.`, level: 'note' };
  }
  if (n > max) {
    return { value: max, message: `That's a lot! We've capped it at ${format(max)}.`, level: 'note' };
  }
  return { value: n, message: '', level: '' };
}
