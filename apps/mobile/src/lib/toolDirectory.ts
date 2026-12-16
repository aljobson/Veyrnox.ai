import { t } from './i18n';
import { type CatalogModel } from './media';
import { slotsFor } from './sources';

// ADR-0221: the web's /tools page (app/veyrnox/_lib/tools.js) on the phone: models that work on a file you already
// have, grouped by the job they do. Which models exist, what they cost and what they need come from the live catalog;
// only the task names, blurbs and the order live here. __tests__/toolDirectory.test.ts reads the web file and fails if
// the tasks, their order or their models differ, except the ids in PHONE_ONLY below.

// Models the phone lists before the web does. None at present.
export const PHONE_ONLY: readonly string[] = [];

export interface ToolTask {
    readonly key: string;
    readonly label: string;
    readonly blurb: string;
    readonly ids: readonly string[];
}

export const TOOL_TASKS: readonly ToolTask[] = [
    { key: 'upscale', label: t('toolDirectory.upscale'), blurb: t('toolDirectory.makeanimagelargerandsharper'), ids: ['topaz-upscale', 'upscale-2x-clean'] },
    { key: 'background', label: t('toolDirectory.removebackground'), blurb: t('toolDirectory.cutthesubjectoutofaphoto'), ids: ['bria-bg-remove', 'background-remove-fast'] },
    { key: 'expand', label: t('toolDirectory.expand'), blurb: t('toolDirectory.extendanimagebeyonditsedges'), ids: ['bria-expand'] },
    { key: 'edit', label: t('toolDirectory.editwithaprompt'), blurb: t('toolDirectory.changeanimagebydescribingthechange'), ids: ['nano-banana-pro-edit', 'nano-banana-pro-edit-grsai'] },
    { key: 'audio-separation', label: t('toolDirectory.separatevocalsandinstruments'), blurb: t('toolDirectory.splityourownaudiointosixseparate'), ids: ['demucs-stems'] },
    { key: 'video-sound', label: t('toolDirectory.addsoundtoavideo'), blurb: t('toolDirectory.generatesoundthatfitsashortclip'), ids: ['mmaudio-v2-video'] },
    { key: 'video-upscale', label: t('toolDirectory.upscalevideo'), blurb: t('toolDirectory.makeashortcliplargerandsharper'), ids: ['topaz-upscale-video'] },
];

export const TOOL_DIRECTORY_EXCLUDED_IDS: ReadonlySet<string> = new Set([
    'kling-3.0-i2v', 'kling-3.0-standard-i2v', 'kling-3.0-i2v-kie',
    'kling-avatar-v2', 'latentsync',
]);

export const DEFAULT_CREATE_EXCLUDED_IDS: ReadonlySet<string> = new Set([
    ...TOOL_TASKS.flatMap((task) => task.ids),
    'kling-avatar-v2', 'latentsync',
]);

// Single-purpose utility tools (background removal, upscaling, expand, stems, sound pass, avatar/lipsync) must never be
// auto-selected when attaching a reference photo in Create; prompt-driven image editors (`edit`) stay eligible.
export const AUTO_ATTACH_EXCLUDED_IDS: ReadonlySet<string> = new Set([
    ...TOOL_TASKS.filter((task) => task.key !== 'edit').flatMap((task) => task.ids),
    'kling-avatar-v2', 'latentsync',
]);

const OTHER: Omit<ToolTask, 'ids'> = { key: 'other', label: t('toolDirectory.moretools'), blurb: t('toolDirectory.othermodelsthatstartfromyourown') };

const SLOT_WORDS: Readonly<Record<string, string>> = { image: t('toolDirectory.imageInput'), video: t('toolDirectory.videoInput'), audio: t('toolDirectory.audioInput') };

type Media = Record<string, { readonly required?: boolean } | undefined>;
const mediaOf = (m: CatalogModel): Media => (m.capabilities?.media ?? {}) as Media;

// True for a model that cannot run without an upload.
export const isTool = (m: CatalogModel): boolean => Object.values(mediaOf(m)).some((spec) => spec?.required);

// Input-first entry points use this to show only tools that accept the file the person chose to start with.
export const requiresSource = (m: CatalogModel, source: 'image' | 'video' | 'audio'): boolean => mediaOf(m)[source]?.required === true;

// "an image and audio": the uploads a tool requires, in words.
export function toolNeeds(m: CatalogModel): string {
    const slots = Object.entries(mediaOf(m))
        .filter(([, spec]) => spec?.required)
        .map(([slot]) => SLOT_WORDS[slot] ?? slot);
    return slots.reduce((joined, slot) => (joined ? t('toolDirectory.joinInputs', { first: joined, next: slot }) : slot), '');
}

export interface ToolGroup {
    readonly key: string;
    readonly label: string;
    readonly blurb: string;
    readonly tools: readonly CatalogModel[];
}

export interface GuidedToolTask {
    readonly id: string;
    readonly title: string;
    readonly blurb: string;
    readonly modelIds: readonly string[];
    readonly needs: string;
    readonly prompt: string;
}

export const GUIDED_TOOLS: readonly GuidedToolTask[] = [
    {
        id: 'professional-headshot', title: t('tools.guided.professionalHeadshot.title'), blurb: t('tools.guided.professionalHeadshot.blurb'),
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: t('tools.guided.professionalHeadshot.needs'), prompt: t('tools.guided.professionalHeadshot.prompt'),
    },
    {
        id: 'background-changer', title: t('tools.guided.backgroundChanger.title'), blurb: t('tools.guided.backgroundChanger.blurb'),
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: t('tools.guided.backgroundChanger.needs'), prompt: t('tools.guided.backgroundChanger.prompt'),
    },
    {
        id: 'image-colorizer', title: t('tools.guided.imageColorizer.title'), blurb: t('tools.guided.imageColorizer.blurb'),
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: t('tools.guided.imageColorizer.needs'), prompt: t('tools.guided.imageColorizer.prompt'),
    },
    {
        id: 'owned-overlay-cleanup', title: t('tools.guided.ownedOverlayCleanup.title'), blurb: t('tools.guided.ownedOverlayCleanup.blurb'),
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: t('tools.guided.ownedOverlayCleanup.needs'), prompt: t('tools.guided.ownedOverlayCleanup.prompt'),
    },
];

export const DIRECT_TOOLS = [
    { id: 'ai-character', title: t('tools.guided.aiCharacter.title'), blurb: t('tools.guided.aiCharacter.blurb'), needs: t('tools.guided.aiCharacter.needs'), href: '/oddlings', price: t('tools.guided.livePrice') },
    { id: 'image-motion', title: t('tools.guided.imageMotion.title'), blurb: t('tools.guided.imageMotion.blurb'), needs: t('tools.guided.imageMotion.needs'), href: '/create/tools?source=image&mode=photo', price: t('tools.guided.livePrice') },
    { id: 'video-enhancer', title: t('tools.guided.videoEnhancer.title'), blurb: t('tools.guided.videoEnhancer.blurb'), needs: t('tools.guided.videoEnhancer.needs'), href: '/edit', price: t('agentStudios.freePreview') },
] as const;

export function guidedTools(models: readonly CatalogModel[]): readonly (GuidedToolTask & { readonly model: CatalogModel })[] {
    return GUIDED_TOOLS.flatMap((tool) => {
        const model = tool.modelIds.map((id) => models.find((item) => item.id === id && !item.gated)).find(Boolean);
        return model ? [{ ...tool, model }] : [];
    });
}

// Non-empty groups in TOOL_TASKS order. A tool the table does not name still shows under "More tools", unless its
// journey is explicitly owned by Make Video or Audio Performance.
export function toolGroups(models: readonly CatalogModel[], includeOptional = false): ToolGroup[] {
    const tools = (includeOptional ? models.filter(m => !m.gated) : models.filter(isTool))
        .filter((model) => !TOOL_DIRECTORY_EXCLUDED_IDS.has(model.id));
    const named = new Set(TOOL_TASKS.flatMap((t) => t.ids));
    const groups: ToolGroup[] = TOOL_TASKS.map((t) => ({ key: t.key, label: t.label, blurb: t.blurb, tools: tools.filter((m) => t.ids.includes(m.id)) }));
    groups.push({ ...OTHER, tools: tools.filter((m) => !named.has(m.id)) });
    return groups.filter((g) => g.tools.length > 0);
}

// Two rows of one task can carry the same public name (the catalog hides the supplier). This gives each such row a
// short qualifier from its own catalog data: output size, sound, and, when those match, which one costs less.
export function toolQualifiers(tools: readonly CatalogModel[]): ReadonlyMap<string, string> {
    const out = new Map<string, string>();
    const byName = new Map<string, CatalogModel[]>();
    for (const m of tools) byName.set(m.name, [...(byName.get(m.name) ?? []), m]);
    for (const same of byName.values()) {
        if (same.length < 2) continue;
        const traits = same.map((m) => {
            const shown = m.capabilities?.presentation;
            const words: string[] = [];
            if (shown?.resolutionLabel) words.push(shown.resolutionLabel);
            if (shown?.audioIncluded === true) words.push(t('toolDirectory.withSound'));
            if (shown?.audioIncluded === false) words.push(t('toolDirectory.noSound'));
            return words.join(' · ');
        });
        const traitsDiffer = new Set(traits).size === same.length;
        const cheapest = Math.min(...same.map((m) => m.credits));
        const cheapestCount = same.filter((m) => m.credits === cheapest).length;
        same.forEach((m, i) => {
            const words = traits[i] ? [traits[i]] : [];
            if (!traitsDiffer && m.bestValue) words.push(t('toolDirectory.bestValue'));
            else if (!traitsDiffer && cheapestCount === 1 && m.credits === cheapest) words.push(t('toolDirectory.lowerPrice'));
            if (words.length) out.set(m.id, words.join(' · '));
        });
    }
    return out;
}

export function inputTools(models: readonly CatalogModel[], source: 'image' | 'video' | 'audio' | null, mode?: string): CatalogModel[] {
    if (mode === 'reference') return models.filter(m => !m.gated && slotsFor(m).some(s => s.kind === source));
    return source ? models.filter(m => requiresSource(m, source)) : [...models];
}
