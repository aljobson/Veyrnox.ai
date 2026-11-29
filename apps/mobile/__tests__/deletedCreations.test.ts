import { loadDeletedCreations, markCreationDeleted, resetDeletedCreations, withoutDeleted } from '../src/lib/deletedCreations';

let mockUser = 'owner';
const mockStore = new Map<string, unknown>();
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockUser, appCache: {
    read: async (policy: { name: string }, user: string) => (mockStore.has(`${policy.name}.${user}`) ? { value: mockStore.get(`${policy.name}.${user}`) } : null),
    write: async (policy: { name: string }, value: unknown, user: string) => { mockStore.set(`${policy.name}.${user}`, value); },
} }));
beforeEach(() => { mockUser = 'owner'; mockStore.clear(); resetDeletedCreations(); });
const page = () => ({ jobs: [{ job_id: 'a' }, { job_id: 'b' }, { job_id: 'c' }], next: null }) as never;
const shown = () => (withoutDeleted(page()) as { jobs: { job_id: string }[] }).jobs.map(job => job.job_id);

test('a list read that lands after the delete no longer carries the creation', async () => {
    await markCreationDeleted('a');
    expect(shown()).toEqual(['b', 'c']);
});
test('the saved Library page is never rewritten, only the list of deleted ids', async () => {
    await markCreationDeleted('a');
    expect([...mockStore.keys()]).toEqual(['library-deleted.owner']);
});
test('after a restart, earlier deletes still apply and a new one keeps them', async () => {
    await markCreationDeleted('a');
    resetDeletedCreations();
    await markCreationDeleted('b');
    resetDeletedCreations();
    await loadDeletedCreations();
    expect(shown()).toEqual(['c']);
});
test('another account is not affected', async () => {
    await markCreationDeleted('a');
    mockUser = 'someone-else';
    await loadDeletedCreations();
    expect(shown()).toEqual(['a', 'b', 'c']);
});
test('a delete that finishes after the account changed is not recorded against the new one', async () => {
    mockUser = 'someone-else';
    await markCreationDeleted('a', 'owner');
    expect(shown()).toEqual(['a', 'b', 'c']);
    expect(mockStore.size).toBe(0);
});
