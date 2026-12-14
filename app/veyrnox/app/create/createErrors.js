import { GatewayError } from '../../_lib/gateway';
export const LOCAL_ERRORS = {source_type_unsupported: {"code": "source_type_unsupported"}, source_reattach_required: {"code": "source_reattach_required"}, source_count_exceeded: {"code": "source_count_exceeded"},poll_unreachable: {"code": "poll_unreachable"}, model_gated: {"code": "model_gated"}, source_required: {"code": "source_required"}, consent_required: {"code": "consent_required"}, inputs_invalid_prompt_missing: {"code": "inputs_invalid:prompt_missing"}, inputs_invalid_prompt_too_long: {"code": "inputs_invalid:prompt_too_long"}, inputs_invalid_voice_description: {"code": "inputs_invalid:voice_description"}, inputs_invalid_duration: {"code": "inputs_invalid:duration"}};

export function errorFor(e) {
  return e instanceof GatewayError || ['source_reattach_required', 'source_count_exceeded'].includes(e?.code) ? { code: e.code, retryAfter: e.retryAfter, expectedCredits: e.body?.expected_credits } : { code: 'internal' };
}

/**
 * True for a refusal that only says something about the files, model and frame of that press. Once one of them changes it
 * goes, or it would blame the new file. A note about jobs that did start is never dropped with it.
 */
export function isFileRefusal(error) {
  return /^(?:sources?|references?|upload|lipsync)_/.test(error?.code ?? '') && !error.note;
}
