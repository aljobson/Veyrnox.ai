import { Image } from 'expo-image';
import { Stack, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { VEY_CLEARANCE } from '../../../components/VeyMascot';
import { touchTarget } from '../../../lib/a11y';
import { t } from '../../../lib/i18n';
import { fetchCatalogCached, kindOf, type CatalogModel, type Kind } from '../../../lib/media';
import { MENU_ICONS, type MenuIcon } from '../../../lib/menuIcons';
import { useVeyScroll } from '../../../lib/useVeyScroll';
import { colors, fonts, isDark } from '../../../theme';

type TileHue = 'blue' | 'violet' | 'coral' | 'amber' | 'green' | 'teal' | 'indigo';

const HUES: Record<TileHue, string> = {
    blue: '#2F7FD5',
    violet: '#7457E8',
    coral: '#D24A67',
    amber: '#B86200',
    green: '#168A3E',
    teal: '#147F91',
    indigo: '#5B4CC4',
};

function CreationTile({ icon, label, hue, full = false, plus = false, onPress }: {
    readonly icon?: MenuIcon;
    readonly label: string;
    readonly hue: TileHue;
    readonly full?: boolean;
    readonly plus?: boolean;
    readonly onPress: () => void;
}) {
    const { width, fontScale } = useWindowDimensions();
    const single = full || width < 350 || fontScale > 1.15;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => [
                styles.tile,
                full ? styles.tileFull : styles.tileCompact,
                { width: single ? '100%' : '48.6%', backgroundColor: HUES[hue] },
                touchTarget,
                pressed && styles.tilePressed,
            ]}
            onPress={onPress}
        >
            <View style={styles.tileGlow} accessibilityElementsHidden />
            <View style={styles.iconBox} accessibilityElementsHidden>
                {plus ? <Text style={styles.plus}>＋</Text> : icon ? <Image source={MENU_ICONS[icon]} style={styles.icon} tintColor="#FFFFFF" contentFit="contain" alt="" /> : null}
            </View>
            <Text style={styles.tileLabel} numberOfLines={full ? 1 : 3}>{label}</Text>
            <Text style={styles.chevron} accessibilityElementsHidden>›</Text>
        </Pressable>
    );
}

function cheapest(models: readonly CatalogModel[], kind: Kind): CatalogModel | null {
    return models
        .filter((model) => kindOf(model.modality) === kind)
        .sort((a, b) => a.credits - b.credits || a.name.localeCompare(b.name))[0] ?? null;
}

export default function Create() {
    const router = useRouter();
    const onScroll = useVeyScroll();
    const [models, setModels] = useState<CatalogModel[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [showMore, setShowMore] = useState(false);

    useEffect(() => {
        fetchCatalogCached((list) => setModels(list)).catch(() => setFailed(true));
    }, []);

    const imageModel = useMemo(() => cheapest(models ?? [], 'image'), [models]);
    const videoModel = useMemo(() => cheapest(models ?? [], 'video'), [models]);

    const openModel = (model: CatalogModel | null) => {
        if (model) router.push({ pathname: '/create/[modelId]', params: { modelId: model.id } });
    };
    const open = (href: Href) => router.push(href);

    return (
        <View style={styles.screen}>
            <StatusBar style={isDark ? 'light' : 'dark'} />
            <Stack.Screen options={{ title: t('label.Create') }} />
            <ScrollView contentContainerStyle={styles.content} onScroll={onScroll} scrollEventThrottle={64}>
                <View style={styles.intro}>
                    <Text style={styles.heading} accessibilityRole="header">{t('label.Create')}</Text>
                    <Text style={styles.introText}>{t('create.intro')}</Text>
                </View>

                <Text style={styles.sectionLabel}>{t('label.Create')}</Text>
                {models === null && !failed ? <ActivityIndicator color={colors.accent} style={styles.loader} /> : null}
                <View style={styles.tiles}>
                    <CreationTile icon="image" label={t('create.goal.image')} hue="blue" onPress={() => openModel(imageModel)} />
                    <CreationTile icon="video" label={t('create.goal.video')} hue="violet" onPress={() => openModel(videoModel)} />
                    <CreationTile
                        icon="film"
                        label={t('create.goal.musicVideo')}
                        hue="coral"
                        onPress={() => open({
                            pathname: '/create/[modelId]',
                            params: { modelId: 'kling-avatar-v2', musicVideo: '1' },
                        })}
                    />
                    <CreationTile icon="audio" label={t('create.goal.song')} hue="amber" onPress={() => open('/music/create')} />
                </View>

                <Text style={[styles.sectionLabel, styles.startFrom]}>{t('create.startFrom')}</Text>
                <View style={styles.tiles}>
                    <CreationTile full icon="squares" label={t('label.Templates')} hue="green" onPress={() => open('/create/presets')} />
                    <CreationTile full icon="play" label={t('create.licensedMusic')} hue="teal" onPress={() => open({ pathname: '/library', params: { kind: 'audio' } })} />
                    {showMore ? (
                        <>
                            <CreationTile full icon="audio" label={t('menu.musicEditor')} hue="amber" onPress={() => open('/beats')} />
                            <CreationTile full icon="wrench" label={t('menu.tools')} hue="indigo" onPress={() => open('/create/tools')} />
                            <CreationTile full icon="smiley" label={t('faceFilters.title')} hue="indigo" onPress={() => open('/face-filters')} />
                            <CreationTile full icon="chat" label={t('chat.skills.title')} hue="indigo" onPress={() => open('/chat/skills')} />
                        </>
                    ) : (
                        <CreationTile full plus label={t('create.more')} hue="indigo" onPress={() => setShowMore(true)} />
                    )}
                </View>
                {failed ? <Text style={styles.error}>{t('create.loadError')}</Text> : null}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 17, paddingTop: 24, paddingBottom: VEY_CLEARANCE, gap: 12 },
    intro: { gap: 9, marginBottom: 12 },
    heading: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 40, lineHeight: 43, letterSpacing: -1.1 },
    introText: { color: colors.body, fontSize: 16, lineHeight: 23, maxWidth: 520 },
    sectionLabel: { color: colors.body, fontSize: 13, fontWeight: '700', marginTop: 4 },
    startFrom: { marginTop: 18 },
    loader: { minHeight: 24 },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 9 },
    tile: { position: 'relative', overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 20, paddingHorizontal: 10 },
    tileCompact: { minHeight: 108, paddingVertical: 13 },
    tileFull: { minHeight: 82, paddingVertical: 13 },
    tilePressed: { opacity: 0.82, transform: [{ scale: 0.992 }] },
    tileGlow: { position: 'absolute', width: 120, height: 120, borderRadius: 60, right: -58, top: -30, backgroundColor: 'rgba(255,255,255,0.13)' },
    iconBox: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
    icon: { width: 24, height: 24 },
    plus: { color: '#FFFFFF', fontSize: 34, lineHeight: 38, fontWeight: '300' },
    tileLabel: { flex: 1, flexShrink: 1, marginRight: 20, color: '#FFFFFF', fontSize: 17, lineHeight: 21, fontWeight: '800' },
    chevron: { position: 'absolute', right: 9, color: 'rgba(255,255,255,0.9)', fontSize: 31, lineHeight: 34, fontWeight: '200' },
    error: { color: colors.danger, fontSize: 13, lineHeight: 19, marginTop: 4 },
});
