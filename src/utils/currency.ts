/**
 * Formats an exact numeric currency value in Indian Rupees (en-IN) with exactly 2 decimal places.
 * Preserves exact approved decimal values (e.g., 926.25 -> "₹926.25") without rounding to integers
 * and without rendering trailing floating-point digits.
 */
export function formatInr(value: number | string | null | undefined): string {
  const parsed =
    typeof value === 'string'
      ? Number(value.replace(/[₹,\s]/g, '').trim())
      : Number(value);

  if (!Number.isFinite(parsed)) {
    return '₹0.00';
  }

  const sign = parsed < 0 ? '-' : '';
  const abs = Math.abs(parsed);
  const exactPaise = Math.round((abs + Number.EPSILON) * 100) / 100;

  return `${sign}₹${exactPaise.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Same exact 2-decimal en-IN formatting without the currency symbol (for numeric table columns).
 */
export function formatInrNumber(value: number | string | null | undefined): string {
  const parsed =
    typeof value === 'string'
      ? Number(value.replace(/[₹,\s]/g, '').trim())
      : Number(value);

  if (!Number.isFinite(parsed)) {
    return '0.00';
  }

  const sign = parsed < 0 ? '-' : '';
  const abs = Math.abs(parsed);
  const exactPaise = Math.round((abs + Number.EPSILON) * 100) / 100;

  return `${sign}${exactPaise.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
