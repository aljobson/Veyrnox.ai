import { refusedAfterSave } from '../src/components/create/offerAfterSave';
import { createDecision, listenForOffer, requestOffer, setOfferAccess } from '../src/lib/paywallPrompt';

describe('Create offer parity with web', () => {
    const form = { balance: 9, price: 8, plan: false };
    test('Music Pro requires a plan or pass even when funded', () => {
        expect(createDecision({ ...form, musicLocked: true })).toBe('plan');
        expect(createDecision({ ...form, balance: 0, musicLocked: true })).toBe('plan');
        expect(createDecision({ ...form, musicLocked: false })).toBe('send');
    });
    test('a short balance selects one offer', () => {
        expect(createDecision({ ...form, balance: 1 })).toBe('credits');
        expect(createDecision({ ...form, balance: 0 })).toBe('plan');
        expect(createDecision({ ...form, balance: 0, plan: true })).toBe('credits');
        expect(createDecision({ ...form, balance: 5, price: 0 })).toBe('send');
        expect(createDecision({ ...form, price: 0, balance: 0 })).toBe('plan');
        expect(createDecision({ ...form, price: 0, balance: NaN })).toBe('wait');
        expect(createDecision({ ...form, balance: NaN })).toBe('wait');
        expect(createDecision({ ...form, price: -1 })).toBe('wait');
        expect(createDecision({ ...form, price: NaN })).toBe('wait');
    });
});

test('a rejected draft is saved once and cannot hand off to another session', async () => {
    const saved = jest.fn(async () => true), offer = jest.fn(), failed = jest.fn();
    const stop = listenForOffer('credits', offer);
    try {
        await refusedAfterSave('image', 5, () => false, saved, failed);
        expect(offer).not.toHaveBeenCalled();
        await refusedAfterSave('image', 5, () => true, saved, failed);
        expect(saved).toHaveBeenCalledTimes(2);
        expect(offer).toHaveBeenCalledTimes(1);
        expect(offer).toHaveBeenCalledWith('image');
        expect(failed).not.toHaveBeenCalled();
    } finally { stop(); }
});

test('a Music Pro refusal overrides cached access and never asks for credits', () => {
    const plan = jest.fn(), credits = jest.fn();
    const stop = listenForOffer('planSheet', plan), stopCredits = listenForOffer('credits', credits);
    setOfferAccess(true);
    try {
        requestOffer('song', { balance: 100, price: 20, musicLocked: true });
        expect(plan).toHaveBeenCalledWith('song');
        expect(credits).not.toHaveBeenCalled();
    } finally { stop(); stopCredits(); setOfferAccess(false); }
});
