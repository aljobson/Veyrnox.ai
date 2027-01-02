import { billableSeconds } from '../../../lib/veoLiteDuration.js';
import { IMAGE_TEMPLATE_MODELS } from './imageTemplateModels.js';
import { templateRoute } from '../../../lib/templateRoute.js';
import { internalModelId } from '../../../lib/publicModelIds.js';
import { VIDEO_THEME_IDS } from './videoTemplateThemes.js';
// Veyrnox.ai data constants — source of truth: platform_model.xlsx / handoff README
// Do not drift these numbers. Credit costs & plan prices are contractual.

// Active gateway catalog — kept in lockstep with fal rows exposed by
// /api/v1/generations and (once shipped) GET /api/v1/catalog.
// `durations` mirrors what GET /api/catalog derives from each model's
// capability record: only the wan and kling families can be asked for a 10s
// clip, so only they may be sold one. Keep these in step with
// lib/modelCapabilities.js — the fallback renders the same picker the live
// catalog does (tests/modelCapabilities.test.mjs checks it).
export const MODELS = [
  { id: 'wan-2.5-kie',        name: 'Wan 2.5',             credits: 180, tag: 'Recommended', preselected: true, kind: 'video', durations: [5, 10], aspects: ['16:9', '9:16', '1:1'] },
  { id: 'kling-2.6-pro-kie',  name: 'Kling 2.6 Pro',       credits: 83,                                         kind: 'video', durations: [5, 10], aspects: ['16:9', '9:16', '1:1'] },
  { id: 'kling-3.0-i2v',      name: 'Kling 3.0 · I2V',     credits: 135,                                         kind: 'video', durations: [5, 10], media: { image: { required: true }, endImage: { required: false } } },
  { id: 'kling-3.0-standard-i2v', staged: true, name: 'Kling 3.0 Standard · I2V', credits: 105, kind: 'video', durations: [5, 10], media: { image: { required: true }, endImage: { required: false } } },
  { id: 'swap-recast', staged: true, name: 'Swap · Pro', credits: 134, kind: 'video', durations: [5], media: { video: { required: true, maxSeconds: 10 }, image: { required: true } } },
  { id: 'swap-quick', staged: true, name: 'Swap · Quick', credits: 67, kind: 'video', durations: [5], media: { video: { required: true, maxSeconds: 10 }, image: { required: true } } },
  { id: 'kling-o1-reference', staged: true, name: 'Kling O1 · Reference', credits: 203, kind: 'video', durations: [5, 10], media: { video: { required: true, maxSeconds: 10 }, image: { required: true } } },
  { id: 'seedance-2.0-photo-kie', staged: true, name: 'Seedance 2.0 · Photo', credits: 317, kind: 'video', durations: [5, 10], aspects: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'], media: { image: { required: true } } },
  { id: 'seedance-2.0-reference', staged: true, name: 'Seedance 2.0 · Reference', credits: 290, kind: 'video', durations: [5], media: { image: { required: true, maxFiles: 9 } } },
  { id: 'seedance-2.0-fast',  name: 'Seedance 2.0 Fast',   credits: 101,                                         kind: 'video', durations: [5], aspects: ['16:9', '9:16'] },
  { id: 'kling-avatar-v2',    name: 'Kling AI Avatar',     credits: 98,  tag: 'New',                            kind: 'video', durations: [5], media: { image: { required: true }, audio: { required: true, maxSeconds: 10 } } },
  { id: 'latentsync', staged: true, name: 'LatentSync',     credits: 12,  tag: 'New',                            kind: 'video', durations: [5], media: { video: { required: true, maxSeconds: 40 }, audio: { required: true, maxSeconds: 40 } } },
  { id: 'hailuo-02-kie',      name: 'MiniMax Hailuo 02',   credits: 47,                                         kind: 'video', durations: [5], presentation: { durationByOption: { 5: '6' } } },
  { id: 'veo-3.1-kie', staged: true, name: 'Veo 3.1',             credits: 338,  tag: 'Premium',    kind: 'video', durations: [5], presentation: { fixedDurationLabel: '8s', resolutionLabel: '720p' } },
  { id: 'veo-3.1-fast-kie', staged: true, name: 'Veo 3.1 Fast',        credits: 45,                                         kind: 'video', durations: [5], presentation: { fixedDurationLabel: '8s', resolutionLabel: '720p' } },
  { id: 'veo-3.1-lite-kie',   name: 'Veo 3.1 Lite',        credits: 23,                                         kind: 'video', durations: [5], presentation: { fixedDurationLabel: '8s', resolutionLabel: '720p' } },
  { id: 'muse-video-2',       name: 'Muse Video 2.0',      credits: 23,                                         kind: 'video', durations: [5], aspects: ['16:9', '9:16', '1:1', '4:3', '3:4', 'auto'], presentation: { resolutionLabel: '720p' } },
  { id: 'nano-banana-pro-grsai', name: 'Nano Banana Pro',    credits: 12,  tag: 'New',                            kind: 'image', durations: [5] },
  { id: 'nano-banana-pro-edit', staged: true, name: 'Nano Banana Pro Edit', credits: 47,                                      kind: 'image', durations: [5] },
  { id: 'nano-banana-kie',    name: 'Nano Banana',         credits: 5,                                         kind: 'image', durations: [5] },
  { id: 'flux-2-pro',         name: 'Flux.2 [pro]',        credits: 8,                                          kind: 'image', durations: [5] },
  { id: 'seedream-4',         name: 'Seedream 4',          credits: 5,                                          kind: 'image', durations: [5] },
  { id: 'topaz-upscale',      name: 'Topaz Upscale 2x',    credits: 25,                                          kind: 'image', durations: [5] },
  { id: 'bria-bg-remove',     name: 'Background Removal',  credits: 13,                                          kind: 'image', durations: [5] },
  { id: 'background-remove-fast', name: 'Background Removal Fast', credits: 1, tag: 'New',                      kind: 'image', durations: [5] },
  { id: 'upscale-2x-clean',   name: 'Upscale 2x Clean',    credits: 5,   tag: 'New',                            kind: 'image', durations: [5] },
  { id: 'bria-expand',        name: 'Bria Expand',         credits: 13,                                          kind: 'image', durations: [5] },
  { id: 'ace-step',           name: 'ACE Step',            credits: 18,                                          kind: 'audio', durations: [5], durationInput: { type: 'int', min: 5, max: 60, default: 60 } },
  { id: 'ace-step-1.5',       name: 'ACE-Step 1.5',        credits: 18,                                         kind: 'audio', durations: [5], presentation: { fixedDurationLabel: '60s' } },
  { id: 'suno-sounds',        name: 'Suno Sound Effects', credits: 4,   tag: 'New',                             kind: 'audio', durations: [5], presentation: { fixedDurationLabel: 'about 8s' } },
];

// 10s video = exactly 2x credits. Non-negotiable.
export const COST_MULTIPLIER_10S = 2;

// Same rule the server debits by (app/api/v1/generations): one catalog
// unit per started 5 seconds, so 5s = 1x, 10s = 2x, 15s = 3x.
export const VIDEO_UNIT_SECONDS = 5;
export function clipCredits(unitCredits, seconds, modelId) {
  return unitCredits * Math.ceil(billableSeconds(modelId, Number(seconds) || VIDEO_UNIT_SECONDS) / VIDEO_UNIT_SECONDS);
}

/**
 * Collapse a `model_catalog.modality` to the coarse bucket the UI branches
 * on. The catalog is fine-grained ('text-to-video', 'image-to-video',
 * 'text-to-image', 'text-to-audio'); MODELS above is coarse, so every live
 * catalog read has to pass through here or the live and fallback paths
 * disagree — which is how the 10s video multiplier went missing once
 * already.
 *
 * Video is tested first on purpose: 'image-to-video' contains both words,
 * and it is a video. The default is the non-video bucket, so a modality we
 * have never seen can never accidentally earn the 10s price multiplier.
 */
export function kindOf(modality) {
  const m = String(modality || '').toLowerCase();
  if (m.includes('video')) return 'video';
  if (/audio|speech|tts|music/.test(m)) return 'audio';
  return 'image';
}

// Annual discounts mirror Higgsfield's structural shape (30% / 20% / 23%).
// Prices are Veyrnox's own — the shape is what's borrowed.


// The template catalog lives in templates.js and is NOT re-exported here: this
// file is imported by the nav, search, pricing and credits, and re-exporting
// the catalog shipped about 1.5 MB of template data to every page.
// Import PRESETS, templateById and the rest from './templates.js' where needed.

/** The template's own page, where its prompt and inputs are shown before use. */
// The first filter row is deliberately concise; the gallery can disclose the
// complete category catalog in place without hiding choices in a scroll rail.
// The video themes are always shown: they are how the video gallery is organised (videoTemplateThemes.js).
export const QUICK_PRESET_CATEGORIES = ['ALL', 'NEW', 'POPULAR', ...VIDEO_THEME_IDS, 'YOUR PHOTO', 'PRODUCTS', 'STORIES'];

export function templateHref(preset) {
  return `/presets/${encodeURIComponent(preset.id)}`;
}

// Preset names are stored upper-case for the studio's chips. Shown as a title
// they read better in title case, except for the acronyms they contain.
const PRESET_ACRONYMS = new Set(['CCTV', 'UGC', 'VFX', 'AI']);
const PRESET_SMALL_WORDS = new Set(['A', 'AN', 'AND', 'OF', 'THE', 'TO']);
export function presetTitle(name) {
  return String(name || '')
    .split(/(\s+)/)
    .map((w, i) => (PRESET_ACRONYMS.has(w) ? w
      : i > 0 && PRESET_SMALL_WORDS.has(w) ? w.toLowerCase()
      : w.charAt(0) + w.slice(1).toLowerCase()))
    .join('');
}

/**
 * PRESETS carry a model display name ("Wan 2.5"), the catalog carries ids
 * ("wan-2.5"). A preset card needs the id to preselect anything, so map it
 * here where both lists live. Returns null when the name has drifted — the
 * caller then links without a model rather than preselecting a wrong one.
 */
export function modelIdForName(name) {
  if (!name) return null;
  const want = String(name).trim().toLowerCase();
  const hit = MODELS.find((m) => m.name.toLowerCase() === want);
  return hit ? hit.id : null;
}

/** Human-readable fallback for a routed catalog id when its live row is absent. */
export function modelNameForId(id) {
  return MODELS.find((model) => model.id === id)?.name || null;
}

/** Route public model links to the workspace that owns that type of creation. */
export function modelWorkspaceHref(model) {
  const id = internalModelId(model?.id) || model?.id;
  const kind = model?.kind || kindOf(model?.modality);
  if (kind !== 'audio') return `/app/create?model=${encodeURIComponent(id)}`;
  if (id === 'ace-step' || id === 'ace-step-1.5') return '/app/music/create';
  if (id === 'suno-sounds') return '/app/music/sounds';
  if (id === 'elevenlabs-dialogue' || id === 'elevenlabs-dialogue-kie') return '/app/dialogue';
  if (id === 'qwen3-tts' || id === 'minimax-speech-2.6-hd') return '/app/text-to-speech';
  if (id === 'qwen3-own-voice') return '/app/my-voice';
  return '/app/audio';
}

/**
 * Studio link for a preset: the model it is wired to (when that model is still
 * in the catalog) plus the preset id, so Create records which card sent the
 * user. Cards link to templateHref; an unresolved model stays on that detail page.
 */
export const templateModelId = (preset, referenceCount) => preset?.kind === 'image'
  ? (IMAGE_TEMPLATE_MODELS.includes(internalModelId(preset.model)) ? internalModelId(preset.model) : null)
  : templateRoute(preset, modelIdForName(preset?.model), referenceCount).modelId;

export function presetHref(preset, durationSeconds = preset.durationSeconds, extras = {}) {
  if (extras.templateClip) return templateHref(preset);
  const modelId = extras.model || templateModelId(preset);
  if (!modelId) return templateHref(preset);
  return `/app/create?model=${encodeURIComponent(modelId)}&preset=${encodeURIComponent(preset.id)}${preset.kind !== 'image' && durationSeconds ? `&duration=${encodeURIComponent(durationSeconds)}s` : ''}${extras.aspect ? `&aspect=${encodeURIComponent(extras.aspect)}` : ''}`;
}

/**
 * The credits a preset is quoted at, anywhere it is shown. The live catalog is normative for prices
 * (CLAUDE.md), and the landing page already resolves its other tiles through
 * it, so a re-priced row must not be quoted at the old constant here. Falls
 * back to the preset's own figure when the catalog is missing, the model has
 * drifted out of it, or the row carries no numeric price.
 */
export function presetCredits(preset, catalog, durationSeconds = preset.durationSeconds) {
  const id = templateModelId(preset);
  const row = id && Array.isArray(catalog) ? catalog.find((m) => m.id === id) : null;
  if (preset.kind === 'image') return typeof row?.credits === 'number' ? row.credits : null;
  const unit = row && typeof row.credits === 'number' ? row.credits : (id !== modelIdForName(preset.model) ? MODELS.find(m => m.id === id)?.credits : preset.credits);
  return durationSeconds ? clipCredits(unit, durationSeconds, id) : unit;
}

// Every ratio a model's provider contract can declare, most used first. A model still offers only the ones it declares.
export const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '5:4', '4:5', '21:9'];

/** The same aspect choices Create exposes: only values declared by the provider contract. */
export function modelAspectRatios(model) {
  if (!model) return [];
  if (!Array.isArray(model.aspects)) return [];
  const shapes = ASPECT_RATIOS.filter(aspect => model.aspects.includes(aspect));
  return model.kind === 'video' && model.aspects.includes('auto') ? [...shapes, 'auto'] : shapes;
}
export const RESOLUTIONS = ['1K', '2K', '4K'];

// ─── Landing-page content ────────────────────────────────────────────────
// Ponytail: hand-authored copy — swap for CMS later. Veyrnox voice: honesty first.

// Where support mail goes — the footer Contact row and the floating contact
// button both read it, so there is one address to change.
export const SUPPORT_EMAIL = 'legal@veyrnox.com';

// The public bar answers the visitor's first question: what job can I do?
// Deeper product and reference destinations remain together under More.
// `group` titles the column an entry sits in when the header menu opens as
// a grouped panel; the list order is unchanged.
// The logo is the Home link. A `/#…` entry is a section of the home page;
// from any other page it opens the home page at that section.
export const PRIMARY_NAV_CATEGORIES = [
  { href: '/models', label: 'Models', group: 'Discover' },
  { href: '/app/create?model=nano-banana-a1', label: 'Create', group: 'Product' },
  { href: '/tools', label: 'Tools', group: 'Product' },
  { href: '/editors', label: 'Editors', group: 'Product' },
  { href: '/publish', label: 'Publish', group: 'Product' },
  { href: '/pricing', label: 'Pricing', group: 'Product' },
];

// An entry with a `studioHref` fronts a public page that sits behind a server
// flag (ODDLINGS_PUBLIC_ENABLED). Components pass it through navHref(): the
// public href once the flag is on, the studio page until then, so the nav never
// links to a page that answers 404.
export function navHref(item, publicPageOpen) {
  return item.studioHref && !publicPageOpen ? item.studioHref : item.href;
}

export const SECONDARY_NAV_CATEGORIES = [
  { href: '/#explore',   label: 'Explore', group: 'Discover' },
  { href: '/oddlings', studioHref: '/app/oddlings', label: 'Oddlings', group: 'Discover' },
  { href: '/models',     label: 'Models', group: 'Discover' },
  { href: '/app/templates', label: 'Templates', group: 'Discover' },
  { href: '/guides',    label: 'Guides', group: 'Learn' },
  { href: '/benchmark', label: 'Benchmark', group: 'Learn' },
  { href: '/mcp',       label: 'MCP', group: 'Build' },
  { href: '/developers', label: 'Developers', group: 'Build' },
  { href: '/app/chat',  label: 'LLM Chat', group: 'Build' },
  { href: '/app/skills', label: 'Studio skills', group: 'Build' },
  { href: '/#faq',       label: 'FAQ', group: 'Learn' },
  { href: '/social-cinema', label: 'Social Cinema', group: 'Discover' },
];

export const NAV_CATEGORIES = [...PRIMARY_NAV_CATEGORIES, ...SECONDARY_NAV_CATEGORIES];

// Every public route, with the blurb search and the 404 page reuse.
export const SITE_PAGES = [
  { href: '/oddlings', studioHref: '/app/oddlings', label: 'Oddlings', description: 'Create funny, repeatable AI characters with distinctive bodies, outfits, hair and movement.' },
  { href: '/social-cinema', label: 'Social Cinema', description: 'Episodic stories, community voting and upcoming series.' },
  { href: '/',                  label: 'Home',               description: 'Credit-metered AI image, video and audio generation.' },
  { href: '/pricing',           label: 'Pricing',            description: 'Every model, every credit price, one balance.' },
  { href: '/benchmark',         label: 'Benchmark',          description: 'Compare creator tools and subscription prices.' },
  { href: '/presets',           label: 'Templates',          description: 'Ready-made looks with their prompt and price up front.' },
  { href: '/editors',           label: 'Editors',            description: 'Video, audio and Smart Cut workflows for media you already own.' },
  { href: '/tools',             label: 'Tools',              description: 'Upscale, cut out, expand, edit and animate your own files.' },
  { href: '/mcp',               label: 'MCP',                description: 'Connect an assistant to Veyrnox.ai models, credits and generations.' },
  { href: '/developers',        label: 'Developers',         description: 'Build with the OAuth-secured Veyrnox.ai API and command-line client.' },
  { href: '/guides',            label: 'Guides',             description: 'Step-by-step answers to the things people do first.' },
  { href: '/app/chat',          label: 'LLM Chat',           description: 'Ask leading AI models, with Web search if you want it, priced before you send.' },
  { href: '/app/create',        label: 'Create',             description: 'The studio: pick a model, see the cost, generate.' },
  { href: '/app/library',       label: 'Library',            description: 'Every generation you have run, successes and refunds.' },
  { href: '/app/credits',       label: 'Credits & billing',  description: 'Your purchased and subscription balances and recent ledger rows.' },
  { href: '/about',             label: 'About',              description: 'Verified company and contact information for Veyrnox Ltd.' },
  { href: '/support',           label: 'Support',            description: 'Email support, and answers about credits, subscriptions and your account.' },
  { href: '/legal/terms',       label: 'Terms of Service',   description: 'The contract between you and Veyrnox Ltd.' },
  { href: '/legal/privacy',     label: 'Privacy Policy',     description: 'What we process, why, and for how long.' },
  { href: '/legal/gdpr',        label: 'GDPR & Data Rights', description: 'Access, export and deletion requests.' },
  { href: '/legal/refund',      label: 'Refund Policy',      description: 'When credits come back to your balance.' },
  { href: '/legal/cinema-content', label: 'Cinema Content Policy', description: 'Publication, audience labels and safety checks for AI Social Streaming.' },
  { href: '/design-system',     label: 'Design system',      description: 'Colour, type and component reference.' },
];

// Featured hero cards — 5 wide, each opens a model or the preset gallery.
// Real active-catalog rows only. No Cinema Studio, no MCP·CLI (those live in
// a separate product, not here).
export const FEATURE_CARDS = [
  { key: 'nano-banana-kie',
    kicker: 'Nano Banana',
    title: 'Photoreal stills, priced up front.',
    body: 'Photoreal images for product shots and stills, at 5 credits each.',
    cta: 'Open Nano Banana',
    href: '/app/create?model=nano-banana-a1',
    bg: 'linear-gradient(160deg,#2b1a0a 0%,#7a4a1e 60%,#f0b060 100%)' },
  { key: 'ace-step',
    modelId: 'ace-step',
    kicker: 'ACE Step',
    title: 'Music, priced up front.',
    body: 'Start a song in Music on the same credit balance. See the price before you spend.',
    cta: 'Open Music',
    href: '/app/music/create',
    bg: 'linear-gradient(135deg,#08120b 0%,#0e3a1e 55%,#2ea258 100%)' },
  { key: 'veo-3.1-lite',
    kicker: 'Veo 3.1 Lite',
    title: 'Cinematic video, cost visible.',
    body: '8 seconds of 720p video for 23 credits, priced on the button.',
    cta: 'Open Veo',
    href: '/app/create?model=veo-3.1-lite-a1',
    bg: 'linear-gradient(135deg,#1b0632 0%,#5a0e6a 55%,#e4318f 100%)' },
  { key: 'muse-video-2',
    kicker: 'Muse Video 2.0',
    title: 'Cinematic video, priced up front.',
    body: '5 seconds of 720p video with sound for 23 credits, priced on the button before you press it.',
    cta: 'Open Muse',
    href: '/app/create?model=muse-video-2',
    bg: 'linear-gradient(135deg,#0a1a2c 0%,#144a7a 55%,#3ec1e8 100%)' },
  { key: 'presets',
    kicker: 'Presets',
    title: 'One-tap looks. Exact prices.',
    body: 'Curated looks wired to a model and a prompt, each showing its credit cost. Browse free, generate on-tap.',
    cta: 'Browse presets',
    href: '/presets',
    bg: 'linear-gradient(135deg,#0e0620 0%,#3a0e6a 55%,#8b46e4 100%)' },
];

// The home page is a concise sampler; exhaustive catalogs live on their
// dedicated routes and remain linked beside each sample.
export const LANDING_TEMPLATE_LIMIT = 8;
export const LANDING_MODEL_LIMIT = 4;
export const AFFORDABLE_START_MODEL_ID = 'nano-banana-kie';


// FAQ — 10 Qs. Hedged where legal/policy is still in flight.
export const FAQ = [
  { q: 'What is Veyrnox.ai?',
    a: 'Veyrnox.ai is a credit-metered AI image, video and audio generation gateway. One balance across the whole catalog, price visible on the button, refund on failure.' },
  { q: 'Which models can I run?',
    a: 'Image, video, audio and speech models, all on one balance. The live list, with every price, is on Pricing.',
    link: { label: 'Pricing', href: '/pricing' } },
  { q: 'How do credits work?',
    a: 'Every generation names its cost on the button before you press it. Credits debit at submit. If the job fails at any point the credits return to your balance automatically.' },
  { q: 'Do I need to pay before generating?',
    a: 'Yes. New accounts receive no free generation credits. Choose a paid plan or buy credits before your first generation.' },
  { q: 'What happens if a generation fails?',
    a: 'Automatic refund, ledger-backed. Provider safety rejects, provider timeouts and model errors all refund. Failed rows still show in your Library so you can retry.' },
  { q: 'Can I use the output commercially?',
    a: 'Yes, within limits. Section 4 of our Terms allows personal and commercial use of generated outputs, subject to those Terms and the licence of the model provider you used. Licences vary by model and provider, so check the current provider terms before publishing or selling an output.',
    link: { label: 'See our Terms of Service', href: '/legal/terms' } },
  { q: 'How do I exercise my data rights?',
    a: 'Access, export and deletion requests go through the Data Rights page.',
    link: { label: 'Data Rights', href: '/legal/gdpr' } },
  { q: 'Are outputs watermarked or signed?',
    a: 'Not today. We do not attach content credentials to generated files. Outputs are AI-generated, and where a platform or the law asks you to label them as such, that is on you for now. We will update this answer when signing ships.' },
  { q: 'Are there rate limits?',
    a: '10 generations per 60 seconds per account. If you hit it, the API returns 429 with a Retry-After header and no credit debit.' },
  { q: 'Do credits expire?',
    a: 'Purchased credit-pack credits never expire. Subscription credits expire at the end of their paid billing cycle and do not roll over.',
    link: { label: 'Refund Policy', href: '/legal/refund' } },
];






// The footer stays a short route directory. The exhaustive model catalog has
// its own page instead of being repeated under every public page.
export const MORE_FEATURES = [
  { group: 'Product',   items: [
    { label: 'Explore', href: '/#explore' },
    { label: 'Pricing', href: '/pricing' },
    { label: 'Benchmark', href: '/benchmark' },
    { label: 'Templates', href: '/presets' },
    { label: 'Tools', href: '/tools' },
    { label: 'Guides', href: '/guides' },
  ] },
  { group: 'Build',     items: [
    { label: 'Models',     href: '/models' },
    { label: 'LLM Chat',   href: '/app/chat' },
    { label: 'MCP',        href: '/mcp' },
    { label: 'Developers', href: '/developers' },
  ] },
  { group: 'Tools',     items: [
    { label: 'Image Generator', href: '/app/create?model=nano-banana-a1' },
    { label: 'Video Generator', href: '/app/create?model=wan-2.5-a1' },
    { label: 'Image-to-Video',  href: '/app/create?model=kling-3.0-i2v' },
    { label: 'Music',           href: '/app/music/create' },
    { label: 'Sound Effects',   href: '/app/music/sounds' },
    { label: 'Text to Speech',  href: '/app/text-to-speech' },
    { label: 'Upscale',         href: '/app/create?model=topaz-upscale' },
    { label: 'Background Removal', href: '/app/create?model=bria-bg-remove' },
  ] },
  // Items are either a plain string (a label, rendered muted so it does not
  // read as a link) or { label, href } (real route).
  { group: 'Company',   items: [
    { label: 'About',              href: '/about' },
    { label: 'Support',            href: '/support' },
    { label: 'Terms',              href: '/legal/terms' },
    { label: 'Privacy',            href: '/legal/privacy' },
    { label: 'GDPR & Data Rights', href: '/legal/gdpr' },
    { label: 'Refund Policy',      href: '/legal/refund' },
    { label: 'Cinema Content',     href: '/legal/cinema-content' },
    { label: 'Contact',            href: `mailto:${SUPPORT_EMAIL}` },
  ] },
];

export const FOOTER_TAGLINE = 'AI images, video, music and speech. See the price before you create; failed jobs are refunded.';

// A function, not a constant. `new Date()` at module scope is evaluated once
// per Worker isolate — the footer showed whatever year the bundle happened to
// boot in and would have read 2026 all through 2027.
export function footerStamp() {
  return `© ${new Date().getFullYear()} Veyrnox Ltd`;
}


// Stamped on the pages that make claims about prices and policy, so a
// visitor can tell how fresh what they are reading is. Bump it when the
// marketing copy or the pricing story changes.
export const SITE_UPDATED = '2026-10-24';


// Shelf cards print the modality underneath the name, so the parenthetical in
// a catalog name ("Kling 3.0 (image-to-video)") is redundant for display.
export function shelfName(name) {
  return String(name || '').replace(/\s*\([^()]*\)\s*$/, '');
}

// Two rows can share a name once the parenthetical is gone: "Nano Banana Pro
// Edit" is sold at 10 cr and, from another provider, at 2 cr. A list that
// prints both keeps the full name on the ones that collide, so no two rows
// read the same. Returns the naming function for that list.
export function distinctShelfNames(rows) {
  const count = new Map();
  for (const m of rows) count.set(shelfName(m.name), (count.get(shelfName(m.name)) || 0) + 1);
  return (m) => (count.get(shelfName(m.name)) > 1 ? String(m.name || '') : shelfName(m.name));
}

// Which catalog rows the public surfaces may advertise.
//
// The landing shelf and site search list the live catalog, but the picker in
// app/create does not sell every active row, and a shelf that offers what the
// picker hides sends a visitor looking for a product that is not there (audit
// 2026-09-23, finding 12: "Auto Short" was priced at 110 credits on the
// landing page while the picker kept it behind a flag).
//
// Three kinds of row are held back:
//   - edit tools (Clip Editor) — they act on Library files, not on a prompt,
//     so they belong in the Library, not on a shelf of models.
//   - topic rows (Auto Short) — Create offers them (UAT 2026-12-21 C-13), but
//     they have no /models page (B-1), so a shelf entry would link nowhere.
//   - plan rows (the video agent, ADR-0074) — bought from an approved plan on
//     its own page (app/video-agent), never from a prompt in the picker.
//
// Takes a capability record: `capabilityFor(row.provider_endpoint)` on the
// server, or the `capabilities` GET /api/catalog attaches to each row.
export function isShelfModel(capabilities) {
  const inputs = (capabilities && capabilities.inputs) || {};
  return !(capabilities && (capabilities.edit || capabilities.outputStems)) && !inputs.clips && !inputs.topic && !inputs.plan_id;
}

// A public catalog row with a /models/<id> page: a shelf model, or an ungated
// file tool that outputs stems. middleware.js answers the rest with a real 404
// through lib/modelDetailPages.js, which tests/modelDetailPages.test.mjs keeps in step.
export function hasModelDetailPage(model) {
  const caps = (model && model.capabilities) || {};
  return isShelfModel(caps) || !!(!model.gated && caps.outputStems && !caps.edit
    && !caps.inputs?.clips && !caps.inputs?.topic && !caps.inputs?.plan_id);
}
