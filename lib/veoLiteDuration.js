// The website publishes delivered seconds. Five remains the legacy default
// request for an 8s Veo clip or a 6s Hailuo clip, including old saved drafts.
const lite = id => id === 'veo-3.1-lite-kie' || id === 'veo-3.1-lite-a1';
const hailuo = id => id === 'hailuo-02-kie' || id === 'hailuo-02-a1';

export function catalogOutput(model) {
    const presentation = model.capabilities?.presentation;
    if (!lite(model.id) && !hailuo(model.id)) return model;
    const map = presentation?.durationByOption;
    const fixed = lite(model.id) && presentation?.fixedDurationLabel === '8s';
    if (!fixed && (!map || !model.durations?.length)) return model;
    const durations = fixed ? [8] : model.durations.map(s => Number(map[s] || s)).sort((a,b) => a-b);
    return { ...model, durations, capabilities: { ...model.capabilities, lengths: durations } };
}

export function pricedDuration(modelId, seconds) {
    return (lite(modelId) && seconds === 8) || (hailuo(modelId) && seconds === 6) ? 5 : seconds;
}

// Lite is priced per clip. The 6s option is still sent to the model as six seconds.
export function billableSeconds(modelId, seconds) {
    if (lite(modelId) && [4, 6, 8].includes(seconds)) return 5;
    return pricedDuration(modelId, seconds);
}
