// Every Veo 3.1 tier produces one fixed 8s clip for one 5s pricing unit (Crun
// and kie both send duration 8). The catalog shows 8, the picker and gateway
// keep the legacy 5s unit, and the price is never multiplied by two.
// Public id (what /api/catalog lists) -> catalog id (what the gateway prices).
export const EIGHT_SECOND_VEO = Object.freeze({
    'veo-3.1-lite-a1': 'veo-3.1-lite-kie',
    'veo-3.1-fast-a1': 'veo-3.1-fast-kie',
    'veo-3.1-a1': 'veo-3.1-kie',
});
const PRICED_AT_FIVE = new Set(Object.values(EIGHT_SECOND_VEO));

export function catalogOutput(model) {
    if (!Object.hasOwn(EIGHT_SECOND_VEO, model.id) || model.capabilities?.presentation?.fixedDurationLabel !== '8s') return model;
    return { ...model, durations: [8], capabilities: { ...model.capabilities, lengths: [8] } };
}

export function pricedDuration(modelId, seconds) {
    return PRICED_AT_FIVE.has(modelId) && seconds === 8 ? 5 : seconds;
}
