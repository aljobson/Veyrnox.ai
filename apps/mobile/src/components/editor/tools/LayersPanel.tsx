import { Text } from 'react-native';
import { t } from '../../../lib/i18n';
import type { Clip, EditorTrack, TextClip, Timeline } from '../../../lib/nativeEditorModel';
import { ToolHeading } from '../EditorControls';
import { styles } from '../fullEditorStyles';
import { TrackRows } from './TrackRows';
import type { ToolPanelProps } from './types';

/** A row of captions can hold 150 lines, and a screen reader says all that is here. */
const NAMES = 5;

function contents(timeline: Timeline, track: EditorTrack): string {
    const items: readonly (Clip | TextClip)[] = timeline[track.kind], held = items.filter(({ trackId }) => trackId === track.id);
    const names = new Set([...held].sort((a, b) => a.start - b.start).map(item => 'text' in item ? item.text : timeline.media[item.mediaId ?? '']?.name).filter(Boolean));
    return names.size ? `${[...names].slice(0, NAMES).join(', ')}${names.size > NAMES ? '…' : ''}` : t('editor.trackEmpty');
}

/** All layers of the film, in the order they lie on the timeline. */
export function LayersPanel({ timeline, updateTrack }: Pick<ToolPanelProps, 'timeline' | 'updateTrack'>) {
    return <><ToolHeading title={t('editorSimple.allLayers')} detail="" />
        <Text style={styles.body}>{t('editorSimple.layersHelp')}</Text>
        <TrackRows timeline={timeline} updateTrack={updateTrack} describe={track => contents(timeline, track)} /></>;
}
