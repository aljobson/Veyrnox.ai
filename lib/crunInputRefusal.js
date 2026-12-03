import { seedance25RawRefusal } from './seedance25Billing.js';
// Kling 3.0 Pro at Crun has no negative prompt field (ADR-0256 amendment 2026-11-22), so any negative prompt is refused before the
// debit. No template carries one since 2026-12-01 (tests/crunPrimaryKlingSeedance.test.mjs).

// The line the web and mobile template pages add to a photo run; tests/crunPrimaryKlingSeedance.test.mjs pins all three copies.
export const PHOTO_CHARACTER_LINE = 'The person in the attached photo is the main character; keep their face, hair and clothing the same throughout.';
const KLING_PRO_OFFER = 'kling-3.0-i2v';
const SEEDANCE_REFERENCE_OFFER = 'seedance-2.0-reference';
const REFUSED = 'inputs_key_not_allowed:negative_prompt';

/** The typed refusal for this request on the Crun Kling offer, or null. Never trusts a client statement about the source. */
export function crunInputRefusal(modelRow, inputs) {
    const seedance25 = seedance25RawRefusal(modelRow?.id, inputs);
    if (seedance25) return seedance25;
    // The Crun record has no tiers, so declaredInputs would drop a dearer tier and quietly serve 720p. Refuse it instead (0583).
    if (modelRow?.id === SEEDANCE_REFERENCE_OFFER && modelRow.provider === 'crun') {
        return [undefined, null, '720p'].includes(inputs?.resolution) ? null : 'resolution_not_supported';
    }
    if (modelRow?.id !== KLING_PRO_OFFER || modelRow.provider !== 'crun') return null;
    const negative = inputs?.negative_prompt;
    if (negative === undefined || negative === null || (typeof negative === 'string' && !negative.trim())) return null;
    return REFUSED;
}
