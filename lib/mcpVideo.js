import { MAX_REFERENCES, multiReferenceEnabled } from './multiReference.mjs';
// The two video spending tools of the Veyrnox MCP connector (ADR-0100 amendment 4): create a video, and edit videos the account already owns.
// Like lib/mcpGenerate.js this module only decides WHETHER a request may go ahead. The money still moves through the existing generation
// route (debit, idempotency, rate limit, moderation, source ownership, refund), which is called last and whose refusals pass through unchanged.
//
// There is no per-call or daily credit cap (ADR-0100 amendments 3 and 5). What bounds spend is the balance, the route's rate limit and the
// exact price confirmation: the assistant must show the cost to the user before anything is charged.
import { estimateOrRefusal } from './generationEstimate.js';
import { priceRefusal, routeRefusal } from './mcpPrice.js';
import { CLIP_EDIT_MODEL } from './clipEdit.js';
import { checkSourceUploads } from './mcpUpload.js';

export const MCP_VIDEO_LIMITS = Object.freeze({
    maxSources: MAX_REFERENCES,
});
export const MCP_SOURCE_SLOTS = Object.freeze(['image', 'endImage', 'video', 'audio']);

const refuse = (status, body) => ({ ok: false, status, body });
const defined = (entries) => Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
const isVideo = (model) => typeof model?.modality === 'string' && model.modality.endsWith('video') && model.id !== CLIP_EDIT_MODEL;

/**
 * The ordered reference list the generation route takes: the assistant's uploads first (ADR-0100 amendment 6), then the Library assets.
 * Each carries only its id or key and its slot; the route resolves ownership, bytes and size.
 */
export function mcpReferences(args) {
    return [
        ...(args.source_uploads || []).map(({ key, slot }) => ({ key, slot, origin: 'upload' })),
        ...(args.source_assets || []).map(({ asset_id, slot }) => ({ asset_id, slot, origin: 'asset' })),
    ];
}

/**
 * Start ONE video generation (text-to-video, image-to-video, video-to-video ...).
 * @param args { model_id, prompt, negative_prompt?, aspect_ratio?, duration_seconds?, seed?, source_uploads?: [{key, slot}], source_assets?: [{asset_id, slot}], consent?, confirmed_credits, user_approved, idempotency_key }
 * @param deps { findModel(id), createGeneration(body) }
 */
export async function startMcpVideo(args, deps) {
    const sources = mcpReferences(args);
    if (sources.length > MCP_VIDEO_LIMITS.maxSources) return refuse(400, { error: 'source_asset_invalid', max_sources: MCP_VIDEO_LIMITS.maxSources });
    const uploads = checkSourceUploads(args.source_uploads);
    if (!uploads.ok) return refuse(400, uploads.body);
    // A source is the account's own earlier result, or a file the assistant uploaded for the person. Using one needs the person's AUP
    // attestation, relayed by the assistant (ADR-0100).
    if (sources.length > 0 && args.consent !== true) {
        return refuse(400, { error: 'consent_required', instruction: 'Ask the user to confirm they have the rights to the source media and agree to the acceptable use policy, then pass consent: true.' });
    }
    let model;
    try { model = await deps.findModel(args.model_id); } catch { return refuse(503, { error: 'catalog_unavailable' }); }
    if (!model) return refuse(404, { error: 'model_not_found' });
    if (!isVideo(model)) {
        return refuse(400, { error: 'mcp_video_only', instruction: 'generate_video starts video models only. Use generate_image for images, or edit_video to cut, merge or score finished videos.' });
    }
    const counts = {}, kinds = {};
    for (const ref of sources) {
        const spec = model.capabilities?.media?.[ref.slot];
        const max = multiReferenceEnabled() ? Math.min(3, spec?.maxFiles || 1) : 1;
        const kind = ref.slot === 'endImage' ? 'image' : ref.slot;
        counts[ref.slot] = (counts[ref.slot] || 0) + 1; kinds[kind] = (kinds[kind] || 0) + 1;
        if (!spec || counts[ref.slot] > max || kinds[kind] > 3) return refuse(400, { error: 'source_count_exceeded' });
    }
    const estimate = estimateOrRefusal(model, args.duration_seconds);
    if (!estimate.ok) return estimate;
    const { credits } = estimate;
    const notReady = priceRefusal({ credits, confirmedCredits: args.confirmed_credits, approved: args.user_approved, modelName: model.name });
    if (notReady) return notReady;

    const { response, data } = await deps.createGeneration({
        model_id: args.model_id,
        idempotency_key: args.idempotency_key,
        inputs: defined({
            prompt: args.prompt, negative_prompt: args.negative_prompt, aspect_ratio: args.aspect_ratio,
            duration_seconds: args.duration_seconds, seed: args.seed,
        }),
        references: sources,
        consent: sources.length > 0,
        confirmed_credits: credits,
    });
    return response.ok ? { ok: true, data } : routeRefusal({ response, data }, { credits, modelName: model.name });
}

/**
 * Start ONE Clip Editor job: trim and join finished videos the account owns, optionally lay a soundtrack and captions on them.
 * The price depends on the real clip lengths, which only the generation route reads, so it always comes from the route's own
 * 409 credit_confirmation_mismatch (expected_credits), sent before anything is charged. confirmed_credits 0 asks for that quote;
 * an unapproved request asks for it too, so the approval refusal names the real price and never repeats the caller's number.
 * @param args { clips, audio?, captions?, confirmed_credits, user_approved?, idempotency_key }
 * @param deps { createGeneration(body) }
 * @returns { ok: true, data } for a started edit, { ok: true, quote } for a quote, or { ok: false, status, body }
 */
export async function startMcpEdit(args, deps) {
    const wantsQuote = args.confirmed_credits === 0;
    const charge = !wantsQuote && args.user_approved === true;
    const { response, data } = await deps.createGeneration({
        model_id: CLIP_EDIT_MODEL,
        idempotency_key: args.idempotency_key,
        inputs: defined({ clips: args.clips, audio: args.audio, captions: args.captions }),
        source_assets: [],
        consent: false,
        // The route refuses 0 for every valid price, before the debit, so a quote call cannot charge.
        confirmed_credits: charge ? args.confirmed_credits : 0,
    });
    if (response.ok) return { ok: true, data };
    const refusal = routeRefusal({ response, data }, { credits: args.confirmed_credits });
    if (charge || refusal.body?.error !== 'credit_confirmation_mismatch') return refusal;
    const credits = refusal.body.expected_credits;
    if (!wantsQuote) return priceRefusal({ credits, confirmedCredits: args.confirmed_credits, approved: false });
    return { ok: true, quote: { quote: true, clip_count: args.clips.length, expected_credits: credits, charged_credits: 0 } };
}
