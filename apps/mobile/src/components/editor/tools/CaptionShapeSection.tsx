import { Text, View } from 'react-native';
import { t } from '../../../lib/i18n';
import { captionCanSplit, captionNeighbour, type CaptionCase } from '../../../lib/editorCaptionShape';
import type { TextClip, Timeline } from '../../../lib/nativeEditorModel';
import { Action } from '../EditorControls';
import { styles } from '../fullEditorStyles';
import type { CaptionActions } from './useCaptionActions';

const CASES: readonly CaptionCase[] = ['upper', 'lower', 'title'];
const WORD_COUNTS = [1, 2, 3, 4, 5, 6] as const;

/** Reshapes captions: join or split the chosen one, or change every caption at once. */
export function CaptionShapeSection({ timeline, selected, actions }: { timeline: Timeline; selected?: TextClip; actions: CaptionActions }) {
    if (!timeline.text.some(item => item.caption)) return null;
    const cue = selected?.caption ? selected : undefined;
    return <View style={{ gap: 12 }}>
        {cue ? <View style={styles.choices}>
            <Action label={t('editorCaptionTools.joinPrevious')} disabled={!captionNeighbour(timeline, cue.id, 'up')} onPress={() => actions.merge('up')} />
            <Action label={t('editorCaptionTools.joinNext')} disabled={!captionNeighbour(timeline, cue.id, 'down')} onPress={() => actions.merge('down')} />
            <Action label={t('editorCaptionTools.splitCaption')} disabled={!captionCanSplit(cue)} onPress={actions.split} />
        </View> : null}
        <Text style={styles.fieldLabel}>{t('editorCaptionTools.wordsPerCaption')}</Text>
        <View style={styles.choices}>{WORD_COUNTS.map(count => <Action key={count} label={String(count)}
            accessibilityLabel={t('editorCaptionTools.regroupLabel', { n: count })} onPress={() => actions.regroup(count)} />)}</View>
        <Text style={styles.fieldLabel}>{t('editorCaptionTools.allCaptions')}</Text>
        <View style={styles.choices}>
            {CASES.map(mode => <Action key={mode} label={t(`editorCaptionTools.case.${mode}`)} onPress={() => actions.letterCase(mode)} />)}
            <Action label={t('editorCaptionTools.noPunctuation')} onPress={actions.withoutPunctuation} />
        </View>
    </View>;
}
