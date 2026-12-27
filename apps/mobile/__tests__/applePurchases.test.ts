import { applePurchases } from '../src/billing/applePurchases';

const mockModule = jest.fn();
jest.mock('expo', () => ({ requireOptionalNativeModule: (name: string) => mockModule(name) }));
const listed = { ids: ['1', '2'], unfinished: ['2'] };

afterEach(() => { jest.useRealTimers(); });

test('returns the phone\'s own list for the product asked about', async () => {
    const purchases = jest.fn(async () => listed); mockModule.mockReturnValue({ purchases });
    await expect(applePurchases('pack')).resolves.toEqual(listed);
    expect(mockModule).toHaveBeenCalledWith('VeyrnoxStoreTransactions'); expect(purchases).toHaveBeenCalledWith('pack');
});
test('an app build without the module, or a phone that cannot list finished payments, is an error and never an empty list', async () => {
    mockModule.mockReturnValue(null);
    await expect(applePurchases('pack')).rejects.toThrow('store_transactions_unavailable');
    mockModule.mockReturnValue({ purchases: async () => { throw new Error('before iOS 18'); } });
    await expect(applePurchases('pack')).rejects.toThrow('before iOS 18');
});
test('a store that does not answer is given up on after three seconds', async () => {
    jest.useFakeTimers(); mockModule.mockReturnValue({ purchases: () => new Promise(() => undefined) });
    const read = expect(applePurchases('pack')).rejects.toThrow('store_transactions_timeout');
    await jest.advanceTimersByTimeAsync(3_000); await read;
});
