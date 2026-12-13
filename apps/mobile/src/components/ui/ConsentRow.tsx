import { rawText } from '../../lib/i18n/translate';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { LegalSheet } from '../legal/LegalSheet';
import type { LegalDoc } from '../../lib/legal';
import { MIN_AGE } from '../../lib/account';
import { getLocale, splitSlots, t } from '../../lib/i18n';
import { english } from '../../lib/i18n/binding';
import { ds, loginLook } from '../../theme';
import { Icon } from './Icon';
import { Text } from './Text';
import { themedStyles, useThemedStyles } from './AppearanceContext';

const DOCS: Record<string, LegalDoc> = { terms: 'terms', privacy: 'privacy' };
// The login screen's consent box. The whole box is one checkbox; Terms and Privacy Policy are links inside its sentence.
// A screen reader reads the box as one item, so it gets the two documents as actions as well.
export function ConsentRow({ agreed, onChange }: { agreed: boolean; onChange: (value: boolean) => void }) {
    const [document, setDocument] = useState<LegalDoc | null>(null);
    const styles = useThemedStyles(sheets);
    const locale = getLocale();
    const names: Record<string, string> = { terms: t('label.Terms'), privacy: t('chrome.privacyPolicy') };
    const sentence = locale === 'fr'
        ? `J’ai ${MIN_AGE} ans ou plus et j’accepte les {terms} et la {privacy}.`
        : locale === 'de'
            ? `Ich bin mindestens ${MIN_AGE} Jahre alt und stimme den {terms} und der {privacy} zu.`
            : english('signIn.agree', { age: MIN_AGE, terms: '{terms}', privacy: '{privacy}' });
    // The other languages show the English sentence, so its links use the English names too.
    const name = (slot: string) => (locale === 'fr' || locale === 'de' ? names[slot] : english(slot === 'terms' ? 'label.Terms' : 'chrome.privacyPolicy'));
    const label = sentence.replace('{terms}', name('terms')).replace('{privacy}', name('privacy'));
    return (<>
        <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={rawText(label)}
            accessibilityLanguage="en"
            accessibilityState={{ checked: agreed }}
            accessibilityActions={[
                { name: 'terms', label: rawText(t('signIn.openTerms')) },
                { name: 'privacy', label: rawText(t('signIn.openPrivacy')) },
            ]}
            onAccessibilityAction={event => {
                const doc = DOCS[event.nativeEvent.actionName];
                if (doc) setDocument(doc);
            }}
            onPress={() => onChange(!agreed)}
            style={[styles.row, agreed && styles.rowOn]}
        >
            <View style={[styles.box, agreed && styles.boxOn]}>{agreed ? <Icon name="check" size={16} tint={styles.tick.color} /> : null}</View>
            {/* Each word is its own item, so a link is a real button with a 44 point target and still wraps inside the sentence. */}
            <View style={styles.sentence}>
                {rawText(sentence).split(' ').map((word, index) => (
                    <View key={index} style={styles.word}>
                        {splitSlots(word, ['terms', 'privacy']).map((piece, part) => typeof piece === 'string'
                            ? <Text key={part} variant="footnote" style={styles.ink}>{piece}</Text>
                            : (
                                <Pressable key={part} accessibilityRole="link" accessibilityLabel={rawText(name(piece.slot))} onPress={() => setDocument(DOCS[piece.slot])} style={styles.linkBox}>
                                    <Text variant="footnote" style={styles.link}>{name(piece.slot)}</Text>
                                </Pressable>
                            ))}
                    </View>
                ))}
            </View>
        </Pressable>
        <LegalSheet doc={document} onClose={() => setDocument(null)} />
    </>);
}
const sheets = themedStyles((p) => ({
    row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md, minHeight: 44, paddingHorizontal: ds.space.md, borderRadius: ds.radius.md, borderWidth: 2, backgroundColor: loginLook.consent.fill, borderColor: loginLook.consent.fill },
    rowOn: { backgroundColor: loginLook.consent.onFill, borderColor: loginLook.consent.onEdge },
    box: { width: 26, height: 26, borderRadius: ds.radius.xs, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: loginLook.consent.box, borderColor: loginLook.consent.boxEdge },
    boxOn: { backgroundColor: p.accent, borderColor: p.accent },
    tick: { color: p.onAccent },
    // A touch area never reaches past its parent, so the space above and below the words belongs to this view.
    // All three sentences read left to right, also when the app itself is in a right-to-left language.
    sentence: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: ds.space.xs, paddingVertical: ds.space.md, direction: 'ltr' },
    word: { flexDirection: 'row', maxWidth: '100%' },
    linkBox: { minWidth: 44, minHeight: 44, justifyContent: 'center', flexShrink: 1 },
    ink: { color: loginLook.consent.ink, writingDirection: 'ltr' },
    link: { color: loginLook.consent.link, fontWeight: '700', textDecorationLine: 'underline', writingDirection: 'ltr' },
}));
