// App-wide on/off switches kept in one JSON binding, APP_RUNTIME_FLAGS, because the
// production Worker is at its 128 text-binding cap (ADR-0113 amendment 1).
// templateFaceWording is the dark photo-template provider wording gate and templateSwap the swap switch (ADR-0351).
// A key is on only when its value is exactly true; a missing or malformed binding means off.
function flags(env) {
    try {
        const parsed = JSON.parse(env?.APP_RUNTIME_FLAGS || '{}');
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

export const appRuntimeFlag = (key, env = process.env) => flags(env)[key] === true;
// A setting that belongs to a switch (firstRunSince). It turns nothing on by itself.
export const appRuntimeText = (key, env = process.env) => (typeof flags(env)[key] === 'string' ? flags(env)[key] : null);
// A structured setting. A plain object or null; its reader checks every field.
export const appRuntimeObject = (key, env = process.env) => {
    const value = Object.hasOwn(flags(env), key) ? flags(env)[key] : null;
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
};
// One swap switch (ADR-0351 amendment 9): the templateSwap runtime key, or the older TEMPLATE_SWAP_CLIP_ENABLED var when present.
export const templateSwapSwitchOn = (env = process.env) => env?.TEMPLATE_SWAP_CLIP_ENABLED === 'true' || appRuntimeFlag('templateSwap', env);
// Video-agent lost-run check (ADR-0074): the montageLiveness runtime key, or the MONTAGE_LIVENESS_ENABLED var where present (staging).
// Moved into APP_RUNTIME_FLAGS in production to free a binding for SUPABASE_AUTH_SECRET_KEY (ADR-0395).
export const montageLivenessOn = (env = process.env) => env?.MONTAGE_LIVENESS_ENABLED === 'true' || appRuntimeFlag('montageLiveness', env);
// Manual credit grants and Pack clawbacks from the admin console (ADR-0086 amendment 1): the adminCreditGrants runtime key, or the
// older ADMIN_CREDIT_GRANTS_ENABLED var where present. That var set to "false" always wins, so it still closes grants in an incident.
// It opens the form's POST only; every other administrator check still applies.
export const adminCreditGrantsOn = (env = process.env) => env?.ADMIN_CREDIT_GRANTS_ENABLED !== 'false'
    && (env?.ADMIN_CREDIT_GRANTS_ENABLED === 'true' || appRuntimeFlag('adminCreditGrants', env));
