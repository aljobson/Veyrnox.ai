import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, View } from 'react-native';
import { LoadingSkeleton } from '../../../components/LoadingSkeleton';
import { CreateForm } from '../../../components/create/CreateForm';
import { CreateMoreWays } from '../../../components/create/CreateMoreWays';
import { CreateTypeTabs, type CreateType } from '../../../components/create/CreateTypeTabs';
import { EXAMPLE, FirstGoalCard } from '../../../components/create/FirstGoalCard';
import type { CreateEntry } from '../../../components/create/createEntry';
import { useRequestedType, type CreateHost } from '../../../components/create/createHost';
import { useFirstGoal } from '../../../components/create/useFirstGoal';
import { Button, Text, themedStyles, useAppearance, useThemedStyles } from '../../../components/ui';
import { getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { phoneDraftModel } from '../../../lib/createDraftStore';
import { starterModel } from '../../../lib/createOptions';
import { isFormType, readCreateType, rememberCreateType, type FormType } from '../../../lib/createType';
import { t } from '../../../lib/i18n';
import { fetchCatalog, fetchCatalogCached, kindOf, type CatalogModel } from '../../../lib/media';
import { useOwnerProofCatalog } from '../../../lib/useOwnerProofModels';
import { ds } from '../../../theme';

// Create opens on the form itself, as on the website: the prompt box first, with the type, the model and the settings
// around it. Everything else that starts here stays one tap away in the row under the form.
export default function Create() {
    const { scheme } = useAppearance();
    // Another account starts with its own form: no words, files, price or type of the one before.
    const owner = useSyncExternalStore(subscribeCacheUser, getCacheUser, getCacheUser);
    return <>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <CreateTab key={owner ?? ''} />
    </>;
}

const formType = (models: readonly CatalogModel[], id: string): FormType | null => {
    const model = models.find(m => m.id === id && !m.gated);
    const kind = model ? kindOf(model.modality) : null;
    return isFormType(kind) ? kind : null;
};

function CreateTab() {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const [publicModels, setModels] = useState<CatalogModel[] | null>(null);
    const models = useOwnerProofCatalog(publicModels ?? []);
    const [failed, setFailed] = useState(false);
    const [type, setType] = useState<FormType>('image');
    const [shown, setShown] = useState<{ readonly entry: CreateEntry; readonly key: number } | null>(null);
    const [asked, setAsked] = useState(false);
    // What the person picked before there was a form to show it in.
    const wanted = useRef<{ readonly type: FormType; readonly words: string } | null>(null), opened = useRef(false);

    const show = useCallback((list: readonly CatalogModel[], entry: CreateEntry) => {
        const next = formType(list, entry.modelId);
        if (next) { setType(next); void rememberCreateType(next); }
        opened.current = true;
        setShown(previous => ({ entry, key: (previous?.key ?? 0) + 1 }));
    }, []);
    const open = useCallback((entry: CreateEntry) => show(models, entry), [models, show]);

    // First the draft on this phone, then the type used last, then whatever works.
    const openFirst = useCallback(async (list: readonly CatalogModel[], live: () => boolean) => {
        const [draft, saved] = await Promise.all([phoneDraftModel().catch(() => null), readCreateType()]);
        if (!live() || opened.current) return;
        if (!wanted.current && draft && formType(list, draft)) { show(list, { modelId: draft }); return; }
        const first = wanted.current?.type ?? saved, words = wanted.current?.words;
        const starter = starterModel(list, first) ?? (wanted.current ? null : starterModel(list, first === 'image' ? 'video' : 'image'));
        if (starter) show(list, { modelId: starter.id, ...(words ? { prompt: words } : {}) }); else setType(first);
    }, [show]);
    // A saved copy of the catalog is enough to choose the model; the form loads the live one.
    const alive = useRef(true);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    const load = useCallback(() => {
        setFailed(false);
        fetchCatalogCached(list => { if (!alive.current) return; setModels(list); void openFirst(list, () => alive.current); })
            .catch(() => { if (alive.current && !opened.current) setFailed(true); });
    }, [openFirst]);
    useEffect(load, [load]);

    const openType = useCallback((next: FormType, words = '') => {
        wanted.current = { type: next, words }; setType(next);
        const starter = starterModel(models, next);
        if (starter) show(models, { modelId: starter.id, ...(words ? { prompt: words } : {}) }); else if (failed) load();
    }, [models, show, failed, load]);
    // With a form on screen the form answers: it carries the words over.
    useRequestedType(openType, !shown);
    const current = shown?.entry;
    // Asks the live catalog, never the saved copy: that one may still list the model that left.
    const recover = useCallback(async () => {
        try {
            const list = await fetchCatalog();
            if (!alive.current) return;
            setModels(list);
            const starter = starterModel(list, type) ?? starterModel(list, type === 'image' ? 'video' : 'image');
            if (current && formType(list, current.modelId)) show(list, current);
            else if (starter) show(list, { modelId: starter.id, ...(current?.prompt ? { prompt: current.prompt } : {}) });
            else setShown(null);
        } catch { if (alive.current) { opened.current = false; setShown(null); setFailed(true); } }
    }, [current, show, type]);

    const openExample = useCallback((kind: FormType) => {
        const starter = starterModel(models, kind);
        if (starter) show(models, { modelId: starter.id, prompt: EXAMPLE[kind]() });
    }, [models, show]);
    const goal = useFirstGoal(openExample);
    const onConsentAsked = useCallback(() => setAsked(true), []);
    const question = useMemo(() => goal.state === 'ask' ? <FirstGoalCard onChoose={goal.choose} onSkip={goal.skip} /> : null, [goal.state, goal.choose, goal.skip]);
    const faceless = models.some(m => m.id === 'wan-2.5-kie' && !m.gated);
    const host: CreateHost = {
        open, type, openType, recover: () => void recover(), askConsent: goal.state === 'done' && !asked, onConsentAsked, question,
        below: <CreateMoreWays faceless={faceless} />,
    };
    if (shown) return <CreateForm key={shown.key} entry={shown.entry} host={host} />;

    const pick = (next: CreateType) => isFormType(next) ? openType(next) : router.push(next === 'song' ? '/music/create' : '/music/videos/new');
    return <View style={styles.screen}>
        <Stack.Screen options={{ title: t('label.Create') }} />
        <ScrollView contentContainerStyle={styles.body}>
            <CreateTypeTabs value={type} onChange={pick} />
            {failed ? <>
                <Text variant="body" tone="danger" accessibilityRole="alert">{t('create.loadError')}</Text>
                <Button label={t('recovery.retry')} onPress={load} />
            </> : publicModels === null ? <LoadingSkeleton variant="tiles" />
                : starterModel(models, type) ? null : <Text variant="body" tone="tertiary">{t('create.noModels', { kind: t('library.type.all') })}</Text>}
        </ScrollView>
        <View style={styles.ways}><CreateMoreWays templates faceless={faceless} /></View>
    </View>;
}

const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    body: { padding: ds.space.gutter, gap: ds.space.md },
    ways: { paddingHorizontal: ds.space.gutter },
}));
