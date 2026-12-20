import type { FormSnapshot } from './createHandoff';
import type { FormType } from './createType';
import { getCacheUser, subscribeCacheUser } from './appCache';
import type { GenerationReference, SlotName } from './sources';

/** Image and Video open each other with another model. This is what the person had on the side they left. */
export interface LeftType {
    readonly owner: string | undefined;
    readonly type: FormType;
    readonly modelId: string;
    /** Only the files the other model did not take. */
    readonly references: readonly GenerationReference[];
}
export interface CreativeSourceHandoff {
    readonly settings?: FormSnapshot;
    readonly left?: LeftType;
    readonly removed?: number;
    readonly unavailable?: number;
    readonly adjusted?: number;
    readonly recipe: string;
    readonly modelId: string;
    readonly aspect?: '1:1' | '9:16' | '16:9';
    readonly followup?: 'generated-sound';
    readonly picks?: Readonly<Record<string, string>>;
    readonly uploaded: Partial<Record<SlotName, string | readonly string[]>>;
    readonly references?: readonly GenerationReference[];
    readonly fromLibrary: Partial<Record<SlotName, string | readonly string[]>>;
    // True only when the handing screen showed the source-rights statement and the person ticked it.
    readonly rightsConfirmed?: boolean;
}

interface Pending extends CreativeSourceHandoff {
    readonly createdAt: number;
    readonly owner: string | undefined;
}

const MAX_AGE_MS = 15 * 60 * 1000;
const pending = new Map<string, Pending>();
let observing = false;
function observeOwner() { if (!observing) { observing = true; subscribeCacheUser(() => pending.clear()); } }

function token(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// Uploaded storage keys stay in memory. Navigation receives only a short-lived,
// single-use opaque token, so a copied deep link cannot disclose or reuse a source.
export function stageCreativeSourceHandoff(value: CreativeSourceHandoff, now = Date.now()): string {
    observeOwner();
    for (const [key, item] of pending) {
        if (now - item.createdAt > MAX_AGE_MS) pending.delete(key);
    }
    const key = token();
    pending.set(key, {
        ...value,
        left: copyLeft(value.left),
        owner: getCacheUser(),
        picks: value.picks ? { ...value.picks } : undefined,
        uploaded: copySlots(value.uploaded),
        references: value.references?.map(ref => ({ ...ref })),
        fromLibrary: copySlots(value.fromLibrary),
        createdAt: now,
    });
    return key;
}

export function consumeCreativeSourceHandoff(key: string | undefined, recipe: string | undefined, modelId: string, now = Date.now()): CreativeSourceHandoff | null {
    const value = readCreativeSourceHandoff(key, recipe, modelId, now);
    if (key) pending.delete(key);
    return value;
}

export function readCreativeSourceHandoff(key: string | undefined, recipe: string | undefined, modelId: string, now = Date.now()): CreativeSourceHandoff | null {
    if (!key) return null;
    const item = pending.get(key);
    if (!item) return null;
    if (item.owner !== getCacheUser() || now - item.createdAt > MAX_AGE_MS || item.recipe !== recipe || item.modelId !== modelId) {
        pending.delete(key);
        return null;
    }
    return {
        settings: item.settings,
        left: copyLeft(item.left),
        removed: item.removed,
        unavailable: item.unavailable,
        adjusted: item.adjusted,
        recipe: item.recipe,
        modelId: item.modelId,
        aspect: item.aspect,
        followup: item.followup,
        picks: item.picks ? { ...item.picks } : undefined,
        uploaded: copySlots(item.uploaded),
        references: item.references?.map(ref => ({ ...ref })),
        fromLibrary: copySlots(item.fromLibrary),
        rightsConfirmed: item.rightsConfirmed === true,
    };
}

const copyLeft = (left: LeftType | undefined) => left && { ...left, references: left.references.map(ref => ({ ...ref })) };
function copySlots(value: CreativeSourceHandoff["uploaded"]): CreativeSourceHandoff["uploaded"] {
    return Object.fromEntries(Object.entries(value).map(([slot, keys]) => [slot, Array.isArray(keys) ? [...keys] : keys]));
}
