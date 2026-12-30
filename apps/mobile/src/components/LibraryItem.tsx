import { Seedance25Actions } from './Seedance25Actions';
import type { CatalogModel } from '../lib/media';
import { VideoShapeBadge } from './VideoShapeBadge';
import { rawText } from '../lib/i18n/translate';
import { Text, Button, Card, themedStyles, useThemedStyles } from './ui';
import { useReducedMotion } from './ui/useReducedMotion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { formatLocale, plural, t } from '../lib/i18n';
import { playSelection } from '../lib/haptics';
import { retentionOf, rowStatus, shownFile } from '../lib/libraryView';
import type { Job, Kind } from '../lib/media';
import { LibraryMedia, type LibraryMediaProps } from './library/LibraryMedia';
import { AudioSeekBar } from './AudioSeekBar';
import { ds } from '../theme';

const THUMBNAIL_SIZE = 72;

interface Props {
    readonly models?: readonly CatalogModel[];
    readonly audioSeek?: { position: number; duration: number; onSeek(seconds: number): void };
    readonly job: Job;
    /** A music video's card: one press. Its cost, refunds and file are on its own screen, so the card claims none of them. */
    readonly musicVideo?: boolean;
    readonly facts?: ReactNode;
    readonly retentionKnown: boolean;
    readonly now: number;
    readonly media?: Omit<LibraryMediaProps, 'job' | 'kind'>;
    readonly name: string;
    readonly kind: Kind | undefined;
    readonly grid: boolean;
    readonly columns?: number;
    readonly starred: boolean;
    readonly canSchedule: boolean;
    readonly canAsk?: boolean;
    readonly onAsk?: () => void;
    readonly canReuse: boolean;
    readonly onOpen: () => void;
    readonly onStar: () => void;
    readonly onSchedule: () => void;
    readonly onReuse: () => void;
    /** Given only for a finished creation: the Delete button, a long-press and the VoiceOver action all ask before deleting. */
    readonly onDelete?: () => void;
    /** Given for a saved song in place of Delete: it is managed in Songs. */
    readonly onOpenSong?: () => void;
}

// One pulse when a creation becomes a favourite: up to this scale and back.
const STAR_PULSE = 1.06;

// One creation in the Library: what it is, its state, its price, when its file goes, and the actions that apply.
// A failed job says how many credits came back; a file near the end of its life says when.
export function LibraryItem({ models = [], job, musicVideo = false, facts, retentionKnown, now, name, kind, grid, columns = 2, starred, canSchedule, canReuse, canAsk, onAsk, onOpen, onStar, onSchedule, onReuse, media, audioSeek, onDelete, onOpenSong }: Props) {
    const styles = useThemedStyles(sheets);
    const status = rowStatus(job);
    const shotOnly = musicVideo && job.music_video?.part === 'shot';
    const retention = retentionKnown && !shotOnly && !(musicVideo && job.state !== 'succeeded') ? retentionOf(job, now) : { kind: 'none' } as const;
    const when = new Date(job.created_at).toLocaleDateString(formatLocale());
    const cost = musicVideo ? null : job.credits > 0 ? plural('library.cost', job.credits) : t('library.costFree');
    const statusText = shotOnly && (status === 'ready' || status === 'failed') ? null : musicVideo && status === 'failed' ? t('app.music.video.phase.failed') :
        status === 'refunded' ? (job.credits > 0 ? plural('library.refunded', job.credits) : t('library.refundedFree')) : t(`library.status.${status}`);
    const retentionText = retention.kind === 'unavailable' ? t('library.fileUnavailable')
        : retention.kind === 'default' ? t('library.keptDefault')
        : retention.kind === 'expires' || retention.kind === 'ended'
            ? t(retention.kind === 'ended' ? 'library.retentionEnded' : 'library.expires', {
                date: retention.date.toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric' }),
            }) : null;
    const urgent = retention.kind === 'ended' || (retention.kind === 'expires' && retention.urgent);
    const bad = status === 'refunded' || status === 'failed';
    const reduced = useReducedMotion();
    const [pop] = useState(() => new Animated.Value(1));
    const popStyle = useMemo(() => ({ transform: [{ scale: pop }] }), [pop]);
    useEffect(() => () => pop.stopAnimation(), [pop]);
    function toggleStar() {
        void playSelection();
        if (!starred && !reduced) {
            Animated.sequence([
                Animated.timing(pop, { toValue: STAR_PULSE, duration: ds.motion.press, easing: Easing.out(Easing.ease), useNativeDriver: true }),
                Animated.timing(pop, { toValue: 1, duration: ds.motion.press, easing: Easing.in(Easing.ease), useNativeDriver: true }),
            ]).start();
        }
        onStar();
    }

    return (
        <Card style={[styles.card, grid ? [styles.gridCard, { maxWidth: `${100 / columns}%` }] : styles.listRow]}>
            <Card accessibilityRole="button" accessibilityLabel={rawText([name, musicVideo ? t('app.music.video.title') : null, statusText, cost, when, retentionText].filter(Boolean).join(', '))} style={[styles.main, !grid && styles.horizontal]} onPress={onOpen} onLongPress={onDelete}
                accessibilityActions={onDelete ? [{ name: 'delete', label: t('job.delete') }] : undefined}
                onAccessibilityAction={onDelete ? event => { if (event.nativeEvent.actionName === 'delete') onDelete(); } : undefined}>
                <View style={grid ? styles.square : styles.thumbnail}>
                    <LibraryMedia job={job} kind={kind} {...media} labelOutside={!grid || columns > 2} flush={grid} />
                    {grid && status !== 'ready' && statusText ? <View style={styles.statusChip}><Text variant="caption" style={styles.onMedia}>{statusText}</Text></View> : null}
                </View>
                <View style={[styles.copy, grid && styles.tileCopy, grid && columns > 2 && styles.smallCopy]}>
                <Text variant="bodyStrong" tone="primary" style={styles.name} numberOfLines={grid ? 2 : 1}>{name}</Text>
                {(!grid || columns > 2) && shownFile(job, media?.link) ? <Text variant="caption" tone="secondary">{t('libraryCreate.generated')}</Text> : null}
                <VideoShapeBadge item={job} />
                {!grid && statusText ? <Text variant="body" tone="accent" style={[styles.status, bad && styles.statusBad]}>{statusText}</Text> : null}
                <Text variant="footnote" tone="tertiary">{musicVideo ? [t('app.music.video.title'), when].join(' · ') : t('libraryCreate.costDate', { cost: cost ?? '', date: when })}</Text>
                {retentionText && (columns < 3 || urgent) ? <Text variant="footnote" tone={urgent ? 'danger' : 'tertiary'}>{retentionText}</Text> : null}
                </View>
            </Card>
            <View style={[styles.below, grid && styles.tileBelow]}>
            {/* Outside the card's button, whose own label would hide it from a screen reader. */}
            {facts ? <View style={grid && [styles.tileFacts, columns > 2 && styles.smallFacts]}>{facts}</View> : null}
            {!grid && kind === 'audio' && audioSeek ? <View style={styles.seek}>
                <AudioSeekBar {...audioSeek} label={name} testID="library-audio-position" />
            </View> : null}
            {canReuse && kind === 'video' ? <Seedance25Actions models={models} assetId={job.job_id} /> : null}
            <View style={[styles.actions, grid && styles.tileActions]}>
                <Animated.View style={popStyle}>
                    <Button variant="tertiary" accessibilityRole="button" accessibilityLabel={rawText(t('library.favouriteLabel', { name }))} accessibilityState={{ selected: starred }} onPress={toggleStar} label={t('library.favouriteLabel', { name })} icon={starred ? 'starFill' : 'star'} iconOnly style={columns > 2 && grid ? styles.tight : undefined} />
                </Animated.View>
                {onDelete ? <Button variant="tertiary" accessibilityLabel={rawText(`${t('job.delete')} ${name}`)} onPress={onDelete} label={t('job.delete')} icon="trash" iconOnly style={columns > 2 && grid ? styles.tight : undefined} /> : null}
                {onOpenSong ? <Button variant={grid ? 'tertiary' : 'secondary'} accessibilityLabel={rawText(`${t('library.openInSongs')}, ${name}`)} onPress={onOpenSong} label={t('library.openInSongs')} icon="vinylRecord" iconOnly={grid} style={columns > 2 && grid ? styles.tight : undefined} /> : null}
                {/* A half-width tile keeps the star and Delete (or Songs) only; Schedule, Ask and Reuse are on the creation's own screen. */}
                {canSchedule && !grid ? (
                    <Button variant="secondary" accessibilityRole="button" accessibilityLabel={rawText(t('library.scheduleLabel', { name }))} onPress={onSchedule} label={t('library.schedule')} />
                ) : null}
                {canAsk && !grid ? <Button variant="secondary" label={t('chatDepth.ask')} accessibilityLabel={rawText(t('chatDepth.askLabel', { name }))} onPress={onAsk} /> : null}
                {canReuse && !grid ? (
                    <Button variant="secondary" accessibilityRole="button" accessibilityLabel={rawText(t('library.reuseLabel', { name }))} onPress={onReuse} label={t('library.reuse')} />
                ) : null}
            </View>
            </View>
        </Card>
    );
}

const sheets = themedStyles((p) => ({

    card: { paddingVertical: ds.space.md, borderBottomColor: p.borderSubtle, borderBottomWidth: StyleSheet.hairlineWidth, gap: ds.space.sm },
    listRow: { borderWidth: 0, borderBottomWidth: StyleSheet.hairlineWidth, boxShadow: 'none', borderRadius: 0, paddingHorizontal: 0, backgroundColor: p.bg },
    gridCard: { flex: 1, margin: ds.space.xs, padding: 0, paddingVertical: 0, backgroundColor: p.bgElevated1, borderColor: p.borderSubtle, borderWidth: 1, borderRadius: ds.radius.md },
    main: { padding: 0, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent', boxShadow: 'none', gap: ds.space.xs, minHeight: 44 },
    // The picture meets the card's edge, so its top corners follow the card's, inside its 1pt border.
    square: { width: '100%', aspectRatio: 1, overflow: 'hidden', borderTopLeftRadius: ds.radius.md - 1, borderTopRightRadius: ds.radius.md - 1 },
    thumbnail: { width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE },
    horizontal: { flexDirection: 'row', gap: ds.space.md },
    copy: { flex: 1, gap: ds.space.xs },
    tileCopy: { paddingHorizontal: ds.space.md, paddingTop: ds.space.xs },
    smallCopy: { paddingHorizontal: ds.space.sm },
    below: { gap: ds.space.sm },
    // The icon buttons bring their own padding; the facts are moved in to line up with the words above.
    tileBelow: { paddingHorizontal: ds.space.xs, paddingBottom: ds.space.xs },
    tileFacts: { paddingHorizontal: ds.space.sm },
    smallFacts: { paddingHorizontal: ds.space.xs },
    statusChip: { position: 'absolute', top: ds.space.xs, start: ds.space.xs, borderRadius: ds.radius.pill, paddingVertical: ds.space.xxs, paddingHorizontal: ds.space.sm, backgroundColor: p.mediaShade },
    onMedia: { color: p.onMedia },
    name: { color: p.textPrimary, },
    status: { color: p.accent, },
    statusBad: { color: p.danger },
    muted: { color: p.textTertiary, },
    seek: { flexDirection: 'row', paddingStart: THUMBNAIL_SIZE + ds.space.md },
    // Two 44 pt buttons fit a third of the narrowest phone only without their side padding.
    tight: { paddingHorizontal: 0 },
    tileActions: { flexWrap: 'nowrap', justifyContent: 'space-between', gap: 0 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: ds.space.sm },
}));
