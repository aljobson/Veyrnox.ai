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
        id: 'professional-headshot', title: 'Professional headshot', blurb: 'Polish a permitted adult portrait while preserving identity.',
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'a permitted adult portrait',
        prompt: 'Create a polished professional headshot from this permitted adult portrait. Preserve the person’s identity, facial proportions, skin texture, hair, and age. Use natural studio lighting, a clean neutral background, realistic wardrobe, and an honest photographic finish.',
    },
    {
        id: 'background-changer', title: 'Background changer', blurb: 'Replace the setting without changing the subject.',
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'an image and a new setting',
        prompt: 'Replace the background with a setting I describe. Preserve the main subject, identity, pose, product details, framing, and edge quality. Match lighting direction, colour spill, depth of field, shadows, and perspective so the edit remains believable.',
    },
    {
        id: 'image-colorizer', title: 'Image colorizer', blurb: 'Add restrained, plausible colour to a black-and-white image.',
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'a black-and-white image you may edit',
        prompt: 'Colorize this black-and-white image with restrained, historically and physically plausible colour. Preserve every person, object, texture, mark, crop, and tonal relationship. Do not beautify faces, replace details, or invent text.',
    },
    {
        id: 'owned-overlay-cleanup', title: 'Owned overlay cleanup', blurb: 'Remove an overlay from work you own or may alter.',
        modelIds: ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'], needs: 'an image you own or have permission to alter',
        prompt: 'Remove only the visible overlay or watermark that I own or have explicit permission to alter. Reconstruct the covered area consistently with the surrounding image. Preserve all other content, people, products, framing, and text exactly.',
    },
];

export const DIRECT_TOOLS = [
    { id: 'ai-character', title: 'AI character', blurb: 'Create an original character and keep its look consistent.', needs: 'an original character brief', href: '/oddlings', price: 'Live price inside' },
    { id: 'image-motion', title: 'Image motion', blurb: 'Choose a live image-to-video model for an owned still.', needs: 'an image and motion direction', href: '/create/tools?source=image&mode=photo', price: 'Live price inside' },
    { id: 'video-enhancer', title: 'Video enhancer', blurb: 'Preview and refine a short clip in the mobile editor.', needs: 'a short video', href: '/edit', price: 'Free preview' },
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
