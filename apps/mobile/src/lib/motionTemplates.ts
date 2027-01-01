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
    // A Studio project (studioProjects.ts) also brings its own plan. Without these it is a motion template: video from words alone.
    readonly kind?: 'image' | 'video';
    // How many photos of the person's own each shot needs. They are added in Create.
    readonly photos?: 1 | 2;
    readonly project?: StudioPlan;
    // Made with these exact words on this model, and no other. `slots` says what each photo is, in order.
    readonly prompt?: string;
    readonly model?: string;
    readonly slots?: readonly string[];
    // Site paths, when they are not the ones named after the id. A picture with no clip has `clip: null`.
    readonly poster?: string;
    readonly clip?: string | null;
}
// The website's project (startMotion, commercialProject, kitDraft and the rest). Only the parts read here are named.
export interface StudioPlan { readonly subject: string; readonly ratio: string; readonly scenes: readonly { readonly step: string }[] }

export const MOTION_TEMPLATES: readonly MotionTemplate[] = motionTemplates as readonly MotionTemplate[];
interface MotionCollection { readonly id: string; readonly name: string }
export const MOTION_COLLECTIONS = collections as readonly MotionCollection[];
// One from each collection, so the Home row shows the range.
export const HOME_MOTION_TEMPLATES: readonly MotionTemplate[] = MOTION_COLLECTIONS.flatMap(({ id }) => MOTION_TEMPLATES.find((item) => item.group === id) ?? []);
// The website's limit for the subject of a project (readMotion).
export const MOTION_SUBJECT_MAX = 160;

export const motionById = (id: string | undefined): MotionTemplate | null => MOTION_TEMPLATES.find((item) => item.id === id) ?? null;
export const searchMotion = (group: string, query: string): readonly MotionTemplate[] => findMotion(group, query) as readonly MotionTemplate[];

type MediaOwner = string | Pick<MotionTemplate, 'id' | 'poster' | 'clip'>;
const mediaOf = (owner: MediaOwner): Pick<MotionTemplate, 'id' | 'poster' | 'clip'> => (typeof owner === 'string' ? { id: owner } : owner);
export function motionPosterUrl(owner: MediaOwner, base: string = API_BASE): string {
    const { id, poster } = mediaOf(owner);
    return `${base}${poster ?? `/motion-previews/${id}.jpg`}`;
}
export function motionVideoUrl(owner: string, base?: string): string;
export function motionVideoUrl(owner: MediaOwner, base?: string): string | null;
export function motionVideoUrl(owner: MediaOwner, base: string = API_BASE): string | null {
    const { id, clip } = mediaOf(owner);
    return clip === null ? null : `${base}${clip ?? `/motion-previews/${id}.mp4`}`;
}
export const motionKind = (item: MotionTemplate): 'image' | 'video' => item.kind ?? 'video';
// 'auto' follows the person's own photo; the website's example for it is square.
export const motionRatio = (item: Pick<MotionTemplate, 'ratio'>): number => (item.ratio === 'auto' ? 1 : parseRatio(item.ratio) ?? 9 / 16);
export const motionHref = (item: Pick<MotionTemplate, 'id'>) => ({ pathname: '/templates/motion/[id]', params: { id: item.id } }) as const;

export interface MotionShot {
    readonly number: number;
    readonly step: string;
    readonly prompt: string;
}

export function motionShots(item: MotionTemplate, subject: string): readonly MotionShot[] {
    const fixed = item.prompt;
    if (fixed) return item.steps.map((step, index) => ({ number: index + 1, step, prompt: fixed }));
    const own = subject.trim().slice(0, MOTION_SUBJECT_MAX);
    const plan = item.project ?? startMotion(item);
    const project = own ? { ...plan, subject: own } : plan;
    return item.steps.map((step, index) => ({ number: index + 1, step, prompt: shotPrompt(project, index, motionKind(item), item.photos === 2) }));
}

export interface MotionOffer {
    readonly model: CatalogModel;
    // Seconds for a video; a picture has none.
    readonly duration: number | null;
    // One shot, then every shot of the template.
    readonly credits: number;
    readonly total: number;
}

// A model that starts from the person's photos: it has room for them and needs nothing else.
function takesPhotos(model: CatalogModel, photos: number): boolean {
    const media = model.capabilities?.media ?? {};
    return !!media.image && (media.image.maxFiles ?? 1) >= photos && !Object.entries(media).some(([slot, spec]) => slot !== 'image' && spec.required);
}

// Shots are the model's shortest clip. A clip with its own words takes the longest one sold at that same price.
function clipLength(item: MotionTemplate, model: CatalogModel): number | null {
    const [shortest, ...longer] = model.durations ?? [];
    if (!shortest) return null;
    return item.model ? longer.reduce((best, seconds) => (seconds > best && estimateCredits(model, seconds) === estimateCredits(model, shortest) ? seconds : best), shortest) : shortest;
}

// The website's rule (motionQuote): the cheapest open model that makes every shot in the template's shape, from words alone
// or from the photos it asks for. A photo model that lists no shapes takes the shape of the photo.
export function motionOffer(item: MotionTemplate, catalog: readonly CatalogModel[], subject = ''): MotionOffer | null {
    const shots = motionShots(item, subject);
    const longest = Math.max(...shots.map((shot) => shot.prompt.length));
    const kind = motionKind(item);
    const modality = `${item.photos ? 'image' : 'text'}-to-${kind}`;
    const offers = catalog.flatMap((model): MotionOffer[] => {
        if ((item.model && model.id !== item.model) || !templateModelEligible({ modality }, model)) return [];
        const input = textInput(model);
        const duration = kind === 'video' ? clipLength(item, model) : null;
        const aspects = optionsFor(model).aspects;
        if (input?.key !== 'prompt' || input.max < longest || (kind === 'video' && !duration)
            || !(item.photos ? takesPhotos(model, item.photos) : promptRequired(model))
            || !(aspects.includes(item.ratio) || (item.photos && !aspects.length))) return [];
        const credits = estimateCredits(model, duration);
        return credits > 0 ? [{ model, duration, credits, total: credits * shots.length }] : [];
    });
    return offers.reduce<MotionOffer | null>((best, offer) => (best && best.credits <= offer.credits ? best : offer), null);
}

export function motionShotHref(item: MotionTemplate, shot: MotionShot, offer: MotionOffer, title: string) {
    return { pathname: '/create/[modelId]', params: {
        modelId: offer.model.id, tmodel: offer.model.id, prompt: shot.prompt,
        ...(optionsFor(offer.model).aspects.length ? { aspect: item.ratio } : {}),
        ...(offer.duration === null ? {} : { duration: String(offer.duration) }),
        ...templateParams({ title, needs: null, posterUrl: motionPosterUrl(item), previewAspect: item.ratio, photos: item.photos }),
    } } as const;
}

// Several shots in one submission, each with the settings Create would send for it. The words travel per shot.
export function motionShotsRequest(item: MotionTemplate, shots: readonly MotionShot[], { model, duration, credits }: MotionOffer): SubmitRequest {
    const options = optionsFor(model);
    const settings = settingsInputs(options, { seed: '', negative: '', aspect: item.ratio, resolution: resolveResolution(model, options, null), audio: resolveAudio(model, options, null) });
    return { analyticsKind: motionKind(item), modelId: model.id, prompt: '', textKey: 'prompt', durationSeconds: duration, confirmedCredits: credits,
        inputsByIndex: shots.map(({ prompt }) => ({ ...settings, prompt })) };
}
