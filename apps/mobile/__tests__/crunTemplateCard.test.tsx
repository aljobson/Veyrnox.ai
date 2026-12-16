import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { CrunTemplateCard } from '../src/components/templates/CrunTemplateCard';
import type { CrunTemplatePreview } from '../src/lib/crunTemplateSummary';
import { catalogTemplateImageBounds } from '../src/lib/catalogTemplateInputs';
import { t } from '../src/lib/i18n';

jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('expo-video', () => ({ VideoView: jest.requireActual('react-native').View, useVideoPlayer: () => ({ addListener: () => ({ remove: jest.fn() }), play: jest.fn(), pause: jest.fn() }) }));
void [RN.View, RN.Text, RN.Pressable];

const template = (credits: number | null, extra: Partial<CrunTemplatePreview> = {}): CrunTemplatePreview => ({
    catalogId: 'kling:1:1:test', id: 'test', providerTemplateId: 'test', name: 'Test template', category: 'Effects', tag: null,
    coverUrl: null, previewUrl: null, previewKind: null, inputCount: 1, inputRequirement: null, providerCredits: null,
    credits, minInputCount: 1, maxInputCount: 1, requirements: [], prices: [], subjectCategory: 'person', ...extra,
});

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('template action is disabled without a valid price and enabled with one', async () => {
    await act(async () => root.render(<CrunTemplateCard template={template(null)} playing={false} onPlay={() => {}} onUse={() => {}} />));
    let use = root.container.queryAll(node => node.props.accessibilityLabel === t('crunTemplates.use'))[0];
    expect(use.props.accessibilityState.disabled).toBe(true);
    expect(root.container.queryAll(node => node.props.children === t('crunTemplates.priceUnavailable')).length).toBeGreaterThan(0);
    await act(async () => root.render(<CrunTemplateCard template={template(12)} playing={false} onPlay={() => {}} onUse={() => {}} />));
    use = root.container.queryAll(node => node.props.accessibilityLabel === t('crunTemplates.use'))[0];
    expect(use.props.accessibilityState.disabled).toBe(false);
});

test('image limits stay family-specific even when route parameters are tampered', () => {
    expect(catalogTemplateImageBounds('kling', 0, 8)).toEqual({ min: 0, max: 5 });
    expect(catalogTemplateImageBounds('vidu', 2, 8)).toEqual({ min: 2, max: 5 });
    expect(catalogTemplateImageBounds('seedance', 0, 8)).toEqual({ min: 0, max: 8 });
});

test('tapping the template picture opens it like Use, and does nothing without a price', async () => {
    const onUse = jest.fn();
    const preview = () => root.container.queryAll(node => node.props.accessibilityLabel === t('crunTemplates.previewLabel', { name: 'Test template' })
        && typeof node.props.onClick === 'function')[0];
    await act(async () => root.render(<CrunTemplateCard template={template(12)} playing={false} onPlay={() => {}} onUse={onUse} />));
    expect(preview().props.accessibilityRole).toBe('button');
    await act(async () => preview().props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(onUse).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<CrunTemplateCard template={template(null)} playing={false} onPlay={() => {}} onUse={onUse} />));
    expect(preview().props.accessibilityState.disabled).toBe(true);
});

const badge = () => root.container.queryAll(node => typeof node.props.testID === 'string' && node.props.testID.startsWith('crun-subject:'))[0];
const shows = (message: string) => root.container.queryAll(node => node.children.includes(message)).length > 0;

test('a pet-only template carries a warning-styled Pets only badge', async () => {
    await act(async () => root.render(<CrunTemplateCard template={template(12, { name: 'Wiggle Faces', id: 'wiggle_faces_pets', subjectCategory: 'pet' })} playing={false} onPlay={() => {}} onUse={() => {}} />));
    expect(badge().props.testID).toBe('crun-subject:pet');
    expect(shows(t('crunTemplates.subject.badge.pet'))).toBe(true);
    const petStyle = RN.StyleSheet.flatten(badge().props.style);
    await act(async () => root.render(<CrunTemplateCard template={template(12, { subjectCategory: 'person' })} playing={false} onPlay={() => {}} onUse={() => {}} />));
    expect(badge().props.testID).toBe('crun-subject:person');
    expect(shows(t('crunTemplates.subject.badge.person'))).toBe(true);
    expect(shows(t('crunTemplates.subject.badge.pet'))).toBe(false);
    expect(RN.StyleSheet.flatten(badge().props.style).backgroundColor).not.toBe(petStyle.backgroundColor);
});

test.each([
    ['person_and_pet', 'crunTemplates.subject.badge.person_and_pet'],
    ['couple', 'crunTemplates.subject.badge.couple'],
    ['person_or_pet', 'crunTemplates.subject.badge.person_or_pet'],
    ['product', 'crunTemplates.subject.badge.product'],
    ['general', 'crunTemplates.subject.badge.general'],
] as const)('the %s badge names who the template is for', async (subjectCategory, key) => {
    await act(async () => root.render(<CrunTemplateCard template={template(12, { subjectCategory })} playing={false} onPlay={() => {}} onUse={() => {}} />));
    expect(shows(t(key))).toBe(true);
});

test('the badge keeps the real video preview playable', async () => {
    const video = { previewKind: 'video' as const, previewUrl: 'https://cdn.example/wiggle.mp4', coverUrl: 'https://cdn.example/wiggle.png', subjectCategory: 'pet' as const };
    await act(async () => root.render(<CrunTemplateCard template={template(12, video)} playing onPlay={() => {}} onUse={() => {}} />));
    expect(badge()).toBeDefined();
    expect(root.container.queryAll(node => node.props.source?.uri === 'https://cdn.example/wiggle.png').length).toBeGreaterThan(0);
    expect(root.container.queryAll(node => node.props.accessibilityLabel === t('job.playVideo')).length).toBeGreaterThan(0);
});
