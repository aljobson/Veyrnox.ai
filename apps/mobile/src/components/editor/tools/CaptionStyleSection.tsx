import { Text, View } from 'react-native';
import { t } from '../../../lib/i18n';
import { CAPTION_STYLE_PRESETS, captionStylePresetId } from '../../../lib/editorCaptionEdit';
import { validCustomFonts, type TextClip, type Timeline } from '../../../lib/nativeEditorModel';
import { Action, Choice } from '../EditorControls';
import { styles } from '../fullEditorStyles';
import { FontStyleSection } from './FontStyleSection';
import type { ToolPanelProps } from './types';
import type { CaptionActions } from './useCaptionActions';

/** Everything that changes how all captions look: ready-made styles, then font, emphasis and colour. */
export function CaptionStyleSection({ timeline, selected, actions, fontActions }:
    { timeline: Timeline; selected?: TextClip; actions: CaptionActions; fontActions: ToolPanelProps['fontActions'] }) {
    const captions = timeline.text.filter(item => item.caption);
    if (!captions.length) return null;
    const presetIds = timeline.text.filter(item => item.caption !== false).map(item => captionStylePresetId(item.style));
    const activePreset = presetIds.every(id => id === presetIds[0]) ? presetIds[0] : null;
    return <>
        <Text accessibilityRole="header" style={styles.sectionTitle}>{t('editorCaptionTools.stylePicker')}</Text>
        <View style={styles.choices}>{CAPTION_STYLE_PRESETS.map(preset => <Choice key={preset.id}
            label={t(`editorCaptionTools.style.${preset.id}` as Parameters<typeof t>[0])} selected={activePreset === preset.id}
            onPress={() => actions.styleAll(preset.style)} />)}</View>
        <Action label={t('editorCaptionTools.styleAll')} disabled={actions.busy} onPress={() => actions.styleAll('web')} />
        {selected?.caption && selected.style ? <Action label={t('editorCaptionTools.styleSelected')} disabled={actions.busy}
            onPress={() => actions.styleAll(selected.style)} /> : null}
        <Text accessibilityRole="header" style={styles.sectionTitle}>{t('editorCaptionTools.allCaptions')}</Text>
        <FontStyleSection items={captions} fonts={validCustomFonts(timeline)} fontActions={fontActions} onChange={actions.look} />
    </>;
}
