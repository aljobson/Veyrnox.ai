import type { PublishAccount, PublishAccountsState, PublishPost, PublishRole } from './publish';

export type PublishDestinationId =
    | 'accounts' | 'posts' | 'calendar' | 'analytics' | 'bestTime' | 'drafts' | 'approvals' | 'brands'
    | 'inbox' | 'contacts' | 'workflows' | 'smartlink' | 'queues' | 'autolists' | 'reports' | 'ads'
    | 'commerce' | 'team' | 'activity' | 'developer';

export const canPublish = (role: PublishRole): boolean => ['owner', 'manager', 'editor'].includes(role);
export const canReview = (role: PublishRole): boolean => ['owner', 'manager', 'reviewer'].includes(role);
export const canManageBrand = (role: PublishRole): boolean => ['owner', 'manager'].includes(role);
export const hasPublishPlan = (state: PublishAccountsState): boolean => !state.plansEnabled || state.planTier === 'publish';
export const canConnectAccounts = (state: PublishAccountsState, selectedBrand: string | null): boolean =>
    state.brandRole === 'owner' && selectedBrand === null && (state.accountLimit === null || state.accounts.length < state.accountLimit);

// Mirrors the authenticated website's capability, entitlement and role gates. The server still enforces every route;
// this keeps the mobile dashboard honest by not advertising controls a person cannot use.
export function publishDestinations(state: PublishAccountsState): PublishDestinationId[] {
    const paid = hasPublishPlan(state);
    const role = state.brandRole;
    const out: PublishDestinationId[] = ['accounts', 'posts', 'analytics', 'brands'];
    if (paid) out.push('calendar', 'bestTime');
    if (canReview(role)) out.push('drafts');
    if (state.features.approvals && paid && canPublish(role)) out.push('approvals');
    if (state.features.inbox) out.push('inbox', 'contacts');
    if (state.features.inbox && state.features.inboxWorkflows && paid) out.push('workflows');
    if (state.features.smartlinks) out.push('smartlink');
    if (state.features.queues && paid) out.push('queues');
    if (state.features.rssAutolists && state.features.queues && paid) out.push('autolists');
    if (state.features.reports && paid) out.push('reports');
    if (state.features.ads && paid) out.push('ads');
    if (state.features.commerce && paid) out.push('commerce');
    if (state.features.teams && paid && canManageBrand(role)) out.push('team', 'activity');
    if ((state.features.customerApi || state.features.customerWebhooks) && paid && canManageBrand(role)) out.push('developer');
    return out;
}
export interface PublishSummary {
    readonly connected: number;
    readonly attention: number;
    readonly scheduled: number;
    readonly failed: number;
    readonly nextScheduled: PublishPost | null;
}

// Title for the Next up card. A scheduled post with no caption still counts as the next post, so it gets its own label
// rather than the empty-state text.
export function nextUpTitle(next: Pick<PublishPost, 'text'> | null, noTextLabel: string, nothingLabel: string): string {
    if (!next) return nothingLabel;
    return next.text || noTextLabel;
}

export function publishSummary(state: PublishAccountsState, posts: readonly PublishPost[], now: Date = new Date()): PublishSummary {
    const connected = state.accounts.filter((account) => account.status === 'active').length;
    const attention = state.accounts.length - connected;
    const scheduled = posts.filter((post) => post.status === 'scheduled').length;
    const failed = posts.filter((post) => post.status === 'failed' || post.targets.some((target) => target.publishStatus === 'failed')).length;
    const timestamp = now.getTime();
    const nextScheduled = posts
        .filter((post) => post.status === 'scheduled' && post.scheduledAt && new Date(post.scheduledAt).getTime() >= timestamp)
        .sort((a, b) => new Date(a.scheduledAt as string).getTime() - new Date(b.scheduledAt as string).getTime())[0] ?? null;
    return { connected, attention, scheduled, failed, nextScheduled };
}

// Networks whose access the server renews itself with a stored refresh token (lib/socialPublishSweep.js,
// lib/social/extendedTokens.js). Threads is left out: its access is renewed only by a post in the last day before expiry.
const SELF_RENEWING_NETWORKS: ReadonlySet<string> = new Set(['youtube', 'twitter', 'tiktok', 'pinterest', 'bluesky', 'twitch', 'gmb']);
export const needsReconnectBy = (account: Pick<PublishAccount, 'network' | 'status' | 'tokenExpiresAt'>): boolean =>
    account.status === 'active' && !!account.tokenExpiresAt && !SELF_RENEWING_NETWORKS.has(account.network);

// Connected accounts whose access ends within the window (default 30 days), so the owner can reconnect in time.
// Accounts with no expiry date are left out rather than guessed at.
export function accountsRenewingSoon(accounts: readonly PublishAccount[], now: Date = new Date(), days = 30): PublishAccount[] {
    const limit = now.getTime() + days * 86_400_000;
    return accounts.filter((account) => {
        if (!needsReconnectBy(account)) return false;
        const expires = new Date(account.tokenExpiresAt as string).getTime();
        return Number.isFinite(expires) && expires <= limit;
    });
}

