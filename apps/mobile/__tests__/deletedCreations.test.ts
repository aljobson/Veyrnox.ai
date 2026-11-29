import { markCreationDeleted, resetDeletedCreations, withoutDeleted } from '../src/lib/deletedCreations';

let mockUser = 'owner';
let mockSaved: unknown;
const mockWrite = jest.fn(async (_policy: unknown, value: unknown) => { mockSaved = value; });
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockUser, appCache: { read: async () => (mockSaved ? { value: mockSaved } : null), write: (...args: [unknown, unknown]) => mockWrite(...args) } }));
beforeEach(() => { mockUser = 'owner'; mockWrite.mockClear(); resetDeletedCreations(); });
const page = () => ({ jobs: [{ job_id: 'a' }, { job_id: 'b' }], next: null }) as never;

test('removes only the deleted creation from the saved page', async () => {
    mockSaved = page();
    await markCreationDeleted('a');
    expect(mockSaved).toEqual({ jobs: [{ job_id: 'b' }], next: null });
});
test('writes nothing when there is no saved copy of it', async () => {
    mockSaved = null;
    await markCreationDeleted('a');
    expect(mockWrite).not.toHaveBeenCalled();
});
test('a list read that lands after the delete no longer carries the creation', async () => {
    mockSaved = null;
    await markCreationDeleted('a');
    expect(withoutDeleted(page())).toEqual({ jobs: [{ job_id: 'b' }], next: null });
});
test('another account is not affected', async () => {
    mockSaved = null;
    await markCreationDeleted('a');
    mockUser = 'someone-else';
    expect(withoutDeleted(page())).toEqual(page());
});
