import { rawText } from '../../lib/i18n/translate';
import { useRef, useState } from 'react';
import { useKeyboardOpen, useSidewaysPhone } from '../../lib/useKeyboardOpen';
import { Keyboard, Modal, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { cleanOptions, thinkingExtra, webExtra, type AgentMode, type ChatModel, type ReplyOptions } from '../../lib/chat';
import { usePromptHeight } from '../ui/usePromptHeight';
import { CHAT_DRAFT_MAX, isChatText, longTextState } from '../../lib/chatLongText';
import type { ChatImage } from '../../lib/chatAttach';
import { plural, t } from '../../lib/i18n';
import type { Kind } from '../../lib/media';
import { ds, radius } from '../../theme';
import { Button, Chip, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import { AttachStrip, AttachThumbs } from './AttachStrip';
import { ReplyOptionChip } from './ReplyOptionChip';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';

interface Props {
    readonly free?: boolean;
    readonly onVideo?: () => void;
    readonly model: ChatModel;
    readonly options: ReplyOptions;
    readonly draft: string;
    readonly price: number;
    readonly canSend: boolean;
    readonly sending: boolean;
    readonly stopping: boolean;
    readonly images: readonly ChatImage[];
    readonly imageExtra: number | null;
    readonly maxImages: number;
    readonly placeholder: string;
    readonly agentMode?: AgentMode;
    readonly skillName?: string | null;
    readonly onDraft: (value: string) => void;
    readonly onModel: () => void;
    readonly onOptions: (value: ReplyOptions) => void;
    readonly onLibrary: () => void;
    readonly onPhotos: () => void;
    readonly onFiles?: () => void;
    readonly onRemoveImage: (id: string) => void;
    readonly onAgentMode?: () => void;
    readonly onSkills?: () => void;
    readonly onSubject?: () => void;
    readonly onMake: (kind: Kind) => void;
    readonly onSend: () => void;
    readonly onStop: () => void;
}

const TYPES = [
    { id: 'chat', key: 'chat.composer.chat' },
    { id: 'image', key: 'chat.make.kind.image' },
    { id: 'video', key: 'chat.make.kind.video' },
    { id: 'audio', key: 'chat.make.kind.audio' },
] as const;

type PhonePicker = 'onPhotos' | 'onFiles' | 'onVideo';

// The message box spans the deck's full width and shows four lines of 17 pt text before any typing.
// It grows with the text to 40% of the screen, then scrolls inside. With the keyboard up the
// setup chips hide and the box stops at 25%, so the newest message stays visible above it.
export const COMPOSER_FONT_SIZE = 17;
export const COMPOSER_LINE_HEIGHT = 22;
export const COMPOSER_MIN_LINES = 4;
export const COMPOSER_MIN_HEIGHT = COMPOSER_MIN_LINES * COMPOSER_LINE_HEIGHT + 2 * ds.space.md;
// A phone held sideways has room for a two-line box with Send beside it, and for one row of tools above them until the
// keyboard opens. A warning or the counter takes the second line.
const sidewaysHeight = (lines: number) => lines * COMPOSER_LINE_HEIGHT + 2 * ds.space.md;
export function composerMaxHeight(windowHeight: number, typing: boolean): number {
    return Math.max(COMPOSER_MIN_HEIGHT, Math.round(windowHeight * (typing ? 0.25 : 0.4)));
}

export function ChatComposerDeck(props: Props) {
    const reducedMotion = useReducedMotionResolved();
    const styles = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    const typing = useKeyboardOpen(), sideways = useSidewaysPhone(), typingSideways = sideways && typing;
    const { height } = useWindowDimensions();
    const [deckHeight, setDeckHeight] = useState(0);
    const [sheet, setSheet] = useState(false);
    const thinking = thinkingExtra(props.model);
    const web = webExtra(props.model);
    const chosen = cleanOptions(props.model, props.options);
    // Long messages (ADR-0067 amendment 17): the count and the model's extra show next to Send once the text is long.
    const longText = longTextState(props.model, props.draft.trim());
    const invalidContent = !!props.draft.trim() && !isChatText(props.draft);
    const draftTooLong = props.draft.length > CHAT_DRAFT_MAX, warned = invalidContent || draftTooLong;
    const showCounter = longText.showCounter && !(sideways && warned);
    const oneRow = sidewaysHeight(warned || showCounter ? 1 : 2);
    const input = usePromptHeight(props.draft, sideways ? oneRow : COMPOSER_MIN_HEIGHT, sideways ? oneRow : composerMaxHeight(height, typing));
    const pick = (action: () => void) => () => { setSheet(false); action(); };
    // Photos, Files and video open a screen of the phone itself. An iPhone drops such a screen while this sheet is still
    // closing, so there it waits for onDismiss. Android never sends onDismiss and opens the screen at once.
    const waiting = useRef<PhonePicker | null>(null);
    const pickFromPhone = (picker: PhonePicker) => () => {
        setSheet(false);
        if (Platform.OS === 'ios') waiting.current ??= picker;
        else props[picker]?.();
    };
    const openWaiting = () => {
        const picker = waiting.current;
        waiting.current = null;
        if (picker) props[picker]?.();
    };
    const tools = <>
        <Button variant="secondary" size="md" icon="plus" iconOnly label={t('chat.make.title')} accessibilityRole="button" accessibilityLabel={t('chat.make.title')}
            disabled={props.sending} containerStyle={styles.plus} style={styles.iconButton} onPress={() => { Keyboard.dismiss(); waiting.current = null; setSheet(true); }} />
        <Chip compact label={`${t('agentStudios.mode')} · ${t(props.agentMode === 'confirm' ? 'agentStudios.confirm' : 'agentStudios.auto')}`} trailingIcon="caretDown" selected
            disabled={props.sending} onPress={props.onAgentMode} />
        <Chip testID="chat-composer-skill-chip" compact label={props.skillName ?? t('agentStudios.skill')} disabled={props.sending} onPress={props.onSkills} />
        <Pressable accessibilityRole="button" accessibilityLabel={t('agentStudios.addSubject')}
            disabled={props.sending || props.imageExtra === null || props.images.length >= props.maxImages}
            style={({ pressed }) => [styles.subject, pressed && styles.subjectPressed, (props.sending || props.imageExtra === null || props.images.length >= props.maxImages) && styles.disabled]}
            onPress={props.onSubject}>
            <Text variant="title3" style={styles.subjectText}>@</Text>
        </Pressable>
    </>;
    return (
        <View onLayout={e => setDeckHeight(e.nativeEvent.layout.height)}>
            <View style={styles.deck} accessibilityLabel={t('chat.composer.label')}>
                <View testID="chat-composer-setup" style={sideways && styles.row}>
                    {typing ? null : <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.setupRow} accessibilityLabel={t('chat.composer.setup')}>
                        {sideways ? tools : null}
                        <Chip icon="cpu" trailingIcon="caretDown" label={props.model.name}
                            accessibilityRole="button" accessibilityLabel={rawText(`${t('chat.model.change')}: ${props.model.name}, ${plural('chat.perReply', props.model.credits_per_reply)}`)}
                            disabled={props.sending} onPress={props.onModel} />
                        {thinking !== null ? (
                            <>
                                <ReplyOptionChip label={t('chat.opt.standard')} selected={!chosen.thinking} disabled={props.sending} onPress={() => props.onOptions({ ...chosen, thinking: false })} />
                                <ReplyOptionChip label={t('chat.opt.thinking')} extra={thinking} selected={chosen.thinking} disabled={props.sending} onPress={() => props.onOptions({ ...chosen, thinking: true })} />
                            </>
                        ) : null}
                        {web !== null ? <ReplyOptionChip label={t('chat.opt.web')} extra={web} selected={chosen.web} toggle disabled={props.sending} onPress={() => props.onOptions({ ...chosen, web: !chosen.web })} /> : null}
                    </ScrollView>}
                    {typingSideways || (sideways && props.images.length === 0) ? null : <AttachThumbs items={props.images} disabled={props.sending} onRemove={props.onRemoveImage} />}
                </View>
                <View testID="chat-composer-main" style={sideways && styles.row}>
                    <View testID="chat-composer-column" style={sideways && styles.column}>
                        <TextField containerStyle={[styles.field, sideways && styles.fieldSideways]} style={[styles.input, input.style]}
                            {...input.bindings} error={invalidContent || longText.tooLong}
                            value={props.draft} onChangeText={props.onDraft} textAlignVertical="top" scrollEnabled
                            placeholder={props.placeholder} accessibilityLabel={t('chat.composer.message')} multiline submitBehavior="newline" />
                        {warned ? <Text variant="caption" tone="danger" style={styles.counter} accessibilityRole="alert">
                            {t(draftTooLong ? 'chat.composer.draftTooLong' : 'chat.composer.invalidContent')}
                        </Text> : null}
                        {showCounter ? <Text variant="caption" tone={longText.tooLong ? 'danger' : 'secondary'} style={styles.counter} accessibilityLiveRegion="polite">
                            {`${longText.count}/${longText.limit}`}{!longText.tooLong && longText.extra > 0 ? ` · ${t('chat.composer.longMessage', { price: plural('chat.sendPriceShort', longText.extra) })}` : ''}{longText.tooLong ? ` · ${t('chat.composer.tooLong')}` : ''}
                        </Text> : null}
                    </View>
                    <View style={styles.actionRow}>
                        {sideways ? null : <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.controlScroll} contentContainerStyle={styles.controlScrollContent}>
                            {tools}
                        </ScrollView>}
                        {props.sending ? (
                            <Button variant="secondary" size="md" label={props.stopping ? '…' : t('chat.stop')}
                                accessibilityRole="button" accessibilityLabel={rawText(props.stopping ? t('chat.stopping') : t('chat.stopLabel'))}
                                disabled={props.stopping} containerStyle={styles.action} onPress={props.onStop} />
                        ) : (
                            <View style={styles.sendGroup}>
                                <Text variant="footnote" style={styles.sendPrice}>{props.free ? t('chatDepth.free') : plural('chat.sendPriceShort', props.price)}</Text>
                                <Button variant="primary" size="md" icon="arrowUp" iconOnly label={rawText(props.free ? t('chatDepth.sendFree') : plural('chat.sendPrice', props.price))} accessibilityRole="button" containerStyle={styles.sendAction} style={styles.iconButton}
                                    accessibilityLabel={rawText(props.free ? t('chatDepth.sendFree') : plural('chat.sendPrice', props.price))} disabled={!props.canSend || invalidContent || longText.tooLong} onPress={props.onSend} />
                            </View>
                        )}
                    </View>
                </View>
            </View>
            {props.images.some(image => image.video) ? <Text variant="caption" tone="tertiary">{t('chatDepth.videoFrames')}</Text> : null}
            {typing || sideways || props.draft.length > 0 ? null : <Text variant="caption" tone="tertiary" style={styles.policy}>
                <Text variant="caption" tone="warning">{props.free ? t('chatDepth.free') : plural('chat.perReply', props.price)}</Text>{' '}
                {t(props.agentMode === 'confirm' ? 'agentStudios.confirmPolicy' : 'agentStudios.autoPolicy')}
            </Text>}
            <Modal visible={sheet && !typing} transparent animationType={modalAnimationType(reducedMotion, 'fade')} onRequestClose={() => setSheet(false)} onDismiss={openWaiting}>
                <ScrollView testID="chat-tools" keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, maxHeight: Math.max(0, height - deckHeight - insets.bottom - 24) }} contentContainerStyle={[styles.sheet, { paddingTop: insets.top + 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingBottom: 16 }]} onAccessibilityEscape={() => setSheet(false)}>
                    <Text variant="title3" accessibilityRole="header">{t('chat.make.title')}</Text>
                    <View style={styles.types} accessibilityRole="tablist">
                        {TYPES.map((item) => (
                            <Chip key={item.id} accessibilityRole="tab" selected={item.id === 'chat'}
                                icon={item.id} label={t(item.key)} onPress={() => item.id !== 'chat' ? pick(() => props.onMake(item.id))() : setSheet(false)} />
                        ))}
                    </View>
                    {props.imageExtra !== null ? (
                        <AttachStrip hideThumbs items={props.images} extra={props.imageExtra} max={props.maxImages} disabled={props.sending}
                            onLibrary={pick(props.onLibrary)} onPhotos={pickFromPhone('onPhotos')} onFiles={props.onFiles ? pickFromPhone('onFiles') : undefined} onVideo={props.onVideo ? pickFromPhone('onVideo') : undefined} onRemove={props.onRemoveImage} />
                    ) : null}
                    <Button variant="tertiary" size="md" label={t('chat.make.close')} onPress={() => setSheet(false)} />
                </ScrollView>
                <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={t('chat.make.close')} onPress={() => setSheet(false)} />
            </Modal>
        </View>
    );
}

const sheets = themedStyles((p) => ({
    deck: { overflow: 'hidden', borderRadius: 28, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    row: { flexDirection: 'row', alignItems: 'center' },
    setupRow: { minHeight: 48, gap: 6, alignItems: 'center', paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: p.borderSubtle },
    field: { paddingHorizontal: ds.space.sm, paddingTop: ds.space.sm },
    column: { flex: 1 },
    fieldSideways: { paddingTop: ds.space.xs, paddingBottom: ds.space.xs },
    input: { fontSize: COMPOSER_FONT_SIZE, lineHeight: COMPOSER_LINE_HEIGHT, alignSelf: 'stretch' },
    actionRow: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs, paddingHorizontal: ds.space.xs, paddingVertical: ds.space.sm },
    controlScroll: { flex: 1 },
    controlScrollContent: { alignItems: 'center', gap: ds.space.xs, paddingEnd: ds.space.xs },
    plus: { width: 44, minWidth: 44, minHeight: 44 },
    iconButton: { width: 44, minWidth: 44, paddingHorizontal: 0 },
    subject: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bg },
    subjectPressed: { borderColor: p.accent },
    subjectText: { color: p.accent },
    disabled: { opacity: 0.4 },
    sendGroup: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs },
    sendPrice: { color: p.warning, fontVariant: ['tabular-nums'] },
    sheet: { backgroundColor: p.bg, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, padding: 16, gap: 12 },
    types: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    action: { minHeight: 44, maxWidth: 150 },
    sendAction: { width: 44, minWidth: 44, minHeight: 44 },
    counter: { textAlign: 'right', paddingHorizontal: ds.space.md, paddingTop: ds.space.xs },
    policy: { paddingHorizontal: 5, paddingTop: 5 },
}));
