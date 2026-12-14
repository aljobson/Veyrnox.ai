/**
 * The log-safe reason for a supplier submit that was unclear or refused, or a task that could not be read.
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
const STATUS_RE = /^(?:fal|kie|crun|higgsfield|openrouter)(?: record| poll)? (\d{3})(?:\/(\d{1,3}))?(?=[:/]|$)/;

// Our own checks, made before anything is sent. A refused key is named by the customer, so its name is dropped.
const LOCAL_RE = /^(inputs_invalid(?::[a-z_]{1,32}(?=$))?|inputs_key_not_allowed|prompt_required|duration_not_supported|source_count_exceeded|dialogue_invalid|provider_not_configured|provider_model_unmapped|provider_unsupported)(?=:|$)/;
const CONFIG_RE = /^(?:invalid (?:job_id|provider_endpoint|callbackUrl|webhookBaseUrl)|(?:callbackUrl|webhookBaseUrl) must be https)$/;
const CODE_RE = /^[a-z][a-z0-9_]{1,63}$/;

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

/**
 * A refused submit. `errorCode` is the typed code that the job was refunded with, when there is one.
 * @returns {{reason_code:string, http_status:number|null, body_code:number|null}}
 */
export function refusedSubmitEvidence(result, errorCode) {
    const { http_status, body_code } = unknownSubmitEvidence(result);
    const error = typeof result?.error === 'string' ? result.error : '';
    const typed = typeof errorCode === 'string' && CODE_RE.test(errorCode) ? errorCode : null;
    const reason_code = LOCAL_RE.exec(error)?.[1] ?? typed
        ?? (CONFIG_RE.test(error) ? 'submit_config_invalid' : http_status === null ? 'provider_unspecified' : 'provider_refused');
    return { reason_code, http_status, body_code };
}

/** A task that we could not read back from its supplier. */
export function taskReadEvidence(error) {
    const { reason_code, http_status, body_code } = unknownSubmitEvidence({ error });
    return { reason_code, http_status, body_code };
}

/** The same values for a dispatch alert. A known answer is only alerted when our database did not confirm it. */
export function dispatchEvidence(answer, outcome, elapsedMs) {
    return unknownSubmitEvidence(outcome === 'UNKNOWN' ? answer
        : { ...answer, unknownReason: 'submission_not_recorded' }, elapsedMs);
}
