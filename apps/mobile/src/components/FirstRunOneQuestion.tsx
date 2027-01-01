import { useWelcomeFlow } from '../lib/WelcomeFlow';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth/AuthProvider';
import type { ClientTask } from '../lib/api';
import { captureEvent } from '../lib/analytics/events';
import { defaultAspectFor, goalOnlyOnboarding, needsOneQuestion, type FirstOnboarding, type OneQuestionChoice, type OneQuestionGoal } from '../lib/firstProfile';
import { loadFirstOnboarding, writeFirstProfile, replayFirstOnboarding, writeFirstOnboardingOver } from '../lib/firstProfileStore';
import { writeFirstGoal } from '../lib/firstGoalStore';
import { useFirstRunUser } from '../lib/firstRunPending';
import { firstRunExample } from '../lib/firstRunExamples';
import { readIntro, storeIntro, prepareVideo, type IntroDraft } from '../lib/introDraft';
import { t } from '../lib/i18n';
import { toolModelForChoice } from '../lib/firstRunShowcaseClips';
import { estimateCredits, fetchCatalogCached } from '../lib/media';
import { starterModel } from '../lib/createOptions';
import { markWelcomeSeen } from '../lib/markWelcomeSeen';
import { noteOnboardingCompleted } from '../lib/celebrate';
import { afterWelcomeHref, hardPaywallEnabled } from '../lib/hardPaywall';
import { CREATOR_PROFILE_ENABLED } from '../lib/creatorProfile';
import { createDraftToKeep } from '../lib/createDraftStore';
import { FirstRunQuestion } from './FirstRunQuestion';

const RETRY_MS = 1000;

export function FirstRunOneQuestion() {
    const router = useRouter();
    const welcome = useWelcomeFlow();
    const openTool = welcome && CREATOR_PROFILE_ENABLED ? welcome.deferTool : router.push;
    const { api, generation, beginSessionTask } = useAuth();
    const user = useFirstRunUser();
    const services = useRef({ router, beginSessionTask });
    useEffect(() => { services.current = { router, beginSessionTask }; }, [router, beginSessionTask]);
    const known = useRef<FirstOnboarding | null>(null);
    const loaded = useRef<ClientTask | null>(null);
    const finishing = useRef(false);
    const leaving = useRef(false);
    // Every save holds all the answers, so only the newest one's failure is worth reporting.
    const newestSave = useRef(0);
    const loadKey = `${user}:${generation}`;
    const [askingFor, setAskingFor] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const [draft, setDraft] = useState<IntroDraft | null>(null);
    const [error, setError] = useState<string>();

    function leave(asked = true) {
        if (leaving.current) return;
        leaving.current = true;
        void markWelcomeSeen();
        if (asked && !hardPaywallEnabled()) noteOnboardingCompleted();
        services.current.router.replace(afterWelcomeHref(hardPaywallEnabled(), CREATOR_PROFILE_ENABLED));
    }
    useEffect(() => {
        let alive = true;
        const task = services.current.beginSessionTask();
        loaded.current = task;
        known.current = null;
        finishing.current = false;
        leaving.current = false;
        captureEvent('onboarding_step', { step: 'questions', action: 'view' });
        let retry: ReturnType<typeof setTimeout> | undefined;
        const load = async (again: boolean): Promise<void> => {
            const profile = await loadFirstOnboarding(api, task).catch(() => null);
            if (!alive || !task.current()) return;
            if (!profile && again) { retry = setTimeout(() => void load(false), RETRY_MS); return; }
            known.current = profile;
            // Unread after a retry: this account may already have answered, so it is not asked now. The gate asks later.
            if (!profile || !needsOneQuestion(profile) || profile.completeRequested) leave(!!profile);
            else if (task.user) {
                const local = await readIntro('user.' + task.user).catch(() => null);
                if (!alive || !task.current()) return;
                setDraft(local);
                setError(undefined);
                setAskingFor(loadKey);
                setBusy(false);
            }
        };
        void load(true);
        return () => { alive = false; loaded.current = null; clearTimeout(retry); };
    }, [api, generation, loadKey, user]);

    function change(next: IntroDraft) {
        const task = loaded.current;
        if (!task?.user || !task.current() || finishing.current) return;
        setDraft(next);
        setError(undefined);
        const save = ++newestSave.current;
        void storeIntro('user.' + task.user, next).catch(() => { if (task.current() && save === newestSave.current) setError(t('onboarding.intro.error')); });
    }
    async function answer(goal: OneQuestionGoal, choice?: OneQuestionChoice, answers?: IntroDraft) {
        const task = loaded.current;
        if (!task?.user || !task.current() || finishing.current) return;
        const valid = () => loaded.current === task && task.current();
        finishing.current = true;
        newestSave.current += 1;
        setBusy(true);
        setError(undefined);
        try {
            let params: { modelId: string; prompt?: string; aspect?: string } | undefined;
            let resume = false;
            if (goal === 'image' || goal === 'video') {
                const [kept, models] = await Promise.all([
                    createDraftToKeep(task.user, api),
                    fetchCatalogCached(() => undefined).then(r => r.value).catch(() => null),
                ]);
                if (!valid()) return;
                const eligible = (models ?? []).filter(m => starterModel([m], goal) && estimateCredits(m, m.durations[0] ?? null) !== null);
                const own = eligible.find(m => m.id === kept?.modelId);
                resume = !!own;
                const model = own ?? toolModelForChoice(goal, eligible);
                if (!model) {
                    setError(t('tryCreate.unavailable'));
                    return;
                }
                params = { modelId: model.id };
                if (!own) {
                    if (goal === 'image') params.prompt = firstRunExample(answers?.role, goal);
                    const aspect = defaultAspectFor(answers?.destination);
                    if (aspect) params.aspect = aspect;
                }
            }
            const profile = answers ? { role: answers.role ?? null, destination: answers.destination ?? null } : known.current ?? {};
            const pending: FirstOnboarding = answers
                ? { ...goalOnlyOnboarding(goal, profile), version: 1, completed: false, currentStep: 'recap', completeRequested: true }
                : goalOnlyOnboarding(goal, profile);
            // The v0 replay only sends goal. Use the existing v1 recap queue for all three answers.
            if (!await writeFirstOnboardingOver(task.user, pending, task, known.current)) throw new Error('onboarding storage');
            if (!valid()) return;
            await Promise.all([writeFirstGoal(goal), answers && writeFirstProfile({ role: pending.role, destination: pending.destination }), storeIntro('user.' + task.user, null).catch(() => undefined)]);
            if (!valid()) return;
            captureEvent('onboarding_step', { step: 'questions', action: goal === 'skipped' ? 'skip' : 'next' });
            void replayFirstOnboarding(api, task, pending);
            if (goal === 'video' && answers && params && !resume) prepareVideo(task.user, params.modelId, answers);
            leave();
            if (params) openTool({ pathname: '/create/[modelId]', params });
            else if (goal === 'audio') openTool('/music/create');
            else if (goal === 'publish') openTool('/publish');
            else if (goal === 'edit') openTool(choice === 'edit-music' ? '/beats' : '/editor');
        } catch {
            if (valid()) setError(t('onboarding.intro.error'));
        } finally {
            if (valid() && !leaving.current) { finishing.current = false; setBusy(false); }
        }
    }
    return <FirstRunQuestion loading={askingFor !== loadKey} busy={busy} draft={draft} error={error} onChange={change} onAnswer={answer} />;
}
