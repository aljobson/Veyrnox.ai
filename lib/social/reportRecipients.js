export const MAX_REPORT_RECIPIENTS = 10;
// Bound every repeated group so validation remains constant-cost for request data.
const EMAIL = /^[^\s<>@]{1,64}@[^\s<>@]{1,185}\.[^\s<>@]{1,63}$/;

export const isReportEmail = (value) => typeof value === 'string' && value.length <= 254 && EMAIL.test(value);

/** Addresses from what the customer typed, split on commas, semicolons, spaces or new lines. */
export const parseReportRecipients = (typed) => String(typed || '').split(/[\s,;]+/).filter(Boolean);
