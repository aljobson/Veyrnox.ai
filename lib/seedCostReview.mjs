import { supplierMinimum, supplierLimit } from './seedMargin.mjs';

const MAX_RETAIL = 10_000_000;
const RESULT_KEYS = { provisional: ['status', 'estimate'], fixed: ['status', 'cost', 'minimum'] };

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const hasExactKeys = (value, keys) =>
  Reflect.ownKeys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const parseRetail = (proposed) => {
  if (typeof proposed !== 'string' || !/^[1-9]\d{0,7}$/.test(proposed)) return null;
  const retail = Number(proposed);
  return retail <= MAX_RETAIL ? retail : null;
};

const readResult = (result) => {
  if (!isPlainObject(result) || typeof result.status !== 'string') return null;
  const keys = Object.hasOwn(RESULT_KEYS, result.status) ? RESULT_KEYS[result.status] : null;
  if (keys === null || !hasExactKeys(result, keys)) return null;
  if (result.status === 'provisional') {
    const { estimate } = result;
    if (!isFiniteNumber(estimate) || estimate === 0) return null;
    return { cost: estimate, minimum: null, required: supplierMinimum(estimate) };
  }
  const { cost, minimum } = result;
  const isValid = isFiniteNumber(cost) && cost > 0 && Number.isInteger(minimum);
  return isValid && supplierMinimum(cost) === minimum ? { cost, minimum, required: minimum } : null;
};

export function reviewCost(result, proposed) {
  const read = readResult(result);
  if (read === null || read.required === null) return null;
  const retail = parseRetail(proposed);
  const isOver = retail !== null && read.required > retail;
  const settledFit = result.status === 'fixed' ? 'within' : 'provisional';
  const fit = retail === null ? 'unknown' : isOver ? 'over' : settledFit;
  return { kind: result.status, cost: read.cost, minimum: read.minimum, limit: retail === null ? null : supplierLimit(retail), fit };
}
