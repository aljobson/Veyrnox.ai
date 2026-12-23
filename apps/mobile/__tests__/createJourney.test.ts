import { createJourneyStages } from '../../../app/veyrnox/_lib/createJourney.js';
import { createInputBlockers } from '../../../app/veyrnox/_lib/createReadiness.js';
import { createActionLabel } from '../../../app/veyrnox/_lib/createModelPicker.js';
import { createActionKey, inputBlockers, journeyStep } from '../src/lib/createJourney';
import type { Kind } from '../src/lib/media';

// Every case is asked of the website's own code too, so the two cannot drift apart.
const webStep = (state: object) => (createJourneyStages({ model: { id: 'm', gated: false }, ...state } as never) as { id: string; status: string }[]).find(step => step.status === 'current')!.id;

test.each([
    ['no words', { missingPrompt: true, blocked: true }, { missingPrompt: true, inputBlockers: [{ id: 'prompt' }] }, 'brief'],
    ['a file is missing', { blocked: true }, { inputBlockers: [{ id: 'source' }] }, 'inputs'],
    ['ready for a price', {}, {}, 'price'],
    ['being sent', { working: true }, { sending: true }, 'create'],
    ['being made', { working: true }, { jobs: [{ state: 'running' }] }, 'create'],
    ['it failed', { failed: true }, { jobs: [{ state: 'failed' }] }, 'create'],
    ['it finished', { finished: true }, { jobs: [{ state: 'succeeded' }] }, 'reuse'],
] as const)('the step is the same as on the website: %s', (_name, app, web, expected) => {
    expect(webStep(web)).toBe(expected);
    expect(journeyStep({ missingPrompt: false, blocked: false, working: false, failed: false, finished: false, ...app })).toBe(expected);
});

test.each(['topic', 'script', 'brief'] as const)('the missing list is the same as on the website: %s', input => {
    const model = { takesTopic: input === 'topic', isSpeech: input === 'script' };
    for (const missingPrompt of [true, false]) for (const missingVoice of [true, false]) for (const missingSource of [true, false]) for (const missingSlots of [[], ['Start image', 'Video']]) {
        const web = createInputBlockers({ model, missingPrompt, missingVoice, missingSource, missingSourceSlots: missingSlots, missingConsent: false } as never) as { id: string; key: string; vars?: { slot?: string; inputKey?: string } }[];
        const app = inputBlockers({ input, missingPrompt, missingVoice, missingSlots, missingSource });
        expect(app.map(item => [item.id, item.key, 'slot' in item ? item.slot : undefined, 'input' in item ? `app.create.readiness.${item.input}` : undefined]))
            .toEqual(web.map(item => [item.id, item.key, item.vars?.slot, item.vars?.inputKey]));
    }
});

test('the button has the same name as on the website', () => {
    for (const kind of ['image', 'video', 'audio'] as Kind[]) for (const needsImage of [true, false]) for (const needsVideo of [true, false]) for (const count of [1, 3]) {
        const web = (createActionLabel as Function)({ kind, media: { image: { required: needsImage }, video: { required: needsVideo } } }, count, (key: string) => key);
        expect(createActionKey(kind, needsImage, needsVideo, count)).toBe(web);
    }
});

test('the progress range starts at 0, because iOS speaks now / (max - min): from 1 the last of seven steps reads 117%', () => {
    const { readFileSync } = require('fs');
    const source: string = readFileSync(require('path').join(__dirname, '..', 'src', 'components', 'create', 'CreateJourney.tsx'), 'utf8');
    expect(source).toContain('accessibilityValue={{ min: 0, max: JOURNEY_STEPS.length, now: at + 1 }}');
});
