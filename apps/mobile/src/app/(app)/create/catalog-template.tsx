import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { CreateResult } from '../../../components/create/CreateResult';
import { Button, Chip, StatusNotice, Text, themedStyles, useThemedStyles } from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { catalogTemplateImageBounds } from '../../../lib/catalogTemplateInputs';
import { dropSettledCatalogRun, forgetCatalogRun, readCatalogRun, settleCatalogRun, submitCatalogTemplate, subscribeCatalogRuns, type CatalogImage } from '../../../lib/catalogTemplateRuns';
import { refreshBalance } from '../../../lib/createResult';
import { crunGuideKey, isCrunTemplateSubject } from '../../../lib/crunTemplateSubject';
import { t } from '../../../lib/i18n';
type Price = { resolution: string; credits: number };

export default function CatalogTemplateRun() {
    const s = useThemedStyles(sheets); const router = useRouter(); const { api } = useAuth();
    const params = useLocalSearchParams<{ provider?: string; catalogId?: string; name?: string; min?: string; max?: string; credits?: string; prices?: string; guidance?: string; subject?: string }>();
    const subject = isCrunTemplateSubject(params.subject) ? params.subject : 'general';
    const klingWait = params.provider === 'kling' ? <Text tone="secondary" accessibilityLiveRegion="polite">{t('crunTemplates.run.klingWait')}</Text> : null;
    const rawMin = Number(params.min), rawMax = Number(params.max);
    const { min, max } = catalogTemplateImageBounds(params.provider, rawMin, rawMax);
    const guideKey = crunGuideKey(subject, min, max);
    let prices: Price[] = []; try { const parsed = JSON.parse(params.prices || '[]'); if (Array.isArray(parsed)) prices = parsed.filter(item => item && typeof item.resolution === 'string' && Number.isInteger(item.credits) && item.credits > 0); } catch { /* invalid handoff */ }
    let guidance: string[] = []; try { const parsed = JSON.parse(params.guidance || '[]'); if (Array.isArray(parsed)) guidance = parsed.filter(item => typeof item === 'string' && item.trim()).slice(0, 3); } catch { /* invalid handoff */ }
    const [resolution, setResolution] = useState(prices[0]?.resolution || '');
    const [owner, setOwner] = useState(getCacheUser);
    useEffect(() => subscribeCacheUser(() => setOwner(getCacheUser())), []);
    const runKey = `${owner ?? ''}|${params.provider ?? ''}|${params.catalogId ?? ''}`;
    const { run, sending, error } = useSyncExternalStore(subscribeCatalogRuns, () => readCatalogRun(runKey));
    // A finished run is let go on leaving; one still going is what the next visit shows.
    useEffect(() => () => dropSettledCatalogRun(runKey), [runKey]);
    const price = run?.credits ?? (prices.find(item => item.resolution === resolution)?.credits || Number(params.credits) || 0);
    const [files, setFiles] = useState<CatalogImage[]>([]), [rights, setRights] = useState(false);
    const [failed, setFailed] = useState(false);
    const [balanceSeq] = useState(() => ({ current: 0 }));
    const valid = ['kling', 'seedance', 'vidu'].includes(params.provider || '') && typeof params.catalogId === 'string' && price > 0;
    async function choose() {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: max > 1, selectionLimit: max,
            allowsEditing: false, quality: 1, exif: false, base64: false,
            preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible });
        if (result.canceled) return;
        const selected: CatalogImage[] = [];
        for (const asset of result.assets.slice(0, max)) {
            const blob = asset.fileSize ? null : await (await fetch(asset.uri)).blob();
            const mime = asset.mimeType || blob?.type || 'image/jpeg'; const size = asset.fileSize || blob?.size || 0;
            if (size > 0 && ['image/jpeg', 'image/png', 'image/webp'].includes(mime)) selected.push({ uri: asset.uri, size, mime, name: asset.fileName || `image-${selected.length + 1}` });
        }
        setFiles(selected);
    }
    function generate() {
        if (!valid || sending || (files.length > 0 && !rights) || files.length < min || files.length > max) return;
        setFailed(false);
        void submitCatalogTemplate(api, runKey, { provider: params.provider!, catalogId: params.catalogId!, resolution, credits: price, files });
    }
    function terminal(state: 'succeeded' | 'failed') {
        settleCatalogRun(runKey);
        setFailed(state === 'failed');
        void refreshBalance(api, owner, () => true, balanceSeq);
    }
    function again() { forgetCatalogRun(runKey); setFailed(false); setFiles([]); setRights(false); }
    const message = !error ? '' : error instanceof ApiError && error.code === 'insufficient_balance' ? t('generation.insufficientCredits') : t('crunTemplates.run.failed');
    return <ScrollView contentContainerStyle={s.screen}>
        <Stack.Screen options={{ title: params.name || t('crunTemplates.use') }} />
        <Text variant="title1" accessibilityRole="header">{params.name || t('crunTemplates.use')}</Text>
        <Text tone="accent">{t('crunTemplates.price', { credits: price })}</Text>
        {run ? <View style={s.card}>
            {run.settled ? null : <><Text accessibilityLiveRegion="polite">{t('crunTemplates.run.submitted')}</Text>{klingWait}</>}
            <CreateResult key={run.jobId} api={api} batch={{ ids: [run.jobId], modelId: 'catalog-template', kind: 'video', aspect: '1:1', duration: null, count: 1 }} catalog={[]} onTerminal={terminal} />
            {failed ? <Button label={t('recovery.retry')} onPress={again} /> : null}
            <Button variant="secondary" label={t('crunTemplates.run.library')} onPress={() => router.replace('/library' as never)} />
        </View> : <>
            {prices.length ? <View style={s.card}><Text variant="bodyStrong">{t('crunTemplates.run.resolution')}</Text><View style={s.row}>{prices.map(item => <Chip key={item.resolution} selected={resolution === item.resolution} label={`${item.resolution} · ${item.credits}`} onPress={() => setResolution(item.resolution)} />)}</View></View> : null}
            {max > 0 ? <><View style={s.card}><Text variant="title3" accessibilityRole="header">{t('crunTemplates.guide.title')}</Text>
                {subject === 'pet' ? <StatusNotice tone="warning" title={t('crunTemplates.guide.petTitle')} message={t('crunTemplates.guide.pet')} /> : null}
                {guideKey === 'crunTemplates.guide.pet' ? null : <StatusNotice tone="info" announce={false} message={t(guideKey)} />}</View>
            <View style={s.card}><Text variant="bodyStrong">{t('crunTemplates.run.imageOrder')}</Text>{guidance.map((line, index) => <Text key={`${index}:${line}`} tone="secondary">{line}</Text>)}</View><View style={s.card}><Button variant="secondary" label={t('crunTemplates.run.images')} onPress={() => void choose()} /><Text tone="secondary">{t('crunTemplates.run.selected', { count: files.length, max })}</Text><View style={s.row}>{files.map((file, index) => (
                <Image key={file.uri} testID="template-reference" source={{ uri: file.uri }} accessible accessibilityLabel={`${index + 1}. ${file.name}`}
                    style={{ width: 80, height: 80, borderRadius: 12 }} contentFit="cover" cachePolicy="memory-disk" />
            ))}</View></View>
            <Button variant="secondary" accessibilityRole="checkbox" accessibilityState={{ checked: rights }} label={t('crunTemplates.run.rights')} onPress={() => setRights(value => !value)} /></> : <Text tone="secondary">{t('crunTemplates.run.noImages')}</Text>}
            {klingWait}
            {message ? <Text tone="danger" accessibilityLiveRegion="assertive">{message}</Text> : null}
            <Button loading={sending} disabled={!valid || (files.length > 0 && !rights) || files.length < min || files.length > max} label={t('crunTemplates.run.generate', { credits: price })} onPress={generate} />
        </>}
    </ScrollView>;
}

const sheets = themedStyles(() => ({ screen: { padding: 16, gap: 16 }, card: { gap: 12 }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } }));
