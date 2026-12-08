import { getCacheUser } from './appCache';
import type { Aspect, Plan } from './montage';

// Memory only: the brief and its free plan survive leaving the screen, not an app restart or another account.
export interface VideoAgentDraft {
    readonly brief: string;
    readonly narration: string;
    readonly aspect: Aspect;
    readonly plan: Plan | null;
}

let saved: { readonly owner: string; readonly draft: VideoAgentDraft } | null = null;

export function readVideoAgentDraft(): VideoAgentDraft | null {
    const owner = getCacheUser();
    return owner && saved?.owner === owner ? saved.draft : null;
}

export function saveVideoAgentDraft(draft: VideoAgentDraft): void {
    const owner = getCacheUser();
    saved = owner ? { owner, draft } : null;
}

export function clearVideoAgentDraft(): void {
    saved = null;
}
