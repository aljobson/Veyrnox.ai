import { act, useState } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { BestCutSettings } from '../src/components/editor/BestCutSettings';
import { AutomaticCaptionsSection } from '../src/components/editor/tools/AutomaticCaptionsSection';
import type { EditorSpeechCaptionActions } from '../src/components/editor/tools/useEditorSpeechCaptions';
import { Dropdown, menuPlacement } from '../src/components/ui/Dropdown';
import { BEST_CUT_LANGUAGES } from '../src/lib/bestCutPlan';
import { LANGUAGES } from '../src/lib/language';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
jest.setTimeout(30000);
jest.mock('../src/lib/bestCutSettings', () => ({ readBestCutSettings: async () => ({ captions: true, language: 'auto' }), writeBestCutSettings: async () => {} }));
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); root = createRoot();
    // The test host has no layout, so the row reports where it sits on the owner's phone.
    (RN.View as unknown as { prototype: Record<string, unknown> }).prototype.measureInWindow = (done: (x: number, y: number, w: number, h: number) => void) => done(11, 620, 418, 44); });
afterEach(async () => { await act(async () => root.unmount()); });
const controls = () => root.container.queryAll(n => typeof n.props.onClick === 'function' && typeof n.props.accessibilityLabel === 'string');
const named = (label: string) => controls().filter(n => n.props.accessibilityLabel === label);
const rows = () => controls().filter(n => n.props.accessibilityRole === 'radio');
const press = async (label: string) => { const found = named(label); expect(found).toHaveLength(1); await act(async () => found[0].props.onClick({ nativeEvent: {} })); };

function Captions({ translation, onSource, onTarget }: { translation: boolean; onSource(value: string): void; onTarget(value: string): void }) {
    const [source, setSource] = useState('en-US'), [target, setTarget] = useState('es');
    return <AutomaticCaptionsSection actions={{ status: 'idle', error: null, added: 0, sourceLocale: source, targetLocale: target, boundedAudioReady: true,
        capability: { platform: 'ios', automaticCaptions: true, onDeviceRecognition: true, translation },
        setSourceLocale: (value: string) => { onSource(value); setSource(value); }, setTargetLocale: (value: string) => { onTarget(value); setTarget(value); },
        generate: () => {}, translate: () => {}, cancel: () => {} } as unknown as EditorSpeechCaptionActions} />;
}

test('automatic captions keep the languages closed until asked, then close on a choice', async () => {
    const onSource = jest.fn();
    await act(async () => root.render(<Captions translation={false} onSource={onSource} onTarget={() => {}} />));
    expect(rows()).toHaveLength(0);
    await press('Spoken language · English');
    expect(named('Spoken language · English')[0].props.accessibilityState.expanded).toBe(true);
    expect(rows().map(n => n.props.accessibilityLabel)).toEqual(['English', 'Español', 'Français', 'Deutsch', 'Português', '中文', 'हिन्दी', 'العربية', '日本語', '한국어', 'Русский']);
    expect(rows().filter(n => n.props.accessibilityState.checked).map(n => n.props.accessibilityLabel)).toEqual(['English']);
    await press('Français');
    expect(onSource.mock.calls).toEqual([['fr']]);
    expect(rows()).toHaveLength(0);
    expect(named('Spoken language · Français')).toHaveLength(1);
});

test('the translate-to list leaves out the spoken language', async () => {
    const onTarget = jest.fn();
    await act(async () => root.render(<Captions translation onSource={() => {}} onTarget={onTarget} />));
    await press(`${t('editorSpeech.autoTargetLanguage')} · Español`);
    expect(rows().map(n => n.props.accessibilityLabel)).not.toContain('English');
    await press('Deutsch');
    expect(onTarget.mock.calls).toEqual([['de']]);
});

test('Best Cut opens every language with its flag and saves the choice', async () => {
    const onChange = jest.fn(), label = t('bestCut.language');
    await act(async () => root.render(<BestCutSettings onChange={onChange} />));
    await press(`${label} · ${t('bestCut.auto')}`);
    expect(rows()).toHaveLength(BEST_CUT_LANGUAGES.length + 1);
    const spanish = LANGUAGES.find(item => item.code === 'es')!;
    const flags = root.container.queryAll(n => n.children.includes(spanish.flag) && n.props.accessibilityElementsHidden === true);
    expect(flags.length).toBeGreaterThan(0);
    await press('Español');
    expect(onChange).toHaveBeenLastCalledWith({ captions: true, language: 'es' });
    expect(named(`${label} · Español`)).toHaveLength(1);
});

test('choosing the current value only closes the list, and a dropdown disabled while open stays shut afterwards', async () => {
    const onChange = jest.fn(), options = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }];
    await act(async () => root.render(<Dropdown label="Pick" value="a" options={options} onChange={onChange} />));
    await press('Pick · Alpha'); await press('Alpha');
    expect(onChange).not.toHaveBeenCalled(); expect(rows()).toHaveLength(0);
    await press('Pick · Alpha'); expect(rows()).toHaveLength(2);
    await act(async () => root.render(<Dropdown label="Pick" value="a" options={options} onChange={onChange} disabled />));
    expect(rows()).toHaveLength(0);
    await act(async () => root.render(<Dropdown label="Pick" value="a" options={options} onChange={onChange} />));
    expect(rows()).toHaveLength(0);
});

const phone = { height: 956, top: 62, bottom: 34 };
test('the list drops below its row and ends on half a language when it has to scroll', () => {
    const { top, height } = menuPlacement({ x: 11, y: 620, width: 418, height: 44 }, 11, phone);
    expect(top).toBe(668);
    expect(height / 44 % 1).toBe(0.5);
    expect(height / 44).toBeGreaterThan(4);
    expect(top + height).toBeLessThanOrEqual(phone.height - phone.bottom);
});
test('near the bottom the list opens upwards and shows every language that fits', () => {
    const { top, height } = menuPlacement({ x: 11, y: 800, width: 418, height: 44 }, 11, phone);
    expect(height).toBe(11 * 44 + 2);
    expect(top + height).toBe(796);
});
test('a short list takes only the height it needs', () => {
    expect(menuPlacement({ x: 0, y: 200, width: 300, height: 44 }, 2, phone)).toEqual({ top: 248, height: 90 });
});
test('tapping outside closes the list without choosing', async () => {
    const onChange = jest.fn();
    await act(async () => root.render(<Dropdown label="Pick" value="a" options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]} onChange={onChange} />));
    await press('Pick · Alpha'); expect(rows()).toHaveLength(2);
    await press('Close'); expect(rows()).toHaveLength(0); expect(onChange).not.toHaveBeenCalled();
});
