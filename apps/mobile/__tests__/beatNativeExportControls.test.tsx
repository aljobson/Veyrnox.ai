import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { BeatExportSheet } from '../src/components/beats/BeatExportSheet';
import * as shared from '../src/lib/beatNative/exportShared';
import { addHitToPattern, addKitTrack, DRUM_PADS, renameTrack, resizeRegion, selectPattern, STEP_TICKS, type BeatDoc, type PatternSlot } from '../src/lib/beatNative/doc';
import * as native from '../src/lib/beatNative/nativeContext';
import { createNativeHeldAssets } from '../src/lib/beatNative/nativeHeldAssets';
import { createTakeFiles } from '../src/lib/beatNative/takeFiles';
import { configureBeatTakeStorage } from '../src/lib/beatNative/takeShared';
import { ApiError } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { deferred, fixedDoc, tick, USER } from './beatNativeFixtures';
import { offlineFixture } from './beatNativeExportFixtures';
import { takeIO } from './beatNativeTakeFixtures';
const mockShare = jest.fn();
let mockGeneration = 0;
const mockUser = USER;
const mockApi = { request: jest.fn(async () => { throw new ApiError(400, 'invalid_inputs'); }) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, generation: mockGeneration, beginSessionTask: () => {
    const gen = mockGeneration; return { gen, user: mockUser, current: () => gen === mockGeneration };
} }) }));
jest.mock('../src/lib/beatNative/exportFiles', () => ({ shareBeatExport: (...args: unknown[]) => mockShare(...args), sweepBeatExports: () => {}, clearBeatExports: () => {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
void [RN.View, RN.Text, RN.Pressable, RN.Modal, RN.TextInput];
let root: Root;
const close = jest.fn();
const heldAssets = createNativeHeldAssets();
const control = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof (n.props.onClick ?? n.props.onPress) === 'function')[0];
const has = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
const press = async (label: string) => { const b = control(label); expect(b).toBeDefined(); await act(async () => { (b.props.onClick ?? b.props.onPress)({ nativeEvent: {} }); await settle(); }); };
const settle = async () => { for (let n = 0; n < 40; n++) await tick(); };
const off = (label: string) => { const b = control(label); return !!(b.props.disabled ?? b.props.accessibilityState?.disabled); };
const checked = (label: string) => control(label).props.accessibilityState?.checked;
const mount = async (doc: BeatDoc) => { await act(async () => { root.render(<BeatExportSheet doc={doc} recording={false} prepare={async () => {}} heldAssets={heldAssets} onClose={close} />); await settle(); }); };
const choice = (slot: PatternSlot) => `${t('beat.patterns')}: ${t('beat.pattern.named', { pattern: slot })}`;
const filled = () => addHitToPattern(fixedDoc(), 'A', DRUM_PADS[0].id, 0);
const threeTracks = () => {
    // One bar exercises the same real WAV writer and three handoffs without
    // encoding four repeated bars per stem on every retry.
    const beat = filled();
    const loop = resizeRegion(beat, beat.tracks[0].regions[0].id, beat.steps * STEP_TICKS);
    const doc = addKitTrack(addKitTrack(loop));
    return doc.tracks.reduce((next, track, index) => renameTrack(next, track.id, ['Drums', 'Bass', 'Lead'][index]), doc);
};
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); jest.clearAllMocks(); mockGeneration = 0; mockShare.mockResolvedValue(undefined);
    configureBeatTakeStorage(createTakeFiles(takeIO()));
    jest.spyOn(native, 'loadNativeOfflineContext').mockReturnValue(offlineFixture().Context);
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('pattern loops name the pattern and start on the one that has sound', async () => {
    const render = jest.spyOn(shared, 'renderBeat');
    await mount(selectPattern(filled(), 'B'));
    await press(`${t('beatExport.kind')}: ${t('beatExport.pattern')}`);
    expect(checked(choice('A'))).toBe(true); expect(off(choice('B'))).toBe(true);
    await press(t('beatExport.render'));
    expect(render.mock.calls[0][0].currentPattern).toBe('A');
    expect(mockShare.mock.calls[0][1]).toBe('Test beat - Pattern A.wav');
});
test('another pattern with sound can be chosen, and the open one wins when it has sound', async () => {
    const render = jest.spyOn(shared, 'renderBeat');
    const doc = addHitToPattern(filled(), 'C', DRUM_PADS[0].id, 4);
    await mount(selectPattern(doc, 'C'));
    await press(`${t('beatExport.kind')}: ${t('beatExport.pattern')}`);
    expect(checked(choice('C'))).toBe(true);
    await press(choice('A')); await press(t('beatExport.render'));
    expect(render.mock.calls[0][0].currentPattern).toBe('A');
});
test('a beat with no hits says so instead of exporting silence', async () => {
    const doc = fixedDoc();
    await mount({ ...doc, patterns: Object.fromEntries(Object.entries(doc.patterns).map(([slot, pattern]) => [slot, { ...pattern, rows: {} }])) } as BeatDoc);
    await press(`${t('beatExport.kind')}: ${t('beatExport.pattern')}`);
    expect(off(t('beatExport.render'))).toBe(true); expect(has(t('beatExport.patternEmpty'))).toBe(true);
});

const startStems = async () => {
    await mount(threeTracks());
    await press(`${t('beatExport.output')}: ${t('beatExport.stems')}`);
    await press(t('beatExport.render'));
};
test('stems wait between files with a count, the next name, and a way to stop', async () => {
    const render = jest.spyOn(shared, 'renderSong');
    await startStems();
    expect(mockShare).toHaveBeenCalledTimes(1); expect(render).toHaveBeenCalledTimes(1);
    expect(has(t('beatExport.fileDone', { index: 1, count: 3, name: 'Bass' }))).toBe(true);
    await press(t('beatExport.nextFile')); expect(mockShare).toHaveBeenCalledTimes(2);
    expect(has(t('beatExport.fileDone', { index: 2, count: 3, name: 'Lead' }))).toBe(true);
    await press(t('beatExport.stop'));
    expect(mockShare).toHaveBeenCalledTimes(2); expect(render).toHaveBeenCalledTimes(2);
    expect(has(t('beatExport.stoppedFiles', { index: 2, count: 3 }))).toBe(true);
    expect(control(t('beatExport.stop'))).toBeUndefined(); expect(off(t('beatExport.render'))).toBe(false); expect(off(t('common.close'))).toBe(false);
});
test('all stems can be shared to the end', async () => {
    await startStems(); await press(t('beatExport.nextFile')); await press(t('beatExport.nextFile'));
    expect(mockShare.mock.calls.map(call => call[1])).toEqual(['Test beat - 1 Drums.wav', 'Test beat - 2 Bass.wav', 'Test beat - 3 Lead.wav']);
    expect(has(t('beatExport.shared'))).toBe(true); expect(control(t('beatExport.nextFile'))).toBeUndefined();
});
test('closing while waiting ends the export', async () => {
    await startStems(); expect(off(t('common.close'))).toBe(false);
    await press(t('common.close')); expect(close).toHaveBeenCalledTimes(1);
    await act(async () => { root.unmount(); await settle(); });
    expect(mockShare).toHaveBeenCalledTimes(1);
    root = createRoot();
});
test('an account change while waiting ends the export', async () => {
    await startStems(); mockGeneration++; await mount(threeTracks());
    expect(mockShare).toHaveBeenCalledTimes(1); expect(control(t('beatExport.nextFile'))).toBeUndefined();
    expect(has(t('beatExport.signIn'))).toBe(true); expect(off(t('common.close'))).toBe(false);
});
test('a render can be stopped before anything is shared', async () => {
    const gate = deferred<Awaited<ReturnType<typeof shared.renderSong>>>();
    const real = shared.renderSong;
    jest.spyOn(shared, 'renderSong').mockImplementationOnce(async (...args) => { const result = await real(...args); await gate.promise; return result; });
    await mount(filled()); await press(t('beatExport.render'));
    await press(t('beatExport.stop')); expect(off(t('beatExport.stop'))).toBe(true);
    await act(async () => { gate.resolve(undefined as never); await settle(); });
    expect(mockShare).not.toHaveBeenCalled(); expect(has(t('beatExport.stopped'))).toBe(true); expect(off(t('beatExport.render'))).toBe(false);
});

const gated = () => {
    const gate = deferred<void>(), real = shared.renderSong;
    jest.spyOn(shared, 'renderSong').mockImplementationOnce(async (...args) => { const result = await real(...args); await gate.promise; return result; });
    return () => act(async () => { gate.resolve(undefined as never); await settle(); });
};
const sharedFiles = () => mockShare.mock.calls.map(call => call[1]);
const tapOutside = () => act(async () => { for (const n of root.container.queryAll(node => node.props.accessibilityLabel === '')) (n.props.onClick ?? n.props.onPress)?.({ nativeEvent: {} }); await settle(); });

test('stop answers at once, on screen and spoken, before the render ends', async () => {
    const spoken = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const finish = gated(); await startStems();
    await press(t('beatExport.stop'));
    expect(has(t('beatExport.stopping'))).toBe(true); expect(spoken.mock.calls.filter(([text]) => text === t('beatExport.stopping'))).toHaveLength(1);
    expect(root.container.queryAll(n => !!n.props.accessibilityLiveRegion && n.children.includes(t('beatExport.stopping')))).toHaveLength(0);
    await finish(); expect(has(t('beatExport.stopping'))).toBe(false); expect(has(t('beatExport.stopped'))).toBe(true);
});
test('a tap beside the sheet does not end an export that waits, and closes it otherwise', async () => {
    await startStems(); await tapOutside();
    expect(close).not.toHaveBeenCalled(); expect(control(t('beatExport.nextFile'))).toBeDefined();
    await press(t('beatExport.stop')); await tapOutside(); expect(close).toHaveBeenCalledTimes(1);
});
test('retry goes on at the file that failed', async () => {
    await startStems(); await press(t('beatExport.nextFile'));
    mockShare.mockRejectedValueOnce(new Error('share')); await press(t('beatExport.nextFile'));
    mockShare.mockClear(); await press(t('beatExport.retryShare'));
    expect(sharedFiles()).toEqual(['Test beat - 3 Lead.wav']); expect(has(t('beatExport.shared'))).toBe(true);
});
test('retry with other choices or a changed song starts at the first file', async () => {
    await startStems(); mockShare.mockRejectedValueOnce(new Error('share')); await press(t('beatExport.nextFile'));
    await press(`${t('beatExport.depth')}: ${t('beatExport.bits', { depth: 24 })}`); mockShare.mockClear(); await press(t('beatExport.retryShare'));
    expect(sharedFiles()).toEqual(['Test beat - 1 Drums.wav']);
    mockShare.mockRejectedValueOnce(new Error('share')); await press(t('beatExport.nextFile'));
    await mount(threeTracks()); mockShare.mockClear(); await press(t('beatExport.retryShare'));
    expect(sharedFiles()).toEqual(['Test beat - 1 Drums.wav']);
});
test('the last shared file can be shared again, between files and after the end', async () => {
    await startStems(); await press(t('beatExport.shareAgain')); await press(t('beatExport.nextFile')); await press(t('beatExport.nextFile'));
    expect(has(t('beatExport.shared'))).toBe(true); await press(t('beatExport.shareAgain'));
    expect(sharedFiles()).toEqual(['1 Drums', '1 Drums', '2 Bass', '3 Lead', '3 Lead'].map(name => `Test beat - ${name}.wav`));
    await press(t('beatExport.render')); expect(sharedFiles().at(-1)).toBe('Test beat - 1 Drums.wav');
});
