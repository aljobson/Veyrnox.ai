import { Text } from 'react-native';
import { t, formatNumber } from '../../../lib/i18n';
import { needsTiming, wordStyleOf } from '../../../lib/editorCaptionPresets';
import { mergedTextStyle } from '../../../lib/editorTextEdit';
import { validCustomFonts, type TextClip, type Timeline } from '../../../lib/nativeEditorModel';
import { Action } from '../EditorControls';
import { styles } from '../fullEditorStyles';
import { ColourField } from './ColourField';
import { FontStyleSection } from './FontStyleSection';
import { SegmentedChoice } from './SegmentedChoice';
import { Slider } from './Slider';
import { TEXT_SWATCHES } from './TextStyleSection';
import type { ToolPanelProps } from './types';
import type { CaptionActions } from './useCaptionActions';

type WordMode = NonNullable<TextClip['wordStyle']>['mode'];
const WORD_SWATCHES = Object.freeze(['#ffe66d', '#32d6c5', '#ff8bd1', '#ffffff', '#00ffff']);
const wordModes = (): { value: WordMode; label: string }[] => [
    { value: 'none', label: t('editorCaptionTools.none') }, { value: 'highlight', label: t('editorCaptionTools.highlight') },
    { value: 'karaoke', label: t('editorCaptionTools.karaoke') }, { value: 'word', label: t('editorCaptionTools.word') },
];

/** Every part of how the captions look, changed on all of them at once. Shows as chosen only what every caption has. */
export function CaptionStyleSection({ timeline, captions, selected, actions, fontActions }:
    { timeline: Timeline; captions: readonly TextClip[]; selected?: TextClip; actions: CaptionActions; fontActions: ToolPanelProps['fontActions'] }) {
    const looks = captions.map(mergedTextStyle), look = looks[0], words = captions.map(wordStyleOf);
    const range = (values: readonly number[], format: (value: number) => string) => {
        const low = Math.min(...values), high = Math.max(...values);
        return low === high ? undefined : `${format(low)}–${format(high)}`;
    };
    const plain = (value: number) => formatNumber(value, 0), tenths = (value: number) => formatNumber(value, 1);
    const same = (key: 'stroke' | 'background') => looks.every(other => other[key].toLowerCase() === look[key].toLowerCase());
    const differs = looks.some(other => (Object.keys(look) as (keyof typeof look)[]).some(key => other[key] !== look[key]));
    const mode = words.every(item => item.mode === words[0].mode) ? words[0].mode : '';
    const high = (item: TextClip) => Math.round((1 - item.y) * 100), share = (value: number) => Math.round(value * 100);
    const percent = (value: number) => t('editorText.percent', { value: formatNumber(value, 0) });
    return <>
        <Text style={styles.panelDetail}>{t('editorCaptionTools.allCaptions')}</Text>
        <FontStyleSection items={captions} fonts={validCustomFonts(timeline)} fontActions={fontActions} onChange={actions.look} />
        <Slider label={t('editorCaptionTools.size')} value={captions[0].size} min={2} max={20} step={1} format={plain}
            range={range(captions.map(item => item.size), plain)} onChange={size => actions.place({ size })} />
        <Slider label={t('editorCaptionTools.height')} value={high(captions[0])} min={0} max={100} step={1} format={percent}
            range={range(captions.map(high), percent)} onChange={value => actions.place({ y: 1 - value / 100 })} />
        <SegmentedChoice label={t('editorCaptionTools.mode')} value={mode} options={wordModes()} onChange={value => { if (value !== mode || needsTiming(captions, value as WordMode)) actions.words({ mode: value as WordMode }); }} />
        {mode !== 'none' ? <ColourField label={t('editorCaptionTools.colour')} value={words[0].color} mixed={words.some(item => item.color.toLowerCase() !== words[0].color.toLowerCase())}
            swatches={WORD_SWATCHES} presentation="horizontal" onChange={color => actions.words({ color })} /> : null}
        <Slider label={t('editorText.strokeWidth')} value={look.strokeWidth} min={0} max={12} step={.5} format={tenths}
            range={range(looks.map(other => other.strokeWidth), tenths)} onChange={strokeWidth => actions.look({ strokeWidth })} />
        {looks.some(other => other.strokeWidth > 0) ? <ColourField label={t('editorText.stroke')} value={look.stroke} mixed={!same('stroke')} swatches={TEXT_SWATCHES}
            presentation="horizontal" onChange={stroke => actions.look({ stroke })} /> : null}
        <Slider label={t('editorText.backgroundOpacity')} value={share(look.backgroundOpacity)} min={0} max={100} step={1} format={percent}
            range={range(looks.map(other => share(other.backgroundOpacity)), percent)} onChange={value => actions.look({ backgroundOpacity: value / 100 })} />
        {looks.some(other => other.backgroundOpacity > 0) ? <ColourField label={t('editorText.background')} value={look.background} mixed={!same('background')} swatches={TEXT_SWATCHES}
            presentation="horizontal" onChange={background => actions.look({ background })} /> : null}
        <Slider label={t('editorText.shadowOpacity')} value={share(look.shadowOpacity)} min={0} max={100} step={1} format={percent}
            range={range(looks.map(other => share(other.shadowOpacity)), percent)} onChange={value => actions.look({ shadowOpacity: value / 100 })} />
        {selected?.caption && selected.style && differs ? <Action label={t('editorCaptionTools.styleSelected')} disabled={actions.busy}
            onPress={() => actions.styleAll(selected.style)} /> : null}
    </>;
}
