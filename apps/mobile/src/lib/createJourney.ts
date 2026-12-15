import type { Kind } from './media';

// The website's rules for the line of seven steps and the list of what is still missing:
// app/veyrnox/_lib/createJourney.js, createReadiness.js and createModelPicker.js.
export const JOURNEY_STEPS = ['brief', 'model', 'inputs', 'price', 'create', 'result', 'reuse'] as const;
export type JourneyStep = (typeof JOURNEY_STEPS)[number];

/** `working`: a request is being sent or made. `failed` and `finished`: how the last results ended. */
export function journeyStep({ missingPrompt, blocked, working, failed, finished }: {
    missingPrompt: boolean; blocked: boolean; working: boolean; failed: boolean; finished: boolean;
}): JourneyStep {
    if (missingPrompt) return 'brief';
    if (blocked) return 'inputs';
    if (working || failed) return 'create';
    return finished ? 'reuse' : 'price';
}

export type Blocker = { id: string; key: 'app.create.readiness.prompt'; input: 'topic' | 'script' | 'brief' }
    | { id: string; key: 'app.create.readiness.sourceSlot'; slot: string }
    | { id: string; key: 'app.create.readiness.voice' | 'app.create.readiness.source' };

export function inputBlockers({ input, missingPrompt, missingVoice, missingSlots, missingSource }: {
    input: 'topic' | 'script' | 'brief'; missingPrompt: boolean; missingVoice: boolean; missingSlots: readonly string[]; missingSource: boolean;
}): Blocker[] {
    const list: Blocker[] = [];
    if (missingPrompt) list.push({ id: 'prompt', key: 'app.create.readiness.prompt', input });
    if (missingVoice) list.push({ id: 'voice', key: 'app.create.readiness.voice' });
    for (const slot of missingSlots) list.push({ id: `source-${slot}`, key: 'app.create.readiness.sourceSlot', slot });
    if (missingSource && !missingSlots.length) list.push({ id: 'source', key: 'app.create.readiness.source' });
    return list;
}

/** The name of the main button, without its price. */
export function createActionKey(kind: Kind | null, needsImage: boolean, needsVideo: boolean, count: number) {
    if (kind === 'image' && count > 1) return 'app.create.action.images';
    if (kind === 'video' && needsImage) return 'app.create.action.animate';
    if (kind === 'audio' && needsVideo) return 'app.create.action.sound';
    if (kind === 'image' && needsImage) return 'app.create.action.transform';
    return kind === 'video' ? 'app.create.action.video' : kind === 'audio' ? 'app.create.action.audio' : kind === 'image' ? 'app.create.action.image' : 'app.create.action.result';
}
