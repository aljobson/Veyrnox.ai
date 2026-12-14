/**
 * The log-safe reason for an ambiguous supplier submit.
 *
 * Adapters describe the same event differently: some return typed codes, others
 * a log string that can carry supplier text. Only allowlisted codes and numbers
 * leave this module; supplier text is matched and never returned.
 */

const REASONS = new Set([
    'provider_timeout', 'provider_unreachable', 'provider_unavailable', 'provider_bad_response',
    'provider_response_invalid', 'provider_missing_task_id', 'submission_not_recorded',
]);

const ERROR_REASONS = new Map([
    ['transport', 'provider_unreachable'],
    ['fal returned non-JSON', 'provider_bad_response'],
    ['fal did not return request_id', 'provider_missing_task_id'],
    ['kie returned an invalid response', 'provider_bad_response'],
    ['kie did not return a taskId', 'provider_missing_task_id'],
    ['higgsfield response unavailable', 'provider_response_invalid'],
    ['higgsfield invalid request_id', 'provider_missing_task_id'],
]);

// "<supplier> <HTTP status>" with an optional "/<body code>", before any supplier text.
const STATUS_RE = /^(?:fal|kie|crun|higgsfield|openrouter) (\d{3})(?:\/(\d{1,3}))?(?=[:/]|$)/;

const integerIn = (value, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : null);

function reasonFor(errorCode, error, httpStatus, bodyCode) {
    if (REASONS.has(errorCode)) return errorCode;
    if (ERROR_REASONS.has(error)) return ERROR_REASONS.get(error);
    if (error.startsWith('transport: ')) return /abort|timed? ?out/i.test(error) ? 'provider_timeout' : 'provider_unreachable';
    if (httpStatus === 408) return 'provider_timeout';
    if (httpStatus >= 500 || bodyCode >= 500) return 'provider_unreachable';
    // Crun's redacted models: both codes say success, yet the submit was unclear, so the task id was missing.
    if (/^crun 200\/200(?=:|$)/.test(error)) return 'provider_missing_task_id';
    return 'provider_unspecified';
}

/**
 * @param {{errorCode?:string, unknownReason?:string, error?:string, httpStatus?:number, bodyCode?:number}} [result] adapter submit result
 * @param {number} [elapsedMs] time spent submitting
 * @returns {{reason_code:string, http_status:number|null, body_code:number|null, elapsed_ms:number|null}}
 */
export function unknownSubmitEvidence(result, elapsedMs) {
    const error = typeof result?.error === 'string' ? result.error : '';
    const [, status, code] = STATUS_RE.exec(error) || [];
    const httpStatus = integerIn(result?.httpStatus, 100, 599) ?? integerIn(Number(status), 100, 599);
    const bodyCode = integerIn(result?.bodyCode, 0, 999) ?? (code === undefined ? null : Number(code));
    return {
        reason_code: reasonFor(result?.unknownReason ?? result?.errorCode, error, httpStatus, bodyCode),
        http_status: httpStatus,
        body_code: bodyCode,
        elapsed_ms: Number.isFinite(elapsedMs) ? Math.max(0, Math.round(elapsedMs)) : null,
    };
}

/** The same values for a dispatch alert. A known answer is only alerted when our database did not confirm it. */
export function dispatchEvidence(answer, outcome, elapsedMs) {
    return unknownSubmitEvidence(outcome === 'UNKNOWN' ? answer
        : { ...answer, unknownReason: 'submission_not_recorded' }, elapsedMs);
}
