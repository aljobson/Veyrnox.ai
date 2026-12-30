import { CaptionFileSection } from './CaptionFileSection';
import { CaptionShapeSection } from './CaptionShapeSection';
import { WordTimingSection } from './WordTimingSection';
import { TranscriptSection } from './TranscriptSection';
import { LyricSection } from './LyricSection';

import { Text } from 'react-native';
import { t } from '../../../lib/i18n';
import { validCustomFonts } from '../../../lib/nativeEditorModel';
import { styles } from '../fullEditorStyles';
import { FontStyleSection } from './FontStyleSection';

import { Action, LabeledInput, PanelHeading, EmptyPanel } from '../EditorControls';

import { TranscriptRow } from './EditorRows';
import type { ToolPanelProps } from './types';
import { AutomaticCaptionsSection } from './AutomaticCaptionsSection';
export function CaptionsPanel({ timeline, selection, selected, captionActions, speechCaptionActions, fontActions, addCaption, updateSelectedText, selectClip, setFrame }: Pick<ToolPanelProps, 'timeline' | 'selection' |
    'selected' | 'addCaption' |
    'updateSelectedText' |
    'selectClip' | 'setFrame' | 'captionActions' | 'speechCaptionActions' | 'fontActions'>) {
    const captions = timeline.text.filter(item => item.caption);
    return <>
        <PanelHeading title={t('editor.captions')} detail={timeline.text.length ? t('editor.textcues', { value1: timeline.text.length }) : t('editor.nocues')} />
        <Action label={t('editor.addcaptionatplayhead')} onPress={addCaption} />
        {speechCaptionActions ? <AutomaticCaptionsSection actions={speechCaptionActions} /> : null}
        {captionActions ? <CaptionFileSection timeline={timeline} selected={selected && 'text' in selected ? selected : undefined} actions={captionActions} /> : null}
        {selection?.track === 'text' && selected && 'text' in selected ? <LabeledInput label={t('editor.words')} value={selected.text}
            onChangeText={selected.caption && captionActions ? captionActions.text : updateSelectedText} /> : null}
        {captionActions && captions.length ? <>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{t('editorCaptionTools.allCaptions')}</Text>
            <FontStyleSection items={captions} fonts={validCustomFonts(timeline)} fontActions={fontActions} onChange={captionActions.look} />
        </> : null}
        {captionActions ? <CaptionShapeSection timeline={timeline} selected={selected && 'text' in selected ? selected : undefined} actions={captionActions} /> : null}
        {captionActions && selected && 'text' in selected && selected.caption ?
            <WordTimingSection key={selected.id} item={selected} fps={timeline.fps} actions={captionActions} /> : null}
        {captionActions ? <LyricSection timeline={timeline} actions={captionActions} /> : null}
        {timeline.text.map((item) => <TranscriptRow key={item.id} item={item} fps={timeline.fps} selected={selection?.track === 'text' && selection.id === item.id} onPress={() => {
            selectClip({ track: 'text', id: item.id }); setFrame(item.start); }} />)}
    </>;
}
export function TranscriptPanel({ timeline, selection, selections, selectClip, setFrame, captionActions }: Pick<ToolPanelProps, 'timeline' | 'selection' |
    'selections' | 'selectClip' | 'setFrame' | 'captionActions'>) {
    const legacy = timeline.text.filter(c => c.caption !== true);
    const rows = captionActions ? legacy : timeline.text;
    const chosen = (selections.length ? selections : selection ? [selection] : []).filter(c => c.track === 'text' && legacy.some(item => item.id === c.id)).map(c => c.id);
    return <>
        <PanelHeading title={t('editor.transcript')} detail={t('editor.cues', { value1: timeline.text.length })} />
        {captionActions && timeline.text.some(c => c.caption) ? <TranscriptSection timeline={timeline} actions={captionActions} /> : null}
        {[...rows].sort((a, b) => a.start - b.start).map((item) => <TranscriptRow key={item.id} item={item} fps={timeline.fps}
            selected={selection?.track
            === 'text' && selection.id === item.id} onPress={() => { selectClip({ track: 'text', id: item.id }); setFrame(item.start); }} />)}
        {!timeline.text.length ? <EmptyPanel title={t('editor.notranscriptyet')} body={t('editor.captionandtextcuesbecomeatime')} /> : null}
        {legacy.length > 0 && captionActions ? <Action label={t('editorCaptionTools.treatAsCaptions')} disabled={!chosen.length || captionActions.busy}
            onPress={() => captionActions.treatAsCaptions(chosen)} /> : null}
    </>;
}
