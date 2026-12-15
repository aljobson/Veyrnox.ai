import { View } from 'react-native';
import { ds } from '../../theme';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { t } from '../../lib/i18n';
import { CREATE_LOOK } from './createLook';

/** Where the result will appear, before there is one. */
export function CreateResultPlaceholder() {
    const s = useThemedStyles(sheets);
    return <View testID="create-result-empty" style={s.panel}>
        <View style={s.icon}><Icon name="image" size={CREATE_LOOK.icon} tone="secondary" /></View>
        <Text variant="footnote" tone="secondary" style={s.text}>{t('app.create.promptOrPreset')}</Text>
    </View>;
}
const sheets = themedStyles(p => ({
    panel: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: ds.space.sm, padding: ds.space.md, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: CREATE_LOOK.boxRadius, backgroundColor: p.bgElevated1 },
    icon: { width: 44, height: 44, borderRadius: CREATE_LOOK.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: p.bg },
    text: { textAlign: 'center' },
}));
