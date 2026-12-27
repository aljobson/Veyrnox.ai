import type { PublishAccountsState, PublishPost, PublishRole } from './publish';
import { canPublish, hasPublishPlan } from './publishDashboard';

export function composeGates(state: PublishAccountsState) {
    const paid = hasPublishPlan(state);
    return {
        paid, multiAccount: paid, schedule: paid,
        queues: state.features.queues && paid,
        presets: state.features.contentPresets && paid,
        // The server refuses variants when plans are unconfigured, even if the flag is on.
        variants: state.plansEnabled && state.planTier === 'publish' && state.features.variants,
        youtubeVisibility: state.youtubeVisibilityEnabled === true,
    };
}
export function toggleAccount(ids: string[], id: string, multi: boolean): string[] {
    return ids.includes(id) ? ids.filter(value => value !== id) : multi ? [...ids, id] : [id];
}
export function postActions(post: PublishPost, role: PublishRole | null) {
    const allowed = role !== null && canPublish(role);
    // As the server has it: something is still waiting, and nothing has been sent. A network that already failed changes nothing.
    const unsent = post.targets.some(target => target.publishStatus === 'pending')
        && post.targets.every(target => target.publishStatus === 'pending' || target.publishStatus === 'failed');
    const started = post.targets.some(target => target.publishStatus !== 'pending' && target.publishStatus !== 'failed');
    const actionable = post.status === 'scheduled' || post.status === 'canceled';
    return {
        reschedule: allowed && unsent && post.status === 'scheduled',
        cancel: allowed && unsent && post.status === 'scheduled' && !!post.updatedAt,
        restore: allowed && unsent && post.status === 'canceled' && !!post.updatedAt,
        note: role === null ? null : !actionable ? null : !allowed ? 'publishParity.post.readOnly' : started ? 'publishParity.post.locked' : null,
    };
}
