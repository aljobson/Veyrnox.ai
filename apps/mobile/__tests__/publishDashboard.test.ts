import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseAccounts, parsePosts } from '../src/lib/publish';
import { accountsRenewingSoon, canConnectAccounts, canManageBrand, canPublish, canReview, hasPublishPlan, nextUpTitle, publishDestinations, publishSummary } from '../src/lib/publishDashboard';

const state = (overrides: Record<string, unknown> = {}) => parseAccounts({
    brandRole: 'owner', planTier: 'publish', plansEnabled: true,
    inboxEnabled: true, inboxWorkflowsEnabled: true, smartlinksEnabled: true, queuesEnabled: true,
    approvalsEnabled: true, teamsEnabled: true, reportsEnabled: true, adsEnabled: true,
    commerceEnabled: true, rssAutolistsEnabled: true, customerApiEnabled: true,
    accounts: [{ id: 'a1', network: 'instagram', status: 'active' }, { id: 'a2', network: 'youtube', status: 'expired' }],
    ...overrides,
});
describe('Publish dashboard visibility', () => {
    test('a paid owner sees enabled advanced tools', () => {
        const visible = publishDestinations(state());
        expect(visible).toEqual(expect.arrayContaining(['calendar', 'approvals', 'inbox', 'workflows', 'autolists', 'reports', 'ads', 'commerce', 'team', 'activity', 'developer']));
    });

    test('free plans and limited roles hide actions they cannot use', () => {
        const visible = publishDestinations(state({ brandRole: 'viewer', planTier: 'free' }));
        expect(visible).toEqual(expect.arrayContaining(['accounts', 'posts', 'analytics', 'brands', 'inbox', 'contacts', 'smartlink']));
        expect(visible).not.toEqual(expect.arrayContaining(['calendar', 'approvals', 'workflows', 'queues', 'reports', 'team', 'developer']));
    });

    test('role helpers match the website permissions', () => {
        expect(canPublish('editor')).toBe(true);
        expect(canPublish('reviewer')).toBe(false);
        expect(canReview('reviewer')).toBe(true);
        expect(canReview('editor')).toBe(false);
        expect(canManageBrand('manager')).toBe(true);
        expect(canManageBrand('editor')).toBe(false);
    });

    test('plans-disabled installations count as fully enabled', () => {
        expect(hasPublishPlan(state({ planTier: 'free', plansEnabled: false }))).toBe(true);
    });

    test('connecting is offered only for an own-brand owner below the account limit', () => {
        expect(canConnectAccounts(state({ accounts: [] }), null)).toBe(true);
        expect(canConnectAccounts(state({ accounts: [], brandRole: 'editor' }), null)).toBe(false);
        expect(canConnectAccounts(state({ accounts: [] }), '22222222-2222-4222-8222-222222222222')).toBe(false);
        expect(canConnectAccounts(state({ accountLimit: 1, accounts: [{ id: 'a1', network: 'instagram', status: 'expired' }] }), null)).toBe(false);
    });

    test('unlimited accounts still allow own-brand owners to connect another X account beyond five destinations', () => {
        const fiveWithX = [
            { id: 'a1', network: 'twitter', status: 'active' },
            { id: 'a2', network: 'instagram', status: 'active' },
            { id: 'a3', network: 'youtube', status: 'active' },
            { id: 'a4', network: 'linkedin', status: 'active' },
            { id: 'a5', network: 'tiktok', status: 'active' },
        ];
        expect(canConnectAccounts(state({ accountUnlimited: true, accountLimit: 2147483647, accounts: fiveWithX }), null)).toBe(true);
        expect(canConnectAccounts(state({ accountLimit: null, accounts: fiveWithX }), null)).toBe(true);
        expect(canConnectAccounts(state({ accountUnlimited: true, accountLimit: 2147483647, brandRole: 'editor', accounts: fiveWithX }), null)).toBe(false);
        expect(canConnectAccounts(state({ accountUnlimited: true, accountLimit: 2147483647, accounts: fiveWithX }), '22222222-2222-4222-8222-222222222222')).toBe(false);
    });
});

test('Publish home advertises every destination that passes the capability and role gates', () => {
    const screen = readFileSync(resolve(__dirname, '../src/app/(app)/(tabs)/publish.tsx'), 'utf8');
    expect(screen).not.toContain('OFF_HOME');
    expect(screen).toContain('data ? publishDestinations(data) : []');
    for (const id of ['ads', 'commerce', 'workflows', 'developer']) {
        expect(screen).toContain(`${id}: {`);
    }
});

describe('Publish dashboard summary', () => {
    test('counts live state and chooses the next future scheduled post', () => {
        const posts = parsePosts({ posts: [
            { id: 'old', status: 'scheduled', scheduled_at: '2026-10-20T10:00:00Z' },
            { id: 'next', status: 'scheduled', scheduled_at: '2026-10-25T10:00:00Z' },
            { id: 'later', status: 'scheduled', scheduled_at: '2026-10-26T10:00:00Z' },
            { id: 'bad', status: 'failed', targets: [] },
        ] });
        expect(publishSummary(state(), posts, new Date('2026-10-23T10:00:00Z'))).toMatchObject({ connected: 1, attention: 1, scheduled: 3, failed: 1, nextScheduled: { id: 'next' } });
    });
});

describe('nextUpTitle', () => {
    const post = (text: string) => ({ text } as Parameters<typeof nextUpTitle>[0]);
    it('shows the caption of the next post', () => {
        expect(nextUpTitle(post('Hello'), '(no text)', 'Nothing scheduled yet')).toBe('Hello');
    });
    it('shows the no-text label, not the empty-state label, when the next post has no caption', () => {
        expect(nextUpTitle(post(''), '(no text)', 'Nothing scheduled yet')).toBe('(no text)');
    });
    it('shows the empty-state label only when nothing is scheduled', () => {
        expect(nextUpTitle(null, '(no text)', 'Nothing scheduled yet')).toBe('Nothing scheduled yet');
    });
});

describe('accountsRenewingSoon', () => {
    const now = new Date('2026-12-22T10:00:00Z');
    const base = { id: 'a', network: 'linkedin', displayName: 'Veyrnox', avatarUrl: null, status: 'active', connectedAt: null, tokenExpiresAt: null, publishingEnabled: true, supportedMedia: ['video'] as string[] } as const;

    it('flags active accounts whose access ends within 30 days', () => {
        const soon = { ...base, id: 'soon', tokenExpiresAt: '2026-12-31T00:00:00Z' };
        const later = { ...base, id: 'later', tokenExpiresAt: '2027-03-01T00:00:00Z' };
        expect(accountsRenewingSoon([soon, later], now).map((a) => a.id)).toEqual(['soon']);
    });

    it('skips inactive accounts and accounts with no expiry date', () => {
        const inactive = { ...base, id: 'off', status: 'revoked', tokenExpiresAt: '2026-12-25T00:00:00Z' };
        const undated = { ...base, id: 'none', tokenExpiresAt: null };
        expect(accountsRenewingSoon([inactive, undated], now)).toEqual([]);
    });

    it('leaves out accounts whose access the server renews by itself', () => {
        const expiring = ['tiktok', 'youtube', 'twitter', 'linkedin', 'instagram']
            .map((network) => ({ ...base, id: network, network, tokenExpiresAt: '2026-12-23T00:00:00Z' }));
        expect(accountsRenewingSoon(expiring, now).map((a) => a.id)).toEqual(['linkedin', 'instagram']);
    });
});

