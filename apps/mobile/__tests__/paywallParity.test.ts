import { createDecision } from '../src/lib/paywallPrompt';

describe('Create offer parity with web', () => {
    const form = { balance: 9, price: 8, hard: true, plan: false };
    test('Music Pro requires a plan or pass even when funded', () => {
        expect(createDecision({ ...form, musicLocked: true })).toBe('plan');
        expect(createDecision({ ...form, hard: false, musicLocked: true })).toBe('planSheet');
        expect(createDecision({ ...form, musicLocked: false })).toBe('send');
    });
    test('a short balance selects one offer', () => {
        expect(createDecision({ ...form, balance: 1 })).toBe('credits');
        expect(createDecision({ ...form, balance: 0 })).toBe('plan');
        expect(createDecision({ ...form, balance: 0, plan: true })).toBe('credits');
        expect(createDecision({ ...form, balance: 0, hard: false })).toBe('credits');
        expect(createDecision({ ...form, price: 0, balance: 0 })).toBe('send');
        expect(createDecision({ ...form, price: 0, balance: NaN })).toBe('send');
        expect(createDecision({ ...form, balance: NaN })).toBe('wait');
        expect(createDecision({ ...form, price: -1 })).toBe('wait');
        expect(createDecision({ ...form, price: NaN })).toBe('wait');
    });
});
