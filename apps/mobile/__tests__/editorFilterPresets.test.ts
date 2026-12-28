import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import type { ApiClient } from '../src/lib/api';
import type { ProjectDocument } from '../src/lib/editorBridge';
import { readDraft } from '../src/lib/editorDrafts';
import { editorFilterPreset, repairPresetBrightness, type FilterPreset } from '../src/lib/editorFilterPresets';
import { getDocument, getDocumentAt } from '../src/lib/editorProjects';
import type { Timeline } from '../src/lib/nativeEditorModel';
import { envelope, webSequenceV3 } from './fixtures/webSequenceV3';

jest.mock('../src/lib/appCache', () => ({ ...jest.requireActual('../src/lib/appCache'), getCacheUser: () => 'A' }));
const presets: FilterPreset[] = ['none', 'natural', 'warm', 'crisp', 'mono'];
const strengths = Array.from({ length: 21 }, (_, step) => step * .05);
// What the presets saved before the fix: the same look with brightness counted from 0 instead of 1.
const broken = (id: FilterPreset, strength: number) => {
    const filter = editorFilterPreset(id, strength);
    return { ...filter, brightness: Number((filter.brightness - 1).toFixed(6)) };
};
const withFilter = (filter: object): ProjectDocument => {
    const timeline = webSequenceV3();
    return envelope({ ...timeline, video: timeline.video.map((clip, index) => index ? clip : { ...clip, filter }) } as Timeline) as ProjectDocument;
};
const filterOf = (document: ProjectDocument) => (document.timeline as Timeline).video[0].filter;

test.each(presets)('%s keeps the picture at normal brightness or slightly above at every strength', id => {
    for (const strength of strengths) {
        const { brightness } = editorFilterPreset(id, strength);
        expect(brightness).toBeGreaterThanOrEqual(1);
        expect(brightness).toBeLessThanOrEqual(1.05);
    }
});

test('no filter, or any filter at zero strength, leaves the picture as it was', () => {
    const untouched = { brightness: 1, contrast: 1, saturate: 1, hue: 0, blur: 0 };
    expect(editorFilterPreset('none', 1)).toEqual(untouched);
    for (const id of presets) expect(editorFilterPreset(id, 0)).toEqual(untouched);
});

test('each filter keeps its own look at full strength', () => {
    expect(editorFilterPreset('natural', 1)).toEqual({ brightness: 1.03, contrast: 1.08, saturate: 1.08, hue: 0, blur: 0 });
    expect(editorFilterPreset('warm', 1)).toEqual({ brightness: 1.04, contrast: 1.1, saturate: 1.18, hue: 8, blur: 0 });
    expect(editorFilterPreset('crisp', 1)).toEqual({ brightness: 1.02, contrast: 1.22, saturate: 1.08, hue: -3, blur: 0 });
    expect(editorFilterPreset('mono', 1)).toEqual({ brightness: 1, contrast: 1.16, saturate: 0, hue: 0, blur: 0 });
});

test.each(presets)('a project saved with the black %s filter is repaired at every strength', id => {
    for (const strength of strengths) {
        const repaired = repairPresetBrightness(withFilter(broken(id, strength)));
        const wanted = editorFilterPreset(id, strength), found = filterOf(repaired)!;
        for (const key of Object.keys(wanted) as (keyof typeof wanted)[]) expect(found[key]).toBeCloseTo(wanted[key], 5);
        expect(validateSequence(repaired.timeline)).toBeNull();
    }
});

test('the exact values found in a black export are repaired', () => {
    expect(filterOf(repairPresetBrightness(withFilter({ brightness: 0, contrast: 1.08, saturate: .5, hue: 0, blur: 0 }))))
        .toEqual({ brightness: 1, contrast: 1.08, saturate: .5, hue: 0, blur: 0 });
});

test('picture keys that copied the black filter are repaired, and other keys are kept', () => {
    const key = { exposure: 0, temperature: 0, tint: 0, easing: 'linear' }, dark = { brightness: 0, contrast: 1.3, saturate: 1, hue: 0, blur: 0 };
    const timeline = webSequenceV3(), wanted = editorFilterPreset('mono', 1);
    const document = envelope({ ...timeline, video: [{ ...timeline.video[0], filter: broken('mono', 1),
        parameterKeyframes: [{ frame: 0, ...broken('mono', 1), ...key }, { frame: 30, ...dark, ...key }] }] }) as ProjectDocument;
    const clip = (repairPresetBrightness(document).timeline as Timeline).video[0];
    expect(clip.filter).toEqual(wanted);
    expect(clip.parameterKeyframes).toEqual([{ frame: 0, ...wanted, ...key }, { frame: 30, ...dark, ...key }]);
    expect(validateSequence(repairPresetBrightness(document).timeline)).toBeNull();
});

test.each([
    ['a dark look made by hand', { brightness: 0, contrast: 1.3, saturate: 1, hue: 0, blur: 0 }],
    ['a dark look with blur', { brightness: 0, contrast: 1, saturate: 1, hue: 0, blur: 4 }],
    ['a dim picture', { brightness: .1, contrast: 1, saturate: 1, hue: 0, blur: 0 }],
    ['a normal look', { brightness: 1.03, contrast: 1.08, saturate: 1.08, hue: 0, blur: 0 }],
])('%s is left exactly as it is', (_name, filter) => {
    const document = withFilter(filter);
    expect(repairPresetBrightness(document)).toBe(document);
});

test('a project with no timeline or a damaged one is left alone', () => {
    const empty = { schema_version: 1, project_id: 'p', brief: '' } as ProjectDocument;
    const damaged = { ...empty, schema_version: 3, timeline: { video: [null, 'x', { filter: null }] } } as unknown as ProjectDocument;
    expect(repairPresetBrightness(empty)).toBe(empty);
    expect(repairPresetBrightness(damaged)).toBe(damaged);
});

test('repair does not change the document it was given', () => {
    const document = withFilter(broken('mono', 1)), before = JSON.stringify(document);
    expect(repairPresetBrightness(document)).not.toBe(document);
    expect(JSON.stringify(document)).toBe(before);
});

test('opening a project, an earlier version or a phone draft gives the repaired picture', async () => {
    const document = withFilter(broken('mono', .5)), id = document.project_id;
    const api = { request: jest.fn().mockResolvedValue({ revision: 3, document }) } as unknown as ApiClient;
    const wanted = editorFilterPreset('mono', .5);
    expect(filterOf((await getDocument(api, id)).document)).toEqual(wanted);
    expect(filterOf((await getDocumentAt(api, id, 2)).document)).toEqual(wanted);
    const raw = JSON.stringify({ owner: 'A', projectId: id, baseRevision: 3, document, updatedAt: 1 });
    const storage = { get: async () => raw, set: jest.fn(), remove: jest.fn(), keys: jest.fn() } as never;
    expect(filterOf((await readDraft(id, storage))!.document)).toEqual(wanted);
});
