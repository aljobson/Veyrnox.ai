import { useSyncExternalStore } from 'react';
import { isTrackAddUnavailable, subscribeTrackAddAvailability } from '../../lib/music/trackAddAvailability';
import { isExportUnavailable, subscribeExportAvailability } from '../../lib/music/exportAvailability';
import { renderAvailability, subscribeRenderAvailability } from '../../lib/music/renderAvailability';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { themedStyles, useThemedStyles, useAppearance } from '../ui/AppearanceContext';
import { VIVID_HUES, vividHue, ds } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';
import { t } from '../../lib/i18n';
import { useKnownVideosState } from '../../lib/music/video/videosState';
import type { MusicSongDetail, MusicVersionCapabilities } from '../../lib/music/types';
const capability = (value: MusicVersionCapabilities | undefined, key: keyof MusicVersionCapabilities) => value?.[key] !== false;
type Action = { key: string; icon: MenuIcon; label: string; href: { pathname: string; params: Record<string, string> } };

// One clean icon tile per action, two to a row, each in its own colour. The conditions are the ones the list always had.
function ActionTile({ label, icon, index, onOpen }: { label: string; icon: MenuIcon; index: number; onOpen: () => void }) {
    const s = useThemedStyles(sheets), { scheme } = useAppearance();
    const tone = vividHue(VIVID_HUES[index % VIVID_HUES.length], scheme);
    const ink = scheme === 'dark' ? tone.glow : tone.fill;
    return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onOpen} style={s.tile}>
        <View style={[s.badge, { borderColor: ink }]}><Icon name={icon} size={24} tint={ink} /></View>
        <Text variant="footnote" numberOfLines={2} style={s.label}>{label}</Text>
    </Pressable>;
}

export function MusicSongActions({ song }: { song: MusicSongDetail }) {
    const router = useRouter();
    const trackAddOff = useSyncExternalStore(subscribeTrackAddAvailability, isTrackAddUnavailable, isTrackAddUnavailable);
    const exportOff = useSyncExternalStore(subscribeExportAvailability, isExportUnavailable, isExportUnavailable);
    const render = useSyncExternalStore(subscribeRenderAvailability, renderAvailability, renderAvailability);
    const videosOn = useKnownVideosState() === 'on';
    const s = useThemedStyles(sheets);
    if (song.lifecycle_status === 'trashed') return null;
    const capabilities = song.current_version?.capabilities;
    const formatEditsUnavailable = capabilities?.playback === true && (capabilities.render === false || capabilities.crop === false);
    const has = (name: string) => song.actions.includes(name as never) && capability(capabilities, name as keyof MusicVersionCapabilities);
    const id = { id: song.id };
    const actions: Action[] = [];
    if (videosOn) actions.push({ key: 'video', icon: 'video', label: t('app.music.video.home.make'), href: { pathname: '/music/videos/new', params: { song: song.id } } });
    if (render.editing && has('render')) actions.push({ key: 'render', icon: 'faders', label: t('musicRender.title'), href: { pathname: '/music/render', params: id } });
    if (!exportOff && song.actions.includes('download_mp3')) actions.push({ key: 'export', icon: 'arrowDown', label: t('musicExport.title'), href: { pathname: '/music/export', params: id } });
    if (!trackAddOff && has('add_track') && capability(capabilities, 'track_add')) actions.push({ key: 'track-add', icon: 'plus', label: t('musicTrackAdd.title'), href: { pathname: '/music/track-add', params: id } });
    for (const name of ['add_section', 'replace_section'] as const) if (has(name)) actions.push({ key: name, icon: name === 'add_section' ? 'plus' : 'swap', label: t(`musicSectionActions.${name}.title`), href: { pathname: name === 'add_section' ? '/music/add-section' : '/music/replace-section', params: id } });
    for (const name of ['stems', 'crop'] as const) if (has(name)) actions.push({ key: name, icon: name === 'stems' ? 'faders' : 'scissors', label: t(`musicActions.${name}.title`), href: { pathname: `/music/${name}`, params: id } });
    if (has('target_stem')) actions.push({ key: 'target-stems', icon: 'crosshair', label: t('musicTargetStems.title'), href: { pathname: '/music/target-stems', params: id } });
    for (const name of ['extend', 'cover'] as const) if (has(name)) actions.push({ key: name, icon: name === 'extend' ? 'arrowsHorizontal' : 'magicWand', label: t(`musicGenerationActions.${name}.title`), href: { pathname: `/music/${name}`, params: id } });
    for (const name of ['mashup', 'sample'] as const) if (has(name)) actions.push({ key: name, icon: name === 'mashup' ? 'swap' : 'scissors', label: t(`musicRemix.${name}.title`), href: { pathname: `/music/${name}`, params: id } });
    return <>
        <View style={s.grid}>{actions.map((action, index) => <ActionTile key={action.key} label={action.label} icon={action.icon} index={index} onOpen={() => router.push(action.href as never)} />)}</View>
        {formatEditsUnavailable ? <Text variant="footnote" tone="secondary" accessibilityRole="note">
            {t('music.actions.editUnavailableForFormat')}
        </Text> : null}</>;
}
const sheets = themedStyles((p) => ({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    tile: { width: '48.5%', minHeight: 96, alignItems: 'center', justifyContent: 'center', gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.surface },
    badge: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
    label: { textAlign: 'center', color: p.textPrimary },
}));
