import { useState } from 'react';
import { Modal, Pressable, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rawText, t } from '../../lib/i18n';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';
import { brandText } from '../BrandText';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';

type Props = { busy: boolean; onClose(): void; onConfirm(): void };

export function BestCutConsent({ busy, onClose, onConfirm }: Props) {
    const reducedMotion = useReducedMotionResolved();
    const insets = useSafeAreaInsets(), s = useThemedStyles(sheets);
    // Entry agreement is local only; the editor's existing gate authorises upload.
    const [agreed, setAgreed] = useState(false);
    const close = () => { if (!busy) onClose(); };
    return <Modal visible animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={close}>
        <View style={[s.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, paddingTop: 16, gap: 16 }}>
                <Text variant="title2">{t('bestCut.title')}</Text>
                <Text>{t('bestCut.intro')}</Text>
                <Text>{brandText(t('bestCut.consent'))}</Text>
                <Text>{t('bestCut.metadata')}</Text>
                {/* One responder for the entire row. The native switch only displays the current choice. */}
                <Pressable style={s.agreement} accessibilityRole="switch" accessibilityLabel={rawText(t('bestCut.agree'))}
                    accessibilityState={{ checked: agreed, disabled: busy }} disabled={busy} onPress={() => setAgreed(previous => !previous)}>
                    <Text variant="bodyStrong" style={s.label}>{t('bestCut.agree')}</Text>
                    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <Switch disabled={busy} value={agreed} />
                    </View>
                </Pressable>
                <Button label={t('bestCut.title')} disabled={!agreed || busy} onPress={() => { if (agreed && !busy) onConfirm(); }} />
                <Button variant="tertiary" label={t('bestCut.notNow')} disabled={busy} onPress={close} />
            </ScrollView>
        </View>
    </Modal>;
}
// This sheet opens from the project list, outside the always dark editor, so the page follows the phone like its words do.
const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    agreement: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12 },
    label: { flex: 1 },
}));
