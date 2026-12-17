import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { ChargedPackNotice } from '../src/components/credits/ChargedPackNotice';
import { UnconfirmedPackNotice } from '../src/components/credits/UnconfirmedPackNotice';
import { SUPPORT_EMAIL } from '../src/lib/account';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

void [RN.View, RN.Text, RN.Pressable];

let root: Root;
const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
const controls = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'button');

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); root = createRoot(); });
afterEach(async () => act(async () => root.unmount()));

// A store-kind charge: the app can ask the server, so it says the credits are being confirmed and offers Check again.
test('a store-kind charge says the credits are being confirmed and offers Check again', async () => {
    const onCheck = jest.fn();
    await act(async () => root.render(<ChargedPackNotice busy={false} onCheck={onCheck} />));
    expect(textOf(root.container)).toContain(t('paywallOffer.creditsOnTheWay'));
    expect(controls(t('paywallOffer.checkAgain'))).toHaveLength(1);
});

// A RevenueCat-kind charge: the app cannot check it, so it must not promise credits and must not offer a dead Check again.
test('a RevenueCat-only charge says it is not confirmed, names support, and offers no Check again', async () => {
    await act(async () => root.render(<UnconfirmedPackNotice />));
    const copy = textOf(root.container);
    expect(copy).toContain(t('paywallOffer.notConfirmed'));
    expect(copy).not.toContain(t('paywallOffer.creditsOnTheWay'));
    expect(controls(t('paywallOffer.checkAgain'))).toHaveLength(0);
    expect(controls(t('help.emailsupport', { value1: SUPPORT_EMAIL }))).toHaveLength(1);
});
