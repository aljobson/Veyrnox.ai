import { appRuntimeFlag } from './appRuntime.js';
import { templatePromptPlaceholder } from './templatePromptPlaceholder.js';
export * from './templatePromptPlaceholder.js';
/**
 * Private video-template prompts (ADR-0351 amendment 23).
 *
 * With the APP_RUNTIME_FLAGS key `templatePromptsPrivate` on, the public template routes and the /presets/:id page data stop carrying
 * a video template's prompt text. In its place they carry a placeholder that names the template. Clients treat it as the template's
 * own unedited prompt (they compare it for equality and never read it); the generations route swaps the real text in on the server.
 * Light on purpose: web, mobile and the Worker all import it.
 */
export const TEMPLATE_PROMPT_PRIVATE_KEY = 'templatePromptsPrivate';

/** Absent or anything but a literal true is off, so every public answer is what it was before the key existed. */
export const templatePromptsPrivate = (env = process.env) => appRuntimeFlag(TEMPLATE_PROMPT_PRIVATE_KEY, env);

const placeholderFor = (id, value) => (typeof value === 'string' && value ? templatePromptPlaceholder(id) : value);

/**
 * One public video template without prompt text or excerpts. Empty hint arrays prevent older clients from extracting
 * hints from the placeholder; all other contract metadata stays available.
 */
export function withoutPromptText(template) {
    if (!template || typeof template !== 'object') return template;
    const { id } = template;
    const out = { ...template, promptPrivate: true };
    if ('prompt' in out) out.prompt = placeholderFor(id, out.prompt);
    if ('sourcePrompt' in out) out.sourcePrompt = placeholderFor(id, out.sourcePrompt);
    if (out.fidelity && typeof out.fidelity === 'object') {
        const f = out.fidelity;
        out.fidelity = { ...f, prompt: placeholderFor(id, f.prompt), sourcePrompt: placeholderFor(id, f.sourcePrompt),
            photoHints: [], photoHintsPhone: [] };
        delete out.fidelity.photoPrompt;
    }
    return out;
}
