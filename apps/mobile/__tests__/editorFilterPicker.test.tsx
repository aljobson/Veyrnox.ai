import { act, useState } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as SecureStore from 'expo-secure-store';
import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { colourDefaults } from '../../../app/veyrnox/_lib/editorColour.mjs';
import { EditorFiltersSheet, filterName } from '../src/components/editor/EditorFiltersSheet';
import { FILTERS, FILTER_GROUPS } from '../src/lib/editorFilterCatalogue';
import { filterChoice, filterOn, filterSwatch, type FilterPreset } from '../src/lib/editorFilterPresets';
import { liveLook, lookPictures } from '../src/lib/editorLiveLook';
import { filterPresetSet } from '../src/lib/editorLookShare';
import { t } from '../src/lib/i18n';
import type { Clip, Timeline } from '../src/lib/nativeEditorModel';
import { readPicture } from '../src/lib/videoStrip';
import { webSequenceV3 } from './fixtures/webSequenceV3';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}) }));
jest.mock('../src/lib/videoStrip', () => ({ ...jest.requireActual('../src/lib/videoStrip'), readPicture: jest.fn() }));
jest.mock('../src/lib/editorLiveLook', () => ({ ...jest.requireActual('../src/lib/editorLiveLook'), lookPictures: jest.fn() }));
const store = jest.mocked(SecureStore), read = jest.mocked(readPicture), draw = jest.mocked(lookPictures);

const project = (change: Partial<Clip> = {}): Timeline => { const tl = webSequenceV3() as Timeline; return { ...tl, video: tl.video.map((clip, index) => index ? clip : { ...clip, ...change } as Clip) }; };
const applied = (tl: Timeline, id: FilterPreset, strength = 1): Timeline => {
    const result = filterPresetSet(tl, tl.video[0].id, id, strength);
    if (!('timeline' in result)) throw new Error(result.refused); expect(validateSequence(result.timeline)).toBeNull(); return result.timeline;
};

describe('the filters', () => {
    test('all 36 look different, and every one is recognised again at every strength', () => {
        expect(FILTERS).toHaveLength(36); expect(new Set(FILTERS.map(filter => filter.id)).size).toBe(36);
        const tl = project({ filter: undefined, colourAdjustment: undefined, parameterKeyframes: undefined });
        expect(new Set(FILTERS.map(({ id }) => liveLook(applied(tl, id).video[0], 0))).size).toBe(36);
        expect(new Set(FILTERS.filter(({ group }) => group !== 'mono').map(({ id }) => filterSwatch(id))).size).toBe(31);
        for (const { id } of FILTERS) for (let step = 1; step <= 20; step++) for (const strength of [step / 20, 1 - (20 - step) / 20, step * .05])
            expect(filterChoice(filterOn(tl.video[0], id, strength))).toEqual({ id, strength: step / 20 });
    });
    test('a filter replaces the last one and leaves the sliders the person moved, and None takes only the filter away', () => {
        const colourAdjustment = { ...colourDefaults(), exposure: .4, temperature: .2 }, tl = project({ filter: { brightness: 1, contrast: 1, saturate: 1, hue: 0, blur: 3 }, colourAdjustment, parameterKeyframes: undefined });
        const [clip] = applied(applied(tl, 'sunset'), 'retro', .5).video;
        expect(clip.colourAdjustment).toMatchObject({ exposure: .4, temperature: .2 }); expect(clip.filter?.blur).toBe(3);
        expect(filterChoice(clip)).toEqual({ id: 'retro', strength: .5 });
        const [bare] = applied({ ...tl, video: [clip, ...tl.video.slice(1)] }, 'none').video;
        expect(bare.colourAdjustment).toEqual(colourAdjustment); expect(filterChoice(bare)?.id).toBe('none');
    });
    test('a clip whose colours change over time keeps those moments, with the filter on all of them', () => {
        const key = { frame: 0, brightness: 1, contrast: 1, saturate: 1, hue: 0, blur: 0, exposure: 0, temperature: 0, tint: 0, easing: 'linear' };
        const [clip] = applied(project({ parameterKeyframes: [key, { ...key, frame: 20, exposure: .5 }] as Clip['parameterKeyframes'] }), 'noir').video;
        expect(clip.parameterKeyframes).toEqual([expect.objectContaining({ frame: 0, saturate: 0, exposure: 0 }), expect.objectContaining({ frame: 20, saturate: 0, exposure: .5 })]);
    });
    test('a locked track refuses the filter', () => {
        const tl = project(); expect(filterPresetSet({ ...tl, tracks: tl.tracks.map(track => ({ ...track, locked: true })) }, tl.video[0].id, 'warm', 1)).toEqual({ refused: 'locked' });
    });
});

describe('the picker', () => {
    let root: Root; const preset = jest.fn(() => true), onClose = jest.fn();
    const frame = { width: 1080, height: 1920 } as any;
    const actions = { preset, copyLook: jest.fn(), pasteLook: jest.fn(), lookToAll: jest.fn() } as any;
    const clip = () => filterOn(project({ filter: undefined, colourAdjustment: undefined, parameterKeyframes: undefined }).video[0], 'none', 1);
    const pictures = () => ({ uris: { [clip().mediaId!]: 'file:///clip.mp4' }, links: { get: jest.fn() } as any, cacheKey: 'p', playhead: () => clip().start });
    const show = (props: object = {}) => act(async () => root.render(<EditorFiltersSheet visible clip={clip()} timeline={project()} actions={actions} severalClips onClose={onClose} {...props} />));
    const named = (name: string) => root.container.queryAll(n => typeof n.props.onClick === 'function' && n.props.accessibilityLabel === name)[0];
    const tap = (name: string) => act(async () => named(name).props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    const card = (id: FilterPreset) => t('editorParity.filterLabel', { name: filterName(id) }), heart = (id: FilterPreset) => t('library.favouriteLabel', { name: filterName(id) });
    const cards = () => FILTERS.filter(({ id }) => named(card(id))).map(({ id }) => id);
    const drawnOn = () => root.container.queryAll(n => n.props.testID === 'filter-picture').map(n => JSON.stringify([n.props.source].flat()[0]));
    beforeEach(() => { root = createRoot(); preset.mockClear().mockReturnValue(true); onClose.mockClear(); store.getItemAsync.mockResolvedValue(null); store.setItemAsync.mockClear();
        read.mockReset().mockResolvedValue(frame); draw.mockReset().mockImplementation(async (_, looks) => looks.map(look => ({ look }) as any)); });
    afterEach(() => act(async () => root.unmount()));

    test('each group shows its own filters, with None always first', async () => {
        await show(); expect(cards()).toHaveLength(36);
        for (const group of FILTER_GROUPS) {
            await tap(t(group === 'warm' || group === 'mono' ? `editorParity.${group}` : `editorParity.filter.group.${group}`));
            expect(cards()).toEqual(FILTERS.filter(filter => filter.group === group).map(({ id }) => id)); expect(named(card('none'))).toBeDefined();
        }
    });
    test('a heart keeps a filter in Favourites on this phone, and the group goes with the last one', async () => {
        await show(); expect(named(t('library.type.favourites'))).toBeUndefined();
        await tap(heart('noir')); expect(store.setItemAsync).toHaveBeenLastCalledWith(expect.any(String), '["noir"]');
        await tap(t('library.type.favourites')); expect(cards()).toEqual(['noir']); expect(preset).not.toHaveBeenCalled();
        await tap(heart('noir')); expect(cards()).toHaveLength(36); expect(named(t('library.type.favourites'))).toBeUndefined();
    });
    test('saved favourites come back, without names this version does not know', async () => {
        store.getItemAsync.mockResolvedValue('["gone","retro"]'); await show(); await tap(t('library.type.favourites')); expect(cards()).toEqual(['retro']);
        await act(async () => root.unmount()); root = createRoot(); store.getItemAsync.mockResolvedValue('{broken'); await show(); expect(cards()).toHaveLength(36);
    });
    test('every card shows the clip with its own filter, and a plain colour until that is drawn', async () => {
        let finish = () => {}; draw.mockImplementationOnce((_, looks) => new Promise(resolve => { finish = () => resolve(looks.map(look => ({ look }) as any)); }));
        await show({ pictures: pictures() }); expect(drawnOn()).toEqual([JSON.stringify(frame)]);
        await act(async () => finish());
        expect(drawnOn()).toEqual([JSON.stringify(frame), ...FILTERS.map(({ id }) => JSON.stringify({ look: liveLook(filterOn(clip(), id, 1), 0) }))]);
    });
    test('a phone that cannot draw them still offers every filter', async () => {
        draw.mockResolvedValue([]); await show({ pictures: pictures() }); expect(drawnOn()).toEqual([JSON.stringify(frame)]); await tap(card('cyber')); expect(preset).toHaveBeenCalledWith('cyber', 1);
    });
    test('choosing one filter does not draw the other cards again', async () => {
        const same = pictures(), Harness = () => { const [current, setCurrent] = useState(clip); return <EditorFiltersSheet visible clip={current} timeline={project()} pictures={same} severalClips onClose={onClose}
            actions={{ ...actions, preset: (id: FilterPreset, strength: number) => { setCurrent(filterOn(current, id, strength)); return true; } }} />; };
        await act(async () => root.render(<Harness />)); const before = draw.mock.calls.length; expect(before).toBe(6);
        await tap(card('sunset')); expect(named(card('sunset')).props.accessibilityState.selected).toBe(true); expect(draw.mock.calls).toHaveLength(before);
    });
    test('a refused filter closes the sheet, so the reason behind it can be read', async () => {
        preset.mockReturnValue(false); await show(); await tap(card('warm')); expect(onClose).toHaveBeenCalledTimes(1);
    });
});
