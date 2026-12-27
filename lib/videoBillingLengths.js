// The gateway accepts whole five-second units up to 30 seconds. Each model
// still opts into its own subset before debit.
const secondsPerUnit = 5;
const maxSeconds = 30;
export const videoBillingLengths = Object.freeze(Array.from(
    { length: maxSeconds / secondsPerUnit }, (_, index) => (index + 1) * secondsPerUnit,
));
