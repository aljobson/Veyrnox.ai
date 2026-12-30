import { Text } from 'react-native';
import { t, formatNumber } from '../../../lib/i18n';
import { mergedTextStyle } from '../../../lib/editorTextEdit';
import type { TextClip } from '../../../lib/nativeEditorModel';
import { styles } from '../fullEditorStyles';
import { ColourField } from './ColourField';
import { Slider } from './Slider';
import type { TextActions } from './useTextActions';
export const TEXT_SWATCHES = Object.freeze(['#ffffff', '#000000', '#ffe66d', '#32d6c5', '#ff8bd1', '#c62828', '#101827']);
export function TextStyleSection({ item, onChange }: { item: TextClip; onChange: TextActions['style'] }) {
    const s = mergedTextStyle(item);
    return <>
        <Text accessibilityRole="header" style={styles.sectionTitle}>{t('editorText.style')}</Text>
        <ColourField label={t('editorText.stroke')} value={s.stroke} swatches={TEXT_SWATCHES} onChange={value => onChange('stroke', value)} />
        <Slider label={t('editorText.strokeWidth')} value={s.strokeWidth} min={0} max={12} step={.5}
            format={value => formatNumber(value, 1)} onChange={value => onChange('strokeWidth', value)} />
        <ColourField label={t('editorText.background')} value={s.background} swatches={TEXT_SWATCHES} onChange={value => onChange('background', value)} />
        <Slider label={t('editorText.backgroundOpacity')} value={s.backgroundOpacity * 100} min={0} max={100} step={1}
            format={value => t('editorText.percent', { value: formatNumber(value, 0) })} onChange={value => onChange('backgroundOpacity', value / 100)} />
    </>;
}
