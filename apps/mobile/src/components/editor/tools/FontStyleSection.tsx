import { useState } from 'react';
import { I18nManager, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type TextStyle } from 'react-native';
import { TEXT_FONTS } from '../../../../../../app/veyrnox/_lib/editorTextStyle.mjs';
import { fontHasItalic } from '../../../../../../app/veyrnox/_lib/editorFonts.mjs';
import { t, rawText } from '../../../lib/i18n';
import { touchTarget } from '../../../lib/a11y';
import { mergedTextStyle, type TextLook } from '../../../lib/editorTextEdit';
import { platformFontFamily } from '../../../lib/editorTextPreview';
import { peekWidth } from '../../../lib/peekWidth';
import type { CustomFont, TextClip } from '../../../lib/nativeEditorModel';
import { studioColors as colors } from '../../../theme';
import { CONTROL_FILL, styles } from '../fullEditorStyles';
import { ColourField } from './ColourField';
import { TEXT_SWATCHES } from './TextStyleSection';
import type { ToolPanelProps } from './types';

const CARD_WIDTH = 88, CARD_GAP = 8, PANEL_PADDING = 32;
const fontLabel = (font: string) => font === 'sans-serif' ? t('editorText.sansSerif') : font === 'rounded' ? t('editorText.rounded')
    : font === 'serif' ? t('editorText.serif') : font === 'monospace' ? t('editorText.monospace') : rawText(font);

/** Font, bold, italic, underline and colour, together at the top of the Text and Captions panels. Shows as chosen only what every item has. */
export function FontStyleSection({ items, fonts = [], fontActions, onChange }: {
    items: readonly TextClip[]; fonts?: readonly CustomFont[]; fontActions?: ToolPanelProps['fontActions']; onChange?(change: TextLook): unknown;
}) {
    const looks = items.map(mergedTextStyle), s = looks[0];
    const canSlant = looks.some(look => fontHasItalic(look.font));
    const bold = looks.every(look => look.weight === 'bold'), italic = canSlant && looks.every(look => look.italic), underline = looks.every(look => look.underline);
    const sameFont = looks.every(look => look.font === s.font), sameColour = looks.every(look => look.color.toLowerCase() === s.color.toLowerCase());
    const width = peekWidth(useWindowDimensions().width - PANEL_PADDING, CARD_WIDTH, CARD_GAP, TEXT_FONTS.length);
    // Opens with the chosen font in view, then stays where the person scrolls it.
    const [start] = useState(() => Math.max(0, TEXT_FONTS.indexOf(s.font) - 1) * (width + CARD_GAP));
    const custom = fonts.find(font => font.family === s.font), customReady = !!fontActions?.has(s.font);
    const customStatus = fontActions?.checking ? t('editorFont.checking') : fontActions?.failed(s.font) ? t('editorFont.unsupportedOnIphone')
        : customReady ? t('editorFont.ready') : t('editorFont.relinkNeeded');
    const customNote = fontActions?.available && custom ? customStatus : t('editorText.customFontNote');
    const emphasis: readonly { label: string; mark: string; on: boolean; off?: boolean; look: TextStyle; change: TextLook }[] = [
        { label: t('brand.style.bold'), mark: 'B', on: bold, look: { fontWeight: '700' }, change: { weight: bold ? 'normal' : 'bold' } },
        { label: t('editorText.italic'), mark: 'I', on: italic, off: !canSlant, look: { fontStyle: 'italic' }, change: { italic: !italic } },
        { label: t('editorText.underline'), mark: 'U', on: underline, look: { textDecorationLine: 'underline' }, change: { underline: !underline } },
    ];
    return <>
        <Text style={styles.fieldLabel}>{t('editorText.font')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={t('editorText.font')}
            contentOffset={start && !I18nManager.isRTL ? { x: start, y: 0 } : undefined} contentContainerStyle={local.row}>
            {TEXT_FONTS.map(font => {
                const selected = sameFont && s.font === font, fontFamily = platformFontFamily(font, Platform.OS);
                return <Pressable key={font} accessibilityRole="button" accessibilityLabel={fontLabel(font)} accessibilityState={{ selected }} onPress={() => { if (!selected) onChange?.({ font }); }}
                    style={({ pressed }) => [touchTarget, local.card, { width }, selected && styles.choiceSelected, pressed && styles.pressed]}>
                    <Text maxFontSizeMultiplier={1.2} style={[local.sample, { fontFamily, fontWeight: bold ? '700' : '400', fontStyle: italic && fontHasItalic(font) ? 'italic' : 'normal' }]}>{rawText('Aa')}</Text>
                    <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[local.name, selected && local.nameSelected]}>{fontLabel(font)}</Text>
                </Pressable>;
            })}
        </ScrollView>
        {sameFont && s.font.startsWith('VXFont_') ? <>
            <View accessible accessibilityLabel={rawText(`${custom?.name ?? t('editorText.customFont')}. ${customNote}`)} accessibilityState={{ selected: true, disabled: true }}
                style={[styles.choice, styles.choiceSelected, touchTarget]}><Text style={[styles.choiceTextSelected, customReady && { fontFamily: s.font }]}>{custom?.name ??
                    t('editorText.customFont')}</Text></View>
            <Text style={[styles.panelDetail, { fontSize: 12 }]}>{customNote}</Text>
        </> : null}
        <View style={styles.choices}>{emphasis.map(({ label, mark, on, off, look, change }) => <Pressable key={mark} accessibilityRole="button" accessibilityLabel={label} disabled={off}
            accessibilityState={{ selected: on, disabled: !!off }} onPress={() => onChange?.(change)} style={({ pressed }) => [styles.choice, touchTarget, on && styles.choiceSelected, off && styles.disabled, pressed && styles.pressed]}>
            <Text maxFontSizeMultiplier={1.2} style={[local.mark, look]}>{rawText(mark)}</Text></Pressable>)}</View>
        <ColourField label={t('editorText.color')} value={s.color} mixed={!sameColour} swatches={TEXT_SWATCHES} presentation="horizontal" onChange={color => onChange?.({ color })} />
    </>;
}
const local = StyleSheet.create({
    row: { gap: CARD_GAP },
    card: { alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1, borderColor: 'transparent', backgroundColor: CONTROL_FILL },
    sample: { color: colors.text, fontSize: 24 },
    name: { color: colors.body, fontSize: 12, fontWeight: '600' }, nameSelected: { color: colors.accent },
    mark: { color: colors.text, fontSize: 18 },
});
