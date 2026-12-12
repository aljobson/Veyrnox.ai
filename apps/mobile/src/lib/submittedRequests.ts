import type { ApiClient } from './api';
import { accountHandoffStore } from './accountHandoffStore';
import { createHandoff, type FormSnapshot } from './createHandoff';
import type { SubmitRequest } from './generationSubmit';
import { replacementModel } from './createOptions';
import { fetchCatalog, mediaApi, type Kind } from './media';
import type { GenerationReference } from './sources';
import { makeAnotherHref } from './nextSteps';
import { normalizeTemplateCarry } from './templateHandoff';
import { speechModel, isSpeechModelId, SPEECH_MODEL_ID } from './speech/model';
import { dialogueModel, restoreDialogue } from './speech/dialogue';
import { restoreSpeech } from './speech/restore';
import { DIALOGUE_MODEL_ID } from './speech/dialogueShared';

interface Submitted { omittedReferences: number; id: string; request: SubmitRequest; carry: Record<string, string>; settings: FormSnapshot }
export const submittedRequests = accountHandoffStore<Submitted>('requests', 100);
export function rememberSubmitted(id: string, request: SubmitRequest, carry: Record<string, string>, settings: FormSnapshot) {
    // Uploaded sources expire separately. Retain only Library asset ids, never signed URLs or upload keys.
    return submittedRequests.put({ id, omittedReferences: request.references?.filter(r => r.origin === 'upload').length ?? 0, request: { ...request, references: request.references?.filter(r => r.origin === 'asset') }, carry, settings });
}
// ADR-0309 amendment 1: after the provider refuses a real-person reference picture, the same request reopens on the frame model.
export const SEEDANCE_REFERENCE_MODEL_ID = 'seedance-2.0-reference';
export const FRAME_MODEL_ID = 'kling-3.0-i2v';
// A model that is no longer sold, as the job record names it.
export interface RetiredModel { readonly name: string; readonly kind: Kind }
const SPOKEN = /speech|voice|tts|dialogue/i;
// `wantedModelId` reopens the saved request (prompt, settings, Library pictures) on another model instead of the one it ran on. With `retired`,
// a model the live catalog no longer lists gives way to today's default. Nothing is sent or charged: the form asks first.
export async function submittedHref(api: ApiClient, jobId: string, modelId: string, current: () => boolean, wantedModelId?: string, retired?: RetiredModel) {
    let chosen = wantedModelId;
    const saved = (await submittedRequests.list()).find(r => r.id === jobId);
    if (!current()) return null;
    const missing = () => ({ ...makeAnotherHref(chosen ?? modelId), params: { modelId: chosen ?? modelId, prompt: '', kind: 'prompt-unavailable' } });
    const sourceModelId = saved?.request?.modelId ?? modelId;
    const studio = sourceModelId === DIALOGUE_MODEL_ID || isSpeechModelId(sourceModelId);
    if (!saved && !studio && !retired) return missing();
    let catalog: Awaited<ReturnType<typeof fetchCatalog>>;
    try { catalog = await fetchCatalog(); }
    catch (error) {
        if (!saved?.request && (studio || retired)) return current() ? missing() : null;
        throw error;
    }
    if (!current()) return null;
    if (retired && chosen === undefined && !catalog.some(m => m.id === sourceModelId)) {
        if (retired.kind === 'audio' && SPOKEN.test(retired.name)) {
            if (speechModel(catalog)) return { pathname: '/speech' as const, params: saved ? { reopen: jobId, retired: '1' } : {} };
            return { pathname: '/create' as const, params: {} };
        }
        const instead = replacementModel(catalog, retired);
        if (!instead) return { pathname: '/create' as const, params: {} };
        chosen = instead.id;
    }
    const targetModelId = chosen;
    const switching = targetModelId !== undefined && targetModelId !== sourceModelId;
    const hasStudioInputs = Object.keys(saved?.request?.extraInputs ?? {}).some(key => key.startsWith('dialogue_voice_') || key.startsWith('tts_'));
    const restorable = saved?.request && (sourceModelId === DIALOGUE_MODEL_ID ? restoreDialogue(saved.request)
        : isSpeechModelId(sourceModelId) ? restoreSpeech(saved.request) : null);
    // Generic Create jobs have no studio controls: keep their original prompt handoff.
    // Corrupt studio controls still open the studio, which explains why restoration failed.
    if (!switching && (!saved?.request || restorable || hasStudioInputs)) {
        if (sourceModelId === DIALOGUE_MODEL_ID && dialogueModel(catalog)) return { pathname: '/dialogue' as const, params: { reopen: jobId } };
        if (isSpeechModelId(sourceModelId) && speechModel(catalog, sourceModelId)) return { pathname: '/speech' as const, params: { reopen: jobId } };
    }
    if (!switching && isSpeechModelId(sourceModelId) && sourceModelId !== SPEECH_MODEL_ID && !speechModel(catalog, sourceModelId)) return missing();
    if (!saved?.request) return missing();
    const carry = normalizeTemplateCarry(saved.carry, switching ? targetModelId : saved.request.modelId);
    const model = catalog.find(m => m.id === (targetModelId ?? saved.request.modelId));
    if (!model) return { ...makeAnotherHref(modelId), params: { ...carry, modelId } };
    const references: GenerationReference[] = [];
    for (const ref of saved.request.references ?? []) {
        if (ref.origin !== 'asset') continue;
        try {
            await mediaApi(api).getAsset(ref.asset_id);
            if (!current()) return null;
            references.push(ref);
        } catch { if (!current()) return null; }
    }
    return createHandoff(model, carry, saved.settings, references, { rightsConfirmed: saved.request.sourceRights }, (saved.omittedReferences ?? 0) + (saved.request.references?.length ?? 0) - references.length, switching);
}
