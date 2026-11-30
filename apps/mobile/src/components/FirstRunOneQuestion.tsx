import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../auth/AuthProvider';
import type { ClientTask } from '../lib/api';
import { captureEvent } from '../lib/analytics/events';
import { goalOnlyOnboarding, needsOneQuestion, type FirstOnboarding, type OneQuestionGoal } from '../lib/firstProfile';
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
import { FirstRunQuestion } from './FirstRunQuestion';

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

    function leave() {
        if (leaving.current) return;
        leaving.current = true;
        void markWelcomeSeen();
        if (!hardPaywallEnabled()) noteOnboardingCompleted();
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
        void loadFirstOnboarding(api, task).then(profile => {
            if (!alive || !task.current()) return;
            known.current = profile;
            if (profile && (!needsOneQuestion(profile) || profile.completeRequested)) leave();
            else { setAskingFor(loadKey); setBusy(false); }
        });
        return () => { alive = false; };
    }, [api, generation, loadKey, user]);

    async function answer(goal: OneQuestionGoal) {
        const task = loaded.current;
        if (!task?.user || !task.current() || finishing.current) return;
        finishing.current = true; setBusy(true);
        captureEvent('onboarding_step', { step: 'questions', action: goal === 'skipped' ? 'skip' : 'next' });
        const pending = goalOnlyOnboarding(goal, known.current ?? {});
        await writeFirstGoal(goal);
        if (!task.current()) return;
        await writeFirstOnboarding(task.user, pending, task);
        if (!task.current()) return;
        if (known.current) void replayFirstOnboarding(api, task, pending);
        leave();
        if (goal === 'audio') { services.current.router.push('/music/create'); return; }
        if (goal === 'skipped') return;
        const models = await fetchCatalogCached(() => undefined).then(r => r.value).catch(() => null);
        if (!task.current()) return;
        const model = models ? starterModel(models, goal) : null;
        if (model) services.current.router.push({ pathname: '/create/[modelId]', params: { modelId: model.id, prompt: firstRunExample(pending.role, goal) } });
        else services.current.router.push('/create');
    }
    return <FirstRunQuestion loading={askingFor !== loadKey} busy={busy} onAnswer={goal => { void answer(goal); }} />;
}
