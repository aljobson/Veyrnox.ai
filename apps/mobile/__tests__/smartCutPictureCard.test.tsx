import React, { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { t } from '../src/lib/i18n';
import { SmartCutPictureCard } from '../src/components/smart-cut/SmartCutPictureCard';

let mockSample: jest.Mock;
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
jest.mock('../src/lib/media', () => ({ mediaApi: () => ({ getAsset: jest.fn(async () => ({ mime_type: 'video/mp4', url: 'https://example.test/clip.mp4' })) }) }));
jest.mock('../src/lib/smartCutPicture', () => ({
    ...jest.requireActual('../src/lib/smartCutPicture'),
    samplePicture: (...args: unknown[]) => mockSample(...args),
    analysePicture: (frames: { t: number }[]) => ({ shotChanges: [], flagged: [{ kind: 'dark', start: frames[0]?.t ?? 1, end: (frames[0]?.t ?? 1) + 1 }] }),
}));
jest.mock('../src/components/ui', () => ({
    Button: ({ label, onPress, disabled }: any) => {
        const React = require('react');
        const { Pressable, Text } = require('react-native');
        return React.createElement(Pressable, { accessibilityRole: 'button', accessibilityLabel: label, disabled, onPress }, React.createElement(Text, null, label));
    },
    Card: ({ children }: any) => require('react').createElement(require('react-native').View, null, children),
    Text: ({ children, ...props }: any) => require('react').createElement(require('react-native').Text, props, children),
    themedStyles: (create: any) => () => create({ borderSubtle: '#ddd' }),
    useThemedStyles: (styles: any) => styles({}, 'light'),
}));
jest.mock('../src/theme', () => ({ ds: { space: { sm: 4, md: 8 } } }));

const clips = [{ jobId: 'job-1', label: 'Take one', length: 5, start: 0, end: 5, aspect: 1.5 }];
let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockSample = jest.fn().mockResolvedValue({ frames: [], step: 0.25 });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.clearAllMocks(); });

test('a failed recheck clears prior findings and offers a fresh retry', async () => {
    await act(async () => root.render(<SmartCutPictureCard clips={clips} onApply={jest.fn()} />));
    const button = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label && (typeof node.props.onPress === 'function' || typeof node.props.onClick === 'function'))[0];

    await act(async () => { const target = button(t('app.smartCut.picture.run')); (target.props.onPress ?? target.props.onClick)(); });
    expect(root.container.queryAll(node => node.children.includes(t('app.smartCut.picture.kind.dark')))).toHaveLength(1);

    mockSample.mockRejectedValueOnce(new Error('picture_unreadable'));
    await act(async () => { const target = button(t('app.smartCut.picture.again')); (target.props.onPress ?? target.props.onClick)(); });
    expect(root.container.queryAll(node => node.children.includes(t('app.smartCut.picture.kind.dark')))).toHaveLength(0);
    expect(root.container.queryAll(node => node.children.includes(t('app.smartCut.picture.unreadable')))).toHaveLength(1);
    expect(button(t('app.smartCut.picture.run'))).toBeTruthy();

    await act(async () => { const target = button(t('app.smartCut.picture.run')); (target.props.onPress ?? target.props.onClick)(); });
    expect(root.container.queryAll(node => node.children.includes(t('app.smartCut.picture.kind.dark')))).toHaveLength(1);
    expect(root.container.queryAll(node => node.children.includes(t('app.smartCut.picture.unreadable')))).toHaveLength(0);
});

test('a late completion from an older clip set cannot replace the latest findings', async () => {
    let finishOld!: (value: { frames: { t: number }[]; step: number }) => void;
    mockSample.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; })).mockResolvedValueOnce({ frames: [{ t: 5 }], step: 0.25 });
    const clips2 = [{ ...clips[0], start: 1, end: 6 }];
    await act(async () => root.render(<SmartCutPictureCard clips={clips} onApply={jest.fn()} />));
    const button = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label && (typeof node.props.onPress === 'function' || typeof node.props.onClick === 'function'))[0];

    await act(async () => { const target = button(t('app.smartCut.picture.run')); (target.props.onPress ?? target.props.onClick)(); });
    await act(async () => root.render(<SmartCutPictureCard clips={clips2} onApply={jest.fn()} />));
    await act(async () => { const target = button(t('app.smartCut.picture.run')); (target.props.onPress ?? target.props.onClick)(); });
    expect(root.container.queryAll(node => node.children.includes('0:05.0') && node.children.includes('0:06.0'))).toHaveLength(1);

    await act(async () => finishOld({ frames: [{ t: 1 }], step: 0.25 }));
    expect(root.container.queryAll(node => node.children.includes('0:05.0') && node.children.includes('0:06.0'))).toHaveLength(1);
    expect(root.container.queryAll(node => node.children.includes('0:01.0') && node.children.includes('0:02.0'))).toHaveLength(0);
});
