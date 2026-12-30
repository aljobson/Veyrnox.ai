import { libraryChoices, toSourceAssets } from '../src/lib/librarySource';
import { mediaApi, type CatalogModel, type Job } from '../src/lib/media';
import { SLOT_ORDER } from '../src/lib/sources';

jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } }));

const model = (id: string, modality: string): CatalogModel => ({ id, name: `Name ${id}`, modality, credits: 1, gated: false, durations: [], capabilities: null });
const models = [model('img', 'text-to-image'), model('vid', 'text-to-video'), model('aud', 'text-to-speech')];
const job = (over: Partial<Job> = {}): Job => ({ job_id: 'j1', state: 'succeeded', credits: 1, model_id: 'img', created_at: '2026-10-01T00:00:00Z', has_asset: true, ...over });
const NOW = Date.parse('2026-10-19T00:00:00Z');

describe('Library creations offered as a file', () => {
    test('only finished, stored creations of the kind the slot needs', () => {
        const jobs = [job(), job({ job_id: 'v', model_id: 'vid' }), job({ job_id: 'f', state: 'failed' }), job({ job_id: 'n', has_asset: false }), job({ job_id: 'r', state: 'running' })];
        expect(libraryChoices(jobs, models, 'image', NOW).map((c) => c.jobId)).toEqual(['j1']);
        expect(libraryChoices(jobs, models, 'video', NOW).map((c) => c.jobId)).toEqual(['v']);
        expect(libraryChoices(jobs, models, 'audio', NOW)).toEqual([]);
    });
    test('held, expired and unknown-model creations are not offered', () => {
        expect(libraryChoices([job({ held: true })], models, 'image', NOW)).toEqual([]);
        expect(libraryChoices([job({ asset_expires_at: '2026-10-01T00:00:00Z' })], models, 'image', NOW)).toEqual([]);
        expect(libraryChoices([job({ model_id: 'gone' })], models, 'image', NOW)).toEqual([]);
        expect(libraryChoices([job({ model_id: 'aud', music_song: { id: 's', trashed: true } })], models, 'audio', NOW)).toEqual([]);
    });
    test('an Editor export is offered as a video, and only as a video', () => {
        const edited = job({ job_id: 'e', model_id: 'editor-server-render', output_type: 'editor-render' });
        expect(libraryChoices([edited], models, 'video', NOW).map((c) => c.jobId)).toEqual(['e']);
        expect(libraryChoices([edited], models, 'image', NOW)).toEqual([]);
        expect(libraryChoices([edited], models, 'audio', NOW)).toEqual([]);
        expect(libraryChoices([edited, { ...edited, job_id: 'h', held: true }], models, 'video', NOW).map((c) => c.jobId)).toEqual(['e']);
    });
    test('a Smart Cut clip-edit render is offered as a video', () => {
        const smartCut = job({ job_id: 's', model_id: 'clip-edit', output_type: 'clip-edit', label: 'Smart Cut' });
        expect(libraryChoices([smartCut], models, 'video', NOW).map((c) => c.jobId)).toEqual(['s']);
        expect(libraryChoices([smartCut], models, 'image', NOW)).toEqual([]);
    });
    test('a future or unknown expiry is offered, and the name is the label else the model', () => {
        expect(libraryChoices([job({ asset_expires_at: '2027-01-01T00:00:00Z', label: 'My cat' })], models, 'image', NOW)[0].name).toBe('My cat');
        expect(libraryChoices([job({ asset_expires_at: null })], models, 'image', NOW)[0].name).toBe('Name img');
    });
    // Every audio model ever sold, so an old creation still lands in one list after its model is retired.
    const SONGS = ['ace-step', 'ace-step-1.5', 'ace-step-add-section', 'ace-step-extend', 'ace-step-loop', 'ace-step-replace-section', 'crun-suno-v1', 'demucs-stems',
        'mureka-stems-v3', 'mureka-track-add-v8', 'sam-audio-target-stem', 'stable-audio-3-cover', 'stable-audio-3-mashup', 'stable-audio-3-sample'];
    const SOUNDS = ['elevenlabs-dialogue', 'elevenlabs-dialogue-kie', 'elevenlabs-sfx-v2', 'elevenlabs-tts-turbo', 'elevenlabs-tts-turbo-kie', 'inworld-tts',
        'minimax-speech-2.6-hd', 'mmaudio-v2', 'qwen-3-tts-voice-design', 'qwen3-own-voice', 'qwen3-tts', 'suno-sounds', 'verified-voice-tts', 'zonos2-voice-clone'];
    const audio = [...SONGS, ...SOUNDS].map(id => job({ job_id: id, model_id: id, output_kind: 'audio' }));
    test('music offers songs only, and sound offers effects and voices only', () => {
        expect(libraryChoices(audio, [], 'music', NOW).map(c => c.jobId)).toEqual(SONGS);
        expect(libraryChoices(audio, [], 'sound', NOW).map(c => c.jobId)).toEqual(SOUNDS);
        expect(libraryChoices(audio, [], 'audio', NOW)).toHaveLength(audio.length);
    });
    test('a new speech model is a sound even when its id does not say so', () => {
        const spoken = job({ job_id: 's', model_id: 'aud', output_kind: 'audio' });
        expect(libraryChoices([spoken], models, 'sound', NOW)).toHaveLength(1);
        expect(libraryChoices([spoken], models, 'music', NOW)).toEqual([]);
    });
    test('a song model stays in music when a sound word is only part of a longer word in its id', () => {
        const songs = ['multivoices-choir', 'nuttsong-v1'].map(id => job({ job_id: id, model_id: id, output_kind: 'audio' }));
        expect(libraryChoices(songs, [], 'music', NOW)).toHaveLength(songs.length);
        expect(libraryChoices(songs, [], 'sound', NOW)).toEqual([]);
    });
    test('music and sound never offer an image or a video', () => {
        const others = [job(), job({ job_id: 'v', model_id: 'vid' })];
        expect(libraryChoices(others, models, 'music', NOW)).toEqual([]);
        expect(libraryChoices(others, models, 'sound', NOW)).toEqual([]);
    });
    test('slots are listed in the fixed order', () => {
        expect(toSourceAssets({ audio: 'a', image: 'i' }, SLOT_ORDER)).toEqual([{ assetId: 'i', slot: 'image' }, { assetId: 'a', slot: 'audio' }]);
        expect(toSourceAssets({}, SLOT_ORDER)).toEqual([]);
    });
});

describe('request with a Library file', () => {
    const send = async (r: Record<string, unknown>) => {
        const request = jest.fn().mockResolvedValue({ job_id: 'j' });
        await mediaApi({ request } as never).createGeneration({ modelId: 'm', prompt: 'x', durationSeconds: null, confirmedCredits: 2, idempotencyKey: 'k', ...r } as never);
        return JSON.parse(request.mock.calls[0][1].body);
    };
    test('sends source_assets with consent and no source_keys', async () => {
        const body = await send({ assets: [{ assetId: 'abc', slot: 'image' }] });
        expect(body.source_assets).toEqual([{ asset_id: 'abc', slot: 'image' }]);
        expect(body.source_keys).toBeUndefined();
        expect(body.consent).toBe(true);
    });
    test('an upload and a Library file can be sent together', async () => {
        const body = await send({ sources: [{ key: 'k1', slot: 'image' }], assets: [{ assetId: 'abc', slot: 'audio' }] });
        expect(body.source_keys).toEqual([{ key: 'k1', slot: 'image' }]);
        expect(body.source_assets).toHaveLength(1);
        expect(body.consent).toBe(true);
    });
    test('nothing about files is sent when none are used', async () => {
        const body = await send({});
        expect(body.source_assets).toBeUndefined();
        expect(body.consent).toBeUndefined();
    });
});
