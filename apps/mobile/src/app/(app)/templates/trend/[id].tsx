import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useAuth } from '../../../../auth/AuthProvider';
import { TemplateAutoPreview } from '../../../../components/templates/TemplateAutoPreview';
import { Button, Text, themedStyles, useThemedStyles } from '../../../../components/ui';
import { plural, t } from '../../../../lib/i18n';
import { rawText } from '../../../../lib/i18n/translate';
import { fetchCatalogCached, type CatalogModel } from '../../../../lib/media';
import { motionPosterUrl, motionRatio, motionVideoUrl } from '../../../../lib/motionTemplates';
import { trendById, trendHref, trendOffer } from '../../../../lib/trendTemplates';
import { ds, LIST_END_PADDING } from '../../../../theme';

// A trend: its clip, its price and its draft, which opens in Create for the person's photo. Reading the draft costs nothing.
export default function TrendPage() {
    const styles = useThemedStyles(sheets);
    const router = useRouter(), { api } = useAuth();
    const { id } = useLocalSearchParams<{ id: string }>();
    const item = trendById(id);
    const [catalog, setCatalog] = useState<readonly CatalogModel[] | null>(null);
    const [catalogFailed, setCatalogFailed] = useState(false), [attempt, setAttempt] = useState(0);
    const [opening, setOpening] = useState(false), [notice, setNotice] = useState<string | null>(null);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    useEffect(() => {
        let live = true; setCatalogFailed(false);
        fetchCatalogCached((list) => { if (live) setCatalog(list); }).catch(() => { if (live) setCatalogFailed(true); });
        return () => { live = false; };
    }, [attempt]);
    const offer = useMemo(() => (item && catalog ? trendOffer(item, catalog) : null), [item, catalog]);

    async function open() {
        if (!item || !offer || opening) return;
        setOpening(true); setNotice(null);
        try {
            const { prompt } = await api.request<{ prompt?: unknown }>(`/api/v1/trends/${encodeURIComponent(item.id)}/draft`);
            // The price and model were chosen for a draft of this length. Any other is not the one shown here.
            if (typeof prompt !== 'string' || prompt.length !== item.promptLength) { if (mounted.current) setNotice(t('presets.notavailablerightnow')); return; }
            if (mounted.current) router.push(trendHref(item, offer, prompt));
        } catch (error) {
            console.warn('[trend] draft could not be opened', error instanceof Error ? error.message : 'unknown');
            if (mounted.current) setNotice(t('presets.couldnotloadtemplatesCheckyourconnection'));
        } finally {
            if (mounted.current) setOpening(false);
        }
    }

    return <ScrollView contentContainerStyle={styles.screen}>
        <Stack.Screen options={{ title: t('trends.title') }} />
        {!item ? <Text>{t('presets.thattemplateisnotavailablerightnow')}</Text> : <>
            <Text variant="title1" accessibilityRole="header">{rawText(item.name)}</Text>
            <TemplateAutoPreview url={motionVideoUrl(item) ?? ''} posterUrl={motionPosterUrl(item)} title={item.name} aspectRatio={motionRatio(item)} />
            {offer ? <>
                <View style={styles.cost}>
                    <Text variant="bodyStrong" tone="warning">{plural('credits.pack', offer.credits)}</Text>
                    <Text variant="caption" tone="secondary">{t('motionTemplates.model', { model: offer.model.name })}</Text>
                </View>
                <Text>{t(item.adapted ? 'trends.adaptedHelp' : 'trends.draftHelp')}</Text>
                <Button label={t('chat.draft.open')} loading={opening} onPress={() => { void open(); }} />
                {notice ? <Text tone="danger" accessibilityRole="alert">{notice}</Text> : null}
            </> : catalog ? <Text>{t('trends.previewHelp')}</Text>
                : catalogFailed ? <View style={styles.cost}><Text tone="danger" accessibilityRole="alert">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text><Button variant="secondary" label={t('recovery.retry')} onPress={() => setAttempt((n) => n + 1)} /></View>
                    : <Text tone="secondary">{t('common.loading')}</Text>}
        </>}
    </ScrollView>;
}

const sheets = themedStyles((p) => ({
    screen: { padding: ds.space.gutter, paddingBottom: LIST_END_PADDING, gap: ds.space.md, backgroundColor: p.bg },
    cost: { gap: ds.space.xs },
}));
