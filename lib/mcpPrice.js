// What the MCP connector says about money. Assistants reliably read only the text block of a result, so every quote, refusal and
// acceptance states its amount there. Owner rule: the price is always shown, and a price that is not valid is refused, never blank.
import { creditText, isCreditAmount, PRICE_UNAVAILABLE } from './creditAmount.js';

const refuse = (status, body) => ({ ok: false, status, body });

/** The price and approval gate every spending tool passes before the route call. Null means go ahead. */
export function priceRefusal({ credits, confirmedCredits, approved, modelName }) {
    const model = modelName ? { model_name: modelName } : {};
    if (!isCreditAmount(credits)) return refuse(503, { error: PRICE_UNAVAILABLE, ...model });
    if (confirmedCredits !== credits) {
        return refuse(409, { error: 'credit_confirmation_mismatch', ...model, confirmed_credits: confirmedCredits, expected_credits: credits, instruction: 'Show the updated estimate to the user before trying again.' });
    }
    if (approved !== true) {
        return refuse(400, { error: 'approval_required', ...model, expected_credits: credits,
            instruction: 'Show the user what will be made and its exact credit cost, ask them to accept, and only after their clear yes call this tool again with user_approved: true.' });
    }
    return null;
}

/**
 * A balance refusal with the price it was refused for; every other body is returned as it came. The routes check the balance only after they
 * compared the confirmed credits with the real price, so `credits` is that price.
 */
export function withBalancePrice(data, { credits, modelName } = {}) {
    if (data?.error !== 'insufficient_balance' || !isCreditAmount(credits)) return data;
    return { ...data, ...(modelName ? { model_name: modelName } : {}), expected_credits: credits };
}

/** A refusal of the generation route, unchanged, unless it asks for a new confirmation without naming a valid price or the balance is too low. */
export function routeRefusal({ response, data }, price) {
    if (data?.error === 'credit_confirmation_mismatch' && !isCreditAmount(data.expected_credits)) return refuse(503, { error: PRICE_UNAVAILABLE });
    return refuse(response.status, withBalancePrice(data, price));
}

/** The sentence a price refusal is told with, or null for every other refusal. */
export function priceRefusalText(body) {
    if (body?.error === PRICE_UNAVAILABLE) {
        return `Veyrnox has no valid price for this right now (${PRICE_UNAVAILABLE}), so this call charged nothing. Do not guess a price; try again later or choose another model.`;
    }
    const credits = body?.expected_credits;
    if (!Number.isSafeInteger(credits) || credits < 0) return null;
    const what = body.model_name ? ` with ${body.model_name}` : '';
    if (body.error === 'credit_confirmation_mismatch') {
        return `The price${what} is ${creditText(credits)}, not the ${body.confirmed_credits} confirmed (credit_confirmation_mismatch). This call charged nothing. Show the user the price of ${creditText(credits)} and ask them to accept it before trying again.`;
    }
    if (body.error === 'approval_required') {
        return `This${what} will cost up to ${creditText(credits)} and needs the user's approval first (approval_required). This call charged nothing. Show them that price, and only after their clear yes call again with user_approved: true.`;
    }
    if (body.error === 'insufficient_balance') {
        return `This${what} costs ${creditText(credits)}, and the balance is too low (insufficient_balance). This call charged nothing. Tell the user the price and that they need more credits before trying again.`;
    }
    return null;
}

/** How an accepted request states its price. `exact` is for a frozen quote (Music); elsewhere a free allowance can lower the charge. */
export function acceptedPriceText(data, confirmedCredits, { exact = false } = {}) {
    const price = exact ? creditText(confirmedCredits) : `up to ${creditText(confirmedCredits)}`;
    if (data?.idempotent) {
        // A replay is answered before the price is compared, so this call's number is not proof of what the first one cost.
        const stated = exact || isCreditAmount(confirmedCredits) ? ` Price given in this call: ${price}.` : ' Use a new idempotency_key to get a price for a new request.';
        return `This is a retry of a request already accepted, so it adds no second charge.${stated}`;
    }
    if (data?.free_allowance) return `A free allowance covered it: 0 credits charged (listed price ${creditText(confirmedCredits)}).`;
    return `Confirmed price: ${price}.`;
}

export function editQuoteText({ clip_count: clips, expected_credits: credits }) {
    const what = clips === 1 ? 'Editing this clip' : `Joining these ${clips} clips`;
    return `${what} will cost exactly ${creditText(credits)}. Nothing has been charged. Show this price to the user and ask them to accept it, then call edit_video again with confirmed_credits: ${credits} and user_approved: true.`;
}
