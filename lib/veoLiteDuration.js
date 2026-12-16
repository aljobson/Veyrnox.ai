// Veo Lite produces one fixed 8s clip for one 5s pricing unit. Keep the
// legacy unit inside the picker and gateway, never multiply its price by two.
export function catalogOutput(model) {
    if (model.id !== 'veo-3.1-lite-a1' || model.capabilities?.presentation?.fixedDurationLabel !== '8s') return model;
    return { ...model, durations: [8], capabilities: { ...model.capabilities, lengths: [8] } };
}

export function pricedDuration(modelId, seconds) {
    return modelId === 'veo-3.1-lite-kie' && seconds === 8 ? 5 : seconds;
}
