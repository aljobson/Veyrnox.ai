import { rpc, envConfig } from '../../../../../packages/db/supabase-client.js';
import { MUSIC_MOBILE_ROLLOUT_FLAGS, musicRuntimeFlag } from '../../../../../lib/musicRuntime.js';
import { musicDailyChallengeAt } from '../../../../../lib/musicDailyChallenge.js';
import { musicInspirationSources } from '../../../../../lib/musicInspiration.js';
import { songLanguageProjection } from '../../../../../lib/musicSongLanguages.js';
import { musicVoicesSchemaReady } from '../../../../../lib/musicVoices.js';
import { readFreshMusicCatalog } from '../../../../../lib/publicCatalog.js';
import {
    musicAlbumsEnabled, musicEntitlementProjection, musicGenerationEnabled, musicSourcesEnabled, musicStudioChatEnabled,
    musicSchemaEnabled, validMusicAuthId,
} from '../../../../../lib/musicBackend.js';

const reply = (body, status = 200) => Response.json(body, {
    status, headers: { 'Cache-Control': 'no-store' },
});

/** Authenticated create-screen contract: spendable balance plus verified music models. */
export async function GET(request) {
    const authId = request.headers.get('x-veyrnox-auth-id');
    if (!validMusicAuthId(authId)) return reply({ error: 'not_authenticated' }, 401);
    if (!musicSchemaEnabled()) return reply({ error: 'music_unavailable' }, 404);

    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return reply({ error: 'gateway_not_configured' }, 503);
    try {
        // Music Pro needs no paid plan, so the subscription and plan pass are not read here.
        const [models, credits, crunAvailability] = await Promise.all([
            readFreshMusicCatalog({ cfg }),
            rpc('read_user_credits', { p_auth_id: authId }, cfg),
            rpc('music_get_crun_availability', {}, cfg),
        ]);
        const features = Object.fromEntries(MUSIC_MOBILE_ROLLOUT_FLAGS.map(name => [name,
            name === 'albums' ? musicAlbumsEnabled() : name === 'studioChat' ? musicStudioChatEnabled()
                : name === 'voices' ? musicVoicesSchemaReady()
                    : name === 'sources' ? musicSourcesEnabled() && musicRuntimeFlag('nativeSources')
                        : musicRuntimeFlag(name)]));
        const inspirationSources = features.inspiration ? musicInspirationSources() : [];
        return reply({
            ...musicEntitlementProjection({
                models,
                credits,
                generationEnabled: musicGenerationEnabled(),
                longSongs: musicRuntimeFlag('longSongs'),
                crunAvailability: crunAvailability?.ok ? crunAvailability : {
                    admission_open: false, endpoint_open: false, suno_models: {},
                },
            }),
            features,
            inspiration_sources: inspirationSources,
            song_languages: songLanguageProjection(),
            ...(features.dailyChallenge ? { daily_challenge: musicDailyChallengeAt() } : {}),
        });
    } catch (error) {
        console.error('[music/entitlements] read failed:', error?.message);
        return reply({ error: 'temporarily_unavailable' }, 502);
    }
}
