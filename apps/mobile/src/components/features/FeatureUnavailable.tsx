import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { creativeFeature, type CreativeFeature } from '../../lib/creativeFeatures';
import { creativeReuseTargetHref, type CreativeReuse } from '../../lib/creativeReuse';
import { t } from '../../lib/i18n';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { colors } from '../../theme';
import { Button } from '../ui';

// The model behind a guided tool is not offered. As on the website: say so and name a tool that does work, with no
// form to fill in for nothing. A chosen Library file goes along when the other tool takes that kind.
export function FeatureUnavailable({ feature, reuse }: { readonly feature: CreativeFeature; readonly reuse: CreativeReuse | null }) {
    const router = useRouter();
    useAnnouncement(t('features.toolUnavailable'), { onMount: true, everywhere: true });
    const other = creativeFeature(feature.insteadSlug);
    const open = () => {
        if (!other) router.push('/features');
        else if (reuse && other.media.includes(reuse.kind)) router.push(creativeReuseTargetHref(other.slug, reuse));
        else router.push({ pathname: '/features/[slug]', params: { slug: other.slug } });
    };
    return <View style={styles.card}>
        <Text style={styles.text}>{t('features.toolUnavailable')}</Text>
        <Button label={t('features.openTool', { tool: other?.title ?? t('features.creativetools') })} onPress={open} />
    </View>;
}

const styles = StyleSheet.create({
    card: { gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    text: { color: colors.text, fontSize: 16, lineHeight: 23 },
});
