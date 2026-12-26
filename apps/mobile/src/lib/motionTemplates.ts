import { collections, findMotion, motionTemplates, shotPrompt, startMotion } from '../../../../app/veyrnox/_lib/motionTemplates.mjs';
import { API_BASE } from './api';
import { optionsFor, resolveAudio, resolveResolution, settingsInputs } from './createOptions';
import type { SubmitRequest } from './generationSubmit';
import { estimateCredits, promptRequired, textInput, type CatalogModel } from './media';
import { templateModelEligible } from './templateChoices';
import { parseRatio, templateParams } from './templateHandoff';

// The website's motion templates: a short film planned as three shots. The list and the words of each shot are the
// website's own (app/veyrnox/_lib/motionTemplates.mjs), so a template added there is in the next app build.
export interface MotionTemplate {
    readonly id: string;
    readonly name: string;
    readonly direction: string;
    readonly group: string;
    readonly collection: string;
    readonly ratio: string;
    readonly steps: readonly string[];
}

export const MOTION_TEMPLATES: readonly MotionTemplate[] = motionTemplates as readonly MotionTemplate[];
interface MotionCollection { readonly id: string; readonly name: string }
export const MOTION_COLLECTIONS = collections as readonly MotionCollection[];
// One from each collection, so the Home row shows the range.
export const HOME_MOTION_TEMPLATES: readonly MotionTemplate[] = MOTION_COLLECTIONS.flatMap(({ id }) => MOTION_TEMPLATES.find((item) => item.group === id) ?? []);
// The website's limit for the subject of a project (readMotion).
export const MOTION_SUBJECT_MAX = 160;

export const motionById = (id: string | undefined): MotionTemplate | null => MOTION_TEMPLATES.find((item) => item.id === id) ?? null;
export const searchMotion = (group: string, query: string): readonly MotionTemplate[] => findMotion(group, query) as readonly MotionTemplate[];

const media = (id: string, base: string) => `${base}/motion-previews/${id}`;
export const motionPosterUrl = (id: string, base: string = API_BASE) => `${media(id, base)}.jpg`;
export const motionVideoUrl = (id: string, base: string = API_BASE) => `${media(id, base)}.mp4`;
export const motionRatio = (item: MotionTemplate): number => parseRatio(item.ratio) ?? 9 / 16;
export const motionHref = (item: Pick<MotionTemplate, 'id'>) => ({ pathname: '/templates/motion/[id]', params: { id: item.id } }) as const;

export interface MotionShot {
    readonly number: number;
    readonly step: string;
    readonly prompt: string;
}

export function motionShots(item: MotionTemplate, subject: string): readonly MotionShot[] {
    const project = { ...startMotion(item), subject: subject.trim().slice(0, MOTION_SUBJECT_MAX) };
    return item.steps.map((step, index) => ({ number: index + 1, step, prompt: shotPrompt(project, index) }));
}

export interface MotionOffer {
    readonly model: CatalogModel;
    readonly duration: number;
    // One shot, then every shot of the template.
    readonly credits: number;
    readonly total: number;
}

// The website's rule (motionQuote): the cheapest open model that makes every shot from words alone, in the template's shape.
export function motionOffer(item: MotionTemplate, catalog: readonly CatalogModel[], subject = ''): MotionOffer | null {
    const shots = motionShots(item, subject);
    const longest = Math.max(...shots.map((shot) => shot.prompt.length));
    const offers = catalog.flatMap((model): MotionOffer[] => {
        const input = textInput(model);
        const duration = model.durations?.[0];
        if (!templateModelEligible({ modality: 'text-to-video' }, model) || !promptRequired(model) || input?.key !== 'prompt' || input.max < longest
            || !duration || !optionsFor(model).aspects.includes(item.ratio)) return [];
        const credits = estimateCredits(model, duration);
        return credits > 0 ? [{ model, duration, credits, total: credits * shots.length }] : [];
    });
    return offers.reduce<MotionOffer | null>((best, offer) => (best && best.credits <= offer.credits ? best : offer), null);
}

export function motionShotHref(item: MotionTemplate, shot: MotionShot, offer: MotionOffer, title: string) {
    return { pathname: '/create/[modelId]', params: {
        modelId: offer.model.id, tmodel: offer.model.id, prompt: shot.prompt, aspect: item.ratio, duration: String(offer.duration),
        ...templateParams({ title, needs: null, posterUrl: motionPosterUrl(item.id), previewAspect: item.ratio }),
    } } as const;
}

// Several shots in one submission, each with the settings Create would send for it. The words travel per shot.
export function motionShotsRequest(item: MotionTemplate, shots: readonly MotionShot[], { model, duration, credits }: MotionOffer): SubmitRequest {
    const options = optionsFor(model);
    const settings = settingsInputs(options, { seed: '', negative: '', aspect: item.ratio, resolution: resolveResolution(model, options, null), audio: resolveAudio(model, options, null) });
    return { analyticsKind: 'video', modelId: model.id, prompt: '', textKey: 'prompt', durationSeconds: duration, confirmedCredits: credits,
        inputsByIndex: shots.map(({ prompt }) => ({ ...settings, prompt })) };
}
