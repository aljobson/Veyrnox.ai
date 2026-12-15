import type { OptionValues } from '../components/CreateOptions';
import type { ApiClient } from './api';
import { sanitizeCinema, type Cinema } from './cinemaCamera';
import { draftSavesSettled } from './createDraftTurn';
import { loadDraft, restoreSignupDraft } from './createDraftStore';
import { rememberWords, type DraftForm } from './draftWords';
import { imageCount, optionsFor, type CreateDraft } from './createOptions';
import type { CatalogModel } from './media';
import { sanitizePicks, type Picks } from './oddlingsBuilder';

type Form = {
    setPrompt: (value: string) => void;
    // Takes the draft, so the screen itself says which words are the recovered ones.
    setRecoveredPrompt: (draft: CreateDraft) => void;
    setDuration: (value: number) => void;
    setOpts: (value: OptionValues) => void;
    setCameraOn: (value: boolean) => void;
    setCinema: (value: Cinema) => void;
    setCharacterOn: (value: boolean) => void;
    setCharacter: (value: Picks) => void;
    setRestored: (value: boolean) => void;
};

// Called only for the ordinary draft branch, after template and handoff intent have been handled.
export async function recoverCreateDraft(model: CatalogModel, base: OptionValues, handedAspect: string | null,
    context: { userId: string | undefined; current: () => boolean; api: Pick<ApiClient, 'request'>; words?: DraftForm }, form: Form): Promise<boolean> {
    const { userId, current, api, words } = context;
    await draftSavesSettled();
    if (!current()) return false;
    const arrival = await restoreSignupDraft(model.id, userId, current, undefined, api).catch(() => null);
    if (!current()) return false;
    const draft = arrival ?? await loadDraft(model.id, undefined, undefined, api);
    if (!current()) return false;
    if (!draft) { form.setOpts(base); return false; }
    rememberWords(words, draft);
    const options = optionsFor(model);
    form.setPrompt(draft.prompt);
    form.setRecoveredPrompt(draft);
    if (draft.duration !== null && model.durations.includes(draft.duration)) form.setDuration(draft.duration);
    form.setOpts({
        aspect: handedAspect ?? (draft.aspect && options.aspects.includes(draft.aspect) ? draft.aspect : base.aspect),
        count: imageCount(model, draft.count), seed: draft.seed, negative: draft.negative,
        voice: draft.voice ?? '', audioSeconds: draft.audioSeconds ?? '', loop: options.loop && draft.loop === true,
    });
    form.setCameraOn(draft.cinemaOn === true);
    form.setCinema(sanitizeCinema(draft.cinema));
    form.setCharacterOn(draft.characterOn === true);
    form.setCharacter(sanitizePicks(draft.character));
    form.setRestored(true);
    // The caller carries this form-local fact with autosaves and unmount flushes.
    return arrival !== null;
}
