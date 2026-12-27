// Billing rounds up to the next 5s unit. Only explicit whole-second routes
// below can request intermediate lengths, still checked against the resolved record.
const secondsPerUnit = 5;
function through(limit) {
    return Object.freeze(Array.from(
        { length: limit / secondsPerUnit }, (_, index) => (index + 1) * secondsPerUnit,
    ));
}
export const videoBillingLengths = through(30);
export const allVideoBillingLengths = through(45);

function secondsInRange(min, max) {
    return Object.freeze(Array.from({ length: max - min + 1 }, (_, index) => min + index));
}
// CRUN happywan/text-to-video, sandai/magi-2-text-to-video and kling/v3-0
// specify integer seconds. Keep Kling's multi-shot and pro routes separate.
export const happyWanLengths = secondsInRange(2, 45);
export const magiLengths = secondsInRange(4, 30);
export const klingStandardLengths = secondsInRange(3, 15);
export function offersWholeSecond(modelId, value) {
    switch (modelId) {
        case 'veo-3.1-lite-kie': return value === 4 || value === 6;
        case 'happywan': return happyWanLengths.includes(value);
        case 'magi-2': return magiLengths.includes(value);
        case 'kling-3.0-standard-i2v': return klingStandardLengths.includes(value);
        default: return false;
    }
}
