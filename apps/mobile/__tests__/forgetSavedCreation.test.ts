import { forgetSavedCreation } from '../src/lib/forgetSavedCreation';

let mockSaved: unknown;
const mockWrite = jest.fn(async (_policy: unknown, value: unknown) => { mockSaved = value; });
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', appCache: { read: async () => (mockSaved ? { value: mockSaved } : null), write: (...args: [unknown, unknown]) => mockWrite(...args) } }));
beforeEach(() => { mockWrite.mockClear(); });

test('removes only the deleted creation from the saved page', async () => {
    mockSaved = { jobs: [{ job_id: 'a' }, { job_id: 'b' }], next: null };
    await forgetSavedCreation('a');
    expect(mockSaved).toEqual({ jobs: [{ job_id: 'b' }], next: null });
});
test('writes nothing when there is no saved copy of it', async () => {
    mockSaved = null;
    await forgetSavedCreation('a');
    expect(mockWrite).not.toHaveBeenCalled();
});
