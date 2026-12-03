// Frozen reference for migrations 0366/0405/0449/0556/0598, before 0637.
// Historical assertions must not import the live credit unit.
export const MARGIN_FLOOR = 0.5;
const REFERENCE_DOLLARS_PER_CREDIT = 0.03592;
export function marginAt(costUsd, credits) {
  const retail = credits * REFERENCE_DOLLARS_PER_CREDIT;
  return retail > 0 ? (retail - costUsd) / retail : -1;
}
export function creditsForFloor(costUsd) {
  return Math.ceil((costUsd / (1 - MARGIN_FLOOR)) / REFERENCE_DOLLARS_PER_CREDIT - 1e-9);
}
