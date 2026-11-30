// The CRUN catalogue-template multiplier, read from the catalog (0637, ADR-0383). The catalog is normative: the
// quote uses the same figure the spend trigger re-derives the charge from.
import { select } from '../packages/db/supabase-client.js';

const ROWS = Object.freeze({ kling: 'crun-catalog-kling-template', seedance: 'crun-catalog-seedance-template', vidu: 'crun-catalog-vidu-template' });
const MISSING_COLUMN = '42703';

/**
 * `{ ok: true, markup }` where markup is null before 0637 (the 0622 price applies). `{ ok: false }` when the price
 * cannot be read: callers must not guess a price.
 */
export async function readCrunTemplateMarkup(provider, cfg, { read = select } = {}) {
  if (!Object.hasOwn(ROWS, provider) || !cfg?.supabaseUrl || !cfg?.serviceRoleKey) return { ok: false };
  let rows;
  try {
    rows = await read('model_catalog', { columns: 'id,template_credit_markup', filter: `id=eq.${ROWS[provider]}` }, cfg);
  } catch (error) {
    if (error?.status === 400 && String(error.body).includes(MISSING_COLUMN)) return { ok: true, markup: null };
    console.error('[crun-templates] markup read failed:', error?.message);
    return { ok: false };
  }
  const row = Array.isArray(rows) ? rows.find(candidate => candidate?.id === ROWS[provider]) : null;
  if (!row) return { ok: false };
  if (row.template_credit_markup === null || row.template_credit_markup === undefined) return { ok: true, markup: null };
  const markup = Number(row.template_credit_markup);
  return Number.isFinite(markup) && markup >= 1 && markup <= 10 ? { ok: true, markup } : { ok: false };
}
