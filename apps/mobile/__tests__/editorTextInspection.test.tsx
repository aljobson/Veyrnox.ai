import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createRef, type ComponentRef } from 'react';
import { Dimensions, I18nManager, StyleSheet, Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { TITLE_STYLES } from '../../../app/veyrnox/_lib/editorPresets.mjs';
import { BODY_MAX_FONT_SCALE } from '../src/lib/a11y';
import { PreparedText } from '../src/components/editor/CaptionWords';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { EditorTextOverlay } from '../src/components/editor/EditorTextOverlay';
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
import { TextStyleCatalog } from '../src/components/editor/tools/TextStyleCatalog';
import { AnimationPanel } from '../src/components/editor/tools/AnimationPanel';
import { useTextActions, type TextActions } from '../src/components/editor/tools/useTextActions';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { ACTIVE_LOCALES, CATALOGS, chooseLocale, t } from '../src/lib/i18n';
import { tokensForScheme } from '../src/theme';
import { webSequenceV3 } from './fixtures/webSequenceV3';

void [Text, View];
let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    chooseLocale('en');
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); chooseLocale('en'); });

test('Outlined tile has a light sample surface and a document-coloured outline', async () => {
    const preset = TITLE_STYLES.find(p => p.name === 'Outlined')!;
    const before = JSON.stringify(preset);
    await act(async () => root.render(<TextStyleCatalog onPick={jest.fn()} />));
    const samples = root.container.queryAll(n => n.children.includes('Aa') && !!n.props.style);
    const sample = samples.find(n => StyleSheet.flatten(n.props.style).color === preset.style.color)!;
    expect(StyleSheet.flatten(sample.parent!.props.style).backgroundColor).toBe(tokensForScheme('light').surface);
    expect(StyleSheet.flatten(sample.props.style)).toMatchObject({
        color: preset.style.color, textShadowColor: preset.style.stroke,
        textShadowOffset: { width: 0, height: 0 }, textShadowRadius: preset.style.strokeWidth * 18 / (7.2 * preset.size),
    });
    expect(JSON.stringify(preset)).toBe(before);
});

test('Outlined playback overlay preserves fill and approximates its outline', async () => {
    const preset = TITLE_STYLES.find(p => p.name === 'Outlined')!;
    const item = { ...webSequenceV3().text[0], style: preset.style, size: preset.size };
    const before = JSON.stringify(item);
    await act(async () => root.render(<EditorTextOverlay item={item} />));
    const caption = root.container.queryAll(n => n.children.includes(item.text) && !!n.props.style)[0];
    expect(StyleSheet.flatten(caption.props.style)).toMatchObject({ color: '#000000', textShadowColor: '#ffffff',
        textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 1 });
    expect(JSON.stringify(item)).toBe(before);
});

test.each([
    ['left', 'flex-start'], ['center', 'center'], ['right', 'flex-end'],
])('%s overlay alignment positions natural-width text within its wrapper', async (align, alignItems) => {
    const item = { ...webSequenceV3().text[0], style: { align } };
    await act(async () => root.render(<EditorTextOverlay item={item} />));
    const caption = root.container.queryAll(n => n.children.includes(item.text) && !!n.props.style)[0];
    const captionStyle = StyleSheet.flatten(caption.props.style);
    expect(captionStyle.textAlign).toBe(align);
    expect(captionStyle.width).toBeUndefined();
    expect(captionStyle.position).not.toBe('absolute');
    expect(captionStyle.bottom).toBeUndefined();
    expect(captionStyle.maxWidth).not.toBe('84%');
    expect(StyleSheet.flatten(caption.parent!.props.style)).toMatchObject({
        position: 'absolute', left: '8%', top: '85%', width: '84%', alignItems,
    });
});

test('left-aligned overlay keeps a fixed LTR wrapper in an RTL app', async () => {
    const rtl = jest.replaceProperty(I18nManager, 'isRTL', true);
    try {
        const item = { ...webSequenceV3().text[0], style: { align: 'left' } };
        await act(async () => root.render(<EditorTextOverlay item={item} />));
        const caption = root.container.queryAll(n => n.children.includes(item.text) && !!n.props.style)[0];
        expect(StyleSheet.flatten(caption.parent!.props.style)).toMatchObject({
            direction: 'ltr', left: '8%', top: '85%', alignItems: 'flex-start',
        });
        expect(StyleSheet.flatten(caption.props.style).writingDirection).toBeUndefined();
    } finally {
        rtl.restore();
    }
});

test('left-aligned overlay keeps its background off the full-width wrapper', async () => {
    const item = { ...webSequenceV3().text[0],
        style: { align: 'left', background: '#123456', backgroundOpacity: 0.5 } };
    await act(async () => root.render(<EditorTextOverlay item={item} />));
    const caption = root.container.queryAll(n => n.children.includes(item.text) && !!n.props.style)[0];
    const captionStyle = StyleSheet.flatten(caption.props.style);
    expect(captionStyle.backgroundColor).toBe('rgba(18,52,86,0.5)');
    expect(captionStyle.width).toBeUndefined();
    const fullWidthElements = root.container.queryAll(n => !!n.props.style
        && StyleSheet.flatten(n.props.style).width === '84%');
    expect(fullWidthElements.length).toBeGreaterThan(0);
    for (const element of fullWidthElements) {
        expect(StyleSheet.flatten(element.props.style).backgroundColor).toBeUndefined();
    }
});

test.each([
    ['en', '1 frame · 0.03 seconds', '15 frames · 0.50 seconds'],
    ['de', '1 Frame · 0,03 s', '15 Frames · 0,50 s'],
])('%s animation duration renders localized singular frames and two decimal places', async (locale, singular, initial) => {
    chooseLocale(locale);
    const tl = webSequenceV3(), show = (duration: number) => act(async () => root.render(<AnimationPanel selection={{ track: 'text', id: tl.text[0].id }}
        selected={{ ...tl.text[0], animation: { in: 'fade', out: 'none', duration } }} />));
    const slider = () => root.container.queryAll(n => n.props.accessibilityRole === 'adjustable'
        && n.props.accessibilityLabel === t('editorText.duration'))[0];
    await show(15); expect(slider().props.accessibilityValue.text).toBe(initial);
    await show(1); expect(slider().props.accessibilityValue).toMatchObject({ now: 1, text: singular });
    expect(root.container.queryAll(n => n.children.includes(singular)).length).toBeGreaterThan(0);
});

test.each(ACTIVE_LOCALES)('%s supplies every CLDR form for frame readouts', locale => {
    for (const category of new Intl.PluralRules(locale).resolvedOptions().pluralCategories) {
        expect(CATALOGS[locale]?.[`editorText.framesSeconds.${category}`]).toContain('{count}');
    }
});

test.each(['ja', 'ko', 'zh'])('%s distinguishes style presets from the selected text style', locale => {
    chooseLocale(locale);
    expect(t('editorText.catalog')).not.toBe(t('editorText.style'));
});

test.each(['style', 'typography', 'applyAnimation', 'resetAnimation'] as const)('%s explains the required selection', async action => {
    const setProblem = jest.fn(), applyTimeline = jest.fn();
    let actions: TextActions;
    function Harness() {
        actions = useTextActions({ timeline: webSequenceV3(), selection: null, applyTimeline, setProblem,
            setSelection: jest.fn(), setSelections: jest.fn(), setTool: jest.fn(), frameStore: createFrameStore() });
        return null;
    }
    await act(async () => root.render(<Harness />));
    await act(async () => {
        if (action === 'style') actions.style('color', '#ffffff');
        else if (action === 'typography') actions.typography('italic', true);
        else if (action === 'applyAnimation') actions.applyAnimation('in', 'fade', {});
        else actions.resetAnimation();
    });
    expect(setProblem).toHaveBeenCalledWith(t(action === 'style' || action === 'typography'
        ? 'editor.selectatextlayeronthetimeline' : 'editorText.visualSelection'));
    expect(applyTimeline).not.toHaveBeenCalled();
});

test('playback retains the original unrelated media and empty-state lines', () => {
    const source = readFileSync(join(__dirname, '../src/components/editor/EditorPlayback.tsx'), 'utf8').split('\n');
    const from = source.findIndex(line => line.includes('layers.map(({ visual: { clip, media, transition }'));
    expect(from).toBeGreaterThan(-1);
    const ordinary = source.slice(from, from + 6).join('\n');
    expect(ordinary).toContain("key={onPreviewReady && active.length === 1 ? 'comparison:' + media.id : clip.id}");
    expect(ordinary).toContain('clip={clip} media={media} frameStore={frameStore}');
    expect(source.map(line => line.trim())).toContain("{!active.length && !plan.texts.length ? <><NativeText style={styles.previewMark}>{t('editor.v')}</NativeText><NativeText style={styles.previewLabel}>{timeline.video.length ? t('editor.movetheplayheadontoavisualclip') : t('editor.previewEmpty')}</NativeText></> : null}");
});

test.each([[288,162],[135,240]])('composition text measures and fits a %i × %i canvas', async (width,height)=>{
    const item={ ...webSequenceV3().text[0], caption:false, style:undefined, text:'Welcome', x:.5,y:.85,size:6 };
    await act(async()=>root.render(<EditorTextOverlay item={item} canvas={{width,height}}/>));
    const line=()=>root.container.queryAll(n=>n.children.includes(item.text) && typeof n.props.onLayout==='function')[0];
    expect(StyleSheet.flatten(line().props.style).opacity).toBe(0);
    await act(async()=>line().props.onLayout({nativeEvent:{layout:{width:360}}}));
    const style=StyleSheet.flatten(line().props.style);
    expect(style.opacity).not.toBe(0);
    expect(style.fontSize).toBeCloseTo(.06*height);
    expect(style.transform[0].scaleX).toBeCloseTo(.92*width/360);
    expect(line().props.allowFontScaling).not.toBe(false);
    expect(line().props.maxFontSizeMultiplier).toBe(BODY_MAX_FONT_SCALE);
});

for (const [width,height] of [[135,240],[288,162]]) {
    test.each(['highlight','karaoke'] as const)('timed %s retains separate lines at '+width,async mode=>{
        const item={...webSequenceV3().text[0],start:3,len:10,text:'First\n\nSecond',wordStyle:{mode,color:'#aaff00'},
            words:[{text:'First',start:0,len:4},{text:'Second',start:4,len:6}]};
        for (const frame of [3,7]) {
            await act(async()=>root.render(<EditorTextOverlay item={item} canvas={{width,height}} frame={frame}/>));
            const rows=root.container.queryAll(n=>n.props.numberOfLines===1 && typeof n.props.onLayout==='function');
            expect(rows).toHaveLength(2);
            await act(async()=>rows.forEach(row=>row.props.onLayout({nativeEvent:{layout:{width:80}}})));
            for (const row of rows) expect(StyleSheet.flatten(row.props.style).opacity).not.toBe(0);
            const highlighted=root.container.queryAll(n=>n.props.style?.color==='#aaff00').flatMap(n=>n.children);
            expect(highlighted).toEqual(frame===3?['First']:mode==='highlight'?['Second']:['First','Second']);
        }
    });
}

test('a one-frame I ignores a late long-line measurement', async()=>{
    const item={ ...webSequenceV3().text[0],caption:false,style:undefined,x:.5,y:.85,size:6 };
    const draw=async(text:string,width:number)=>act(async()=>root.render(<EditorTextOverlay item={{...item,text}} canvas={{width,height:240}}/>));
    const row=()=>root.container.queryAll(n=>n.props.numberOfLines===1 && typeof n.props.onLayout==='function')[0];
    await draw('W'.repeat(48),135);
    const old=row().props.onLayout;
    await act(async()=>old({nativeEvent:{layout:{width:360}}}));
    await draw('I',135);
    await act(async()=>old({nativeEvent:{layout:{width:400}}}));
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBe(1);
    expect(root.container.queryAll(n=>n.props.adjustsFontSizeToFit)).toHaveLength(0);
});

test.each([[135,240,165],[288,162,318]])('premeasures one-frame word before its only presentation at %i',async(width,height,natural)=>{
    const timeline=webSequenceV3();
    const wide='W'.repeat(40);
    const item={...timeline.text[0],caption:true,start:3,len:7,text:'I '+wide+' I',wordStyle:{mode:'word' as const,color:'#aaaaff'},
        words:[{start:0,len:5,text:'I'},{start:5,len:1,text:wide},{start:6,len:1,text:'I'}]};
    timeline.text=[item];
    const canvas={width,height};
    const draw=(frame:number)=>act(async()=>root.render(<PreparedText {...{timeline,canvas,frame}}>
        <EditorTextOverlay {...{item,frame,canvas}}/>
    </PreparedText>));
    await draw(7);
    const measure=root.container.queryAll(n=>n.children.includes(wide) && !!n.props.onLayout)[0].props.onLayout;
    await act(async()=>measure({nativeEvent:{layout:{width:natural}}}));
    await draw(8);
    const scale=()=>StyleSheet.flatten(root.container.queryAll(n=>!!n.props.onLayout && StyleSheet.flatten(n.props.style)?.transform)[0].props.style).transform[0].scaleX;
    expect(scale()).toBeCloseTo(width*.92/natural);
    await draw(9);
    await act(async()=>measure({nativeEvent:{layout:{width:400}}}));
    expect(scale()).toBe(1);
});

test.each([[135,240],[288,162]])('warms two lines, retains a blank row and fits spaced text at %i',async(width,height)=>{
    const timeline=webSequenceV3(), canvas={width,height};
    const wide='W'.repeat(48);
    const item={...timeline.text[0],caption:false,text:wide+'\n\nI',start:6,len:1,size:6,style:{letterSpacing:30}};
    timeline.text=[item];
    const draw=(frame:number)=>act(async()=>root.render(<PreparedText {...{timeline,canvas,frame}}>
        {frame===6 && <EditorTextOverlay {...{item,frame,canvas}}/>}
    </PreparedText>));
    const probes=()=>root.container.queryAll(n=>typeof n.props.onLayout==='function' && n.props.numberOfLines===1);
    await draw(5);
    expect(probes().map(n=>n.children[0])).toEqual([wide,'I']);
    for (const probe of probes()) expect(probe.props.maxFontSizeMultiplier).toBe(BODY_MAX_FONT_SCALE);
    const natural=47*30*height/720+48*.06*height;
    await act(async()=>probes().forEach((n,i)=>n.props.onLayout({nativeEvent:{layout:{width:i?8:natural}}})));
    await draw(6);
    expect(StyleSheet.flatten(probes()[0].props.style).transform[0].scaleX).toBeCloseTo(width*.92/natural);
    const rows=root.container.queryAll(n=>typeof StyleSheet.flatten(n.props.style)?.top==='number' && n.props.testID!=='editor-live-title');
    const top=rows.map(n=>StyleSheet.flatten(n.props.style).top);
    const fontScale = Math.min(Dimensions.get('window').fontScale, BODY_MAX_FONT_SCALE);
    expect(top[1]-top[0]).toBeCloseTo(2*fontScale*StyleSheet.flatten(probes()[0].props.style).lineHeight);
    await draw(30);
    await draw(6);
    expect(StyleSheet.flatten(probes()[0].props.style).transform[0].scaleX).toBeCloseTo(width*.92/natural);
});

test('34 two-line starts and 40 seeks use measured widths before any visible layout callback',async()=>{
    const timeline=webSequenceV3(), canvas={width:135,height:240};
    timeline.text=Array.from({length:34},(_,i)=>({
        ...timeline.text[0],id:String(i),caption:false,text:'first '+i+'\nsecond '+i,start:1+i*12,len:1,size:6,
    }));
    const draw=(frame:number)=>act(async()=>root.render(<PreparedText {...{timeline,canvas,frame}}>
        {timeline.text.filter(item=>item.start===frame).map(item=><EditorTextOverlay key={item.id} {...{item,frame,canvas}}/>)}
    </PreparedText>));
    const rows=()=>root.container.queryAll(n=>typeof n.props.onLayout==='function' && n.props.numberOfLines===1);
    function verify() {
        expect(rows()).toHaveLength(2);
        rows().forEach((n,i)=>expect(StyleSheet.flatten(n.props.style).transform[0].scaleX).toBeCloseTo(124.2/(300+i*100)));
    }
    for(const item of timeline.text){
        await draw(item.start-1);
        await act(async()=>rows().forEach((n,i)=>n.props.onLayout({nativeEvent:{layout:{width:300+i*100}}})));
        await draw(item.start);
        verify();
    }
    for(let i=0;i<40;i++){
        await draw(timeline.text[i*13%34].start);
        verify();
    }
});

test.each([[135,240],[288,162]])('cold Fabric layout fits the complete spaced line at %i before onLayout',async(width,height)=>{
    const item={...webSequenceV3().text[0],caption:false,text:'W'.repeat(48),size:6,style:{letterSpacing:30}};
    const natural=Math.round((47*30/720+48*.06)*height);
    const host=createRef<ComponentRef<typeof Text>>();
    await act(async()=>root.render(<Text ref={host}>probe</Text>));
    const prototype=Object.getPrototypeOf(host.current!);
    const old=Object.getOwnPropertyDescriptor(prototype,'offsetWidth');
    const read=jest.fn(()=>natural);
    Object.defineProperty(prototype,'offsetWidth',{configurable:true,get:read});
    try {
        await act(async()=>root.render(<EditorTextOverlay item={item} canvas={{width,height}}/>));
        const row=root.container.queryAll(n=>n.children.includes(item.text) && typeof n.props.onLayout==='function')[0];
        const style=StyleSheet.flatten(row.props.style);
        expect(read).toHaveBeenCalled();
        expect(style.transform[0].scaleX).toBeCloseTo(width*.92/(natural+.5),5);
        expect(style.fontSize).toBeCloseTo(.06*height);
        expect(style.letterSpacing).toBeCloseTo(30*height/720);
    } finally {
        if(old) Object.defineProperty(prototype,'offsetWidth',old);
        else Reflect.deleteProperty(prototype,'offsetWidth');
    }
});

test('deferred cold one-frame cue holds playback until measured, then reveals at exact scale without provisional paint', async () => {
    const timeline = webSequenceV3(), canvas = { width: 135, height: 240 };
    const wide = 'W'.repeat(48);
    const item = { ...timeline.text[0], caption: false, text: wide, start: 6, len: 1, size: 6, style: { letterSpacing: 30 } };
    timeline.text = [item];
    const onPending = jest.fn(), onUnavailable = jest.fn();
    await act(async () => root.render(<PreparedText timeline={timeline} canvas={canvas} frame={6}
        onPendingChange={onPending} onUnavailableChange={onUnavailable}>
        <EditorTextOverlay item={item} frame={6} canvas={canvas} />
    </PreparedText>));
    const row = () => root.container.queryAll(n => n.children.includes(wide) && typeof n.props.onLayout === 'function')[0];
    expect(onPending).toHaveBeenLastCalledWith(true);
    expect(onUnavailable).not.toHaveBeenCalledWith(true);
    expect(StyleSheet.flatten(row().props.style).opacity).toBe(0);
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBe(1);
    const natural = 600;
    await act(async () => row().props.onLayout({ nativeEvent: { layout: { width: natural } } }));
    expect(onPending).toHaveBeenLastCalledWith(false);
    expect(StyleSheet.flatten(row().props.style).opacity).not.toBe(0);
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / natural);
});

test('missing deferred layout fails explicitly after timeout, signals timeout before releasing hold, and ignores late timeout after unmount', async () => {
    jest.useFakeTimers();
    try {
        const timeline = webSequenceV3(), canvas = { width: 135, height: 240 };
        const item = { ...timeline.text[0], caption: false, text: 'Unmeasured', start: 6, len: 1, size: 6 };
        timeline.text = [item];
        const order: string[] = [];
        const onPending = jest.fn((v: boolean) => order.push(`pending:${v}`));
        const onUnavailable = jest.fn((v: boolean) => order.push(`unavailable:${v}`));
        const onTimeout = jest.fn(() => order.push('timeout'));
        await act(async () => root.render(<PreparedText timeline={timeline} canvas={canvas} frame={6}
            onPendingChange={onPending} onUnavailableChange={onUnavailable} onTimeout={onTimeout}>
            <EditorTextOverlay item={item} frame={6} canvas={canvas} />
        </PreparedText>));
        expect(onPending).toHaveBeenLastCalledWith(true);
        await act(async () => jest.advanceTimersByTimeAsync(1500));
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(onUnavailable).toHaveBeenLastCalledWith(true);
        expect(onPending).toHaveBeenLastCalledWith(false);
        expect(order.indexOf('timeout')).toBeLessThan(order.indexOf('pending:false'));
        const row = root.container.queryAll(n => n.children.includes('Unmeasured') && typeof n.props.onLayout === 'function')[0];
        expect(StyleSheet.flatten(row.props.style).opacity).toBe(0);
        // Unmounting row before timeout clears timer and never fires false unavailable later.
        onUnavailable.mockClear(); onTimeout.mockClear();
        await act(async () => root.render(<PreparedText timeline={timeline} canvas={canvas} frame={7}
            onPendingChange={onPending} onUnavailableChange={onUnavailable} onTimeout={onTimeout}>{null}</PreparedText>));
        await act(async () => jest.advanceTimersByTimeAsync(2000));
        expect(onTimeout).not.toHaveBeenCalled();
        expect(onUnavailable).not.toHaveBeenCalledWith(true);
    } finally { jest.useRealTimers(); }
});

test('rotation invalidates cached widths and ignores stale orientation callbacks', async () => {
    const timeline = webSequenceV3();
    const item = { ...timeline.text[0], caption: false, text: 'Rotate me', start: 0, len: 30, size: 6 };
    timeline.text = [item];
    const onPending = jest.fn();
    const draw = (canvas: { width: number; height: number }) => act(async () => root.render(
        <PreparedText timeline={timeline} canvas={canvas} frame={0} onPendingChange={onPending}>
            <EditorTextOverlay item={item} frame={0} canvas={canvas} />
        </PreparedText>));
    const row = () => root.container.queryAll(n => n.children.includes('Rotate me') && typeof n.props.onLayout === 'function')[0];
    await draw({ width: 135, height: 240 });
    const portraitLayout = row().props.onLayout;
    await act(async () => portraitLayout({ nativeEvent: { layout: { width: 360 } } }));
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / 360);
    await draw({ width: 288, height: 162 });
    expect(onPending).toHaveBeenLastCalledWith(true);
    expect(StyleSheet.flatten(row().props.style).opacity).toBe(0);
    await act(async () => portraitLayout({ nativeEvent: { layout: { width: 360 } } }));
    expect(StyleSheet.flatten(row().props.style).opacity).toBe(0);
    await act(async () => row().props.onLayout({ nativeEvent: { layout: { width: 400 } } }));
    expect(onPending).toHaveBeenLastCalledWith(false);
    expect(StyleSheet.flatten(row().props.style).opacity).not.toBe(0);
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBeCloseTo(288 * .92 / 400);
});

test('delayed custom font readiness invalidates substitute width and remeasures with the custom family', async () => {
    const family = 'VXFont_' + 'a'.repeat(64);
    const timeline = webSequenceV3(), canvas = { width: 135, height: 240 };
    const item = { ...timeline.text[0], caption: false, text: 'Brand Title', start: 0, len: 30, size: 6, style: { font: family } };
    timeline.text = [item];
    const onPending = jest.fn();
    const draw = (ready: boolean) => act(async () => root.render(
        <PreparedText timeline={timeline} canvas={canvas} frame={0} fontReady={f => ready && f === family} onPendingChange={onPending}>
            <EditorTextOverlay item={item} frame={0} canvas={canvas} fontReady={f => ready && f === family} />
        </PreparedText>));
    const row = () => root.container.queryAll(n => n.children.includes('Brand Title') && typeof n.props.onLayout === 'function')[0];
    await draw(false);
    expect(StyleSheet.flatten(row().props.style).fontFamily).toBeUndefined();
    await act(async () => row().props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / 200);
    await draw(true);
    expect(StyleSheet.flatten(row().props.style).fontFamily).toBe(family);
    expect(StyleSheet.flatten(row().props.style).opacity).toBe(0);
    expect(onPending).toHaveBeenLastCalledWith(true);
    await act(async () => row().props.onLayout({ nativeEvent: { layout: { width: 320 } } }));
    expect(onPending).toHaveBeenLastCalledWith(false);
    expect(StyleSheet.flatten(row().props.style).opacity).not.toBe(0);
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / 320);
});

test.each(ACTIVE_LOCALES)('%s editorAi.noTitleSpace keeps {title} and omits misleading timing advice (K1)', locale => {
    const text = CATALOGS[locale]?.['editorAi.noTitleSpace'] ?? '';
    expect(text).toContain('{title}');
    expect(text).not.toMatch(/timing|Zeit|التوقيت|momento|调整时间|समय|moment|время|tempo|시간|時間/i);
});

test('PlaybackPreview prevents unmeasured fallback paint and holds playback before first positive canvas layout (QA-15-01)', async () => {
    jest.useFakeTimers();
    try {
        const timeline = webSequenceV3(), store = createFrameStore(0);
        const wide = 'W'.repeat(40);
        timeline.text = [{ ...timeline.text[0], caption: false, text: wide, start: 0, len: 1, size: 6 }];
        const onPending = jest.fn(), onTimeout = jest.fn();
        await act(async () => root.render(<PlaybackPreview frameStore={store} timeline={timeline}
            api={{ request: jest.fn() }} playing localMediaUris={{}}
            onTextPending={onPending} onTextTimeout={onTimeout} />));
        // Before container onLayout (canvas 0x0): zero unmeasured full-opacity caption text and playback is held.
        expect(root.container.queryAll(n => n.children.includes(wide))).toHaveLength(0);
        expect(onPending).toHaveBeenLastCalledWith(true);
        // Deliver positive container layout: pending stays true without dipping false while FittedLine measures.
        const container = root.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
        onPending.mockClear();
        await act(async () => container.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
        expect(onPending).not.toHaveBeenCalledWith(false);
        const row = () => root.container.queryAll(n => n.children.includes(wide) && typeof n.props.onLayout === 'function')[0];
        expect(StyleSheet.flatten(row().props.style).opacity).toBe(0);
        // Deliver row layout: reveals exact measured text and releases hold.
        await act(async () => row().props.onLayout({ nativeEvent: { layout: { width: 300 } } }));
        expect(onPending).toHaveBeenLastCalledWith(false);
        expect(StyleSheet.flatten(row().props.style).opacity).not.toBe(0);
        expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / 300);
        expect(onTimeout).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
});

test('PlaybackPreview zero-size canvas times out explicitly with persistent failure, retry, and recovery (QA-15-01)', async () => {
    jest.useFakeTimers();
    try {
        const timeline = webSequenceV3(), store = createFrameStore(0);
        timeline.text = [{ ...timeline.text[0], caption: false, text: 'ZeroSizeCue', start: 0, len: 1, size: 6 }];
        const onPending = jest.fn(), onTimeout = jest.fn();
        await act(async () => root.render(<PlaybackPreview frameStore={store} timeline={timeline}
            api={{ request: jest.fn() }} playing localMediaUris={{}}
            onTextPending={onPending} onTextTimeout={onTimeout} />));
        expect(root.container.queryAll(n => n.children.includes('ZeroSizeCue'))).toHaveLength(0);
        expect(onPending).toHaveBeenLastCalledWith(true);
        await act(async () => jest.advanceTimersByTimeAsync(1500));
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(root.container.queryAll(n => n.children.includes(t('editor.previewunavailable')))).toHaveLength(1);
        const retryBtn = root.container.queryAll(n => n.props.accessibilityLabel === t('editor.retryNow') && typeof n.props.onClick === 'function');
        expect(retryBtn).toHaveLength(1);
        // Tap Retry and then supply positive layout + line measurement -> recovers cleanly.
        await act(async () => retryBtn[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
        expect(onPending).toHaveBeenLastCalledWith(true);
        const container = root.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
        await act(async () => container.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
        const row = root.container.queryAll(n => n.children.includes('ZeroSizeCue') && typeof n.props.onLayout === 'function')[0];
        await act(async () => row.props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
        expect(onPending).toHaveBeenLastCalledWith(false);
        expect(root.container.queryAll(n => n.children.includes(t('editor.previewunavailable')))).toHaveLength(0);
        expect(StyleSheet.flatten(row.props.style).opacity).not.toBe(0);
    } finally { jest.useRealTimers(); }
});

test('PreparedText bounds waits across mid-wait remounts, degraded consecutive failures, and abandoned seeks', async () => {
    jest.useFakeTimers();
    try {
        const timeline = webSequenceV3();
        timeline.text = [
            { ...timeline.text[0], id: 'c1', caption: false, text: 'Cue1', start: 0, len: 1, size: 6 },
            { ...timeline.text[0], id: 'c2', caption: false, text: 'Cue2', start: 5, len: 1, size: 6 },
            { ...timeline.text[0], id: 'c3', caption: false, text: 'Cue3', start: 10, len: 1, size: 6 },
            { ...timeline.text[0], id: 'c4', caption: false, text: 'Cue4', start: 15, len: 1, size: 6 },
        ];
        const onPending = jest.fn(), onUnavailable = jest.fn(), onTimeout = jest.fn();
        const draw = (frame: number, canvas = { width: 135, height: 240 }) => act(async () => root.render(
            <PreparedText timeline={timeline} canvas={canvas} frame={frame} warmAhead={false}
                onPendingChange={onPending} onUnavailableChange={onUnavailable} onTimeout={onTimeout}>
                {timeline.text.filter(i => i.start === frame).map(i => <EditorTextOverlay key={i.id} item={i} frame={frame} canvas={canvas} />)}
            </PreparedText>));
        // 1. Mid-wait rotations/remounts do NOT restart the 1500 ms episode deadline.
        await draw(0, { width: 135, height: 240 });
        await act(async () => jest.advanceTimersByTimeAsync(600));
        await draw(0, { width: 288, height: 162 });
        await act(async () => jest.advanceTimersByTimeAsync(600));
        await draw(0, { width: 200, height: 200 });
        expect(onTimeout).not.toHaveBeenCalled();
        await act(async () => jest.advanceTimersByTimeAsync(300));
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(onUnavailable).toHaveBeenLastCalledWith(true);
        // 2. Successive cold cue while degraded fails immediately (0 ms additional stall) until measurement recovers.
        onTimeout.mockClear();
        await draw(5, { width: 200, height: 200 });
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(onUnavailable).toHaveBeenLastCalledWith(true);
        // Real layout callback restores healthy measurement mode and clears degraded state.
        const cue2Row = root.container.queryAll(n => n.children.includes('Cue2') && typeof n.props.onLayout === 'function')[0];
        await act(async () => cue2Row.props.onLayout({ nativeEvent: { layout: { width: 180 } } }));
        expect(onUnavailable).toHaveBeenLastCalledWith(false);
        // 3. Abandoned unmeasured waits accumulate against the 3000 ms cumulative budget across cues.
        onTimeout.mockClear();
        await draw(0, { width: 135, height: 240 });
        await act(async () => jest.advanceTimersByTimeAsync(1000));
        await draw(1, { width: 135, height: 240 }); // empty frame abandons Cue1 after 1000 ms
        await draw(10, { width: 135, height: 240 });
        await act(async () => jest.advanceTimersByTimeAsync(1000));
        await draw(11, { width: 135, height: 240 }); // abandons Cue3 after 2000 ms cumulative
        await draw(15, { width: 135, height: 240 });
        await act(async () => jest.advanceTimersByTimeAsync(999));
        expect(onTimeout).not.toHaveBeenCalled();
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(onUnavailable).toHaveBeenLastCalledWith(true);
    } finally { jest.useRealTimers(); }
});
