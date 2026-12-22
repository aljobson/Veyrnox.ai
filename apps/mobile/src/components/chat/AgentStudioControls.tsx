import { ActionSheetIOS, Alert, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import type { AgentMode } from '../../lib/chat';
import { rawText } from '../../lib/i18n/translate';
import { t } from '../../lib/i18n';
import { AGENT_COMPOSER_SKILLS, MAX_SELECTED_SKILLS, type Skill } from '../../lib/studioSkills';
import { ds } from '../../theme';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';

export function showAgentModePicker(onMode: (mode: AgentMode) => void) {
    const options = [t('agentStudios.autoOption'), t('agentStudios.confirmOption'), t('chat.renameCancel')];
    if (Platform.OS === 'ios') {
        ActionSheetIOS.showActionSheetWithOptions({ title: t('agentStudios.executionMode'), options, cancelButtonIndex: 2 }, (index) => {
            if (index === 0) onMode('auto');
            else if (index === 1) onMode('confirm');
        });
        return;
    }
    Alert.alert(t('agentStudios.executionMode'), undefined, [
        { text: options[0], onPress: () => onMode('auto') },
        { text: options[1], onPress: () => onMode('confirm') },
        { text: options[2], style: 'cancel' },
    ]);
}

interface SkillPickerSheetProps {
    readonly visible: boolean;
    readonly selectedIds: readonly string[];
    readonly saving: boolean;
    readonly onToggle: (skill: Skill) => void;
    readonly onClose: () => void;
}

export function SkillPickerSheet({ visible, selectedIds, saving, onToggle, onClose }: SkillPickerSheetProps) {
    const reducedMotion = useReducedMotionResolved();
    const styles = useThemedStyles(sheets);
    return (
        <Modal visible={visible} animationType={modalAnimationType(reducedMotion, 'slide')} presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={styles.sheet}>
                <Text variant="title2" accessibilityRole="header">{t('agentStudios.skillsTitle')}</Text>
                <Text variant="footnote" tone="secondary">{t('agentStudios.skillsHelp', { count: String(MAX_SELECTED_SKILLS) })}</Text>
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
                    {AGENT_COMPOSER_SKILLS.map((skill) => {
                        const selected = selectedIds.includes(skill.id);
                        return <Pressable key={skill.id} accessibilityRole="button" accessibilityLabel={rawText(`${skill.name}. ${skill.blurb}`)} accessibilityState={{ selected }}
                            disabled={saving || (!selected && selectedIds.length >= MAX_SELECTED_SKILLS)}
                            style={({ pressed }) => [styles.row, selected && styles.selected, pressed && styles.pressed]}
                            onPress={() => onToggle(skill)}>
                            <Text variant="bodyStrong">{skill.name}</Text>
                            <Text variant="footnote" tone="secondary">{skill.blurb}</Text>
                        </Pressable>;
                    })}
                </ScrollView>
                <Button variant="secondary" label={t('agentStudios.done')} onPress={onClose} />
            </View>
        </Modal>
    );
}

const sheets = themedStyles((p) => ({
    sheet: { flex: 1, padding: ds.space.lg, gap: ds.space.md, backgroundColor: p.bg },
    list: { gap: ds.space.xs, paddingBottom: ds.space.lg },
    row: { minHeight: 64, justifyContent: 'center', gap: ds.space.xxs, padding: ds.space.md, borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.borderSubtle },
    selected: { borderColor: p.accent, backgroundColor: p.bgElevated1 },
    pressed: { opacity: 0.7 },
}));
