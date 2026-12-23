// UAT 22 Dec INFO-10: Wins listed Music Pro songs as "ACE-Step 1.5 (music)", the catalog row's supplier name.
// The Wins projection now shows the product name, as the Library does. Display only: no migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { winsProjection } from '../lib/yourWins.js';
import { CRUN_MUSIC_OFFER_NAMES } from '../lib/musicCrunContract.js';

const period = (by_model) => ({ creations: { total: 0, by_type: {} }, video_seconds: 0, credits_used: 0, posts: 0, views: null, by_model });
const value = (by_model) => ({ ok: true, week_start: '2026-12-21T00:00:00Z', week: period(by_model), all: period(by_model), milestones: [] });
const row = (model_id, name, kind = 'audio') => ({ model_id, name, kind, creations: 33, credits_net: 594 });

test('Music Pro reads "Veyrnox Music Pro" on Wins, in the week and all-time lists', () => {
    const out = winsProjection(value([row('ace-step-1.5', 'ACE-Step 1.5 (music)')]), {}, { detail: true });
    for (const part of [out.week, out.all]) {
        assert.equal(part.by_model[0].name, 'Veyrnox Music Pro');
        assert.equal(part.by_model[0].model_id, 'ace-step-1.5', 'the id is unchanged');
        assert.equal(part.by_model[0].creations, 33);
    }
    assert.equal(out.all.by_model[0].name, CRUN_MUSIC_OFFER_NAMES['ace-step-1.5'], 'the same name the Library shows');
});

test('other models keep their catalog names', () => {
    const out = winsProjection(value([row('veo-3.1-lite-a1', 'Veo 3.1 Lite', 'video'), row('ace-step', 'ACE-Step (music/SFX)'), row('x', null)]), {}, { detail: true });
    assert.deepEqual(out.all.by_model.map((m) => m.name), ['Veo 3.1 Lite', 'ACE-Step (music/SFX)', null]);
});
