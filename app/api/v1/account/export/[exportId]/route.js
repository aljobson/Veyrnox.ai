import { rpc, envConfig } from '../../../../../../packages/db/supabase-client.js';
import { privacyExportEnabled, UUID_RE, exportJson as json, exportCursor, exportLedgerRow, exportCreationRow, exportPageLimit, logExportUnavailable } from '../../../../../../lib/privacyExport.js';
import { missingDedicatedExportReader } from '../../../../../../lib/privacyExportCompatibility.js';
import { withClientModelIds } from '../../../../../../lib/privateModelIds.js';
import { musicBeatCloudEnabled } from '../../../../../../lib/musicBackend.js';

const DEDICATED_READERS = Object.freeze({
    music_albums: 'read_music_album_export_page',
    music_daily_allowance: 'read_music_daily_allowance_export_page',
    music_beats: 'read_music_beat_export_page',
    music_beat_versions: 'read_music_beat_version_export_page',
});
const ROW_MAPPERS = Object.freeze({ credit_history: exportLedgerRow, creations: exportCreationRow });
const BEAT_SECTIONS = Object.freeze(['music_beats', 'music_beat_versions']);

export async function GET(req, context) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !UUID_RE.test(authId)) return json({ error: 'not_authenticated' }, 401);
    if (!privacyExportEnabled()) return json({ error: 'not_found' }, 404);
    const { exportId } = await context.params;
    let args;
    try {
        if (!UUID_RE.test(exportId || '')) throw new Error('invalid_request');
        args = exportCursor(new URL(req.url).searchParams);
    } catch { return json({ error: 'invalid_request' }, 400); }
    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return json({ error: 'gateway_not_configured' }, 503);
    const limited = await exportPageLimit(authId, cfg);
    if (limited) return limited;
    let result, failure;
    try {
        const aal = req.headers.get('x-veyrnox-auth-aal') || 'aal1';
        const dedicatedReader = DEDICATED_READERS[args.p_section];
        result = dedicatedReader
            ? await rpc(dedicatedReader, { p_auth_id: authId, p_aal: aal, p_export_id: exportId,
                p_after: args.p_after, p_key: args.p_key, p_page_size: null }, cfg)
            : await rpc('read_privacy_export_page', { p_auth_id: authId, p_aal: aal, p_export_id: exportId, ...args }, cfg);
    } catch (error) {
        failure = error;
        // Code can deploy before its dedicated migration. A missing reader means
        // rows for that section cannot exist yet, so preserve the legal export.
        // Beat tables are older than their reader: with cloud saving on, rows may exist and must not be left out silently.
        if (Object.hasOwn(DEDICATED_READERS, args.p_section)
            && !(BEAT_SECTIONS.includes(args.p_section) && musicBeatCloudEnabled())
            && missingDedicatedExportReader(error)) result = { ok: true, rows: [], next: null };
        /* never return or log database text */
    }
    if (result?.ok === true) {
        const toPublicRow = ROW_MAPPERS[args.p_section];
        return json({ rows: withClientModelIds(toPublicRow ? result.rows.map(toPublicRow) : result.rows), next: result.next });
    }
    const status = { export_not_found: 404, export_expired: 410, mfa_required: 403, account_restricted: 403, invalid_section: 400 }[result?.error];
    if (status) return json({ error: result.error }, status);
    logExportUnavailable(args.p_section, failure);
    return json({ error: 'export_unavailable' }, 502);
}
