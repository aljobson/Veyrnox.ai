import { attachCapacity, planAttachments, planOpenForm } from '../src/lib/attachModel';
import type { CatalogModel } from '../src/lib/media';
import type { SlotKind } from '../src/lib/sources';

const model = (id: string, modality: string, credits: number, media: Record<string, { required?: boolean }> = {}, gated = false): CatalogModel => ({
    id, name: id, modality, credits, gated, durations: [5], capabilities: { inputs: { prompt: { max: 500 } }, media },
});
const item = (kind: SlotKind, name: string) => ({ kind, name });

const text = model('t', 'text-to-video', 10);
const i2v = model('i2v', 'image-to-video', 20, { image: { required: true } });
const cheapGated = model('g', 'image-to-video', 1, { image: { required: true } }, true);
const frames = model('frames', 'image-to-video', 30, { image: { required: true }, endImage: { required: false } });
const lipsync = model('lip', 'image-to-video', 40, { image: { required: true }, audio: { required: true } });
const edit = model('edit', 'image-to-image', 3, { image: { required: false } });
const backgroundFast: CatalogModel = {
    ...model('background-remove-fast', 'image-to-image', 1, { image: { required: true } }),
    capabilities: { inputs: {}, media: { image: { required: true } } },
};
const referenceEdit = model('reference-edit', 'image-to-image', 8, { image: { required: true } });

describe('planAttachments', () => {
    it('one picture goes to the same media kind, open, then cheapest', () => {
        expect(planAttachments([text, edit, cheapGated, i2v, frames], text, [item('image', 'a')])?.model.id).toBe('i2v');
    });
    it('a picture added to a prompt-led image flow offers a reference editor, not a file-only utility', () => {
        const textImage = model('text-image', 'text-to-image', 2);
        expect(planAttachments([textImage, backgroundFast, referenceEdit], textImage, [item('image', 'a')])?.model.id).toBe('reference-edit');
    });
    it('MOB-CREATE-REF-BG-01: never auto-selects background removal, upscalers, or expand in Create Image (including with no current model)', () => {
        const textImage = model('nano-banana-kie', 'text-to-image', 5);
        const briaRemove: CatalogModel = { ...backgroundFast, id: 'bria-bg-remove', credits: 2 };
        const upscale: CatalogModel = { ...backgroundFast, id: 'topaz-upscale', credits: 2 };
        const expand = model('bria-expand', 'image-to-image', 2, { image: { required: true } });
        const nanoEdit = model('nano-banana-pro-edit-grsai', 'image-to-image', 12, { image: { required: true } });
        expect(planAttachments([textImage, backgroundFast, briaRemove, upscale, expand, nanoEdit], textImage, [item('image', 'a')])?.model.id).toBe('nano-banana-pro-edit-grsai');
        expect(planAttachments([textImage, backgroundFast, briaRemove, upscale, expand, nanoEdit], null, [item('image', 'a')])?.model.id).toBe('nano-banana-pro-edit-grsai');
        // Without a prompt-capable edit model, returns null rather than trapping the user in Background Removal.
        expect(planAttachments([textImage, backgroundFast, briaRemove, upscale, expand], textImage, [item('image', 'a')])).toBeNull();
        // Explicitly opening Background Removal still keeps it eligible for its own form.
        expect(planAttachments([backgroundFast, nanoEdit], backgroundFast, [item('image', 'a')])?.model.id).toBe('background-remove-fast');
    });
    it('two pictures go to a model with a start and an end frame', () => {
        const plan = planAttachments([text, i2v, frames], text, [item('image', 'a'), item('image', 'b')]);
        expect(plan?.model.id).toBe('frames');
        expect(plan?.assignments.map((a) => [a.slot, a.item.name])).toEqual([['image', 'a'], ['endImage', 'b']]);
    });
    it('a picture and a sound go to a model that takes both', () => {
        expect(planAttachments([text, i2v, lipsync], text, [item('image', 'a'), item('audio', 's')])?.model.id).toBe('lip');
    });
    it('reports files no slot took, and returns null when nothing fits', () => {
        expect(planAttachments([i2v], i2v, [item('image', 'a'), item('image', 'b')])?.unused).toHaveLength(1);
        expect(planAttachments([lipsync], lipsync, [item('image', 'a')])).toBeNull();
    });
});

it('chooses the verified three-file model and preserves assignment order', () => {
    const multi: CatalogModel = { ...edit, id: 'multi', capabilities: { media: { image: { maxFiles: 3, required: true } } } };
    const files = [item('image','a'),item('image','b'),item('image','c'),item('image','d')];
    const plan = planAttachments([frames,multi],frames,files);
    expect(plan?.model.id).toBe('multi');
    expect(plan?.assignments.map(a=>a.item.name)).toEqual(['a','b','c']);
    expect(plan?.unused).toEqual([files[3]]);
});

describe('reference models verified for more than three pictures', () => {
    const reference = (): CatalogModel => ({
        id: 'ref', name: 'ref', modality: 'image-to-video', credits: 85, gated: false, durations: [5],
        capabilities: { inputs: { prompt: { max: 500 } }, media: { image: { required: true, maxFiles: 9 } } },
    } as unknown as CatalogModel);
    it('takes nine pictures in one image slot and reports the tenth unused', () => {
        const items = Array.from({ length: 10 }, (_, i) => item('image', `p${i}`));
        const plan = planAttachments([reference()], reference(), items);
        expect(plan?.assignments).toHaveLength(9);
        expect(plan?.assignments.every((a) => a.slot === 'image')).toBe(true);
        expect(plan?.unused).toHaveLength(1);
    });
    it('frame models keep three pictures a kind at most', () => {
        const plan = planAttachments([frames], frames, Array.from({ length: 5 }, (_, i) => item('image', `p${i}`)));
        expect(plan?.assignments).toHaveLength(2);
    });
});

describe('attachCapacity (Add files picker limits)', () => {
    it('a model without file slots lets the files choose, three of each kind', () => {
        expect(attachCapacity(text)).toEqual({ image: 3, video: 3, audio: 3 });
        expect(attachCapacity(null)).toEqual({ image: 3, video: 3, audio: 3 });
    });
    it('sums a model\'s slots per kind and offers none of a kind it cannot take', () => {
        expect(attachCapacity(frames)).toEqual({ image: 2, video: 0, audio: 0 });
        expect(attachCapacity(lipsync)).toEqual({ image: 1, video: 0, audio: 1 });
    });
    it('a slot verified for nine references raises the picture limit to nine', () => {
        const seedance = model('seed', 'image-to-video', 50, { image: { required: false, maxFiles: 9 } as never });
        expect(attachCapacity(seedance).image).toBe(9);
    });
});

describe('planOpenForm', () => {
    test('adds a photo alone to a model that also needs audio', () => {
        expect(planOpenForm(lipsync, [item('image', 'a')])?.assignments.map((a) => a.slot)).toEqual(['image']);
    });
    test('adds audio alone', () => {
        expect(planOpenForm(lipsync, [item('audio', 's')])?.assignments.map((a) => a.slot)).toEqual(['audio']);
    });
    test('never moves to another model; null when nothing fits', () => {
        expect(planOpenForm(text, [item('image', 'a')])).toBeNull();
        expect(planOpenForm(i2v, [item('image', 'a')])?.model.id).toBe('i2v');
    });
});

describe('planOpenForm keeps existing references', () => {
    test('end frame first, then a start image: the new file takes the free start slot', () => {
        const plan = planOpenForm(frames, [item('image', 'new')], [{ slot: 'endImage', kind: 'image' }]);
        expect(plan?.assignments.map((a) => a.slot)).toEqual(['image']);
    });
    test('a full slot is not overfilled', () => {
        expect(planOpenForm(i2v, [item('image', 'b')], [{ slot: 'image', kind: 'image' }])).toBeNull();
    });
});
