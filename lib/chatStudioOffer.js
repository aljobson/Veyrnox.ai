/**
 * What a chat without a chosen skill may offer to make (ADR-0073 amendment 1).
 *
 * The model is told which Studio models it may name: at most one each for a picture, a video and speech, the cheapest that is
 * open for sale at this moment and needs nothing but a prompt. It gives words only. The app checks the block again, shows the
 * catalog's price, and the person starts the job in Create.
 *
 * The read runs after the reply was paid for, so it is bounded and never throws: with no answer the text names no model.
 */
import { select as realSelect } from '../packages/db/supabase-client.js';
import { providerFor } from '../packages/provider-sdk/registry.js';
import { isFeatureKilled } from './runtimeSwitchCache.js';
import { capabilityFor, checkInputs } from './modelCapabilities.js';
import { toPublicModels } from './publicCatalog.js';
import { publicModelId } from './publicModelIds.js';
import { MAX_SYSTEM_PROMPT_TOKENS, STUDIO_OFFER_SHORT, estimateTokens, studioOfferInstruction } from './chat.js';

export const OFFER_DEADLINE_MS = 500;
const KIND = Object.freeze({ 'text-to-image': 'image', 'text-to-video': 'video', 'text-to-speech': 'speech' });
const CATALOG = Object.freeze({
    columns: 'active,id,name,modality,credits_5s,gated_flag,provider,provider_endpoint,updated_at,'
        + 'routes:model_routes(supplier,endpoint,state,parity_record,provenance,breaker_opened_at)',
    filter: `active=eq.true&gated_flag=eq.false&modality=in.(${Object.keys(KIND).join(',')})&order=credits_5s.asc,id.asc`,
});
const ONE_ROW = 'singleton=eq.true&limit=1';
const PROMPT_ONLY = Object.freeze({ prompt: 'x' });

/** The model's own supplier route is open. Anything unknown counts as closed. */
function routeOpen(row) {
    const own = (Array.isArray(row.routes) ? row.routes : []).filter((r) => r && r.supplier === row.provider && r.endpoint === row.provider_endpoint);
    return own.length > 0 && own.every((r) => r.state === 'active' && !!r.parity_record && r.provenance !== 'unverified' && r.breaker_opened_at === null);
}

/** Open for sale now, and makeable from a prompt alone. The cheap catalog checks come first. */
function canOffer(row, { falOpen, supplier }) {
    if (!row || row.active !== true || row.gated_flag !== false || !Object.hasOwn(KIND, row.modality)) return false;
    if (!Number.isInteger(row.credits_5s) || row.credits_5s <= 0) return false;
    // The card looks a model up by its database id, and an id that ends in a supplier's name must not reach a reply.
    if (publicModelId(row.id) !== row.id) return false;
    if (row.provider === 'byteplus' || (row.provider === 'fal' && !falOpen) || !routeOpen(row)) return false; // byteplus is not sold everywhere
    const record = capabilityFor(row.provider_endpoint);
    if (!record || !checkInputs(record, PROMPT_ONLY).ok) return false;
    const [listed] = toPublicModels([row]);
    if (!listed || listed.gated || !listed.capabilities.inputs.prompt) return false;
    const via = supplier(row.provider);
    return !!via && !!via.key() && via.check(record, row, PROMPT_ONLY).ok === true;
}

/** @returns {{id:string, kind:'image'|'video'|'speech'}[]} the cheapest model of each kind that may be offered */
export function offerableModels(rows, { falOpen = false, supplier = providerFor } = {}) {
    const open = (Array.isArray(rows) ? rows : []).filter((row) => canOffer(row, { falOpen, supplier }))
        .toSorted((a, b) => a.credits_5s - b.credits_5s || a.id.localeCompare(b.id));
    return Object.values(KIND).flatMap((kind) => {
        const row = open.find((r) => KIND[r.modality] === kind);
        return row ? [{ id: row.id, kind }] : [];
    });
}

/** One fresh read, never the public catalog's saved copy: a model closed a minute ago must not be named. */
export async function readStudioOffer({ cfg, select = realSelect, supplier = providerFor, generationOff = () => isFeatureKilled('generation'), deadlineMs = OFFER_DEADLINE_MS }) {
    let timer;
    try {
        if (generationOff()) return [];
        const bounded = { ...cfg, timeoutMs: deadlineMs };
        const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('offer_timeout')), deadlineMs); });
        const [rows, capacity, admission] = await Promise.race([late, Promise.all([
            select('model_catalog', CATALOG, bounded),
            select('fal_capacity_policy', { columns: 'enabled', filter: ONE_ROW }, bounded),
            select('fal_admission_control', { columns: 'paused', filter: ONE_ROW }, bounded),
        ])]);
        return offerableModels(rows, { falOpen: capacity?.[0]?.enabled === false && admission?.[0]?.paused === false, supplier });
    } catch {
        console.error('[chat] studio offer: model list not read, offering no model');
        return [];
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Whether an earlier message of this chat carried a file of the person's own, from the jobs that sent them: the history the turn reads has
 * words only. One small row, read beside the models and under the same deadline. Null when it cannot be told.
 * @returns {Promise<boolean|null>}
 */
export async function readEarlierMedia({ cfg, userId, threadId, select = realSelect, deadlineMs = OFFER_DEADLINE_MS }) {
    let timer;
    try {
        const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('offer_timeout')), deadlineMs); });
        const filter = `user_id=eq.${userId}&inputs->>thread_id=eq.${threadId}&inputs->>attachments=not.is.null&limit=1`;
        const rows = await Promise.race([late, select('jobs', { columns: 'id', filter }, { ...cfg, timeoutMs: deadlineMs })]);
        return Array.isArray(rows) ? rows.length > 0 : null;
    } catch {
        console.error('[chat] studio offer: earlier files not read, offering no model');
        return null;
    } finally {
        clearTimeout(timer);
    }
}

// Turns whose reply already has its own fixed format: a chosen skill's draft block, and the two lyric hand-offs from Music Studio.
const SKILL_BLOCK = '```studio';
const LYRIC_FORMAT = /BEGIN (?:REVISED LYRICS|REPLACEMENT LINES)/;

/**
 * The platform's text for this turn, or '' when the turn has its own format. The full text shares the 1,000 tokens the price
 * already allows for the chat's instructions; when they leave no room, one short line rides in the price margin instead.
 * A block carries words only, so once the person has added a file of their own, in this turn (`attached`) or an earlier one, no model is named
 * and no block is asked for. This holds for every app version, also one that does not check it itself. When it cannot be told, no model either.
 * The same text, with nothing read, goes to a client that did not say it can show the cards (`turn.studioCards`), such as an older phone app.
 * @param {{turn:{text:string, options:object, studioCards?:boolean}, systemPrompt:string, history:unknown, attached?:boolean, earlierMedia?:()=>Promise<boolean|null>,
 *   read:()=>Promise<{id:string, kind:string}[]>}} args
 */
export async function studioOfferFor({ turn, systemPrompt, history, attached = false, earlierMedia = async () => false, read }) {
    const own = typeof systemPrompt === 'string' ? systemPrompt : '';
    const said = [turn.text, own, ...(Array.isArray(history) ? history : []).map((m) => m && m.content)];
    if (turn.options.research === true || own.includes(SKILL_BLOCK) || said.some((s) => typeof s === 'string' && LYRIC_FORMAT.test(s))) return '';
    const confirm = turn.options.agent_mode === 'confirm';
    const room = MAX_SYSTEM_PROMPT_TOKENS - estimateTokens(own);
    // Even without a model the text would not fit, so nothing is read.
    if (estimateTokens(studioOfferInstruction([], { confirm })) > room) return STUDIO_OFFER_SHORT;
    const noCard = attached || turn.studioCards !== true;
    const [models, earlier] = noCard ? [[], true] : await Promise.all([read(), earlierMedia()]);
    const full = studioOfferInstruction(earlier === null ? [] : models, { confirm, ownMedia: earlier === true });
    return estimateTokens(full) <= room ? full : STUDIO_OFFER_SHORT;
}
