// ADR-0386; SQL counterpart: private.credit_unit_constants in 0641.
export const CRUN_CREDITS_PER_USD = 206;
export const SUPPLIER_CREDIT_MARKUP = 1.5;
export const SUPPLIER_CREDITS_PER_USD = CRUN_CREDITS_PER_USD * SUPPLIER_CREDIT_MARKUP;
export const PROVIDER_COST_PER_CREDIT = 0.003245;
export const LEGACY_PROVIDER_COST_PER_CREDIT = 0.01796;
export const MARGIN_REFERENCE_PER_CREDIT = PROVIDER_COST_PER_CREDIT * 2;
export const SIGNUP_CREDITS = 65;
export function templateCostFloor(markup) {
  return markup === null ? LEGACY_PROVIDER_COST_PER_CREDIT : PROVIDER_COST_PER_CREDIT;
}
