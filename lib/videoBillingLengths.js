// The input boundary knows the union of paid lengths. Each model still has
// to declare its own subset before a debit or provider call.
const secondsPerUnit = 5;
function through(limit) {
    return Object.freeze(Array.from(
        { length: limit / secondsPerUnit }, (_, index) => (index + 1) * secondsPerUnit,
    ));
}
export const videoBillingLengths = through(30);
export const happyWanLengths = through(45);
export const allVideoBillingLengths = happyWanLengths;
