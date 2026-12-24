import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MIN_TARGET } from '../../lib/a11y';
import { cleanOptions, researchExtra, thinkingExtra, webExtra, type AgentMode, type ChatModel, type ReplyOptions } from '../../lib/chat';
import type { ChatImage } from '../../lib/chatAttach';
import { plural, t } from '../../lib/i18n';
import type { Kind } from '../../lib/media';
import { SKILLS, skillById } from '../../lib/studioSkills';
import { MENU_ICONS } from '../../lib/menuIcons';
import { colors, radius } from '../../theme';
import { AttachStrip } from './AttachStrip';

interface Props {
    readonly model: ChatModel;
    readonly options: ReplyOptions;
    readonly agentMode: AgentMode;
    readonly skillId: string | null;
    readonly draft: string;
    readonly price: number;
    readonly canSend: boolean;
    readonly sending: boolean;
    readonly stopping: boolean;
    readonly images: readonly ChatImage[];
    readonly imageExtra: number | null;
    readonly maxImages: number;
    readonly placeholder: string;
    readonly onDraft: (value: string) => void;
    readonly onModel: () => void;
    readonly onOptions: (value: ReplyOptions) => void;
    readonly onAgentMode: (value: AgentMode) => void;
    readonly onSkill: (id: string | null) => void;
    readonly onLibrary: () => void;
    readonly onPhotos: () => void;
    readonly onVideo: () => void;
    readonly onRemoveImage: (id: string) => void;
    readonly onTemplates: () => void;
    readonly onMake: (kind: Kind) => void;
    readonly onSend: () => void;
    readonly onStop: () => void;
}

const TYPES: readonly { id: 'chat' | Kind | 'templates'; key: 'chat.composer.chat' | 'chat.make.kind.image' | 'chat.make.kind.video' | 'chat.make.kind.audio' | 'menu.templates' }[] = [
    { id: 'chat', key: 'chat.composer.chat' },
    { id: 'image', key: 'chat.make.kind.image' },
    { id: 'video', key: 'chat.make.kind.video' },
    { id: 'audio', key: 'chat.make.kind.audio' },
    { id: 'templates', key: 'menu.templates' },
];

// The mobile version of the web chat's command deck: media mode, reply setup, attachments and the priced action remain
// one visual object. It keeps every decision visible before a reply or generation can spend credits.
export function ChatComposerDeck(props: Props) {
    const [picker, setPicker] = useState<'agent' | 'skill' | null>(null);
    const thinking = thinkingExtra(props.model);
    const web = webExtra(props.model);
    const research = researchExtra(props.model);
    const chosen = cleanOptions(props.model, props.options);
    const skill = props.skillId ? skillById(props.skillId) : null;
    const attachmentsDisabled = props.sending || props.images.length >= props.maxImages || chosen.research === true;
    return (
        <View>
            <View style={styles.deck} accessibilityLabel={t('chat.composer.label')}>
                <View style={styles.typeRow} accessibilityRole="tablist">
                    {TYPES.map((item) => {
                        const selected = item.id === 'chat';
                        return (
                            <Pressable
                                key={item.id}
                                accessibilityRole="tab"
                                accessibilityState={{ selected }}
                                style={[styles.type, selected && styles.selected]}
                                onPress={() => {
                                    if (item.id === 'templates') props.onTemplates();
                                    else if (item.id !== 'chat') props.onMake(item.id);
                                }}
                            >
                                <Text style={[styles.typeText, selected && styles.selectedText]}>{t(item.key)}</Text>
                            </Pressable>
                        );
                    })}
                </View>

                <View style={styles.setupRow} accessibilityLabel={t('chat.composer.setup')}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${t('chat.model.change')}: ${props.model.name}, ${plural('chat.perReply', props.model.credits_per_reply)}`} disabled={props.sending} style={styles.control} onPress={props.onModel}>
                        <Text style={styles.controlText}>▣ {props.model.name}⌄</Text>
                    </Pressable>
                    {thinking !== null ? (
                        <>
                            <Control label={t('chat.opt.standard')} selected={!chosen.thinking && !chosen.research} disabled={props.sending} onPress={() => props.onOptions({ ...chosen, thinking: false, research: false })} />
                            <Control label={t('chat.opt.thinking')} spoken={`${t('chat.opt.thinking')}, ${plural('chat.opt.extraSpoken', thinking)}`} selected={chosen.thinking} disabled={props.sending} onPress={() => props.onOptions({ ...chosen, thinking: true, research: false })} />
                        </>
                    ) : null}
                    {research !== null && thinking === null ? (
                        <Control label={t('chat.opt.standard')} selected={!chosen.research} disabled={props.sending} onPress={() => props.onOptions({ ...chosen, research: false })} />
                    ) : null}
                    {research !== null ? (
                        <Control label={t('chat.opt.research')} spoken={`${t('chat.opt.research')}, ${plural('chat.opt.extraSpoken', research)}`} selected={chosen.research === true} disabled={props.sending} onPress={() => props.onOptions({ ...chosen, thinking: false, web: false, research: true })} />
                    ) : null}
                    {web !== null ? (
                        <Control label={t('chat.opt.web')} spoken={`${t('chat.opt.web')}, ${plural('chat.opt.extraSpoken', web)}`} selected={chosen.web} toggle disabled={props.sending || chosen.research === true} onPress={() => props.onOptions({ ...chosen, web: !chosen.web, research: false })} />
                    ) : null}
                    <Control label={`ϟ ${t('chat.agent.short')} · ${props.agentMode === 'auto' ? t('chat.agent.auto') : t('chat.agent.confirm')}⌄`} selected disabled={props.sending} onPress={() => setPicker('agent')} />
                    {props.imageExtra !== null ? <Control label={`▧ ${t('chat.attach.library')}`} selected={false} disabled={attachmentsDisabled} onPress={props.onLibrary} /> : null}
                </View>

                {chosen.research && props.images.length > 0 ? <Text style={styles.warning} accessibilityRole="alert">{t('chat.opt.researchTextOnly')}</Text> : null}

                {props.imageExtra !== null && props.images.length > 0 ? (
                    <AttachStrip items={props.images} extra={props.imageExtra} max={props.maxImages} disabled={props.sending} embedded showActions={false} onLibrary={props.onLibrary} onPhotos={props.onPhotos} onRemove={props.onRemoveImage} />
                ) : null}

                <View style={styles.inputBlock}>
                    <View style={styles.messageRow}>
                        {props.imageExtra !== null ? (
                            <Pressable accessibilityRole="button" accessibilityLabel={t('chat.attach.photosLabel')} disabled={attachmentsDisabled} style={[styles.attachTile, attachmentsDisabled && styles.off]} onPress={props.onPhotos}>
                                <Image source={MENU_ICONS.paperclip} style={styles.attachTileIcon} tintColor={colors.accent} contentFit="contain" accessibilityElementsHidden alt="" />
                                <Text style={styles.plus}>+</Text>
                            </Pressable>
                        ) : null}
                        <TextInput
                            style={styles.input}
                            value={props.draft}
                            onChangeText={props.onDraft}
                            placeholder={skill?.starter || props.placeholder}
                            accessibilityLabel={t('chat.composer.message')}
                            placeholderTextColor={colors.muted}
                            multiline
                            maxLength={8000}
                        />
                    </View>
                    <View style={styles.inputActions}>
                        <Control label={`✣ ${skill?.name || t('chat.skill')}`} selected={!!skill} disabled={props.sending} onPress={() => setPicker('skill')} />
                        {props.imageExtra !== null ? (
                            <Pressable accessibilityRole="button" accessibilityLabel={t('chat.attach.libraryLabel')} disabled={attachmentsDisabled} style={[styles.attachAction, attachmentsDisabled && styles.off]} onPress={props.onLibrary}>
                                <Text style={styles.attachGlyph}>@</Text>
                            </Pressable>
                        ) : null}
                        {props.imageExtra !== null ? <Control label={t('chat.attach.video')} selected={false} disabled={attachmentsDisabled || props.maxImages - props.images.length < 2} onPress={props.onVideo} /> : null}
                        <View style={styles.spacer} />
                        {props.sending ? (
                            <Pressable accessibilityRole="button" accessibilityLabel={props.stopping ? t('chat.stopping') : t('chat.stopLabel')} disabled={props.stopping} style={[styles.send, styles.stop, props.stopping && styles.off]} onPress={props.onStop}>
                                <Text style={styles.stopText}>{props.stopping ? '…' : t('chat.stop')}</Text>
                            </Pressable>
                        ) : (
                            <Pressable accessibilityRole="button" accessibilityLabel={plural('chat.sendPrice', props.price)} disabled={!props.canSend} style={[styles.send, !props.canSend && styles.off]} onPress={props.onSend}>
                                <Text style={styles.sendText}>{t('chat.send')} · {plural('chat.sendPriceShort', props.price)}</Text>
                            </Pressable>
                        )}
                    </View>
                </View>
            </View>
            <Text style={styles.policy}>
                <Text style={styles.money}>{plural('chat.perReply', props.price)}</Text> · {t(props.agentMode === 'auto' ? 'chat.agent.autoPolicy' : 'chat.agent.confirmPolicy')}
            </Text>
            <ChoiceSheet visible={picker === 'agent'} title={t('chat.agent.title')} onClose={() => setPicker(null)}>
                <Choice label={t('chat.agent.autoLong')} selected={props.agentMode === 'auto'} onPress={() => { props.onAgentMode('auto'); setPicker(null); }} />
                <Choice label={t('chat.agent.confirmLong')} selected={props.agentMode === 'confirm'} onPress={() => { props.onAgentMode('confirm'); setPicker(null); }} />
            </ChoiceSheet>
            <ChoiceSheet visible={picker === 'skill'} title={t('chat.skills.title')} onClose={() => setPicker(null)} scroll>
                <Choice label={t('chat.skill.none')} selected={!skill} onPress={() => { props.onSkill(null); setPicker(null); }} />
                {SKILLS.map((item) => <Choice key={item.id} label={item.name} detail={item.blurb} selected={item.id === props.skillId} onPress={() => { props.onSkill(item.id); setPicker(null); }} />)}
            </ChoiceSheet>
        </View>
    );
}

function ChoiceSheet({ visible, title, onClose, scroll, children }: { visible: boolean; title: string; onClose: () => void; scroll?: boolean; children: ReactNode }) {
    const body = scroll ? <ScrollView contentContainerStyle={styles.choices}>{children}</ScrollView> : <View style={styles.choices}>{children}</View>;
    return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={styles.modal}><Pressable style={StyleSheet.absoluteFill} accessibilityLabel={t('chat.picker.close')} onPress={onClose} /><View style={styles.sheet}><View style={styles.sheetHeader}><Text style={styles.sheetTitle}>{title}</Text><Pressable accessibilityRole="button" accessibilityLabel={t('chat.picker.close')} style={styles.close} onPress={onClose}><Text style={styles.closeText}>×</Text></Pressable></View>{body}</View></View></Modal>;
}

function Choice({ label, detail, selected, onPress }: { label: string; detail?: string; selected: boolean; onPress: () => void }) {
    return <Pressable accessibilityRole="radio" accessibilityState={{ selected }} style={[styles.choice, selected && styles.choiceOn]} onPress={onPress}><View style={styles.choiceCopy}><Text style={styles.choiceLabel}>{label}</Text>{detail ? <Text style={styles.choiceDetail}>{detail}</Text> : null}</View><Text style={[styles.check, selected && styles.checkOn]}>{selected ? '✓' : '○'}</Text></Pressable>;
}

function Control({ label, spoken, selected, toggle, disabled, onPress }: { label: string; spoken?: string; selected: boolean; toggle?: boolean; disabled?: boolean; onPress: () => void }) {
    return (
        <Pressable
            accessibilityRole={toggle ? 'switch' : 'radio'}
            accessibilityLabel={spoken ?? label}
            accessibilityState={toggle ? { checked: selected, disabled: !!disabled } : { selected, disabled: !!disabled }}
            disabled={disabled}
            style={[styles.control, selected && styles.selected, disabled && styles.off]}
            onPress={onPress}
        >
            <Text style={[styles.controlText, selected && styles.selectedText]}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    deck: { overflow: 'hidden', borderRadius: 28, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    typeRow: { minHeight: 48, flexDirection: 'row', flexWrap: 'wrap', gap: 1, alignItems: 'center', paddingHorizontal: 7, paddingVertical: 2, borderBottomWidth: 1, borderBottomColor: colors.border },
    type: { minHeight: MIN_TARGET, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 9 },
    typeText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
    selected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    selectedText: { color: colors.accent },
    setupRow: { minHeight: 52, flexDirection: 'row', flexWrap: 'wrap', gap: 5, alignItems: 'center', paddingHorizontal: 7, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border },
    control: { minHeight: MIN_TARGET, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, paddingHorizontal: 10 },
    controlText: { color: colors.text, fontSize: 12, fontWeight: '600' },
    warning: { color: colors.danger, fontSize: 12, paddingHorizontal: 12, paddingVertical: 8 },
    inputBlock: { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 9 },
    messageRow: { minHeight: 92, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    attachTile: { width: 58, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 17, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.accent, backgroundColor: colors.accentSoft },
    attachTileIcon: { width: 20, height: 20 },
    plus: { color: colors.accent, fontSize: 18, lineHeight: 20, fontWeight: '800', marginTop: 2 },
    input: { flex: 1, minHeight: 84, maxHeight: 148, color: colors.text, paddingHorizontal: 2, paddingTop: 7, paddingBottom: 10, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
    inputActions: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', gap: 7 },
    attachAction: { width: MIN_TARGET, height: MIN_TARGET, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
    attachGlyph: { color: colors.accent, fontSize: 19, fontWeight: '800' },
    spacer: { flex: 1 },
    send: { minHeight: MIN_TARGET, maxWidth: 150, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.accent, paddingHorizontal: 16 },
    sendText: { color: colors.accentInk, fontSize: 13, fontWeight: '700', textAlign: 'center' },
    stop: { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
    stopText: { color: colors.text, fontWeight: '600', textAlign: 'center' },
    off: { opacity: 0.42 },
    policy: { color: colors.muted, fontSize: 11, lineHeight: 15, paddingHorizontal: 5, paddingTop: 5 },
    money: { color: colors.money, fontWeight: '700' },
    modal: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.62)' },
    sheet: { maxHeight: '72%', borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingBottom: 24 },
    sheetHeader: { minHeight: 62, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: colors.border },
    sheetTitle: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '800' },
    close: { width: MIN_TARGET, height: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
    closeText: { color: colors.text, fontSize: 28, lineHeight: 30 },
    choices: { padding: 12, gap: 8 },
    choice: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, paddingHorizontal: 15, paddingVertical: 10 },
    choiceOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    choiceCopy: { flex: 1 },
    choiceLabel: { color: colors.text, fontSize: 15, fontWeight: '700' },
    choiceDetail: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
    check: { color: colors.muted, fontSize: 20 },
    checkOn: { color: colors.accent, fontWeight: '800' },
});
