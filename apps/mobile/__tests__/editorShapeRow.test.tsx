import { act, useState } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorShapeRow } from '../src/components/editor/EditorShapeRow';
import { MusicLyricTools } from '../src/components/music/MusicLyricTools';
import { t } from '../src/lib/i18n';
import { emptyTimeline, type Canvas, type Timeline } from '../src/lib/nativeEditorModel';

void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.TextInput, RN.Modal];
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
const all = (test: (props: any) => boolean) => root.container.queryAll(n => test(n.props));
const button = (label: string) => all(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel).startsWith(label) && typeof p.onClick === 'function')[0];
const shapes = () => all(p => p.accessibilityRole === 'radio');
const press = (node: any) => act(async () => { node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
beforeEach(() => { root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

describe('the shape under the Simple editor preview', () => {
    const changed = jest.fn(), settings = jest.fn();
    function Row({ timeline = emptyTimeline() }: { timeline?: Timeline }) {
        const [open, setOpen] = useState(false), [canvas, setCanvas] = useState({ aspect_ratio: '9:16', frame_rate: 30 } as Canvas);
        return <EditorShapeRow canvas={canvas} timeline={timeline} open={open} onOpen={setOpen} onSettings={settings}
            onCanvas={patch => { changed(patch); setCanvas({ ...canvas, ...patch }); }} />;
    }
    beforeEach(() => jest.clearAllMocks());

    test('drops a list open, says so, changes the picture without a covering page and closes on a choice', async () => {
        await act(async () => root.render(<Row />));
        expect(shapes()).toHaveLength(0);
        expect(button(`${t('editor.shape')} ·`).props.accessibilityState.expanded).toBe(false);
        await press(button(`${t('editor.shape')} ·`));
        expect(button(`${t('editor.shape')} ·`).props.accessibilityState.expanded).toBe(true);
        expect(root.container.queryAll(n => n.type === 'RCTModalHostView' || n.type === 'Modal')).toHaveLength(0);
        const square = () => shapes().find(n => n.props.accessibilityLabel === '1:1')!;
        expect(square().props.accessibilityState).toMatchObject({ checked: false });
        await press(square());
        expect(changed).toHaveBeenCalledWith({ aspect_ratio: '1:1' });
        expect(shapes()).toHaveLength(0);
        await press(button(`${t('editor.shape')} · 1:1`));
        expect(square().props.accessibilityState).toMatchObject({ checked: true });
        await press(square());
        expect(changed).toHaveBeenCalledTimes(1);
    });

    test('Original is a row of its own that Canvas settings never covers', async () => {
        const timeline = { ...emptyTimeline(), media: { a: { id: 'a', kind: 'video', name: 'Take', frames: 300, hasAudio: true, width: 603, height: 1311 } } } as unknown as Timeline;
        await act(async () => root.render(<Row timeline={timeline} />)); await press(button(`${t('editor.shape')} ·`));
        const original = shapes().find(n => n.props.accessibilityLabel === t('editorParity.original'))!;
        await press(original);
        expect(changed).toHaveBeenCalledWith({ aspect_ratio: 'custom:201x437' });
        expect(button(`${t('editor.shape')} · ${t('editorParity.original')}`)).toBeTruthy();
    });

    test('Canvas settings stays under the shapes, outside the part that scrolls', async () => {
        await act(async () => root.render(<Row />)); await press(button(`${t('editor.shape')} ·`));
        const strip = all(p => p.testID === 'editor-shape-choices')[0];
        expect(strip.queryAll(n => n.props.accessibilityLabel === t('editorParity.canvasSettings'))).toHaveLength(0);
        await press(button(t('editorParity.canvasSettings')));
        expect(settings).toHaveBeenCalledTimes(1);
    });
});

test('the "select lines" message is gone when Edit lines is opened again', async () => {
    await act(async () => root.render(<MusicLyricTools value="Some words" max={500} onChange={jest.fn()} onSelectionChange={jest.fn()} onFocus={jest.fn()} tools={{ onEditSelection: jest.fn() }} />));
    const alert = () => all(p => p.accessibilityRole === 'alert');
    await press(button(t('music.lyricTools.editLines')));
    const request = all(p => p.accessibilityLabel === t('music.lyricTools.request') && typeof p.onChangeText === 'function')[0];
    await act(async () => request.props.onChangeText('Make it warmer'));
    await press(button(t('music.lyricTools.editInChat')));
    expect(alert().length).toBeGreaterThan(0);
    await press(button(t('music.lyricTools.editLines'))); await press(button(t('music.lyricTools.editLines')));
    expect(alert()).toHaveLength(0);
});
