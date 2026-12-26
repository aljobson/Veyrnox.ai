import { rawText } from '../../lib/i18n/translate';
import { plural, t } from '../../lib/i18n';
import { Image } from 'expo-image';
import { StyleSheet, Pressable, Text, View } from 'react-native';
import { formatDuration, type CinemaTitle } from '../../lib/cinema';
import { PAGER_STRIP } from '../../lib/cinemaFeedPaging';
import { MENU_ICONS } from '../../lib/menuIcons';
import { colors, ds, tokensForScheme } from '../../theme';
import { CinemaPlayer } from './CinemaPlayer';
import { CinemaPosterImage } from './CinemaPosterImage';

interface Props {
    readonly item: CinemaTitle;
    readonly height: number;
    readonly playing: boolean;
    readonly onPlay: () => void;
    readonly onOpen: () => void;
    readonly onReport: () => void;
}

// One full-screen page of the feed: the poster until the viewer presses Play, then the one live player.
export function TitleCard({ item, height, playing, onPlay, onOpen, onReport }: Props) {
    const series = item.contentType === 'SERIES';
    const meta = series
        ? plural('cinema.episodes', item.episodeCount)
        : formatDuration(item.durationSeconds);
    return (
        <View style={[styles.page, { height }]}>
            {playing ? (
                <CinemaPlayer contentId={item.id} />
            ) : (
                <>
                    <CinemaPosterImage id={item.id} style={styles.poster} />
                    <View style={styles.fade} pointerEvents="none" />
                </>
            )}
            <View style={[styles.info, !playing && styles.infoShade]} pointerEvents="box-none">
                <Pressable accessibilityRole="button" accessibilityHint={t('cinema.opensthetitlepage')} style={styles.details} onPress={onOpen}>
                    <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
                    <Text style={styles.meta}>{[item.creator, meta].filter(Boolean).join(' · ')}</Text>
                    {!playing && item.synopsis ? <Text style={styles.synopsis} numberOfLines={2}>{item.synopsis}</Text> : null}
                </Pressable>
                <View style={styles.actions}>
                    {!playing ? (
                        <Pressable accessibilityRole="button" style={styles.play} onPress={series ? onOpen : onPlay}>
                            <Text style={styles.playText}>{series ? t('cinema.episodes') : t('cinema.play')}</Text>
                        </Pressable>
                    ) : null}
                    <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('cinema.report', { value1: item.title }))} style={styles.report} onPress={onReport}>
                        <Image source={MENU_ICONS.flag} style={styles.reportIcon} tintColor={ON_POSTER_SOFT} contentFit="contain" accessibilityElementsHidden />
                    </Pressable>
                </View>
            </View>
        </View>
    );
}

// The words sit on their own dark shade, which fades into the poster above, so they stay light in both themes.
const SHADE = tokensForScheme('dark').mediaShade;
const ON_POSTER = '#f2f2f3';
const ON_POSTER_SOFT = '#d4d4d8';

const INFO_PADDING = 16;

const styles = StyleSheet.create({
    page: { backgroundColor: colors.background, justifyContent: 'flex-end' },
    poster: { ...StyleSheet.absoluteFill, width: '100%', height: '100%', aspectRatio: undefined },
    fade: { height: ds.space.hero, experimental_backgroundImage: `linear-gradient(180deg, transparent, ${SHADE})` },
    infoShade: { backgroundColor: SHADE },
    details: { marginRight: PAGER_STRIP - INFO_PADDING },
    info: { padding: INFO_PADDING, paddingBottom: 28, gap: 12 },
    title: { color: ON_POSTER, fontSize: 22, fontWeight: '700' },
    meta: { color: ON_POSTER_SOFT, marginTop: 2 },
    synopsis: { color: ON_POSTER_SOFT, marginTop: 6 },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    play: { backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28 },
    playText: { color: colors.accentInk, fontSize: 16, fontWeight: '700' },
    report: { minHeight: 44, justifyContent: 'center', paddingVertical: 12, paddingHorizontal: 12 },
    reportIcon: { width: 22, height: 22 },
});
