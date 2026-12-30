import { Text } from 'react-native';
import { t } from '../../../lib/i18n';
import type { Timeline } from '../../../lib/nativeEditorModel';
import { Action } from '../EditorControls';
import { styles } from '../fullEditorStyles';
import type { CaptionActions } from './useCaptionActions';
export function CaptionFileSection({ timeline, actions }: { timeline: Timeline; actions: CaptionActions }) {
    return <>
        <Action label={t('editorCaptionTools.import')} disabled={actions.busy || actions.sharing} onPress={actions.pick} />
        <Text style={styles.panelDetail}>{t('editorCaptionTools.importHelp')}</Text>
        {timeline.text.some(c => c.caption) ? <>
            <Action label={t('editorCaptionTools.shareSrt')} disabled={actions.busy || actions.sharing} onPress={() => actions.share('srt')} />
            <Action label={t('editorCaptionTools.shareVtt')} disabled={actions.busy || actions.sharing} onPress={() => actions.share('vtt')} />
            <Text style={styles.panelDetail}>{t('editorCaptionTools.exportHelp')}</Text>
        </> : null}
    </>;
}
