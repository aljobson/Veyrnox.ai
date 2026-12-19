import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CREATIVE_FEATURE_DIRECTORY, creativeFeature } from '../lib/creativeFeatures';
import { featureHref } from '../lib/featureRegistry';
import { t } from '../lib/i18n';
import { MENU_SECTIONS } from '../lib/menu';
import { Text } from './ui';
import { ToolGrid, useToolColors, type ToolAction } from './ToolGrid';

// Explicit discovery list. Tools already owns this screen. Never auto-list new workflows.
const sections = [
    ['generativeAi', ['create', 'features', 'ai-character']],
    ['videoEditing', ['smartCut', 'editor', 'image-motion', 'video-enhancer', 'video-upscale', 'video-sound']],
    ['photoEditing', ['edit', 'background', 'background-changer', 'expand', 'upscale', 'image-colorizer', 'professional-headshot', 'owned-overlay-cleanup']],
    ['musicAudio', ['audio', 'beats', 'text-to-speech', 'audio-separation']],
    ['avatarsPerformance', ['ai-avatar-generator', 'ai-human-generator', 'ai-influencer-generator', 'talking-avatar', 'avatar-dialogue', 'ai-talking-photo-generator', 'singing-photo', 'talking-cartoon', 'talking-animals', 'ai-baby-podcast']],
    ['productsAds', ['product-image-generator', 'product-video-generator', 'product-avatar', 'ai-ad-clone']],
    ['publishingStreaming', ['publish', 'cinema']],
    ['fileTools', ['other']],
] as const;

export function AllToolsGrid({ tasks }: { tasks: ToolAction[] }) {
    const router = useRouter();
    const palette = useToolColors();
    const actions = new Map<string, ToolAction>();
    const link = (key: string, label: string, href: string) =>
        actions.set(key, { key, label, onPress: () => router.push(href as never) });
    for (const item of MENU_SECTIONS.find(section => section.id === 'tools')?.items ?? []) {
        link(item.key, t(item.label), item.href);
    }
    link('audio', t('menu.audio'), featureHref('audio'));
    for (const [slug, id] of [['text-to-speech', 'speech'], ['ai-talking-photo-generator', 'talkingPhoto'], ['singing-photo', 'singingPhoto']] as const) {
        const feature = creativeFeature(slug);
        if (feature) link(slug, feature.title, featureHref(id));
    }
    for (const feature of CREATIVE_FEATURE_DIRECTORY) {
        actions.set(feature.slug, { key: feature.slug, label: feature.title,
            onPress: () => router.push({ pathname: '/features/[slug]', params: { slug: feature.slug } }) });
    }
    for (const task of tasks) actions.set(task.key, task);
    return <View style={styles.sections}>
        {sections.map(([section, keys]) => {
            const items = keys.map(key => actions.get(key)).filter((item): item is ToolAction => !!item);
            if (!items.length) return null;
            return <View key={section} style={styles.section}>
                <Text accessibilityRole="header" variant="title2" style={[styles.heading, { color: palette.ink, fontSize: 20 * palette.textScale, lineHeight: 26 * palette.textScale }]}>{t(`toolsDir.section.${section}`)}</Text>
                <ToolGrid items={items} />
            </View>;
        })}
    </View>;
}

const styles = StyleSheet.create({
    sections: { gap: 28, paddingVertical: 12 },
    section: { gap: 16 },
    heading: { fontWeight: '600' },
});
