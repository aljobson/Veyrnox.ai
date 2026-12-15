import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { Alert } from 'react-native';
import BeatEditor from '../src/app/(app)/beats/[id]';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
import { addAudioRegion as addSound } from '../src/lib/beatNative/labs';
import { beatStore, dropBeat, getBeat, newBeat, putBeat, resetBeats } from '../src/lib/beatNative/store';
import { MAX_TRACKS, setTempo, tryOp, type Edit } from '../src/lib/beatNative/doc';
import { addAudioTrack, takeAsset } from '../src/lib/beatNative/takeShared';
import { beforeReplace } from '../src/lib/beatNative/recordingFinalizers';
import * as recordingHook from '../src/lib/beatNative/useTakeRecording';

jest.mock('../src/lib/beatNative/persist', () => ({ ...jest.requireActual('../src/lib/beatNative/persist'), documentFiles: () => ({ read: async () => null, write: async () => {}, remove: async () => {}, list: async () => [] }) }));
jest.mock('../src/components/beats/BeatSaveControls', () => ({ BeatSaveControls: () => null }));
jest.mock('../src/components/beats/ai/BeatAiPanel', () => ({ BeatAiPanel: () => null }));
jest.mock('../src/components/beats/BeatExportSheet', () => ({ BeatExportSheet: () => null }));
jest.mock('../src/lib/beatNative/useLocalBeatLifecycle', () => ({ useLocalBeatLifecycle: () => {} }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
let mockAuthGeneration = 0;
jest.mock('../src/auth/AuthProvider', () => ({
    useAuth: () => ({
        api: {},
        generation: mockAuthGeneration,
        sessionGeneration: () => mockAuthGeneration,
        beginSessionTask: () => {
            const gen = mockAuthGeneration;
            return { gen, user: null, current: () => mockAuthGeneration === gen };
        },
    }),
}));
jest.mock('../src/lib/beatNative/audio', () => ({ createBeatAudio: () => ({ stop: () => {}, close: async () => {} }) }));
let mockId = '';
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: { children: unknown }) => children, useLocalSearchParams: () => ({ id: mockId }) }));
let mockFinish: (value: unknown) => void, mockFail: (error: Error) => void;
const mockPickSession: unknown[] = [];
jest.mock('../src/lib/beatNative/deviceAudioImport', () => ({
    pickDeviceAudio: (_beatId: string, session?: unknown) => {
        mockPickSession.push(session);
        return new Promise((resolve, reject) => { mockFinish = resolve; mockFail = reject; });
    },
}));
const mockRemove = jest.fn(async (_id: string, _beatId?: string, _song?: unknown, _owner?: string | null) => undefined);
jest.mock('../src/lib/beatNative/takeShared', () => ({
    ...jest.requireActual('../src/lib/beatNative/takeShared'),
    removeUnusedTake: (id: string, beatId: string, song: unknown, owner?: string | null) => mockRemove(id, beatId, song, owner),
}));

let root: Root, alert: jest.SpyInstance;
const song = () => getBeat(mockId)!;
const sounds = () => song().tracks.filter(track => track.kind === 'audio').flatMap(track => track.regions);
const render = () => act(async () => root.render(<BeatEditor />));
const node = (id: string) => root.container.queryAll(n => n.props.testID === id)[0];
const press = (target: { props: Record<string, unknown> }) => act(async () => ((target.props.onClick ?? target.props.onPress) as (e: unknown) => void)({ nativeEvent: {} }));
const visible = () => JSON.stringify(root.container.queryAll(() => true).map(n => n.children.filter(child => typeof child === 'string')));
const open = async (edit: Edit = d => d) => {
    const doc = edit(newBeat('Arrangement')); mockId = doc.id; putBeat(doc); await render();
};
const startImport = async () => {
    await press(root.container.queryAll(n => n.props.accessibilityLabel === t('beat.track.add') && !!n.props.onClick)[0]);
    await press(node('music-add-track-device'));
};
const leave = async () => { await act(async () => root.unmount()); root = createRoot(); };
const edit = (operation: Edit) => act(async () => { expect(putBeat(operation(song()))).toBe(true); });
const row = (id: string, label: string) => ({ id, beatId: mockId, label, sampleRate: 48000, samples: new Float32Array(48000), length: 48000, createdAt: 1, state: 'committed' as const });
const asset = takeAsset(row('33333333-3333-4333-8333-333333333333', 'My song'));
const newerPart = takeAsset(row('44444444-4444-4444-8444-444444444444', 'Newer part'));
const end = (extra = {}) => act(async () => { mockFinish({ takeId: asset.ref, asset, cut: false, skippedLead: false, owner: 'test-owner', ...extra }); });
const faster: Edit = doc => setTempo(doc, 99);

beforeAll(() => beatStore.setOwner('test-owner'));
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); mockAuthGeneration = 0; mockPickSession.length = 0; mockRemove.mockClear(); setLocaleFromDevice(['en']); beatStore.setOwner('test-owner'); resetBeats(); root = createRoot();
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); resetBeats(); jest.useRealTimers(); });

test('leave, open again and edit: the edit and the sound are both there', async () => {
    await open(); await startImport(); await leave(); await render(); await edit(faster);
    await end();
    expect(song().tempo.bpm).toBe(99); expect(sounds()).toHaveLength(1); expect(mockRemove).not.toHaveBeenCalled();

    // The open page works on with the same song: its next edit keeps the sound, and Undo does not go behind the newer edit.
    await press(node('beat-editor-save-controls'));
    for (const id of ['beat-editor-undo', 'beat-editor-redo']) {
        const button = node(id); if (button && !button.props.disabled) await press(button);
    }
    expect(song().tempo.bpm).toBe(99); expect(sounds()).toHaveLength(1);
});

test('the next edit on the open page keeps the sound', async () => {
    await open(); await startImport(); await leave(); await render(); await edit(faster); await end();
    const tempo = root.container.queryAll(n => n.props.accessibilityLabel === t('beat.tempoValue', { bpm: 99 }) && !!n.props.onClick)[0];
    await press(tempo);
    await press(root.container.queryAll(n => n.props.accessibilityLabel === t('beat.tempoUp') && !!n.props.onClick)[0]);
    expect(song().tempo.bpm).toBe(100); expect(sounds()).toHaveLength(1);
});

test('stay on the page: an edit during the import stays', async () => {
    await open(); await startImport(); await edit(faster); await end();
    expect(song().tempo.bpm).toBe(99); expect(sounds()).toHaveLength(1);
});

test('leave without coming back: the sound is in the song', async () => {
    await open(); await startImport(); await leave(); await end();
    expect(sounds()).toHaveLength(1); expect(alert).not.toHaveBeenCalled();
});

test('the sound goes on the chosen track when that did not change', async () => {
    await open(doc => ({ ...addAudioTrack(doc), tracks: addAudioTrack(doc).tracks.slice(-1) }));
    await startImport(); await leave(); await render(); await edit(faster); await end();
    expect(song().tracks).toHaveLength(1); expect(sounds()).toHaveLength(1);
});

test('a part placed on the chosen track meanwhile is not cut away', async () => {
    await open(doc => ({ ...addAudioTrack(doc), tracks: addAudioTrack(doc).tracks.slice(-1) }));
    const track = song().tracks[0].id;
    await startImport(); await leave(); await render();
    await edit(doc => addSound(doc, newerPart, track, 0));
    const newer = song().tracks[0].regions;
    await end();
    expect(song().tracks[0].regions).toEqual(newer); expect(sounds()).toHaveLength(2);
});

const refusedWith = (reason: string) => {
    expect(sounds()).toHaveLength(0); expect(mockRemove).toHaveBeenCalledWith(asset.ref, mockId, expect.anything(), 'test-owner');
    expect(alert).toHaveBeenCalledWith(t('beat.track.device'), t('beat.refused', { reason }));
};

test('a song deleted meanwhile does not come back', async () => {
    await open(); await startImport(); await leave(); dropBeat(mockId); await end();
    expect(getBeat(mockId)).toBeUndefined(); expect(mockRemove).toHaveBeenCalledWith(asset.ref, mockId, undefined, 'test-owner');
    expect(alert).toHaveBeenCalledWith(t('beat.track.device'), t('beat.refused', { reason: t('beat.missing') }));
});

test('the song opened again is recording: nothing is written', async () => {
    const real = recordingHook.useTakeRecording;
    let recording = false;
    jest.spyOn(recordingHook, 'useTakeRecording').mockImplementation((...args) => {
        const found = real(...args);
        if (recording) found.controller.locked = () => true;
        return found;
    });
    await open(); await startImport(); await leave();
    recording = true; await render();
    const before = song(); await end();
    expect(song()).toBe(before); refusedWith(t('beatTakes.locked'));
});

test('a cloud version is being loaded: nothing is written', async () => {
    await open(); await startImport(); await leave();
    const release = await beforeReplace(mockId);
    try { await end(); refusedWith(t('beatTakes.replacing')); } finally { release(); }
});

test.each([['device_audio_storage', 'beat.track.deviceStorage'], ['device_audio_invalid', 'beat.track.deviceInvalid']])('%s has its own message', async (code, key) => {
    await open(); await startImport(); await act(async () => { mockFail(new Error(code)); });
    expect(t(key)).not.toBe(key); expect(visible()).toContain(t(key));
    expect(alert).not.toHaveBeenCalled();
});

test('a failure after leaving is shown where the person is', async () => {
    await open(); await startImport(); await leave(); await act(async () => { mockFail(new Error('device_audio_storage')); });
    expect(alert).toHaveBeenCalledWith(t('beat.track.device'), t('beat.track.deviceStorage'));
});

test('a cut file says so', async () => {
    await open(); await startImport(); await end({ cut: true });
    expect(sounds()).toHaveLength(1); expect(visible()).toContain('Only the first 10 minutes were added.');
});

test('a failed clean-up does not replace the reason', async () => {
    mockRemove.mockRejectedValueOnce(new Error('no access'));
    await open(); await startImport(); await leave(); dropBeat(mockId); await end();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(t('beat.track.device'), t('beat.refused', { reason: t('beat.missing') }));
});

const onAudioTrack = async (parts: Edit = d => d) => open(doc => {
    const added = addAudioTrack(doc);
    return parts({ ...added, tracks: added.tracks.slice(-1) });
});

test('a sound that takes the place of another part says so and names Undo', async () => {
    await onAudioTrack(doc => addSound(doc, newerPart, doc.tracks[0].id, 0));
    await startImport(); await end();
    expect(sounds()).toHaveLength(1);
    expect(visible()).toContain(t('beat.track.deviceReplaced', { name: 'My song' }));
    expect(t('beat.track.deviceReplaced', { name: 'x' })).toContain(t('beat.undo'));
});

test('a cut sound that takes the place of another part says both', async () => {
    await onAudioTrack(doc => addSound(doc, newerPart, doc.tracks[0].id, 0));
    await startImport(); await end({ cut: true });
    expect(visible()).toContain('Only the first 10 minutes were added.');
    expect(visible()).toContain(t('beat.track.deviceReplaced', { name: 'My song' }));
});

test('a sound beside another part says nothing about it', async () => {
    await onAudioTrack(doc => addSound(doc, newerPart, doc.tracks[0].id, 7680));
    await startImport(); await end();
    expect(sounds()).toHaveLength(2);
    expect(visible()).not.toContain('took the place');
});

const threeParts: Edit = doc => [0, 7680, 15360].reduce((now, start) => addSound(now, newerPart, now.tracks[0].id, start), doc);
const longSound = { asset: { ...asset, durationSec: 600 } };

test.each([['stays away', false], ['opens the song again', true]])('the person leaves and %s: a part under the sound stays', async (_name, back) => {
    await onAudioTrack(doc => addSound(doc, newerPart, doc.tracks[0].id, 0));
    const before = song().tracks[0].regions;
    await startImport(); await leave(); if (back) await render(); await end();
    expect(song().tracks).toHaveLength(2);
    expect(song().tracks[0].regions).toEqual(before);
    expect(song().tracks[1].regions).toHaveLength(1);
    expect(alert).not.toHaveBeenCalled();
});

test('the person leaves: a 10 minute sound keeps all three parts', async () => {
    await onAudioTrack(threeParts);
    const before = song().tracks[0].regions;
    expect(before).toHaveLength(3);
    await startImport(); await leave(); await end(longSound);
    expect(song().tracks[0].regions).toEqual(before);
    expect(song().tracks[1].regions).toHaveLength(1);
});

test('the person leaves and the place is free: the chosen track is used', async () => {
    await onAudioTrack(doc => addSound(doc, newerPart, doc.tracks[0].id, 7680));
    await startImport(); await leave(); await end();
    expect(song().tracks).toHaveLength(1);
    expect(sounds()).toHaveLength(2);
});

test('the person stays: a long sound replaces the parts, says so, and Undo brings them back', async () => {
    await onAudioTrack(threeParts);
    const before = song().tracks[0].regions;
    await startImport(); await end(longSound);
    expect(song().tracks).toHaveLength(1);
    expect(sounds()).toHaveLength(1);
    expect(visible()).toContain(t('beat.track.deviceReplaced', { name: 'My song' }));
    if (!node('beat-editor-undo')) await press(node('beat-editor-save-controls'));
    await press(node('beat-editor-undo'));
    expect(song().tracks[0].regions).toEqual(before);
    expect(visible()).not.toContain('took the place');
});

test('the person leaves and the song has all its tracks by then: nothing changes and the reason is given', async () => {
    await onAudioTrack(doc => addSound(doc, newerPart, doc.tracks[0].id, 0));
    await startImport(); await leave();
    await edit(doc => { let full = doc; while (full.tracks.length < MAX_TRACKS) full = addAudioTrack(full); return full; });
    const before = song(); await end();
    expect(before.tracks).toHaveLength(MAX_TRACKS);
    expect(song()).toBe(before);
    expect(mockRemove).toHaveBeenCalledWith(asset.ref, mockId, before, 'test-owner');
    expect(alert).toHaveBeenCalledTimes(1);
    const reason = tryOp(before, doc => addSound(doc, asset)).refused!;
    expect(reason).toBeTruthy();
    expect(alert).toHaveBeenCalledWith(t('beat.track.device'), t('beat.refused', { reason }));
});

test('origin session is captured before picker and A -> B -> A switch never commits, cleans only origin owner, and notifies once without filenames', async () => {
    await open();
    const before = song();
    await startImport();
    expect(mockPickSession).toHaveLength(1);
    const session = mockPickSession[0] as { owner: string; isCurrent: () => boolean; signal: AbortSignal };
    expect(session.owner).toBe('test-owner');
    expect(session.isCurrent()).toBe(true);

    // Account switches A -> B -> A while import is running.
    await act(async () => {
        mockAuthGeneration = 1;
        beatStore.setOwner('account-b');
        mockAuthGeneration = 2;
        beatStore.setOwner('test-owner');
        expect(beatStore.addBeatFromDocument(before, 'test-owner')).toBe(true);
    });
    expect(session.isCurrent()).toBe(false);

    await end();
    expect(sounds()).toHaveLength(0);
    expect(mockRemove).toHaveBeenCalledWith(asset.ref, mockId, undefined, 'test-owner');
    expect(visible()).toContain(t('beat.track.deviceAccountChanged'));
    expect(visible()).not.toContain(asset.name);
    expect(alert).not.toHaveBeenCalled();
});

test('account switch takes priority over stale decode errors without showing filenames or stale error alerts', async () => {
    await open();
    await startImport();
    await leave();
    await act(async () => {
        mockAuthGeneration = 1;
        beatStore.setOwner('account-b');
    });
    await act(async () => { mockFail(new Error('device_audio_invalid')); });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith(t('beat.track.device'), t('beat.track.deviceAccountChanged'));
});

test('skipped-lead and cut-tail notices are distinct and localized across all 11 languages', async () => {
    await open(); await startImport(); await end({ skippedLead: true, cut: false });
    expect(visible()).toContain(t('beat.track.deviceSkippedLead', { name: 'My song' }));
    expect(visible()).not.toContain('Only the first 10 minutes were added.');
    expect(visible()).not.toContain(t('beat.track.deviceCutTail'));

    await startImport(); await end({ skippedLead: true, cut: true });
    expect(visible()).toContain(t('beat.track.deviceSkippedLead', { name: 'My song' }));
    expect(visible()).toContain(t('beat.track.deviceCutTail'));

    const locales = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
    for (const locale of locales) {
        setLocaleFromDevice([locale]);
        const skipped = t('beat.track.deviceSkippedLead', { name: 'Demo' });
        const cutTail = t('beat.track.deviceCutTail');
        const cut = t('beat.track.deviceCut', { name: 'Demo' });
        expect(skipped).not.toBe('beat.track.deviceSkippedLead');
        expect(skipped).toContain('Demo');
        expect(cutTail).not.toBe('beat.track.deviceCutTail');
        expect(skipped).not.toBe(cut);
        expect(cutTail).not.toBe(cut);
    }
});
