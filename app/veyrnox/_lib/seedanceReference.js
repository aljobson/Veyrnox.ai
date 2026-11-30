// ADR-0309: templates made for Seedance take reference pictures, not a start and end frame.
// Turned on by the owner 2026-10-31 (migration 0417); OFF since 2026-11-14 (ADR-0309 amendment 2): ByteDance refuses
// reference pictures of real people and template users upload their own photo. Templates stay on Kling; the model stays selectable on Create.
export const SEEDANCE_REFERENCE_ACTIVE = false;
export const SEEDANCE_REFERENCE_MODEL = 'Seedance 2.0 · Reference';
export const SEEDANCE_REFERENCE_CREDITS = 290;
const FRAME_MODEL = 'Kling 3.0 · I2V';
// Catalogue ids of the two models; the one-tap switch after a rejected real-person picture goes from the first to the second (ADR-0309 amendment 1).
export const SEEDANCE_REFERENCE_MODEL_ID = 'seedance-2.0-reference';
export const FRAME_MODEL_ID = 'kling-3.0-i2v';
export const REFERENCE_LIKENESS_ERROR = 'reference_rejected_likeness';

/** True for a template whose source was made with Seedance but which today runs on the frame model. */
export const takesReferenceModel = (source, active = SEEDANCE_REFERENCE_ACTIVE) =>
  active === true && /^Seedance\b/.test(source?.sourceModel || '') && source?.runnableModel === FRAME_MODEL;
