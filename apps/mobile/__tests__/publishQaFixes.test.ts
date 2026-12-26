import type { ApiClient } from '../src/lib/api';
import { postLabel, type PublishPost } from '../src/lib/publish';
import { postActions } from '../src/lib/publishComposeGates';
import { manualContact } from '../src/lib/publishContactImport';
import { fetchContact, fetchContacts } from '../src/lib/publishContacts';
import { fetchInboxListing, defaultInboxFilter } from '../src/lib/publishInboxList';
import { saveQueue, validateQueue, type QueueInput } from '../src/lib/publishQueueAdmin';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const client = (answer: unknown) => {
    const request = jest.fn(async (_path: string, _init?: RequestInit) => answer);
    return { request, api: { request } as unknown as ApiClient };
};
const target = (publishStatus: string) => ({ id: publishStatus, network: 'linkedin', publishStatus, lastError: null, url: null });
const post = (id: string, status: string, ...states: string[]) =>
    ({ id, status, text: id, scheduledAt: '2027-01-01T10:00:00Z', updatedAt: '2026-12-26T10:00:00Z', targets: states.map(target) }) as unknown as PublishPost;

describe('contacts past the first page', () => {
    test('the next page is asked for with the cursor the server gave', async () => {
        const { api, request } = client({ contacts: [], next_cursor: 'abc+/=' });
        expect((await fetchContacts(api)).nextCursor).toBe('abc+/=');
        await fetchContacts(api, { cursor: 'abc+/=' });
        expect(request.mock.calls[1][0]).toContain('cursor=abc%2B%2F%3D');
    });
    test('a contact opens by asking for that person, and only an exact match counts', async () => {
        const row = (external_id: string) => ({ account_id: ACCOUNT, external_id, name: external_id });
        const { api, request } = client({ contacts: [row('sam2'), row('sam')], brandRole: 'owner' });
        expect(await fetchContact(api, ACCOUNT, 'sam')).toMatchObject({ canEdit: true, contact: { externalId: 'sam' } });
        expect(request.mock.calls[0][0]).toContain(`search=sam&accountId=${ACCOUNT}`);
        expect((await fetchContact(api, ACCOUNT, 'sa')).contact).toBeNull();
    });
    test('a contact with an empty handle or name is told what is missing', () => {
        const fields = { externalId: '', name: 'Sam', tags: '', subscriptionStatus: 'unknown' as const, notes: '' };
        expect(manualContact(fields).error).toBe('app.publish.contactImport.required');
        expect(manualContact({ ...fields, externalId: 'sam', name: ' ' }).error).toBe('app.publish.contactImport.required');
        expect(manualContact({ ...fields, externalId: 'sam' }).contact?.externalId).toBe('sam');
    });
});

test('the inbox reads its next page', async () => {
    const { api, request } = client({ threads: [], next_cursor: 'n=1' });
    expect((await fetchInboxListing(api, defaultInboxFilter())).nextCursor).toBe('n=1');
    await fetchInboxListing(api, defaultInboxFilter(), 'n=1');
    expect(request.mock.calls[0][0]).not.toContain('cursor');
    expect(request.mock.calls[1][0]).toContain('&cursor=n%3D1');
});

describe('queue time zone', () => {
    const queue = (timezone: string): QueueInput => ({ id: null, name: 'Daily', timezone, accountIds: [ACCOUNT], slots: [{ weekday: 1, minute: 540 }], enabled: true });
    test.each(['Mars/Base', '+01:00', ' '])('%s is named as the problem', (zone) => {
        expect(validateQueue(queue(zone))).toBe('queues.err.timezone');
    });
    test('a known zone is sent under its exact name', async () => {
        const { api, request } = client({});
        expect(validateQueue(queue(' europe/london '))).toBeNull();
        await saveQueue(api, queue(' europe/london '));
        expect(JSON.parse(String(request.mock.calls[0][1]?.body)).timezone).toBe('Europe/London');
    });
});

describe('posts where one network failed', () => {
    test('the label does not claim it was published everywhere', () => {
        expect(postLabel(post('a', 'published', 'published', 'failed'))).not.toBe(postLabel(post('b', 'published', 'published')));
    });
    test('the rest can still be cancelled or moved, but not once something was sent', () => {
        expect(postActions(post('a', 'scheduled', 'pending', 'failed'), 'owner')).toMatchObject({ cancel: true, reschedule: true });
        expect(postActions(post('a', 'scheduled', 'pending', 'published'), 'owner')).toMatchObject({ cancel: false, reschedule: false });
        expect(postActions(post('a', 'scheduled', 'failed'), 'owner')).toMatchObject({ cancel: false, reschedule: false });
    });
});

test('a contact with a short ID is found past the first page of matches', async () => {
    const row = (id: string) => ({ account_id: ACCOUNT, external_id: id, name: id });
    const request = jest.fn(async (path: string) => (path.includes('cursor=') ? { contacts: [row('al')], next_cursor: null } : { contacts: [row('alma')], next_cursor: 'next' }));
    expect((await fetchContact({ request } as never, ACCOUNT, 'al')).contact?.externalId).toBe('al');
    expect(request).toHaveBeenCalledTimes(2);
});
