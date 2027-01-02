import { fasterFirst } from '../../../../app/veyrnox/_lib/measuredModelSpeed.mjs';
import { sanitizeCinema, type Cinema } from './cinemaCamera';
import { GENERATION_PROMPT_MAX } from './promptLimits';
import { sanitizePicks, type Picks } from './oddlingsBuilder';
import { estimateCredits, kindOf, textInput, type CatalogModel, type Kind } from './media';
import { AUTO_ATTACH_EXCLUDED_IDS, DEFAULT_CREATE_EXCLUDED_IDS } from './toolDirectory';

// ADR-0153: the web Create page's option set, as pure helpers. The catalog (`capabilities.inputs`) says which
// options a model takes; the server checks each value again against the same record, so this is a form, not a guard.
// Mirrors app/veyrnox/_lib/{generationSettings,imageBatch,freeAllowance,modelTiers,starterModels}.js.

export const SEED_MAX = 2147483647;
export const NEGATIVE_MAX = 2000;
export const IMAGE_COUNTS = [1, 2, 3, 4] as const;

export type Goal = Kind | 'all';
export const GOALS: readonly { readonly goal: Goal; readonly label: string }[] = [
    { goal: 'image', label: 'create.goal.image' },
    { goal: 'video', label: 'create.goal.video' },
];

export function modelsForGoal(models: readonly CatalogModel[], goal: Goal): CatalogModel[] {
    return models.filter((m) => {
        const kind = kindOf(m.modality);
        const matches = goal === 'all' ? kind === 'image' || kind === 'video' : kind === goal;
        return matches && !DEFAULT_CREATE_EXCLUDED_IDS.has(m.id);
    });
}

const needsUpload = (m: CatalogModel): boolean => Object.values(m.capabilities?.media ?? {}).some((slot) => slot?.required);
const cheapestFirst = (a: CatalogModel, b: CatalogModel): number => a.credits - b.credits || fasterFirst(a, b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

// The model a goal opens with: the cheapest open model that starts from a prompt alone, the faster one when two cost the same. Mirrors starterModel in
// app/veyrnox/_lib/starterModels.js; "Change model" on the form picks another one.
export function starterModel(models: readonly CatalogModel[], kind: Kind): CatalogModel | null {
    const candidates = models.filter((m) => !m.gated && kindOf(m.modality) === kind && textInput(m)?.key === 'prompt' && !needsUpload(m) && Number.isFinite(m.credits) && m.credits >= 0);
    return [...candidates].sort(cheapestFirst)[0] ?? null;
}

// The model to open in place of a retired one: today's default for the same job. Null when nothing live does that job from
// words alone; the person then chooses.
export function replacementModel(models: readonly CatalogModel[], retired: { readonly name: string; readonly kind: Kind }): CatalogModel | null {
    if (retired.kind !== 'audio') return starterModel(models, retired.kind);
    const family = audioFamily({ id: '', modality: '', name: retired.name } as CatalogModel);
    return starterModel(models.filter((m) => audioFamily(m) === family), 'audio');
}

// What "Change model" offers: open models of the same kind that start the same way (from a prompt, or from a file).
export function pickerModels(models: readonly CatalogModel[], current: CatalogModel): CatalogModel[] {
    const kind = kindOf(current.modality);
    return models.filter((m) => !m.gated && kindOf(m.modality) === kind && needsUpload(m) === needsUpload(current)).sort(cheapestFirst);
}

// Audio is five different jobs behind one kind. A music picker must not offer speech, voice cloning or stem splitting.
export type AudioFamily = 'speech' | 'clone' | 'stems' | 'effects' | 'music';
export function audioFamily(m: CatalogModel): AudioFamily {
    const text = `${m.id} ${m.name} ${m.modality}`.toLowerCase();
    if (/clone|cloning/.test(text)) return 'clone';
    if (/stem|demucs|separat|isolat/.test(text)) return 'stems';
    if (/speech|voice|tts|narrat/.test(text)) return 'speech';
    if (/sfx|sound[- ]?effect|foley|video-to-audio|mmaudio/.test(text)) return 'effects';
    return 'music';
}

// Same rule as the website's Create list (createPromptModelAvailable in templateDraft.js): every supported image/video
// model that is not owned by another workflow is offered, including Auto Short's topic-driven row.
const listedForGoal = (models: readonly CatalogModel[], kind: Kind): CatalogModel[] => modelsForGoal(models, kind);
const byShortestRun = (a: CatalogModel, b: CatalogModel): number => {
    const from = (m: CatalogModel) => estimateCredits(m, m.durations[0] ?? null);
    return from(a) - from(b) || fasterFirst(a, b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
};

// What the Create form's model row offers, cheapest first. Image and video list every open model the website lists, also the
// ones that start from a photo: the form asks for the photo once such a model is picked. Tools that belong to their own
// pages stay out, and a tool's own form lists its siblings. Audio stays within one job. The current model is always listed.
export function modelChoices(models: readonly CatalogModel[], current: CatalogModel, hasInput = false): CatalogModel[] {
    const kind = kindOf(current.modality);
    const open = models.filter((m) => !m.gated);
    const tool = DEFAULT_CREATE_EXCLUDED_IDS.has(current.id);
    const sameStart = (m: CatalogModel) => (needsUpload(current) ? needsUpload(m) : hasInput || !needsUpload(m));
    const family = kind === 'audio' ? audioFamily(current) : null;
    const toolPeers = open.filter((m) => kindOf(m.modality) === kind && sameStart(m) && (family === null || audioFamily(m) === family) && (tool || !DEFAULT_CREATE_EXCLUDED_IDS.has(m.id)));
    const promptEditPeers = kind === 'image'
        ? open.filter((m) => kindOf(m.modality) === 'image' && !AUTO_ATTACH_EXCLUDED_IDS.has(m.id) && textInput(m)?.key === 'prompt')
        : [];
    // Utility/edit tools keep their siblings plus standard Create models of the same kind so a user is never trapped on a tool.
    // Prompt-driven image edit models (e.g. Nano Banana Pro Edit / Lite) stay selectable alongside text-to-image models so
    // attaching a reference image never locks the picker to a single model.
    const offered = new Set((kind === 'audio' || kind === null
        ? toolPeers
        : tool
            ? [...toolPeers, ...listedForGoal(open, kind), ...promptEditPeers]
            : [...listedForGoal(open, kind), ...promptEditPeers]).map((m) => m.id));
    return models.filter((m) => m.id === current.id || offered.has(m.id)).sort(byShortestRun);
}

// The picker's rows: the open choices plus Premium models that are not open yet, which the website also shows with a tag.
export function withPremium(choices: readonly CatalogModel[], premium: readonly CatalogModel[], currentId: string): CatalogModel[] {
    const current = choices.find((m) => m.id === currentId), kind = current ? kindOf(current.modality) : null;
    if (!current || kind === null || kind === 'audio' || DEFAULT_CREATE_EXCLUDED_IDS.has(current.id)) return [...choices];
    return [...choices, ...listedForGoal(premium, kind).filter((m) => !choices.some((c) => c.id === m.id))].sort(byShortestRun);
}

export type Tier = 'low' | 'medium' | 'high';
export const TIERS: readonly Tier[] = ['low', 'medium', 'high'];

// Thirds by credit price. Equal prices share a tier, so two models that cost the same never land in different groups.
export function tierById(models: readonly CatalogModel[]): Map<string, Tier> {
    const prices = [...new Set(models.map((m) => m.credits))].sort((a, b) => a - b);
    const third = prices.length / 3;
    const out = new Map<string, Tier>();
    for (const m of models) {
        const rank = prices.indexOf(m.credits);
        out.set(m.id, TIERS[Math.min(2, Math.floor(rank / Math.max(third, 1)))]);
    }
    return out;
}

// tier null shows everything.
export function filterByTier(models: readonly CatalogModel[], tier: Tier | null): CatalogModel[] {
    if (!tier) return [...models];
    const tiers = tierById(models);
    return models.filter((m) => tiers.get(m.id) === tier);
}

type InputRecord = Record<string, { values?: unknown; max?: unknown } | undefined>;
const inputsOf = (model: CatalogModel): InputRecord => (model.capabilities?.inputs ?? {}) as InputRecord;

export interface ModelOptions {
    readonly seed: boolean;
    // Longest negative prompt the model takes, or null when it takes none.
    readonly negativeMax: number | null;
    // Aspect ratios the model accepts, or an empty list when it takes none.
    readonly aspects: readonly string[];
    // Speech models take a voice described in words, and it is required.
    readonly voice: boolean;
    // Audio length in seconds, for the models that let you choose one.
    readonly audioLength: { readonly min: number; readonly max: number; readonly def: number } | null;
    // Output resolutions and audio on/off, for the models that declare them (Seedance 2.0 Fast). The catalog price
    // is flat across every choice (ADR-0027, 2026-10-15), so these never change the credits.
    readonly resolutions: readonly string[];
    readonly audioChoice: boolean;
    // Resolution tiers (720p … 4k) that cost more than the catalog price, with the tier that price buys. Empty when the
    // model offers one tier only.
    readonly tiers: readonly { readonly id: string; readonly multiplier: number }[];
    readonly tierBase: string | null;
    // Seamless loop on/off, for the models that declare a `loop` bool (web: "Seamless loop").
    readonly loop: boolean;
}

export function optionsFor(model: CatalogModel): ModelOptions {
    const inputs = inputsOf(model);
    const values = inputs.aspect_ratio?.values;
    const neg = inputs.negative_prompt;
    return {
        seed: !!inputs.seed,
        negativeMax: neg ? (typeof neg.max === 'number' ? neg.max : NEGATIVE_MAX) : null,
        aspects: Array.isArray(values) ? values.filter((v): v is string => typeof v === 'string') : [],
        voice: !!inputs.voice_description,
        audioLength: audioLengthOf(model),
        resolutions: resolutionsOf(model),
        audioChoice: audioChoiceOf(model),
        tiers: (model.capabilities?.resolutionTiers?.options.length ?? 0) > 1 ? model.capabilities!.resolutionTiers!.options : [],
        tierBase: model.capabilities?.resolutionTiers?.base ?? null,
        loop: (inputs.loop as { type?: unknown } | undefined)?.type === 'bool',
    };
}

// Like the web (useCatalog.js): a choice is shown only when the model offers more than one.
function resolutionsOf(model: CatalogModel): string[] {
    const values = inputsOf(model).output_resolution?.values;
    const list = Array.isArray(values) ? values.filter((v): v is string => typeof v === 'string') : [];
    return list.length > 1 ? list : [];
}

function audioChoiceOf(model: CatalogModel): boolean {
    const values = inputsOf(model).audio_enabled?.values;
    return Array.isArray(values) && values.includes(true) && values.includes(false);
}

const presentationOf = (model: CatalogModel): { resolutionLabel?: unknown; audioIncluded?: unknown } =>
    ((model.capabilities as { presentation?: object } | null)?.presentation ?? {}) as { resolutionLabel?: unknown; audioIncluded?: unknown };

// The choice shown when none was made: the tier the catalog price buys, else the first offered (web: mediaOutputSettings).
export function resolveResolution(model: CatalogModel, o: ModelOptions, wanted: string | null | undefined): string | null {
    if (!o.resolutions.length) return null;
    if (wanted && o.resolutions.includes(wanted)) return wanted;
    const priced = presentationOf(model).resolutionLabel;
    return typeof priced === 'string' && o.resolutions.includes(priced) ? priced : o.resolutions[0];
}

export function resolveAudio(model: CatalogModel, o: ModelOptions, wanted: boolean | null | undefined): boolean | null {
    if (!o.audioChoice) return null;
    if (typeof wanted === 'boolean') return wanted;
    const priced = presentationOf(model).audioIncluded;
    return typeof priced === 'boolean' ? priced : true;
}

// The tier shown when none was chosen: the one the catalog price buys.
export function resolveTier(o: ModelOptions, wanted: string | null | undefined): string | null {
    if (!o.tiers.length) return null;
    return wanted && o.tiers.some((t) => t.id === wanted) ? wanted : o.tierBase;
}

export const VOICE_MAX = 500;

// The audio models that let you pick a length declare `duration` as an int range (web: audioDurationConfig).
function audioLengthOf(model: CatalogModel): ModelOptions['audioLength'] {
    if (kindOf(model.modality) !== 'audio') return null;
    const d = (inputsOf(model).duration ?? {}) as { type?: unknown; min?: unknown; max?: unknown; default?: unknown };
    if (d.type !== 'int' || !Number.isInteger(d.min) || !Number.isInteger(d.max) || (d.min as number) > (d.max as number)) return null;
    const min = d.min as number;
    const max = d.max as number;
    const def = Number.isInteger(d.default) && (d.default as number) >= min && (d.default as number) <= max ? (d.default as number) : max;
    return { min, max, def };
}

export const voiceIsMissing = (o: ModelOptions, voice: string): boolean => o.voice && !voice.trim();

// An empty length means the default; anything else must be a whole number inside the range.
export function audioLengthInvalid(o: ModelOptions, value: string): boolean {
    if (!o.audioLength || value === '') return false;
    const n = Number(value);
    return !/^\d+$/.test(value) || n < o.audioLength.min || n > o.audioLength.max;
}

export const hasSettings = (o: ModelOptions): boolean => o.seed || o.negativeMax !== null || o.loop;
export const hasOutputChoice = (o: ModelOptions): boolean => o.resolutions.length > 0 || o.audioChoice || o.tiers.length > 0;
export const hasAnyOption = (o: ModelOptions): boolean => hasSettings(o) || o.aspects.length > 0 || o.voice || o.audioLength !== null || hasOutputChoice(o);

// The count control is for image models only, never an Auto Short.
export function takesImageCount(model: CatalogModel): boolean {
    return kindOf(model.modality) === 'image' && !('topic' in inputsOf(model));
}

export function imageCount(model: CatalogModel, count: number): number {
    return takesImageCount(model) && (IMAGE_COUNTS as readonly number[]).includes(count) ? count : 1;
}

export const seedIsInvalid = (seed: string): boolean => seed !== '' && !(/^\d+$/.test(seed) && Number(seed) <= SEED_MAX);

// What to send for the settings: only what the model takes and the person set. An invalid seed is dropped.
export function settingsInputs(
    options: ModelOptions,
    s: { seed: string; negative: string; aspect: string | null; voice?: string; audioSeconds?: string; resolution?: string | null; audio?: boolean | null; tier?: string | null; loop?: boolean },
): Record<string, string | number | boolean> {
    const out: Record<string, string | number | boolean> = {};
    if (options.resolutions.length && s.resolution && options.resolutions.includes(s.resolution)) out.output_resolution = s.resolution;
    if (options.tiers.length && s.tier && s.tier !== options.tierBase && options.tiers.some((t) => t.id === s.tier)) out.resolution = s.tier;
    if (options.audioChoice && typeof s.audio === 'boolean') out.audio_enabled = s.audio;
    if (options.seed && /^\d+$/.test(s.seed) && Number(s.seed) <= SEED_MAX) out.seed = Number(s.seed);
    if (options.negativeMax !== null && s.negative.trim()) out.negative_prompt = s.negative.trim().slice(0, options.negativeMax);
    if (s.aspect && options.aspects.includes(s.aspect)) out.aspect_ratio = s.aspect;
    if (options.voice && s.voice?.trim()) out.voice_description = s.voice.trim().slice(0, VOICE_MAX);
    if (options.loop) out.loop = s.loop === true;
    if (options.audioLength && !audioLengthInvalid(options, s.audioSeconds ?? '')) out.duration = s.audioSeconds ? Number(s.audioSeconds) : options.audioLength.def;
    return out;
}

// A set seed moves by one per image so the images differ, wrapping inside the range the server accepts.
export function inputsForIndex<T extends Record<string, unknown>>(inputs: T, i: number, count: number): T {
    if (count <= 1 || typeof inputs.seed !== 'number') return inputs;
    return { ...inputs, seed: (inputs.seed + i) % (SEED_MAX + 1) };
}

// Credits for a batch once today's free runs are applied: the first `left` images are free, the rest are priced
// from the catalog. The server decides what is really free; this only words the button.
export function batchCost(unit: number, count: number, freeLeft: number): number {
    const free = Math.min(Math.max(0, Math.floor(freeLeft) || 0), count);
    return unit * Math.max(0, count - free);
}

export const freeLeftFor = (left: Readonly<Record<string, number>>, modelId: string): number => {
    const n = left[modelId];
    return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
};

// The words of a Create form, kept per account so a closed app does not lose them (cache prefix: wiped on sign-out).
export const SAVED_DRAFT_VERSION = 1;

export interface CreateDraft {
    readonly v: typeof SAVED_DRAFT_VERSION;
    readonly modelId: string;
    readonly prompt: string;
    readonly duration: number | null;
    readonly aspect: string | null;
    readonly count: number;
    readonly seed: string;
    readonly negative: string;
    // Added with the Cinema camera and voice (ADR-0175); a draft saved before them reads back without.
    readonly voice?: string;
    readonly audioSeconds?: string;
    readonly cinemaOn?: boolean;
    readonly cinema?: Cinema;
    // The Character panel (ADR-0176): on or off, and the traits chosen.
    readonly characterOn?: boolean;
    readonly character?: Picks;
    // Seamless loop (m3c); a draft saved before it reads back as off.
    readonly loop?: boolean;
}

// A saved draft is read back only if it is well formed and for this model. Files and keys are never saved: a file
// picked on the phone is uploaded again, so nothing private sits in the draft but the words.
export function parseDraft(raw: unknown, modelId: string): CreateDraft | null {
    if (!raw || typeof raw !== 'object') return null;
    const d = raw as Partial<CreateDraft>;
    if (d.v !== SAVED_DRAFT_VERSION || d.modelId !== modelId) return null;
    if (typeof d.prompt !== 'string' || typeof d.seed !== 'string' || typeof d.negative !== 'string' || typeof d.count !== 'number') return null;
    if (d.prompt.length > GENERATION_PROMPT_MAX) return null;
    return {
        v: SAVED_DRAFT_VERSION,
        modelId,
        prompt: d.prompt,
        duration: typeof d.duration === 'number' ? d.duration : null,
        aspect: typeof d.aspect === 'string' ? d.aspect : null,
        count: d.count,
        seed: d.seed.slice(0, 10),
        negative: d.negative.slice(0, NEGATIVE_MAX),
        voice: typeof d.voice === 'string' ? d.voice.slice(0, VOICE_MAX) : '',
        audioSeconds: typeof d.audioSeconds === 'string' ? d.audioSeconds.slice(0, 4) : '',
        cinemaOn: d.cinemaOn === true,
        cinema: sanitizeCinema(d.cinema),
        characterOn: d.characterOn === true,
        character: sanitizePicks(d.character),
        loop: d.loop === true,
    };
}

export const draftIsEmpty = (d: Pick<CreateDraft, 'prompt' | 'seed' | 'negative' | 'voice'>): boolean => !d.prompt.trim() && !d.seed && !d.negative.trim() && !d.voice?.trim();
