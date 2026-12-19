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
import type { CatalogModel } from '../../media';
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
    buildStoryboard(t: Translate, input: { lyrics: string | null; part: Part & { durationMs: number }; mode?: MusicVideoMode; templateId?: string | null }): string[];
    songSinger(about: { style?: unknown; instrumental?: unknown } | null | undefined): Singer | null;
    refitStoryboard(current: Board | null, fresh: string[]): Board;
    partBounds(durationMs: number, startMs: number, lengthSeconds: number): { startMs: number; lengthSeconds: number; maxStartMs: number; maxLength: number } | null;
};
export const { LOOKS, LOOK_MAX, PROMPT_MAX, CHARACTER_MAX, MUSIC_VIDEO_MODES, MUSIC_VIDEO_IDEAS, SHOT_MAX, MIN_SECONDS, textProblem, validMusicVideoMode, buildProductionLook, buildStoryboard, songSinger, refitStoryboard, partBounds } = board;

// Prompt, character and request rules (MUSIC-VIDEO-FORM-01): the same module the website uses.
export const { limitText, composeShot, composeShots, overflowingShots, styleKey, styleDirection, afterStyleChoice, afterTemplateChoice, migrateLegacyForm, hasVisual, videoRequest } = promptRulesModule as unknown as {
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
export const { MUSIC_VIDEO_MODEL, MUSIC_VIDEO_RESOLUTIONS, DEFAULT_RESOLUTION, validResolution } = modelRules as unknown as {
    MUSIC_VIDEO_MODEL: { readonly id: string; readonly name: string; readonly endpoint: string; readonly shotSeconds: number; readonly shotResolution: string };
    MUSIC_VIDEO_RESOLUTIONS: readonly ('720p' | '1080p')[];
    DEFAULT_RESOLUTION: '720p';
    validResolution(value: unknown): '720p' | '1080p';
};

export interface MusicVideoModelOption {
    readonly id: string;
    readonly name: string;
    readonly endpoint: string;
    readonly shotSeconds: number;
    readonly shotResolution: string;
}

// Off-by-default switch matching the web runtime key `musicVideoModels` (ADR-0381 amendment).
// Must stay off until the production music_video_prices / dispatch migration is applied.
export const MUSIC_VIDEO_MODELS_FLAG = 'musicVideoModels' as const;
export function musicVideoModelsEnabled(flagValue: string | undefined = process.env.EXPO_PUBLIC_MUSIC_VIDEO_MODELS): boolean {
    return flagValue === 'true';
}

export const MUSIC_VIDEO_MODELS: readonly MusicVideoModelOption[] = Object.freeze([
    Object.freeze({ ...MUSIC_VIDEO_MODEL }),
    Object.freeze({
        id: 'veo-3.1-fast-kie',
        name: 'Veo 3.1 Fast',
        endpoint: 'crun:google/veo3-1-fast-t2v',
        shotSeconds: MUSIC_VIDEO_MODEL.shotSeconds,
        shotResolution: MUSIC_VIDEO_MODEL.shotResolution,
    }),
]);

export function musicVideoModel(id: unknown): MusicVideoModelOption | null {
    return typeof id === 'string' ? MUSIC_VIDEO_MODELS.find(model => model.id === id) ?? null : null;
}

/** Only a listed non-default model is kept and sent; null means the default (Veo 3.1 Lite). */
export function chosenModelId(id: unknown): string | null {
    const found = musicVideoModel(id);
    return found && found.id !== MUSIC_VIDEO_MODEL.id ? found.id : null;
}

/** Live catalog price per shot when available; null when absent (prices never hardcoded on the client). */
export function musicVideoModelCredits(model: MusicVideoModelOption, catalog: readonly CatalogModel[]): number | null {
    const found = catalog.find(item => !item.gated && item.id === model.id);
    return found && Number.isSafeInteger(found.credits) && found.credits > 0 ? found.credits : null;
}

/** Wraps shared videoRequest, adding `model` only when a non-default model is chosen. */
export function videoRequestWithModel(input: Record<string, unknown>, modelId: string | null = null): Record<string, unknown> {
    const base = videoRequest(input);
    const chosen = chosenModelId(modelId);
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
