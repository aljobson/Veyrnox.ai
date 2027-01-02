import { createStemQuote, startStems, getStemRequest } from './client';
import { beforeOrder } from './orderAttempts';
import type { ActionSpec, StemStart, StemRequest } from './actionTypes';
export const STEM_REJECTIONS = new Set(['format_unavailable', 'edit_unavailable_for_format', 'plan_unavailable', 'model_unavailable', 'source_unavailable',
    'source_rights_required', 'version_id_invalid', 'song_id_invalid']);
export const stemsAction = (songId: string): ActionSpec<StemStart, StemRequest> => ({
    name: 'stems', keyPrefix: 'stems', definitiveCodes: STEM_REJECTIONS,
    beforeConfirm: again => beforeOrder(`/api/v1/music/songs/${encodeURIComponent(songId)}/stems`, again),
    quote: (api, input) => createStemQuote(api, input.song_id, input.version_id),
    confirm: (api, quoteId, key) => startStems(api, songId, quoteId, key),
    status: (api, result) => getStemRequest(api, result.request_id),
    terminal: value => ['ready', 'failed', 'refunded'].includes(value.state),
});
