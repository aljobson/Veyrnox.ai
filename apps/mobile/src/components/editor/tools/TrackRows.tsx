import { Text, View } from 'react-native';
import { editorTrackLabel } from '../../../lib/editorTrackLabel';
import { t } from '../../../lib/i18n';
import type { EditorTrack } from '../../../lib/nativeEditorModel';
import { Choice } from '../EditorControls';
import { styles } from '../fullEditorStyles';
import type { ToolPanelProps } from './types';

/** Every row of the timeline, in its order, with the switches that hold for the whole row. */
export function TrackRows({ timeline, updateTrack, describe }: Pick<ToolPanelProps, 'timeline' | 'updateTrack'> & { describe(track: EditorTrack): string }) {
    return <>{timeline.tracks.map(track => {
        const name = editorTrackLabel(track);
        return <View key={track.id} style={styles.trackControl}>
            <View style={styles.rowCopy}><Text style={styles.rowTitle}>{name}</Text><Text style={styles.muted} numberOfLines={2}>{describe(track)}</Text></View>
            <Choice label={t('editor.lock')} accessibilityLabel={`${t('editor.lock')}, ${name}`} selected={track.locked} onPress={() => updateTrack(track, { locked: !track.locked })} compact />
            <Choice label={t('editor.mute')} accessibilityLabel={`${t('editor.mute')}, ${name}`} selected={track.muted} onPress={() => updateTrack(track, { muted: !track.muted })} compact />
            <Choice label={t('editor.hide')} accessibilityLabel={`${t('editor.hide')}, ${name}`} selected={track.hidden} onPress={() => updateTrack(track, { hidden: !track.hidden })} compact />
        </View>;
    })}</>;
}
