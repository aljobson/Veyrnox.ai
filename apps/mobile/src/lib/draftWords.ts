import { draftIsEmpty, type CreateDraft } from './createOptions';

// One Create form's words, as shown or saved. Erasing a form removes the account draft only when it holds one of
// them; a form that never held any changes nothing, so another model's draft stays.
export type DraftForm = Set<string>;

export const wordsKey = (d: unknown): string => {
    const w = (d ?? {}) as { modelId?: string; prompt?: string; seed?: string; negative?: string; voice?: string };
    return JSON.stringify([w.modelId, w.prompt, w.seed ?? '', w.negative ?? '', w.voice ?? '']);
};

export function rememberWords(form: DraftForm | undefined, draft: CreateDraft | null): void {
    if (draft && !draftIsEmpty(draft)) form?.add(wordsKey(draft));
}
