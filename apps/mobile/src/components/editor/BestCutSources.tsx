import { Pressable, ScrollView, View } from 'react-native';
import type { ApiClient } from '../../lib/api';
import type { BestCutClip, BestCutProgress } from '../../lib/bestCutFlow';
import type { SkippedClip } from '../../lib/bestCutProblems';
import { MAX_BEST_CUT_CLIPS } from '../../lib/bestCutProjectClips';
import { plural, rawText, t } from '../../lib/i18n';
import { studioColors as colors } from '../../theme';
import { JobThumb, useAssetLinks } from '../JobThumb';
import { Button, Icon, Text } from '../ui';
import { styles } from './bestCutStyles';

/** The videos Best Cut will read, the ones it cannot use and why, and the three places to add more from. */
export function BestCutSources({ api, clips, skipped, pieces, prices, locked, onRemove, onCamera, onFiles, onLibrary }: {
    api: ApiClient; clips: readonly BestCutClip[]; skipped: readonly SkippedClip[]; pieces: number; prices: BestCutProgress['prices']; locked: boolean;
    onRemove(clip: BestCutClip): void; onCamera(): void; onFiles(): void; onLibrary(): void;
}) {
    const links = useAssetLinks(api);
    const full = locked || clips.length >= MAX_BEST_CUT_CLIPS;
    const seconds = Math.round(clips.reduce((total, clip) => total + clip.duration, 0));
    return <View style={styles.card}>
        <View style={styles.heading}>
            <View style={styles.shrink}>
                <Text variant="bodyStrong">{t('editorParity.sourceVideos')}</Text>
                <Text variant="caption" tone="secondary">{clips.length ? `${plural('bestCut.clips', clips.length)} · ${t('bestCut.seconds', { n: seconds })}` : t('editorParity.addRawTakes')}</Text>
            </View>
            <Text variant="caption" tone="secondary">{t('editorParity.tenMax')}</Text>
        </View>
        {clips.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.clipStrip}>
            {clips.map((clip, index) => <View key={clip.media.id} style={styles.clipPill}>
                {clip.media.id.startsWith('j-') ? <JobThumb links={links} jobId={clip.media.id.slice(2)} /> : <Icon name="video" size={20} tint={colors.accent} />}
                <View style={styles.shrink}>
                    <Text numberOfLines={1} variant="caption">{clip.media.name || t('editorParity.videoNumber', { n: index + 1 })}</Text>
                    {prices?.[index]?.cached ? <Text variant="caption" tone="secondary">{t('bestCut.cached')}</Text> : null}
                </View>
                <Button iconOnly size="sm" variant="tertiary" icon="close" label={t('bestCut.remove')} onPress={() => onRemove(clip)} disabled={locked} />
            </View>)}
        </ScrollView> : null}
        {pieces > clips.length && clips.length ? <Text variant="caption" tone="secondary">{t('bestCut.sameSource', { clips: pieces, videos: clips.length })}</Text> : null}
        {skipped.length ? <View style={styles.skipped} accessibilityLiveRegion="polite">
            <Text variant="caption" tone="warning">{t('bestCut.notUsed')}</Text>
            {skipped.map((clip, index) => <Text key={`${index}-${clip.name}`} variant="caption" tone="secondary">{`${clip.name}: ${clip.reason}`}</Text>)}
        </View> : null}
        <View style={styles.sources}>
            <Source icon="image" label={t('bestCut.camera')} disabled={full} onPress={onCamera} />
            <Source icon="folder" label={t('bestCut.files')} disabled={full} onPress={onFiles} />
            <Source icon="film" label={t('bestCut.library')} disabled={full} onPress={onLibrary} />
        </View>
    </View>;
}

function Source({ icon, label, disabled, onPress }: { icon: 'image' | 'folder' | 'film'; label: string; disabled: boolean; onPress(): void }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
        style={({ pressed }) => [styles.source, disabled && styles.disabled, pressed && styles.pressed]}>
        <Icon name={icon} size={24} tint={colors.accent} /><Text numberOfLines={2} variant="caption" style={styles.centred}>{label}</Text>
    </Pressable>;
}
