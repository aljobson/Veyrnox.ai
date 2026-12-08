import { useSyncExternalStore } from 'react';
import { isTrackAddUnavailable, subscribeTrackAddAvailability } from '../../lib/music/trackAddAvailability';
import { isExportUnavailable, subscribeExportAvailability } from '../../lib/music/exportAvailability';
import { renderAvailability, subscribeRenderAvailability } from '../../lib/music/renderAvailability';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { themedStyles, useThemedStyles } from '../ui/AppearanceContext';
import { usePressStyle } from '../ui/usePressStyle';
import { ds } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';
import { t } from '../../lib/i18n';
import { useKnownVideosState } from '../../lib/music/video/videosState';
import type { MusicSongDetail, MusicVersionCapabilities } from '../../lib/music/types';
const capability = (value: MusicVersionCapabilities | undefined, key: keyof MusicVersionCapabilities) => value?.[key] !== false;
type Action = { key: string; short: string; icon: MenuIcon; label: string; href: { pathname: string; params: Record<string, string> } };

// Editor-style tool tile: a plain icon over a short name. VoiceOver reads the full action name.
function ActionTool({ label, short, icon, onOpen }: { label: string; short: string; icon: MenuIcon; onOpen: () => void }) {
    const s = useThemedStyles(sheets);
    const pressStyle = usePressStyle('row');
    return <View style={s.cell}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onOpen} style={({ pressed }) => [s.tool, pressed && pressStyle]}>
            <Icon name={icon} size={22} tone="primary" />
            <Text variant="caption" tone="secondary" numberOfLines={2} style={s.label}>{short}</Text>
        </Pressable>
    </View>;
}

export function MusicSongActions({ song }: { song: MusicSongDetail }) {
    const router = useRouter();
    const s = useThemedStyles(sheets);
    const trackAddOff = useSyncExternalStore(subscribeTrackAddAvailability, isTrackAddUnavailable, isTrackAddUnavailable);
    const exportOff = useSyncExternalStore(subscribeExportAvailability, isExportUnavailable, isExportUnavailable);
    const render = useSyncExternalStore(subscribeRenderAvailability, renderAvailability, renderAvailability);
    const videosOn = useKnownVideosState() === 'on';
    if (song.lifecycle_status === 'trashed') return null;
    const capabilities = song.current_version?.capabilities;
    const formatEditsUnavailable = capabilities?.playback === true && (capabilities.render === false || capabilities.crop === false);
    const has = (name: string) => song.actions.includes(name as never) && capability(capabilities, name as keyof MusicVersionCapabilities);
    const id = { id: song.id };
    const actions: Action[] = [];
    if (videosOn) actions.push({ key: 'video', short: t('app.music.songTool.video'), icon: 'video', label: t('app.music.video.home.make'), href: { pathname: '/music/videos/new', params: { song: song.id } } });
    if (render.editing && has('render')) actions.push({ key: 'render', short: t('app.music.songTool.render'), icon: 'sliders', label: t('musicRender.title'), href: { pathname: '/music/render', params: id } });
    if (!exportOff && song.actions.includes('download_mp3')) actions.push({ key: 'export', short: t('app.music.songTool.export'), icon: 'download', label: t('musicExport.title'), href: { pathname: '/music/export', params: id } });
    if (!trackAddOff && has('add_track') && capability(capabilities, 'track_add')) actions.push({ key: 'track-add', short: t('app.music.songTool.trackAdd'), icon: 'microphone', label: t('musicTrackAdd.title'), href: { pathname: '/music/track-add', params: id } });
    for (const name of ['add_section', 'replace_section'] as const) if (has(name)) actions.push({ key: name, short: name === 'add_section' ? t('app.music.songTool.addSection') : t('app.music.songTool.replaceSection'), icon: name === 'add_section' ? 'plus' : 'swap', label: t(`musicSectionActions.${name}.title`), href: { pathname: name === 'add_section' ? '/music/add-section' : '/music/replace-section', params: id } });
    for (const name of ['stems', 'crop'] as const) if (has(name)) actions.push({ key: name, short: name === 'stems' ? t('app.music.songTool.stems') : t('app.music.songTool.crop'), icon: name === 'stems' ? 'faders' : 'scissors', label: t(`musicActions.${name}.title`), href: { pathname: `/music/${name}`, params: id } });
    if (has('target_stem')) actions.push({ key: 'target-stems', short: t('app.music.songTool.targetStems'), icon: 'crosshair', label: t('musicTargetStems.title'), href: { pathname: '/music/target-stems', params: id } });
    for (const name of ['extend', 'cover'] as const) if (has(name)) actions.push({ key: name, short: name === 'extend' ? t('app.music.songTool.extend') : t('app.music.songTool.cover'), icon: name === 'extend' ? 'arrowsHorizontal' : 'magicWand', label: t(`musicGenerationActions.${name}.title`), href: { pathname: `/music/${name}`, params: id } });
    for (const name of ['mashup', 'sample'] as const) if (has(name)) actions.push({ key: name, short: name === 'mashup' ? t('app.music.songTool.mashup') : t('app.music.songTool.sample'), icon: name === 'mashup' ? 'waveSine' : 'vinylRecord', label: t(`musicRemix.${name}.title`), href: { pathname: `/music/${name}`, params: id } });
    return <>
        <View style={s.grid}>{actions.map((action) => <ActionTool key={action.key} label={action.label} short={action.short} icon={action.icon} onOpen={() => router.push(action.href as never)} />)}</View>
        {formatEditsUnavailable ? <Text variant="footnote" tone="secondary" accessibilityRole="note">
            {t('music.actions.editUnavailableForFormat')}
        </Text> : null}</>;
}
const sheets = themedStyles((p) => ({
    // Four equal columns; the cells' padding makes the gaps so a short last row keeps the same tile size.
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -ds.space.xs },
    cell: { width: '25%', padding: ds.space.xs },
    tool: { flex: 1, minHeight: 68, alignItems: 'center', justifyContent: 'center', gap: ds.space.xs, paddingVertical: ds.space.sm, paddingHorizontal: ds.space.xs, borderRadius: ds.radius.md, backgroundColor: p.surface },
    label: { textAlign: 'center' },
}));
