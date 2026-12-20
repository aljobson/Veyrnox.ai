import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth/AuthProvider';
import type { ClientTask } from '../lib/api';
import { captureEvent } from '../lib/analytics/events';
import { goalOnlyOnboarding, needsOneQuestion, type FirstOnboarding, type OneQuestionChoice, type OneQuestionGoal, type StoredDestination, type StoredRole } from '../lib/firstProfile';
import { loadFirstOnboarding, replayFirstOnboarding, writeFirstOnboarding } from '../lib/firstProfileStore';
import { writeFirstGoal } from '../lib/firstGoalStore';
import { useFirstRunUser } from '../lib/firstRunPending';
import { firstRunExample } from '../lib/firstRunExamples';
import { fetchCatalogCached } from '../lib/media';
import { starterModel } from '../lib/createOptions';
import { markWelcomeSeen } from '../lib/markWelcomeSeen';
import { noteOnboardingCompleted } from '../lib/celebrate';
import { afterWelcomeHref, hardPaywallEnabled } from '../lib/hardPaywall';
import { CREATOR_PROFILE_ENABLED } from '../lib/creatorProfile';
import { createDraftToKeep } from '../lib/createDraftStore';
import { FirstRunQuestion } from './FirstRunQuestion';
import { FirstRunFollowUp } from './FirstRunFollowUp';

const RETRY_MS = 1000;
const TOTAL = 3;
type Stage = 'goal' | 'destination' | 'role';

export function FirstRunOneQuestion() {
    const router = useRouter();
    const { api, generation, beginSessionTask } = useAuth();
    const user = useFirstRunUser();
    const services = useRef({ router, beginSessionTask });
    useEffect(() => { services.current = { router, beginSessionTask }; }, [router, beginSessionTask]);
    const known = useRef<FirstOnboarding | null>(null);
    const loaded = useRef<ClientTask | null>(null);
    const finishing = useRef(false);
    const leaving = useRef(false);
    const loadKey = `${user}:${generation}`;
    const [askingFor, setAskingFor] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [stage, setStage] = useState<Stage>('goal');
    const [pickedGoal, setPickedGoal] = useState<{ goal: OneQuestionGoal; choice?: OneQuestionChoice } | null>(null);
    const [pickedDestination, setPickedDestination] = useState<StoredDestination | null>(null);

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
        setStage('goal');
        setPickedGoal(null);
        setPickedDestination(null);
        captureEvent('onboarding_step', { step: 'questions', action: 'view' });
        let retry: ReturnType<typeof setTimeout> | undefined;
        const load = async (again: boolean): Promise<void> => {
            const profile = await loadFirstOnboarding(api, task).catch(() => null);
            if (!alive || !task.current()) return;
            if (!profile && again) { retry = setTimeout(() => void load(false), RETRY_MS); return; }
            known.current = profile;
            // Unread after a retry: this account may already have answered, so it is not asked now. The gate asks later.
            if (!profile || !needsOneQuestion(profile) || profile.completeRequested) leave(!!profile);
            else { setAskingFor(loadKey); setBusy(false); }
        };
        void load(true);
        return () => { alive = false; clearTimeout(retry); };
    }, [api, generation, loadKey, user]);

    async function complete(goal: OneQuestionGoal, choice?: OneQuestionChoice, destination?: StoredDestination | null, role?: StoredRole | null) {
        const task = loaded.current;
        if (!task?.user || !task.current() || finishing.current) return;
        finishing.current = true; setBusy(true);
        captureEvent('onboarding_step', { step: 'questions', action: goal === 'skipped' ? 'skip' : 'next' });
        const pending = goalOnlyOnboarding(goal, {
            ...(known.current ?? {}),
            ...(destination !== undefined ? { destination } : {}),
            ...(role !== undefined ? { role } : {}),
        });
        await writeFirstGoal(goal);
        if (!task.current()) return;
        await writeFirstOnboarding(task.user, pending, task);
        if (!task.current()) return;
        void replayFirstOnboarding(api, task, pending);
        // Read before leaving, so nothing opens late over a screen the person has gone on to.
        const kept = goal === 'image' || goal === 'video' ? await createDraftToKeep(task.user, api) : null;
        if (!task.current()) return;
        leave();
        if (goal === 'audio') { services.current.router.push('/music/create'); return; }
        if (goal === 'publish') { services.current.router.push('/publish'); return; }
        if (goal === 'edit') { services.current.router.push(choice === 'edit-music' ? '/beats' : '/editor'); return; }
        if (goal === 'skipped') return;
        const models = await fetchCatalogCached(() => undefined).then(r => r.value).catch(() => null);
        if (!task.current()) return;
        // The example never replaces a saved draft: open that draft, or Create when no one form can show it.
        if (kept) {
            const own = models?.find(candidate => candidate.id === kept.modelId);
            if (own) services.current.router.push({ pathname: '/create/[modelId]', params: { modelId: own.id } });
            else services.current.router.push('/create');
            return;
        }
        const preferred = goal === 'image' ? 'flux-2-pro' : 'veo-3.1-lite-kie';
        const model = models ? models.find(m => m.id === preferred && starterModel([m], goal)) ?? starterModel(models, goal) : null;
        if (model) services.current.router.push({ pathname: '/create/[modelId]', params: { modelId: model.id, prompt: firstRunExample(pending.role, goal) } });
        else services.current.router.push('/create');
    }

    function answerGoal(goal: OneQuestionGoal, choice?: OneQuestionChoice) {
        if (goal === 'skipped') { void complete(goal, choice); return; }
        setPickedGoal({ goal, choice });
        setStage('destination');
    }

    if (askingFor === loadKey && stage === 'destination' && pickedGoal) {
        return <FirstRunFollowUp question="destination" step={2} total={TOTAL} busy={busy} onAnswer={value => {
            setPickedDestination(value as StoredDestination);
            setStage('role');
        }} onBack={() => setStage('goal')} />;
    }
    if (askingFor === loadKey && stage === 'role' && pickedGoal) {
        return <FirstRunFollowUp question="role" step={3} total={TOTAL} busy={busy} onAnswer={value => {
            void complete(pickedGoal.goal, pickedGoal.choice, pickedDestination, value as StoredRole);
        }} onBack={() => setStage('destination')} />;
    }
    return <FirstRunQuestion loading={askingFor !== loadKey} busy={busy} progress={{ step: 1, total: TOTAL }} onAnswer={answerGoal} />;
}
