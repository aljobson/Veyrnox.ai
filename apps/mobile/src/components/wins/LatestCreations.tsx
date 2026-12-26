import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../auth/AuthProvider';
import { getCacheUser, subscribeCacheUser } from '../../lib/appCache';
import { t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { mediaApi, type Job } from '../../lib/media';
import { collapseMusicVideos, jobHref } from '../../lib/music/video/library';
import { ds } from '../../theme';
import { JobThumb, useAssetLinks } from '../JobThumb';
import { Button, Text, themedStyles, useThemedStyles } from '../ui';

const SHOWN = 8;
const THUMB = 104;
const hasPicture = (job: Job) => job.state === 'succeeded' && job.has_asset && !job.held;

/** The newest finished creations with their real pictures. Nothing is shown when there are none or the list fails. */
export function LatestCreations() {
    const { api } = useAuth();
    const router = useRouter();
    const links = useAssetLinks(api);
    const styles = useThemedStyles(sheets);
    const owner = useSyncExternalStore(subscribeCacheUser, getCacheUser, getCacheUser);
    const [latest, setLatest] = useState<{ owner: typeof owner; jobs: readonly Job[] } | null>(null);
    useEffect(() => {
        let live = true;
        mediaApi(api).listJobs().then(
            page => { if (live) setLatest({ owner, jobs: collapseMusicVideos(page.jobs).filter(hasPicture).slice(0, SHOWN) }); },
            () => { /* The figures above stand on their own. */ },
        );
        return () => { live = false; };
    }, [api, owner]);
    const jobs = latest && latest.owner === owner ? latest.jobs : [];
    if (!jobs.length) return null;
    return <View style={styles.box}>
        <View style={styles.head}>
            <Text variant="bodyStrong" accessibilityRole="header" style={styles.title}>{t('wins.latest')}</Text>
            <Button size="sm" variant="tertiary" label={t('wins.openLibrary')} onPress={() => router.push('/library')} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {jobs.map((job, index) => <Pressable key={job.job_id} accessibilityRole="button" accessibilityLabel={rawText(job.label || `${job.model_name || t('wins.latest')} ${index + 1}`)} onPress={() => router.push(jobHref(job))}>
                <JobThumb links={links} jobId={job.job_id} size={THUMB} />
            </Pressable>)}
        </ScrollView>
    </View>;
}

const sheets = themedStyles(() => ({
    box: { gap: ds.space.xs },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
    title: { flexShrink: 1 },
    row: { gap: ds.space.sm },
}));
