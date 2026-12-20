// The rules the website and the phone share (ADR-0381): the paid press, the storyboard, the states and the error words.
// They are imported, not copied, so a rule about money cannot differ between the two.
import * as pressRules from '../../../../../../app/veyrnox/_lib/music/video/press.mjs';
import * as boardRules from '../../../../../../app/veyrnox/_lib/music/video/storyboard.mjs';
import * as viewRules from '../../../../../../app/veyrnox/_lib/music/video/view.mjs';
import * as errorRules from '../../../../../../app/veyrnox/_lib/music/video/errors.mjs';
import * as templateRules from '../../../../../../app/veyrnox/_lib/music/video/templates.mjs';
import * as promptRulesModule from '../../../../../../app/veyrnox/_lib/music/video/promptRules.mjs';
import * as modelRules from '../../../../../../app/veyrnox/_lib/music/video/model.mjs';
import type { MusicVideo, VideoError, VideoFacts, VideoGateway } from './types';
import { textInput, type CatalogModel } from '../../media';
import { modelsForGoal } from '../../createOptions';
import { noteLibraryChanged } from '../../libraryChanges';

export interface SavedPress { readonly quoteId: string; readonly expires: string | null; readonly key: string; readonly at: number; readonly state: string }
export interface PressStore {
    readonly owner: string;
    all(): SavedPress[];
    get(quoteId: string): SavedPress | null;
    put(press: SavedPress): boolean;
    start(quote: { quote_id: string; expires_at?: string | null }): SavedPress;
    settle(press: SavedPress, requestId?: string): boolean;
    outcome(quoteId: string): { readonly requestId: string | null } | null;
    bought(quoteId: string | null | undefined): string | null;
    isSending(press: SavedPress): boolean;
    settlesIn(press: SavedPress): number;
}
export type PressResult = { kind: 'accepted'; requestId: string; quoteId: string }
    | { kind: 'refused' | 'unknown'; error?: VideoError } | { kind: 'busy' | 'gone' | 'missing' };
export interface PressStorage { readonly length: number; key(i: number): string | null; getItem(name: string): string | null; setItem(name: string, value: string): void; removeItem(name: string): void }
export interface Part { readonly startMs: number; readonly lengthSeconds: number; readonly aspect: '9:16' | '16:9'; readonly resolution: '720p' | '1080p' }
export interface Board { readonly shots: string[]; readonly edited: boolean[] }
export type MusicVideoMode = 'story' | 'sing-story' | 'sing' | 'scenery';
export type Singer = 'female' | 'male';
type Translate = (key: string, vars?: Record<string, string | number>) => string;

const press = pressRules as unknown as {
    createPressStore(storage: PressStorage, owner: string, now?: () => number): PressStore;
    pressVideo(input: { quote?: { quote_id: string; expires_at?: string | null }; saved?: SavedPress | null; store: PressStore; gateway: VideoGateway }): Promise<PressResult>;
    resolvePress(input: { press: SavedPress; store: PressStore; gateway: VideoGateway }): Promise<PressResult>;
    gatewayFor(account: string, gateway: VideoGateway, current: () => string | undefined): VideoGateway;
    onPressChange(listener: () => void): () => void;
};
export const { createPressStore, gatewayFor, onPressChange } = press;
export async function pressVideo(input: Parameters<typeof press.pressVideo>[0]): Promise<PressResult> {
    const result = await press.pressVideo(input);
    if (result.kind === 'accepted') noteLibraryChanged();
    return result;
}
export async function resolvePress(input: Parameters<typeof press.resolvePress>[0]): Promise<PressResult> {
    const result = await press.resolvePress(input);
    if (result.kind === 'accepted') noteLibraryChanged();
    return result;
}

const board = boardRules as unknown as {
    LOOKS: readonly string[]; LOOK_MAX: number; PROMPT_MAX: number; CHARACTER_MAX: number; SHOT_MAX: number; MIN_SECONDS: number; MAX_SECONDS: number;
    MUSIC_VIDEO_MODES: readonly MusicVideoMode[];
    MUSIC_VIDEO_IDEAS: readonly { readonly id: string; readonly mode: MusicVideoMode; readonly lookId: string }[];
    textProblem(value: unknown, max: number): 'blank' | 'long' | 'characters' | null;
    validMusicVideoMode(value: unknown): MusicVideoMode;
    buildProductionLook(input: { mode: MusicVideoMode; style?: string; character?: string; singer?: Singer | null }): string;
    buildStoryboard(t: Translate, input: { lyrics: string | null; part: Part & { durationMs: number }; mode?: MusicVideoMode; templateId?: string | null; shotSeconds?: number }): string[];
    lyricLines(lyrics: string | null): string[];
    pickLines(lines: readonly string[], part: { startMs: number; lengthSeconds: number; durationMs: number }, shots: number): (string | null)[];
    shotCount(seconds: number, shotSeconds?: number): number;
    songSinger(about: { style?: unknown; instrumental?: unknown } | null | undefined): Singer | null;
    refitStoryboard(current: Board | null, fresh: string[]): Board;
    partBounds(durationMs: number, startMs: number, lengthSeconds: number): { startMs: number; lengthSeconds: number; maxStartMs: number; maxLength: number } | null;
};
export const { LOOKS, LOOK_MAX, CHARACTER_MAX, MUSIC_VIDEO_MODES, MUSIC_VIDEO_IDEAS, SHOT_MAX, MIN_SECONDS, textProblem, validMusicVideoMode, buildProductionLook, songSinger, refitStoryboard, partBounds } = board;
// Parity with Create a Video: 20,000-character prompt limit (replaces legacy 280-char cap).
export const PROMPT_MAX = 20_000;

const BOARD_SUPPORTS_SHOT_SECONDS = board.shotCount(15, 5) === 3;
const FRAME_ORDER: Readonly<Record<number, string>> = Object.freeze({ 5: '12354', 6: '125364' });
const OWN_FRAMES = 4;
const DEFAULT_FRAME_KEYS = Object.freeze([
    'app.music.video.frame.1',
    'app.music.video.frame.2',
    'app.music.video.frame.3',
    'app.music.video.frame.4',
    'app.music.video.frame.5',
    'app.music.video.frame.6',
]);
const SCENE_KEYS = Object.freeze([
    'app.music.video.frame.scene.1',
    'app.music.video.frame.scene.2',
    'app.music.video.frame.scene.3',
    'app.music.video.frame.scene.4',
    'app.music.video.frame.scene.5',
    'app.music.video.frame.scene.6',
]);
const performsShot = (mode: MusicVideoMode, index: number) => mode === 'sing' || (mode === 'sing-story' && index % 2 === 0);

export function shotCount(seconds: number, shotSeconds?: number): number {
    const length = typeof shotSeconds === 'number' && shotSeconds > 0 ? shotSeconds : MUSIC_VIDEO_MODEL.shotSeconds;
    return BOARD_SUPPORTS_SHOT_SECONDS ? board.shotCount(seconds, length) : Math.ceil(seconds / length);
}

export function buildStoryboard(
    t: Translate,
    input: { lyrics: string | null; part: Part & { durationMs: number }; mode?: MusicVideoMode; templateId?: string | null; shotSeconds?: number },
): string[] {
    const length = typeof input.shotSeconds === 'number' && input.shotSeconds > 0 ? input.shotSeconds : MUSIC_VIDEO_MODEL.shotSeconds;
    if (BOARD_SUPPORTS_SHOT_SECONDS || length === MUSIC_VIDEO_MODEL.shotSeconds) {
        return board.buildStoryboard(t, { ...input, shotSeconds: length });
    }
    const shots = shotCount(input.part.lengthSeconds, length);
    const kind = validMusicVideoMode(input.mode ?? 'story');
    const hasTemplate = Boolean(templateById(input.templateId ?? null));
    return board.pickLines(board.lyricLines(input.lyrics), input.part, shots).map((line, i) => {
        const n = Number(FRAME_ORDER[shots]?.[i] ?? i + 1);
        const frameKey = !hasTemplate || n > OWN_FRAMES
            ? (DEFAULT_FRAME_KEYS[n - 1] ?? DEFAULT_FRAME_KEYS[0])
            : `app.music.video.template.${input.templateId}.frame.${n}`;
        const text = t(frameKey);
        if (performsShot(kind, i)) return `${text} ${line ? t('app.music.video.frame.sing', { line }) : t('app.music.video.frame.singOpen')}`;
        const sceneKey = SCENE_KEYS[n - 1] ?? SCENE_KEYS[0];
        return `${text} ${line ? t('app.music.video.frame.line', { line }) : t(sceneKey)}`;
    });
}

// Prompt, character and request rules (MUSIC-VIDEO-FORM-01): the same module the website uses.
export const { limitText, composeShot, composeShots, styleKey, styleDirection, afterStyleChoice, afterTemplateChoice, migrateLegacyForm, hasVisual, videoRequest } = promptRulesModule as unknown as {
    limitText(value: string, max: number): { text: string; cut: boolean };
    composeShot(shot: string, words: { prompt?: string; character?: string }): string;
    composeShots(shots: readonly string[], words: { prompt?: string; character?: string }): string[];
    overflowingShots(shots: readonly string[], words: { prompt?: string; character?: string }): { ordinal: number; length: number; over: number }[];
    styleKey(form: { lookId?: string | null; templateId?: string | null }): string;
    styleDirection(form: { lookId?: string | null; templateId?: string | null }, textOf: (key: string) => string): string;
    afterStyleChoice(form: Record<string, unknown>, lookId: string): Record<string, unknown>;
    afterTemplateChoice(form: Record<string, unknown>, template: { id: string }): Record<string, unknown>;
    migrateLegacyForm(form: { lookId?: string | null; look?: string; templateId?: string | null }, textOf: (key: string) => string): { lookId: string | null; templateId: string | null; look: string };
    hasVisual(form: Record<string, unknown>): boolean;
    videoRequest(input: Record<string, unknown>): Record<string, unknown>;
};

export function overflowingShots(
    shots: readonly string[],
    words: { prompt?: string; character?: string },
    model: { readonly promptMax?: number } = MUSIC_VIDEO_MODEL,
): { ordinal: number; length: number; over: number; max: number }[] {
    const max = Math.max(PROMPT_MAX, model.promptMax ?? PROMPT_MAX);
    return composeShots(shots, words).flatMap((text, index) => {
        const size = [...text].length;
        const over = size - max;
        return over > 0 ? [{ ordinal: index + 1, length: size, over, max }] : [];
    });
}
export interface MusicVideoModelOption {
    readonly id: string;
    readonly name: string;
    readonly endpoint: string;
    readonly shotSeconds: number;
    readonly shotResolution: string;
    readonly promptMax: number;
    readonly aspects: readonly ('9:16' | '16:9')[];
    readonly offered: boolean;
}

const rawModelRules = modelRules as unknown as {
    MUSIC_VIDEO_MODEL: { readonly id: string; readonly name: string; readonly endpoint: string; readonly shotSeconds: number; readonly shotResolution: string; readonly promptMax?: number; readonly aspects?: readonly ('9:16' | '16:9')[]; readonly offered?: boolean };
    MUSIC_VIDEO_MODELS?: readonly MusicVideoModelOption[];
    musicVideoModel?: (id: unknown) => MusicVideoModelOption | null;
    chosenModelId?: (id: unknown) => string | null;
    modelForShape?: (id: unknown, aspect: '9:16' | '16:9') => MusicVideoModelOption;
    MUSIC_VIDEO_RESOLUTIONS: readonly ('720p' | '1080p')[];
    DEFAULT_RESOLUTION: '720p';
    validResolution(value: unknown): '720p' | '1080p';
};

export const { MUSIC_VIDEO_MODEL, MUSIC_VIDEO_RESOLUTIONS, DEFAULT_RESOLUTION, validResolution } = rawModelRules;

// AI Music Video model picker is enabled by default so every Create a Video model is selectable
// unless explicitly disabled via EXPO_PUBLIC_MUSIC_VIDEO_MODELS=false.
export const MUSIC_VIDEO_MODELS_FLAG = 'musicVideoModels' as const;
export function musicVideoModelsEnabled(flagValue: string | undefined = process.env.EXPO_PUBLIC_MUSIC_VIDEO_MODELS): boolean {
    return flagValue !== 'false';
}

const BOTH_SHAPES: readonly ('9:16' | '16:9')[] = Object.freeze(['9:16', '16:9']);
// Matches app/veyrnox/_lib/music/video/model.mjs (feat/music-video-shot-lengths, #3331) until #3331 lands on main,
// and delegates automatically to modelRules.MUSIC_VIDEO_MODELS once merged.
const FALLBACK_MODELS: readonly MusicVideoModelOption[] = Object.freeze([
    Object.freeze({ ...MUSIC_VIDEO_MODEL, promptMax: MUSIC_VIDEO_MODEL.promptMax ?? 3500, aspects: MUSIC_VIDEO_MODEL.aspects ?? BOTH_SHAPES, offered: true }),
    Object.freeze({ id: 'veo-3.1-fast-kie', name: 'Veo 3.1 Fast', endpoint: 'crun:google/veo3-1-fast-t2v', shotSeconds: 8, shotResolution: '720p', promptMax: 3500, aspects: BOTH_SHAPES, offered: true }),
    Object.freeze({ id: 'kling-2.6-pro-kie', name: 'Kling 2.6 Pro', endpoint: 'crun:kling/v2-6', shotSeconds: 5, shotResolution: '1080p', promptMax: 2500, aspects: BOTH_SHAPES, offered: true }),
    Object.freeze({ id: 'seedance-2.0-fast', name: 'Seedance 2.0 Fast', endpoint: 'crun:bytedance/seedance2-0-fast-t2v', shotSeconds: 5, shotResolution: '720p', promptMax: 30000, aspects: BOTH_SHAPES, offered: true }),
    Object.freeze({ id: 'magi-2', name: 'MAGI-2', endpoint: 'crun:sandai/magi-2-t2v', shotSeconds: 5, shotResolution: '1080p', promptMax: 15000, aspects: BOTH_SHAPES, offered: true }),
]);

export const MUSIC_VIDEO_MODELS: readonly MusicVideoModelOption[] = rawModelRules.MUSIC_VIDEO_MODELS ?? FALLBACK_MODELS;

/**
 * Every open video model Create a Video offers, fastest-by-default (Veo 3.1 Lite first),
 * followed by remaining video models ordered cheapest-first with visible catalog pricing.
 * Falls back to MUSIC_VIDEO_MODELS when the live catalog has not loaded yet.
 */
export function musicVideoCatalogModels(catalog: readonly CatalogModel[] = []): readonly MusicVideoModelOption[] {
    const openVideo = modelsForGoal(catalog, 'video').filter(m => !m.gated && textInput(m)?.key !== 'topic');
    if (openVideo.length === 0) return MUSIC_VIDEO_MODELS;
    const known = new Map(MUSIC_VIDEO_MODELS.map(m => [m.id, m]));
    const byId = new Map(openVideo.map(m => [m.id, m]));
    const toOption = (m: CatalogModel): MusicVideoModelOption => {
        const catalogPromptMax = textInput(m)?.max;
        const meta = known.get(m.id);
        if (meta) {
            return catalogPromptMax && catalogPromptMax !== meta.promptMax
                ? Object.freeze({ ...meta, promptMax: catalogPromptMax })
                : meta;
        }
        const shotSeconds = typeof m.durations?.[0] === 'number' && m.durations[0] > 0 ? m.durations[0] : 5;
        return Object.freeze({
            id: m.id,
            name: m.name,
            endpoint: m.id,
            shotSeconds,
            shotResolution: '720p',
            promptMax: catalogPromptMax ?? PROMPT_MAX,
            aspects: BOTH_SHAPES,
            offered: true,
        });
    };
    const cheapestFirst = (a: CatalogModel, b: CatalogModel) =>
        a.credits - b.credits
        || a.name.localeCompare(b.name)
        || a.id.localeCompare(b.id);
    const ordered = [...openVideo].sort((a, b) => {
        if (a.id === MUSIC_VIDEO_MODEL.id) return -1;
        if (b.id === MUSIC_VIDEO_MODEL.id) return 1;
        return cheapestFirst(a, b);
    });
    const list = ordered.map(toOption);
    // Keep default model available even if a partial catalog omits it.
    if (!byId.has(MUSIC_VIDEO_MODEL.id)) list.unshift(MUSIC_VIDEO_MODELS[0]);
    return list;
}

export function musicVideoModel(id: unknown, catalog: readonly CatalogModel[] = []): MusicVideoModelOption | null {
    if (typeof id !== 'string') return null;
    const found = musicVideoCatalogModels(catalog).find(model => model.id === id);
    if (found) return found;
    return rawModelRules.musicVideoModel ? rawModelRules.musicVideoModel(id) : null;
}

/** Only a listed non-default model is kept and sent; null means the default (Veo 3.1 Lite). */
export function chosenModelId(id: unknown, catalog: readonly CatalogModel[] = []): string | null {
    const found = musicVideoModel(id, catalog);
    return found && found.id !== MUSIC_VIDEO_MODEL.id ? found.id : null;
}

/** The model a form is made with: the chosen one when it is offered and makes this shape, otherwise the default. */
export function modelForShape(id: unknown, aspect: '9:16' | '16:9', catalog: readonly CatalogModel[] = []): MusicVideoModelOption {
    const model = musicVideoModel(id, catalog);
    return model?.aspects.includes(aspect) ? model : MUSIC_VIDEO_MODELS[0];
}

/** Per-model prompt limit matching Create a Video's `textInput(model).max` (never capped at legacy 280). */
export function musicVideoPromptMax(
    model: { readonly id: string; readonly promptMax?: number },
    catalog: readonly CatalogModel[] = [],
): number {
    const found = catalog.find(item => !item.gated && item.id === model.id);
    const catalogMax = found ? textInput(found)?.max : null;
    if (typeof catalogMax === 'number' && catalogMax > 0) return catalogMax;
    if (typeof model.promptMax === 'number' && model.promptMax > 0) return model.promptMax;
    return PROMPT_MAX;
}

/** Live catalog price per shot when available; null when absent (prices never hardcoded on the client). */
export function musicVideoModelCredits(model: MusicVideoModelOption, catalog: readonly CatalogModel[]): number | null {
    const found = catalog.find(item => !item.gated && item.id === model.id);
    return found && Number.isSafeInteger(found.credits) && found.credits > 0 ? found.credits : null;
}

/** Wraps shared videoRequest, adding `model` only when a non-default model is chosen. */
export function videoRequestWithModel(input: Record<string, unknown>, modelId: string | null = null, catalog: readonly CatalogModel[] = []): Record<string, unknown> {
    const base = videoRequest(input);
    const chosen = chosenModelId(modelId, catalog);
    return chosen ? { ...base, model: chosen } : base;
}

const view = viewRules as unknown as {
    describeVideo(video: MusicVideo): VideoFacts;
    ledgerView(video: MusicVideo): { charges: MusicVideo['receipt']; refunded: number | null };
    refreshOlder(videos: readonly MusicVideo[], newest: readonly MusicVideo[], read: (id: string) => Promise<MusicVideo>): Promise<MusicVideo[]>;
    pollDelay(input: { live: boolean; failures?: number; retryAfter?: number; ageMs?: number }): number | null;
    redoOneShot(video: MusicVideo, ordinal: number): number[] | null;
};
export const { describeVideo, ledgerView, refreshOlder, pollDelay, redoOneShot } = view;

const errors = errorRules as unknown as {
    errorKey(error: VideoError): string; needsNewQuote(error?: VideoError | null): boolean; saysNothingOfPress(error?: VideoError | null): boolean;
};
export const { errorKey, needsNewQuote, saysNothingOfPress } = errors;

// The site's templates (m3b-1). On the phone a template sets the mode, the look and the shots only: its cut and caption
// choices are not used, because phones keep even cuts and no captions (ADR-0381, ADR-0388).
export interface MusicVideoTemplate { readonly id: string; readonly category: string; readonly mode: MusicVideoMode; readonly cuts: boolean; readonly captions: string | null }
const templates = templateRules as unknown as { MUSIC_VIDEO_TEMPLATES: readonly MusicVideoTemplate[]; templateById(id: unknown): MusicVideoTemplate | null };
export const { MUSIC_VIDEO_TEMPLATES, templateById } = templates;
