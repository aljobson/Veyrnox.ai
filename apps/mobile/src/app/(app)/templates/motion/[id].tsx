import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { KeyboardFormScrollView } from '../../../../components/KeyboardFormScrollView';
import { KeyboardScreen } from '../../../../components/KeyboardScreen';
import { CreateResult } from '../../../../components/create/CreateResult';
import { TemplateAutoPreview } from '../../../../components/templates/TemplateAutoPreview';
import { Button, Card, Text, TextField, themedStyles, useThemedStyles } from '../../../../components/ui';
import { t } from '../../../../lib/i18n';
import { rawText } from '../../../../lib/i18n/translate';
import { fetchCatalogCached, type CatalogModel } from '../../../../lib/media';
import { MOTION_SUBJECT_MAX, motionById, motionOffer, motionPosterUrl, motionRatio, motionShotHref, motionShots, motionVideoUrl } from '../../../../lib/motionTemplates';
import { requestShortfall } from '../../../../lib/paywallPrompt';
import { useMotionShots } from '../../../../lib/useMotionShots';
import { ds, LIST_END_PADDING } from '../../../../theme';

// A motion template: its clip, its shots and what they cost. One press makes every shot here; each can also be opened in Create.
export default function MotionTemplatePage() {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const { id } = useLocalSearchParams<{ id: string }>();
    const item = motionById(id);
    const [subject, setSubject] = useState('');
    const [catalog, setCatalog] = useState<readonly CatalogModel[] | null>(null);
    const [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let live = true; setFailed(false);
        fetchCatalogCached((list) => { if (live) setCatalog(list); }).catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [attempt]);
    const shots = useMemo(() => (item ? motionShots(item, subject) : []), [item, subject]);
    const offer = useMemo(() => (item && catalog ? motionOffer(item, catalog, subject) : null), [item, catalog, subject]);
    const all = useMotionShots(item, subject, shots, offer);
    const makeLabel = all.confirming ? t('app.create.confirmPrice', { credits: String(all.price) })
        : Object.keys(all.jobs).length ? t('motionTemplates.makeRest', { credits: all.price }) : t('motionTemplates.makeAll', { count: shots.length, credits: all.price });
    return <KeyboardScreen><KeyboardFormScrollView contentContainerStyle={styles.screen}>
        <Stack.Screen options={{ title: t('motionTemplates.title') }} />
        {!item ? <Text>{t('presets.thattemplateisnotavailablerightnow')}</Text> : <>
            <Text variant="caption" tone="secondary">{rawText(item.collection)}</Text>
            <Text variant="title1" accessibilityRole="header">{rawText(item.name)}</Text>
            <Text>{rawText(item.direction)}</Text>
            <TemplateAutoPreview url={motionVideoUrl(item.id)} posterUrl={motionPosterUrl(item.id)} title={item.name} aspectRatio={motionRatio(item)} />
            <TextField label={t('motionTemplates.subject')} accessibilityLabel={t('motionTemplates.subject')} placeholder={t('motionTemplates.subjectHint')}
                value={all.subject} onChangeText={setSubject} maxLength={MOTION_SUBJECT_MAX} editable={!all.started} />
            {offer ? <View style={styles.cost}>
                {all.started ? null : <Text variant="bodyStrong" tone="warning">{t('motionTemplates.cost', { credits: offer.credits, count: shots.length, total: offer.total })}</Text>}
                <Text variant="caption" tone="secondary">{t('motionTemplates.model', { model: offer.model.name })}</Text>
            </View> : catalog ? <Text>{t('presets.notavailablerightnow')}</Text>
                : failed ? <View style={styles.cost}><Text tone="danger" accessibilityRole="alert">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text><Button variant="secondary" label={t('recovery.retry')} onPress={() => setAttempt((n) => n + 1)} /></View>
                    : <Text tone="secondary">{t('common.loading')}</Text>}
            {all.pending ? <Button label={makeLabel} loading={all.busy} disabled={!all.ready} onPress={() => { void all.make(); }} /> : null}
            {all.error ? <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{all.error}</Text> : null}
            {all.needsCredits ? <View style={styles.cost}>
                {all.error ? null : <Text accessibilityLiveRegion="polite">{t('form.err.insufficient')}</Text>}
                <Button variant="secondary" label={t('lowBalance.buy')} onPress={() => requestShortfall('video', all.balance ?? 0)} />
            </View> : null}
            {all.canReset ? <Button variant="secondary" label={t('libraryCreate.newGeneration')} onPress={() => { setSubject(all.subject); all.reset(); }} /> : null}
            <Text variant="caption" tone="secondary">{t('motionTemplates.how')}</Text>
            {all.shots.map((shot) => <Card key={shot.number} style={styles.shot}>
                <Text variant="title3" accessibilityRole="header">{t('motionTemplates.shot', { number: shot.number })}</Text>
                <Text>{rawText(shot.step)}</Text>
                {all.jobs[shot.number] && all.offer ? <CreateResult key={all.jobs[shot.number]} api={all.api} catalog={[...(catalog ?? [])]} onTerminal={(state) => all.settled(shot.number, state)}
                    batch={{ ids: [all.jobs[shot.number]], modelId: all.offer.model.id, kind: 'video', aspect: item.ratio, duration: all.offer.duration, count: 1, prompt: shot.prompt, group: all.groups[shot.number] }} /> : null}
                {offer ? <Button variant="secondary" label={t('motionTemplates.makeShot', { number: shot.number })}
                    onPress={() => router.push(motionShotHref(item, shot, offer, t('motionTemplates.shotTitle', { name: item.name, number: shot.number })))} /> : null}
            </Card>)}
        </>}
    </KeyboardFormScrollView></KeyboardScreen>;
}

const sheets = themedStyles((p) => ({
    screen: { padding: ds.space.gutter, paddingBottom: LIST_END_PADDING, gap: ds.space.md, backgroundColor: p.bg },
    cost: { gap: ds.space.xs },
    shot: { gap: ds.space.sm },
}));
