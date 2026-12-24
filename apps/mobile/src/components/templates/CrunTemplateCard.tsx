import { Image } from 'expo-image';
import { Pressable, View } from 'react-native';
import { t } from '../../lib/i18n';
import type { CrunTemplatePreview } from '../../lib/crunTemplateSummary';
import { ds } from '../../theme';
import { Button, Card, Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { TemplatePlayButton, TemplateVideoLayer } from './TemplatePreviewControls';

export function CrunTemplateCard({ template, playing, onPlay, onFail = onPlay, onUse }: {
    readonly template: CrunTemplatePreview;
    readonly playing: boolean;
    onPlay(): void;
    onFail?(): void;
    onUse(): void;
}) {
    const styles = useThemedStyles(sheets);
    const still = template.coverUrl ?? (template.previewKind === 'image' ? template.previewUrl : null);
    const petOnly = template.subjectCategory === 'pet';
    const video = template.previewKind === 'video' ? template.previewUrl : null;
    const validPrices = template.prices.filter(price => Number.isInteger(price.credits) && price.credits > 0);
    const hasPrice = validPrices.length > 0
        || (Number.isInteger(template.credits) && (template.credits ?? 0) > 0);
    const inputs = template.maxInputCount === 0 ? t('crunTemplates.inputNone')
        : template.minInputCount !== template.maxInputCount ? t('crunTemplates.inputRange', { min: template.minInputCount, max: template.maxInputCount })
            : t('crunTemplates.inputCount', { count: template.maxInputCount });
    return <Card style={styles.card}>
        <Pressable style={styles.preview} accessibilityRole="button" accessibilityLabel={t('crunTemplates.previewLabel', { name: template.name })}
            accessibilityState={{ disabled: !hasPrice }} disabled={!hasPrice} onPress={onUse}>
            {still ? <Image source={{ uri: still }} contentFit="cover" cachePolicy="memory-disk" style={styles.fill} /> : <View style={styles.empty}><Text variant="caption" tone="secondary">{t('crunTemplates.previewUnavailable')}</Text></View>}
            {playing && video ? <TemplateVideoLayer url={video} onFail={onFail} /> : null}
            {template.tag ? <View style={styles.badge}><Text variant="caption">{template.tag}</Text></View> : null}
        </Pressable>
        <View testID={`crun-subject:${template.subjectCategory}`} style={[styles.subject, petOnly && styles.petOnly]}>
            {petOnly ? <Icon name="warning" size={16} tint={styles.petInk.color} /> : null}
            <Text variant="caption" tone={petOnly ? 'warning' : 'secondary'}>{t(`crunTemplates.subject.badge.${template.subjectCategory}`)}</Text>
        </View>
        <Text variant="bodyStrong">{template.name}</Text>
        {template.category ? <Text variant="caption" tone="secondary">{template.category}</Text> : null}
        <Text variant="caption" tone="secondary">{inputs}</Text>
        {validPrices.length ? <Text variant="caption" tone="accent">{validPrices.map(price => `${price.resolution} · ${price.credits}`).join(' / ')} {t('crunTemplates.credits')}</Text>
            : template.credits !== null ? <Text variant="caption" tone="accent">{t('crunTemplates.price', { credits: template.credits })}</Text>
                : <Text variant="caption" tone="secondary">{t('crunTemplates.priceUnavailable')}</Text>}
        {video ? <TemplatePlayButton title={template.name} playing={playing} style={styles.play} onPress={onPlay} /> : null}
        <Button label={t('crunTemplates.use')} size="md" disabled={!hasPrice} onPress={onUse} />
    </Card>;
}

const sheets = themedStyles(p => ({
    card: { flex: 1, margin: 4, padding: 8, gap: 6 },
    preview: { width: '100%', aspectRatio: 3 / 4, overflow: 'hidden', borderRadius: 8, backgroundColor: p.bgElevated2 },
    fill: { width: '100%', height: '100%' },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12 },
    badge: { position: 'absolute', top: 8, start: 8, backgroundColor: p.bgElevated1, borderRadius: 8, padding: 4 },
    play: { top: 16, end: 16 },
    subject: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: ds.space.xs, paddingHorizontal: ds.space.sm, paddingVertical: ds.space.xxs,
        borderRadius: ds.radius.pill, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    petOnly: { borderColor: p.warning, backgroundColor: p.warningSubtle },
    petInk: { color: p.warning },
}));
