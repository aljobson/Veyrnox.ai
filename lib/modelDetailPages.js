// Which catalog rows have a /models/<id> page, by provider endpoint, for
// middleware.js. app/veyrnox/_lib/modelList.js decides from each row's capability
// record (hasModelDetailPage in app/veyrnox/_lib/tokens.js); bundling that
// registry into the middleware would cost Worker size, so the answer is kept here
// as plain names. tests/modelDetailPages.test.mjs derives both lists from the
// registry and fails when they drift.

// Editor, agent and topic tools: active in the catalog, but never a model page.
export const NO_DETAIL_PAGE_ENDPOINTS = Object.freeze(['auto-short:v1', 'auto-short:story', 'clip-edit:v1', 'video-agent:v1']);
// File tools that output stems: a page only while the row is not gated, and
// stems gate themselves while EDITOR_AUDIO_STEMS_ENABLED is off (lib/publicCatalog.js).
export const STEM_TOOL_ENDPOINTS = Object.freeze(['fal-ai/demucs']);

/**
 * False when an active catalog row surely has no detail page.
 * @param {{provider_endpoint?: string, gated_flag?: boolean}} row
 * @param {boolean} stemsEnabled
 */
export function rowHasDetailPage(row, stemsEnabled) {
    const endpoint = String(row?.provider_endpoint || '');
    if (NO_DETAIL_PAGE_ENDPOINTS.includes(endpoint)) return false;
    if (STEM_TOOL_ENDPOINTS.includes(endpoint)) return !row.gated_flag && !!stemsEnabled;
    return true;
}
