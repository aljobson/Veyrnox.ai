import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ds, studioColors as colors } from '../../../theme';
import { Icon } from '../../ui/Icon';
import { rawText } from '../../../lib/i18n';
import { touchTarget } from '../../../lib/a11y';
import { styles } from '../fullEditorStyles';
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
    const [expanded, setExpanded] = useState(false);
    return <View style={{ gap: ds.space.sm }}>
        <Pressable accessibilityRole="button" accessibilityLabel={rawText(title)} accessibilityState={{ expanded }}
            style={[styles.panelHeading, touchTarget]} onPress={() => setExpanded(value => !value)}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
            <View style={expanded ? styles.shapeCaretOpen : undefined}><Icon name="caretDown" size={16} tint={colors.body} /></View>
        </Pressable>
        {expanded ? <View style={{ gap: ds.space.sm }}>{children}</View> : null}
    </View>;
}
