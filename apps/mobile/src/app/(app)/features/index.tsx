import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { HomeBackButton } from '../../../components/HomeBackButton';
import { colors, fonts } from '../../../theme';

type CreativeTool = {
    slug: string;
    title: string;
    group: 'Avatars' | 'Voice' | 'Performance' | 'Characters' | 'Commerce';
    kind: 'Image' | 'Video' | 'Audio';
    modelId: string;
    prompt: string;
    poster: string;
    steps: readonly [string, string, string];
};

// Build 83's Creative Tools directory. Each card opens the real Create model form with its reviewed prompt;
// required image, video and audio slots continue to come from that model's live catalogue contract.
const TOOLS: readonly CreativeTool[] = [
    { slug: 'ai-avatar-generator', title: 'AI Avatar Generator', group: 'Avatars', kind: 'Image', modelId: 'nano-banana-pro-edit-grsai', prompt: 'Use the supplied reference image to create an original, photorealistic avatar. Preserve only the traits the user requests and keep the result brand-safe.', poster: 'https://veyrnox.ai/examples/ai-avatar-generator.webp', steps: ['Upload a reference image you may use', 'Describe the avatar and framing', 'Generate and save the avatar'] },
    { slug: 'talking-avatar', title: 'Talking Avatar', group: 'Avatars', kind: 'Video', modelId: 'kling-avatar-v2', prompt: 'Animate the supplied avatar speaking the supplied audio. Preserve identity and framing.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/talking-avatar/sample-display/talkingavatarforeducation_01.webp', steps: ['Add an avatar image', 'Add speech audio up to 10 seconds', 'Generate the performance'] },
    { slug: 'ai-human-generator', title: 'AI Human Generator', group: 'Avatars', kind: 'Image', modelId: 'nano-banana-pro-edit-grsai', prompt: 'Use the supplied reference image as visual direction to create a fictional adult human. Use realistic anatomy, skin texture and lighting without resembling a named real person.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/ai-human-generator/example/AI-Human-Social-Influencer-Video-Example.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_800,m_fast', steps: ['Upload a visual reference you may use', 'Describe a fictional adult and composition', 'Generate the portrait'] },
    { slug: 'ai-influencer-generator', title: 'AI Influencer Generator', group: 'Avatars', kind: 'Image', modelId: 'nano-banana-pro-edit-grsai', prompt: 'Use the supplied reference image as visual direction to create an original fictional creator persona for a social campaign. Do not imitate a real influencer.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/ai-influencer-generator/preview/beauty-ai-influencer-video.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_800,m_fast', steps: ['Upload a visual reference you may use', 'Define the persona and campaign look', 'Generate the hero portrait'] },
    { slug: 'ai-voice-cloning', title: 'AI Voice Cloning', group: 'Voice', kind: 'Audio', modelId: 'zonos2-voice-clone', prompt: '', poster: 'https://veyrnox.ai/examples/ai-voice-cloning.webp', steps: ['Upload a clear voice sample you may use', 'Write the words for the cloned voice', 'Generate and review the speech'] },
    { slug: 'avatar-dialogue', title: 'Avatar Dialogue', group: 'Performance', kind: 'Video', modelId: 'kling-avatar-v2', prompt: 'Animate the supplied avatar delivering the supplied dialogue recording. Preserve identity and natural facial motion.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/avatar-dialogue/H1-showcase-first-frame.webp?x-oss-process=image/resize,w_800/format,webp', steps: ['Create or upload dialogue audio', 'Upload the avatar image', 'Generate the dialogue performance'] },
    { slug: 'talking-cartoon', title: 'Talking Cartoon', group: 'Characters', kind: 'Video', modelId: 'kling-avatar-v2', prompt: 'Animate the supplied cartoon character speaking the supplied audio. Preserve the illustration style and character design.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/talking-cartoon/video-sample/cartoon-news-anchor.webp', steps: ['Upload a cartoon character', 'Upload speech audio', 'Generate the performance'] },
    { slug: 'talking-animals', title: 'Talking Animals', group: 'Characters', kind: 'Video', modelId: 'kling-avatar-v2', prompt: 'Animate the supplied animal character speaking the supplied audio. Preserve the animal’s appearance and keep motion family-safe.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/talking-animals/sample-display/talkingcat.webp', steps: ['Upload an animal image you may use', 'Upload speech audio', 'Generate the performance'] },
    { slug: 'ai-baby-podcast', title: 'AI Baby Podcast', group: 'Characters', kind: 'Video', modelId: 'kling-avatar-v2', prompt: 'Animate the supplied fictional baby character as a family-safe podcast host using the supplied audio. Do not depict a real child.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/ai-baby-podcast/Baby-Podcast.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_800,m_fast', steps: ['Create a fictional host image', 'Create or upload the podcast audio', 'Generate the podcast clip'] },
    { slug: 'ai-ad-clone', title: 'AI Ad Clone', group: 'Commerce', kind: 'Image', modelId: 'nano-banana-pro-edit-grsai', prompt: 'Create an original advertisement inspired only by the supplied composition. Do not copy protected logos, people, text or distinctive brand assets.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/ai-ad-clone/hero/hero-visual.webp', steps: ['Upload a reference you may use', 'Describe an original campaign direction', 'Generate the new key visual'] },
    { slug: 'product-avatar', title: 'Product Avatar', group: 'Commerce', kind: 'Video', modelId: 'kling-avatar-v2', prompt: 'Animate the supplied product presenter image delivering the supplied audio. Preserve the product and presenter accurately.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/product-avatar/3-examples-of-product-avatar-video.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_800,m_fast', steps: ['Prepare a presenter-and-product image', 'Upload the product script audio', 'Generate the product presentation'] },
    { slug: 'product-video-generator', title: 'Product Video Generator', group: 'Commerce', kind: 'Video', modelId: 'kling-3.0-i2v-kie', prompt: 'Create an original product video from the supplied product image. Preserve product geometry, labels and materials.', poster: 'https://cdn.lipsync.video/lipsync/web/assets/product-video-generator/AI-Product-Video-Generator.webp', steps: ['Upload a clean product image', 'Describe camera and lighting', 'Generate the product clip'] },
    { slug: 'product-image-generator', title: 'Product Image Generator', group: 'Commerce', kind: 'Image', modelId: 'nano-banana-pro-edit-grsai', prompt: 'Use the supplied product image to create an original commercial composition. Preserve product geometry and supplied labels, and avoid third-party branding.', poster: 'https://veyrnox.ai/examples/product-image-generator.webp', steps: ['Upload a clean product image', 'Describe the setting and composition', 'Generate the product image'] },
];

const GROUPS: readonly CreativeTool['group'][] = ['Avatars', 'Voice', 'Performance', 'Characters', 'Commerce'];

export default function CreativeTools() {
    const router = useRouter();
    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <Stack.Screen options={{ title: 'Creative tools', headerLeft: () => <HomeBackButton /> }} />
            <View style={styles.hero}>
                <Text style={styles.kicker}>GUIDED CREATION</Text>
                <Text style={styles.title} accessibilityRole="header">Make the exact thing you need</Text>
                <Text style={styles.lead}>Choose a workflow. Veyrnox.ai sets the right model, prompt shape and required uploads, then opens the final review in Create.</Text>
            </View>
            {GROUPS.map((group) => {
                const tools = TOOLS.filter((tool) => tool.group === group);
                if (!tools.length) return null;
                return (
                    <View key={group} style={styles.group}>
                        <View style={styles.groupHeading}>
                            <Text style={styles.groupTitle} accessibilityRole="header">{group}</Text>
                            <Text style={styles.count}>{tools.length} {tools.length === 1 ? 'tool' : 'tools'}</Text>
                        </View>
                        {tools.map((tool) => (
                            <Pressable
                                key={tool.slug}
                                accessibilityRole="button"
                                accessibilityLabel={`${tool.title}. ${tool.steps.join('. ')}`}
                                style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                                onPress={() => router.push({ pathname: '/create/[modelId]', params: { modelId: tool.modelId, ...(tool.prompt ? { prompt: tool.prompt } : {}) } })}
                            >
                                <View style={styles.mediaFrame}>
                                    <Image source={{ uri: tool.poster }} style={styles.thumb} contentFit="cover" accessibilityLabel={`${tool.title} example`} />
                                </View>
                                <View style={styles.cardCopy}>
                                    <Text style={styles.kind}>{tool.kind.toUpperCase()}</Text>
                                    <Text style={styles.name}>{tool.title}</Text>
                                    <Text style={styles.summary} numberOfLines={2}>{tool.steps.join(' · ')}</Text>
                                </View>
                            </Pressable>
                        ))}
                    </View>
                );
            })}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16, paddingBottom: 80, gap: 28 },
    hero: { gap: 10, paddingVertical: 8 },
    kicker: { color: colors.accent, fontSize: 11, fontWeight: '900', letterSpacing: 1.6 },
    title: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 38, lineHeight: 40 },
    lead: { color: colors.body, fontSize: 16, lineHeight: 24, maxWidth: 680 },
    group: { gap: 12 },
    groupHeading: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', borderBottomWidth: 2, borderBottomColor: colors.text, paddingBottom: 8 },
    groupTitle: { color: colors.text, fontSize: 23, fontWeight: '900' },
    count: { color: colors.muted, fontSize: 11, fontWeight: '700' },
    card: { width: '100%', overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    mediaFrame: { width: '100%', height: 210, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090B' },
    thumb: { width: '100%', height: '100%' },
    cardCopy: { padding: 16, gap: 5 },
    kind: { color: colors.accent, fontSize: 9, fontWeight: '900', letterSpacing: 1.3 },
    name: { color: colors.text, fontSize: 17, fontWeight: '800' },
    summary: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    pressed: { opacity: 0.72 },
});
