// ADR 0386 and migration 0740. Enforce both the conversion rule and 50% gross margin.
const SCALE = 100000000n; // 1e8 = 8 decimal places
const MAX_RETAIL = 10000000;
const MAX_BILL_UNITS = 10000000n * SCALE;
const MARGIN_NUM = 2n; // ceil(1.5 * s) <= r  <=>  s <= 2r / 3
const MARGIN_DEN = 3n;
const FX_UNITS_PER_RETAIL = (206n * 649n * SCALE) / 200000n; // s / 206 <= r * 0.00649 / 2, exact: 66847000n
const BILL_PATTERN = /^(0|[1-9]\d{0,7})(?:\.(\d{1,8}))?$/;

const isRetail = (retail) => Number.isSafeInteger(retail) && retail > 0 && retail <= MAX_RETAIL;
const ceilDiv = (a, b) => (a + b - 1n) / b;
const maxBig = (a, b) => (a > b ? a : b);
const minBig = (a, b) => (a < b ? a : b);

const limitUnits = (retail) => {
  const r = BigInt(retail);
  return minBig((MARGIN_NUM * r * SCALE) / MARGIN_DEN, r * FX_UNITS_PER_RETAIL);
};

const formatUnits = (units) => {
  const fraction = (units % SCALE).toString().padStart(8, '0').replace(/0+$/, '');
  return fraction ? `${units / SCALE}.${fraction}` : `${units / SCALE}`;
};

const billText = (bill) => {
  if (typeof bill === 'string') return bill;
  return typeof bill === 'number' && Number.isFinite(bill) ? String(bill) : '';
};

const parseBillUnits = (bill) => {
  const match = BILL_PATTERN.exec(billText(bill));
  if (!match) return null;
  const units = BigInt(match[1]) * SCALE + BigInt((match[2] ?? '').padEnd(8, '0'));
  return units > 0n && units <= MAX_BILL_UNITS ? units : null;
};

const minimumRetail = (units) =>
  Number(maxBig(ceilDiv(MARGIN_DEN * units, MARGIN_NUM * SCALE), ceilDiv(units, FX_UNITS_PER_RETAIL)));

export function supplierLimit(retail) {
  return isRetail(retail) ? formatUnits(limitUnits(retail)) : null;
}

export function supplierMinimum(bill) {
  const units = parseBillUnits(bill);
  return units === null ? null : minimumRetail(units);
}
