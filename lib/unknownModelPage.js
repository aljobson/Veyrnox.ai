// /models/<id> calls notFound(), but the marketing shell streams
// (app/veyrnox/loading.js), so the 200 status is sent before the page knows the
// model is missing: a soft 404. middleware.js asks this first and answers a real
// 404 only when the catalog surely has no such model. A malformed id needs no
// lookup; a well-formed one is one indexed PostgREST read, remembered per isolate.
// An active row that never gets a page (an editor or agent tool, a gated stems
// tool: lib/modelDetailPages.js) counts as unknown too. Any doubt (no configuration, a failed read) lets the page decide as before.
import { select } from '../packages/db/supabase-client.js';
import { internalModelId } from './publicModelIds.js';
import { rowHasDetailPage } from './modelDetailPages.js';
import { editorFeatureEnabled } from './editorRuntimeFlags.mjs';

const MODEL_PATH = /^(?:\/veyrnox)?\/models\/([^/]+)\/?$/;
const MODEL_ID_RE = /^[a-z0-9][a-z0-9.-]{0,63}$/; // app/veyrnox/_lib/modelList.js (that file pulls in the whole catalog)
const REMEMBER_MS = 5 * 60 * 1000; // the public catalog's own cache window
const LOOKUP_TIMEOUT_MS = 2000;
const MAX_REMEMBERED = 500;
const remembered = new Map(); // internal id -> { exists, at }

export function _resetUnknownModelPage() { remembered.clear(); }

/**
 * True when a /models/<id> address names no active catalog model with a page.
 * @param {string} pathname
 * @param {{supabaseUrl?: string, serviceRoleKey?: string}} cfg
 * @param {typeof select} [read]
 * @returns {Promise<boolean>}
 */
export async function isUnknownModelPage(pathname, cfg, read = select, now = Date.now()) {
    const match = MODEL_PATH.exec(String(pathname || ''));
    if (!match) return false;
    let id;
    try { id = decodeURIComponent(match[1]); } catch { return true; }
    if (!MODEL_ID_RE.test(id)) return true;
    if (!cfg?.supabaseUrl || !cfg?.serviceRoleKey) return false;
    const internal = internalModelId(id);
    const known = remembered.get(internal);
    if (known && now - known.at < REMEMBER_MS) return !known.exists;
    let rows;
    try {
        rows = await read('model_catalog', { columns: 'id,provider_endpoint,gated_flag', filter: `id=eq.${encodeURIComponent(internal)}&active=eq.true`, limit: 1 }, { ...cfg, timeoutMs: LOOKUP_TIMEOUT_MS });
    } catch {
        return false;
    }
    if (!Array.isArray(rows)) return false;
    const exists = rows.length > 0 && rowHasDetailPage(rows[0], editorFeatureEnabled('EDITOR_AUDIO_STEMS_ENABLED'));
    if (remembered.size >= MAX_REMEMBERED) remembered.clear();
    remembered.set(internal, { exists, at: now });
    return !exists;
}
