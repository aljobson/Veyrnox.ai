import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { StyleSheet } from 'react-native';
import { SignupOffer } from '../src/components/SignupOffer';
import { HARD_PAYWALL_STARTER_CREDITS } from '../src/lib/hardPaywall';
import { creditsCardKeys } from '../src/lib/firstRun';
import { SIGNUP_FREE_CREDITS, signupOfferCopy } from '../src/lib/signupOffer';
import { plural, t } from '../src/lib/i18n';
import { VIVID_HUES, vividHue } from '../src/theme';

const flag = process.env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED;
let root: Root;
const texts = () => root.container.queryAll((n) => n.type === 'Text' || n.type === 'RCTText').map((n) => n.props.children).flat(Infinity);

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => {
    await act(async () => root.unmount());
    if (flag === undefined) delete process.env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED; else process.env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED = flag;
});

// lib/creditUnit.js is the server's number (ADR-0386); the phone cannot import it, so this holds the two equal.
test('both promised amounts equal the server sign-up grant', () => {
    const server = readFileSync(join(__dirname, '../../../lib/creditUnit.js'), 'utf8').match(/SIGNUP_CREDITS = (\d+);/);
    expect(server).not.toBeNull();
    expect(SIGNUP_FREE_CREDITS).toBe(Number(server![1]));
    expect(HARD_PAYWALL_STARTER_CREDITS).toBe(Number(server![1]));
});

test('without the hard paywall the offer is the confirm-email grant', () => {
    expect(signupOfferCopy(null)).toEqual({ count: SIGNUP_FREE_CREDITS, body: 'signIn.offer.body' });
});

test('with the hard paywall the offer uses the welcome card\'s own words, never the 90-day confirm-email promise', () => {
    const copy = signupOfferCopy(HARD_PAYWALL_STARTER_CREDITS);
    const card = creditsCardKeys(25, HARD_PAYWALL_STARTER_CREDITS);
    expect(copy.body).toBe(card.body);
    expect(copy.params).toEqual(card.params);
    expect(copy.body).not.toBe('signIn.offer.body');
});

test('the rendered offer follows the hard paywall switch', async () => {
    process.env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED = 'true';
    await act(async () => root.render(<SignupOffer />));
    expect(texts()).toContain(t('credits.hardPaywall.bodyFree', { count: HARD_PAYWALL_STARTER_CREDITS }));
    expect(texts()).not.toContain(t('signIn.offer.body'));
    expect(texts()).toContain(plural('signIn.offer.title', HARD_PAYWALL_STARTER_CREDITS));
    await act(async () => root.unmount());
    root = createRoot();
    delete process.env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED;
    await act(async () => root.render(<SignupOffer />));
    expect(texts()).toContain(t('signIn.offer.body'));
});

test('the offer is the login screen vivid focal card', async () => {
    await act(async () => root.render(<SignupOffer />));
    const card = root.container.queryAll(node => node.props.accessibilityRole === 'summary')[0];
    const vividFills = VIVID_HUES.map(hue => vividHue(hue, 'dark').fill);
    expect(vividFills).toContain(StyleSheet.flatten(card.props.style).backgroundColor);
});
