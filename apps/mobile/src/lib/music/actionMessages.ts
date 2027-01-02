import { t } from '../i18n';
const names: Readonly<Record<string, string>> = {
    source_rights_required: 'rights', format_unavailable: 'format', plan_unavailable: 'plan', model_unavailable: 'model',
    insufficient_balance: 'notAffordable', quote_expired: 'expired', quote_stale: 'expired', daily_allowance_stale: 'expired', quote_already_used: 'expired',
    revision_conflict: 'changed', source_changed: 'changed', consent_declined: 'consent', subscription_required: 'plan',
    crop_range_invalid: 'range', crop_too_short: 'short', concurrency_limit: 'busy', source_unavailable: 'source',
    source_duration_unavailable: 'source', source_too_large: 'tooLarge', edit_unavailable_for_format: 'format', stem_acceptance_unknown: 'recovery', network: 'network',
};
/** What only this phone knows about an order. */
const ORDER: Readonly<Record<string, string>> = { order_not_kept: 'musicVideo.storageBlocked', order_gone: 'app.music.suno.order.gone', offline: 'musicActions.action.network' };
export const orderMessage = (code: string) => ORDER[code] ? t(ORDER[code]) : null;
export const actionMessage = (code: string) => code === 'stem_share_failed' ? t('job.shareFailed')
    : orderMessage(code) ?? t(`musicActions.action.${names[code] ?? 'error'}`);
