import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { ComposerStatus } from '../src/components/create/ComposerStatus';

void [RN.View, RN.Text];
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const lines = () => root.container.queryAll(n => n.children.some(c => typeof c === 'string'));

test('a blocking error is shown even when a notice comes first', async () => {
    await act(async () => root.render(<ComposerStatus messages={[{ text: 'Draft restored' }, null, { text: 'Not enough Credits', danger: true }]} />));
    expect(lines().map(n => n.children.join(''))).toEqual(['Not enough Credits']);
});

test('with no error the first notice is shown', async () => {
    await act(async () => root.render(<ComposerStatus messages={[false, { text: 'Draft restored' }, { text: 'Takes a minute' }]} />));
    expect(lines().map(n => n.children.join(''))).toEqual(['Draft restored']);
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
