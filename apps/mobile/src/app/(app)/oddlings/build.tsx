import { Text as StatusText } from '../../../components/ui/Text';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BuilderFields } from '../../../components/oddlings/BuilderFields';
import { HandoffCard } from '../../../components/oddlings/HandoffCard';
import { OddlingCatalog } from '../../../components/oddlings/OddlingCatalog';
import { ReferencePanel } from '../../../components/oddlings/ReferencePanel';
import { fetchCatalogCached, type CatalogModel } from '../../../lib/media';
import { portraitModel } from '../../../lib/oddlingsHandoff';
import { slotsFor, type GenerationReference } from '../../../lib/sources';
import { OddlingPreview } from '../../../components/oddlings/OddlingPreview';
import { MIN_TARGET } from '../../../lib/a11y';
import { plural, t } from '../../../lib/i18n';
import { findOddling } from '../../../lib/oddlings';
import { CATEGORIES, CATEGORY_FOCUS, GROUPS, MOTIONS, SCENES, buildStudioPrompt, changePick, childSafePicks, isChildPicks, randomizeAll, randomizeStyle, sanitizePicks, type Picks } from '../../../lib/oddlingsBuilder';
import { useAuth } from '../../../auth/AuthProvider';
import { getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { previewFocus } from '../../../../../../app/veyrnox/_lib/oddlingCatalog.js';
import type { StageFocus } from '../../../lib/oddlings/stageNative';
import { oddlingsStore } from '../../../lib/oddlingsAccountStore';
import { createOddlingsProjects } from '../../../lib/oddlingsProjects';
import { colors, LIST_END_PADDING } from '../../../theme';
import { KeyboardScreen } from '../../../components/KeyboardScreen';
import { KeyboardFormScrollView } from '../../../components/KeyboardFormScrollView';

const START: Picks = { character_type: 'Human' };
const DRAFT_DELAY_MS = 600;
const NO_REFERENCES: readonly GenerationReference[] = [];

export default function OddlingBuilder() {
    const router = useRouter();
    const { api } = useAuth();
    const engine = useMemo(() => createOddlingsProjects(api), [api]);
    const [owner, setOwner] = useState(getCacheUser());
    const [choose, setChoose] = useState(false);
    const latest = useRef<Picks>(START);
    const initial = useRef('');
    const left = useRef(false);
    const { from, passport } = useLocalSearchParams<{ from?: string; passport?: string }>();
    const [chosenPicks, setPicks] = useState<Picks>(START);
    // A child shows, saves and sends only what a child may have; the other choices come back with an adult age.
    const picks = useMemo(() => childSafePicks(chosenPicks), [chosenPicks]);
    const child = isChildPicks(picks);
    const [scene, setScene] = useState(SCENES[0]);
    const [motionId, setMotionId] = useState(MOTIONS[0].id);
    const [categoryId, setCategoryId] = useState(CATEGORIES[0].id);
    const [focus, setFocus] = useState<StageFocus>('body');
    const [notice, setNotice] = useState<string | null>(null);
    const [showPrompt, setShowPrompt] = useState(false);
    const [loadedId, setLoadedId] = useState<string | null>(null);
    const [ready, setReady] = useState(false);
    const lastSeen = useRef<string>('');

    const [attached, setReferences] = useState<readonly GenerationReference[]>([]);
    const [typedNote, setReferenceNote] = useState('');
    const references = child ? NO_REFERENCES : attached;
    const referenceNote = child ? '' : typedNote;
    // No photo goes with a child character. It is removed, not hidden, so an adult age does not bring it back.
    if (child && (attached.length || typedNote)) { setReferences([]); setReferenceNote(''); }
    const [referenceBusy, setReferenceBusy] = useState(false);
    const [referenceGeneration, setReferenceGeneration] = useState(0);
    const referenceEpoch = useRef(0);
    const [models, setModels] = useState<readonly CatalogModel[]>([]);
    useEffect(() => {
        let live = true;
        const account = getCacheUser();
        void fetchCatalogCached(data => { if (live && account === getCacheUser()) setModels(data); }).catch(() => {});
        return () => { live = false; };
    }, [owner]);
    const referenceMounted = useRef(true);
    useEffect(() => { referenceMounted.current = true; return () => { referenceMounted.current = false; }; }, []);
    const referenceModel = portraitModel(models, { reference: true });
    const referenceSlot = referenceModel && slotsFor(referenceModel).find(slot => slot.slot === 'image');
    latest.current = picks;
    useEffect(() => subscribeCacheUser(() => {
        setReferenceGeneration(++referenceEpoch.current); setReferences([]); setReferenceNote(''); setReferenceBusy(false); setModels([]);
        setOwner(getCacheUser()); setPicks(START); setLoadedId(null); setNotice(null); setReady(false);
        setScene(SCENES[0]); setMotionId(MOTIONS[0].id); setCategoryId(CATEGORIES[0].id); setFocus('body');
        setShowPrompt(false); setChoose(false); lastSeen.current = ''; initial.current = ''; left.current = true;
    }), []);
    useFocusEffect(useCallback(() => {
        left.current = false;
        void engine.syncNow(false).then(async state => {
            const record = await oddlingsStore.read();
            if (owner === getCacheUser()) { setChoose(!record?.projectId && state !== 'unavailable');
                if (state === 'unavailable') setNotice(t('oddlingsProjects.unavailable')); }
        });
        return () => {
            if (left.current || owner !== getCacheUser() || !initial.current || JSON.stringify(latest.current) === initial.current) return;
            left.current = true;
            void oddlingsStore.draft(latest.current, Date.now(), owner).then(() => engine.syncNow(true));
        };
    }, [engine, owner]));

    // Start from, in order: a cast character, a saved passport, the last draft.
    useEffect(() => {
        let live = true;
        (async () => {
            const cast = findOddling(typeof from === 'string' ? from : undefined);
            if (cast) {
                if (live) { initial.current = JSON.stringify(sanitizePicks(cast.picks)); setPicks(sanitizePicks(cast.picks)); setNotice(t('oddlings.build.loaded', { name: cast.name })); }
            } else {
                const doc = (await oddlingsStore.read())?.local ?? { items: [], draft: null };
                if (owner !== getCacheUser()) return;
                const item = typeof passport === 'string' ? doc.items.find((i) => i.id === passport) : undefined;
                if (live && item) { initial.current = JSON.stringify(item.picks); setPicks(item.picks); setLoadedId(item.id); setMotionId(item.motionId || MOTIONS[0].id); setNotice(t('oddlings.build.loaded', { name: item.name })); }
                else if (live && doc.draft && Object.keys(doc.draft.picks).length) { initial.current = JSON.stringify(doc.draft.picks); setPicks(doc.draft.picks); }
            }
            if (live && owner === getCacheUser()) { if (!initial.current) initial.current = JSON.stringify(START); setReady(true); }
        })();
        return () => { live = false; };
    }, [from, passport, owner]);

    // The draft is kept as the person works, so leaving the screen loses nothing.
    useEffect(() => {
        if (!ready) return;
        const key = JSON.stringify(picks);
        if (key === lastSeen.current) return;
        lastSeen.current = key;
        const timer = setTimeout(() => { void oddlingsStore.draft(picks, Date.now(), owner).catch(() => undefined); }, DRAFT_DELAY_MS);
        return () => clearTimeout(timer);
    }, [picks, ready, owner]);

    const setPick = useCallback((key: string, value: string) => { setPicks((current) => changePick(current, key, value)); setNotice(null); }, []);
    // The preview looks at the part that is being changed.
    const pickLook = useCallback((key: string, value: string) => { setPick(key, value); setFocus(previewFocus(key, value) as StageFocus); }, [setPick]);
    const openCategory = useCallback((id: string) => { setCategoryId(id); setFocus((CATEGORY_FOCUS[id] ?? 'body') as StageFocus); }, []);
    const prompt = useMemo(() => buildStudioPrompt({ picks, scene, referenceNote, hasReference: references.length > 0 }), [picks, scene, referenceNote, references]);
    const chosen = GROUPS.filter((g) => picks[g.id]).length;

    async function save() {
        try {
            const result = await oddlingsStore.save(picks, Date.now(), loadedId, motionId, owner);
            if (owner !== getCacheUser()) return;
            if (result.ok && result.item) {
                setLoadedId(result.item.id); setNotice(t('oddlingsProjects.local'));
                setChoose(!result.record?.projectId && engine.getState() !== 'unavailable');
                void engine.syncNow(false).then(state => { if (owner === getCacheUser()) {
                    setNotice(t(`oddlingsProjects.${state}`)); if (state === 'unavailable') setChoose(false);
                } });
            } else setNotice(t(result.record?.blocked ? 'oddlingsProjects.full' : 'oddlings.build.saveFailed'));
        } catch { if (owner === getCacheUser()) setNotice(t('oddlings.build.saveFailed')); }
    }

    // Clears the look (every character choice) and keeps the name, voice and show that were typed.
    function clearLook() {
        const ids = new Set(GROUPS.map((g) => g.id));
        setPicks((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !ids.has(key))));
        setFocus('body');
        setNotice(t('oddlings.build.cleared'));
    }

    return (
        <KeyboardScreen style={styles.screen}>
            <Stack.Screen options={{ title: t('oddlings.build.title') }} />
            <OddlingPreview picks={picks} focus={focus} onFocus={setFocus} />
            <KeyboardFormScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                <StatusText variant="inherit" style={styles.count} accessibilityLiveRegion="polite">{plural('oddlings.build.chosen', chosen)}</StatusText>
                <Text style={styles.note}>{t(child ? 'oddlings.build.child' : 'oddlings.build.adults')}</Text>
                <View style={styles.actions}>
                    <Action label={t('oddlings.build.randomize')} onPress={() => { setPicks((c) => randomizeStyle(c)); setFocus('body'); setNotice(t('oddlings.build.remixed')); }} />
                    <Action label={t('oddlings.build.surprise')} onPress={() => { setPicks((c) => randomizeAll(c)); setFocus('body'); setNotice(t('oddlings.build.surprised')); }} />
                    <Action label={t('oddlings.build.clear')} disabled={!chosen} onPress={clearLook} />
                </View>
                {notice ? <StatusText variant="inherit" style={styles.notice} accessibilityLiveRegion="polite">{notice}</StatusText> : null}
                {choose ? <View style={styles.actions}><Action label={t('oddlingsProjects.choose')} onPress={() => router.push('/oddlings/saved')} /></View> : null}
                <Section>
                    <OddlingCatalog categoryId={categoryId} picks={picks} onCategory={openCategory} onPick={pickLook} />
                </Section>
                <Section>
                    <BuilderFields picks={picks} scene={scene} motionId={motionId} onText={setPick} onMotion={setMotionId} onScene={setScene} />
                </Section>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showPrompt }} style={styles.promptToggle} onPress={() => setShowPrompt((v) => !v)}>
                    <Text style={styles.link}>{showPrompt ? t('oddlings.build.promptHide') : t('oddlings.build.prompt')}</Text>
                </Pressable>
                {showPrompt ? <Text style={styles.prompt} selectable>{prompt}</Text> : null}
                {referenceSlot && !child ? <ReferencePanel key={referenceGeneration} api={api} slot={referenceSlot} references={references} referenceNote={referenceNote}
                    onReferences={next => { if (!referenceMounted.current || referenceGeneration !== referenceEpoch.current) return; setReferences(next); if (!next.length) setReferenceNote(''); }}
                    onBusy={value => { if (referenceMounted.current && referenceGeneration === referenceEpoch.current) setReferenceBusy(value); }}
                    onNote={value => { if (referenceMounted.current && referenceGeneration === referenceEpoch.current) setReferenceNote(value); }} /> : null}
                <HandoffCard references={references} referenceNote={referenceNote} referenceBusy={referenceBusy} picks={picks} scene={scene} motionId={motionId} onLeave={save} />
                <Pressable accessibilityRole="button" style={styles.save} onPress={save}>
                    <Text style={styles.saveText}>{t('oddlings.build.save')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.promptToggle} onPress={() => router.push('/oddlings/saved')}>
                    <Text style={styles.link}>{t('oddlings.build.saved')}</Text>
                </Pressable>
            </KeyboardFormScrollView>
        </KeyboardScreen>
    );
}

const Section = ({ children }: { children: React.ReactNode }) => <View style={styles.section}>{children}</View>;

function Action({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
    return (
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} style={[styles.action, disabled && styles.off]} onPress={onPress}>
            <Text style={styles.actionText}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16, paddingBottom: LIST_END_PADDING + 32 },
    count: { color: colors.body, fontSize: 14, marginTop: 12 },
    note: { color: colors.muted, fontSize: 12, marginTop: 4 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    action: { minHeight: MIN_TARGET, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    off: { opacity: 0.4 },
    actionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
    notice: { color: colors.accent, fontSize: 13, marginTop: 12 },
    section: { marginTop: 20 },
    promptToggle: { minHeight: MIN_TARGET, justifyContent: 'center', marginTop: 12 },
    link: { color: colors.accent, fontSize: 15, fontWeight: '600' },
    prompt: { color: colors.body, fontSize: 13, lineHeight: 19, backgroundColor: colors.surface, borderRadius: 10, padding: 12 },
    save: { minHeight: MIN_TARGET, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.accent, borderRadius: 12, marginTop: 16 },
    saveText: { color: colors.accentInk, fontSize: 16, fontWeight: '800' },
});
