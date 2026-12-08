import { act, useRef } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { CONSENT_DECLINED_MESSAGE, ConsentDeclinedError, type ConsentGate } from '../src/lib/aiConsent';
import { askConsentOnEntry, useConsentOnEntry } from '../src/lib/consentOnEntry';

const gate = (agreed: boolean, ensure: jest.Mock): Pick<ConsentGate, 'hasAgreed' | 'ensure' | 'canAsk'> => ({
    canAsk: () => true,
    hasAgreed: jest.fn(async () => agreed),
    ensure,
});

test('an agreed account enters without asking', async () => {
    const ensure = jest.fn();
    await expect(askConsentOnEntry(gate(true, ensure), { current: false }, jest.fn())).resolves.toBe(true);
    expect(ensure).not.toHaveBeenCalled();
});

test('a first entry asks once and continues after agreement', async () => {
    const ensure = jest.fn().mockResolvedValue(undefined);
    await expect(askConsentOnEntry(gate(false, ensure), { current: false }, jest.fn())).resolves.toBe(true);
    expect(ensure).toHaveBeenCalledTimes(1);
});

test('declining stays on the form with the existing message and never throws', async () => {
    const ensure = jest.fn().mockRejectedValue(new ConsentDeclinedError());
    const refused = jest.fn();
    await expect(askConsentOnEntry(gate(false, ensure), { current: false }, refused)).resolves.toBe(false);
    expect(refused).toHaveBeenCalledWith(CONSENT_DECLINED_MESSAGE);
});

test('an open consent question is not opened a second time', async () => {
    const ensure = jest.fn();
    const refused = jest.fn();
    await expect(askConsentOnEntry(gate(false, ensure), { current: true }, refused)).resolves.toBe(false);
    expect(ensure).not.toHaveBeenCalled();
    expect(refused).not.toHaveBeenCalled();
});

test('a cold entry with nobody available to ask stays silent', async () => {
    const ensure = jest.fn(), refused = jest.fn();
    const consent = { ...gate(false, ensure), canAsk: () => false };
    await expect(askConsentOnEntry(consent, { current: false }, refused)).resolves.toBe(false);
    expect(ensure).not.toHaveBeenCalled();
    expect(refused).not.toHaveBeenCalled();
});

test('the Create entry hook asks on mount once, before any Generate press', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const ensure = jest.fn().mockResolvedValue(undefined);
    const consent = gate(false, ensure);
    const refused = jest.fn();
    function Harness() {
        const asking = useRef(false);
        useConsentOnEntry(consent, asking, refused);
        return null;
    }
    const root: Root = createRoot();
    await act(async () => root.render(<Harness />));
    expect(ensure).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<Harness />));
    expect(ensure).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
});

test('a cold entry asks once the sign-in and sheet host become ready', async () => {
    jest.useFakeTimers();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const ensure = jest.fn().mockResolvedValue(undefined);
    let ready = false;
    const consent = { ...gate(false, ensure), canAsk: () => ready };
    function Harness() {
        const asking = useRef(false);
        useConsentOnEntry(consent, asking, jest.fn());
        return null;
    }
    const root: Root = createRoot();
    await act(async () => root.render(<Harness />));
    expect(ensure).not.toHaveBeenCalled();
    ready = true;
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(ensure).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(ensure).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    jest.useRealTimers();
});
