import { CaptionFileSection } from './CaptionFileSection';
import { CaptionShapeSection } from './CaptionShapeSection';
import { WordTimingSection } from './WordTimingSection';
import { TranscriptSection } from './TranscriptSection';
import { LyricSection } from './LyricSection';

import { t } from '../../../lib/i18n';
import { CaptionStyleSection } from './CaptionStyleSection';

import { Action, LabeledInput, PanelHeading, EmptyPanel } from '../EditorControls';

import { TranscriptRow } from './EditorRows';
import type { ToolPanelProps } from './types';
import { AutomaticCaptionsSection } from './AutomaticCaptionsSection';
export function CaptionsPanel({ timeline, selection, selected, captionActions, speechCaptionActions, fontActions, addCaption, updateSelectedText, selectClip, setFrame }: Pick<ToolPanelProps, 'timeline' | 'selection' |
    'selected' | 'addCaption' |
    'updateSelectedText' |
    'selectClip' | 'setFrame' | 'captionActions' | 'speechCaptionActions' | 'fontActions'>) {
    const selectedText = selected && 'text' in selected ? selected : undefined;
    return <>
        <PanelHeading title={t('editor.captions')} detail={timeline.text.length ? t('editor.textcues', { value1: timeline.text.length }) : t('editor.nocues')} />
        <Action label={t('editor.addcaptionatplayhead')} onPress={addCaption} />
        {selection?.track === 'text' && selectedText ? <LabeledInput label={t('editor.words')} value={selectedText.text}
            onChangeText={selectedText.caption && captionActions ? captionActions.text : updateSelectedText} /> : null}
        {captionActions ? <CaptionStyleSection timeline={timeline} selected={selectedText} actions={captionActions} fontActions={fontActions} /> : null}
        {speechCaptionActions ? <AutomaticCaptionsSection actions={speechCaptionActions} /> : null}
        {captionActions ? <CaptionFileSection timeline={timeline} actions={captionActions} /> : null}
        {captionActions ? <CaptionShapeSection timeline={timeline} selected={selectedText} actions={captionActions} /> : null}
        {captionActions && selectedText?.caption ?
            <WordTimingSection key={selectedText.id} item={selectedText} fps={timeline.fps} actions={captionActions} /> : null}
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
