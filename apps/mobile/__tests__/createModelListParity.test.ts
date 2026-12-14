import { spawnSync } from 'child_process';
import { resolve } from 'path';
import { modelChoices, withPremium } from '../src/lib/createOptions';
import { isSupported, type CatalogModel } from '../src/lib/media';

// The Create model list must be the website's list. Rows copy the shape of the live /api/catalog answer (2026-12-13).
const row = (id: string, modality: string, credits: number, inputs: Record<string, unknown> = { prompt: { max: 2500 } }, media: Record<string, unknown> = {}, gated = false) =>
    ({ id, name: id, modality, credits, gated, durations: modality.endsWith('video') ? [5, 10] : [], capabilities: { inputs, media } }) as unknown as CatalogModel;
const photo = { image: { required: true } };
const CATALOG = [
    row('kling-3.0-i2v', 'image-to-video', 26, undefined, photo),
    row('kling-3.0-i2v-a1', 'image-to-video', 23, undefined, photo),
    row('kling-3.0-standard-i2v', 'image-to-video', 20, undefined, photo),
    row('seedance-2.0-photo-a1', 'image-to-video', 15, undefined, photo),
    row('seedance-2.0-reference', 'image-to-video', 19, undefined, photo),
    row('kling-avatar-v2', 'audio-to-video', 30, undefined, { ...photo, audio: { required: true } }),
    row('latentsync', 'video-to-video', 6, {}, { video: { required: true }, audio: { required: true } }),
    row('topaz-upscale-video', 'video-to-video', 6, {}, { video: { required: true } }),
    row('auto-short-32s', 'text-to-video', 60, { topic: { max: 200 } }),
    row('video-agent', 'text-to-video', 50, { plan_id: {}, brief: {} }),
    row('clip-edit', 'video-to-video', 4, { clips: {} }, { clips: { required: true } }),
    row('seedance-2.5-edit', 'video-to-video', 40, undefined, { video: { required: true } }),
    row('seedance-2.0-fast', 'text-to-video', 15),
    row('magi-2', 'text-to-video', 23),
    row('hailuo-02-a1', 'text-to-video', 12),
    row('veo-3.1-a1', 'text-to-video', 90, undefined, {}, true),
    row('nano-banana', 'text-to-image', 2),
    row('seedream-v4', 'text-to-image', 2),
    row('seedream-v4-edit', 'image-to-image', 2, undefined, photo),
    row('topaz-upscale', 'image-to-image', 3, {}, photo),
    row('eleven-tts', 'text-to-speech', 1),
];

function website(goal: 'image' | 'video'): string[] {
    // useCatalog.js is a React module, so only its three list facts are restated; the rules themselves are the website's own.
    const script = `import { modelsForGoal } from './app/veyrnox/_lib/starterModels.js';
        import { createPromptModelAvailable } from './app/veyrnox/_lib/templateDraft.js';
        const models = ${JSON.stringify(CATALOG)}.map(m => ({ ...m, kind: m.modality.endsWith('video') ? 'video' : m.modality.endsWith('image') ? 'image' : 'audio', media: m.capabilities.media,
            takesTopic: !!m.capabilities.inputs.topic, takesPlan: !!m.capabilities.inputs.plan_id, isEdit: !!m.capabilities.inputs.clips || ['seedance-2.5-edit', 'seedance-2.5-extend'].includes(m.id) }));
        console.log(JSON.stringify(modelsForGoal(models.filter(m => createPromptModelAvailable(m)), '${goal}').map(m => m.id)));`;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: resolve(__dirname, '../../..'), encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } });
    expect({ status: run.status, stderr: run.stderr }).toEqual({ status: 0, stderr: '' });
    return JSON.parse(run.stdout).sort();
}

test.each([['video', 'magi-2'], ['video', 'kling-3.0-i2v-a1'], ['image', 'nano-banana']] as const)('the %s list from %s has the same models as the website', (goal, id) => {
    const open = CATALOG.filter(isSupported);
    const premium = CATALOG.filter((m) => m.gated && isSupported({ ...m, gated: false }));
    const current = open.find((m) => m.id === id)!;
    const listed = withPremium(modelChoices(open, current), premium, id);
    expect(listed.map((m) => m.id).sort()).toEqual(website(goal));
});
