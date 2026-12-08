import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { ComposerStatus } from '../src/components/create/ComposerStatus';

void [RN.View, RN.Text];
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const lines = () => root.container.queryAll(n => n.children.some(c => typeof c === 'string'));

test('the first message in the caller\'s order is the one shown', async () => {
    await act(async () => root.render(<ComposerStatus messages={[false, { text: 'Already running' }, { text: 'Refused', danger: true }]} />));
    expect(lines().map(n => n.children.join(''))).toEqual(['Already running']);
});

test('an error is an alert and is not also a polite live region; a notice is polite', async () => {
    await act(async () => root.render(<ComposerStatus messages={[{ text: 'Refused', danger: true }]} />));
    const error = root.container.queryAll(n => n.props.accessibilityRole === 'alert');
    expect(error).toHaveLength(1);
    expect(error[0].props.accessibilityLiveRegion).toBeUndefined();
    await act(async () => root.render(<ComposerStatus messages={[{ text: 'Restored' }]} />));
    expect(root.container.queryAll(n => n.props.accessibilityLiveRegion === 'polite').length).toBeGreaterThan(0);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'alert')).toHaveLength(0);
});
