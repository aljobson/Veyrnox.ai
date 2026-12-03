import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { captureEvent } from '../lib/analytics/events';
import type { OneQuestionGoal } from '../lib/firstProfile';
import { completePreAuthOnboarding, readPreAuthOnboarding, skipPreAuthOnboarding } from '../lib/preAuthOnboarding';
import { markWelcomeSeen } from '../lib/markWelcomeSeen';
import { FirstRunQuestion } from './FirstRunQuestion';

export function PreAuthOneQuestion() {
    const router = useRouter();
    const navigation = useRef(router);
    useEffect(() => { navigation.current = router; }, [router]);
    const leaving = useRef(false);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        let alive = true;
        void readPreAuthOnboarding().then(saved => {
            if (!alive) return;
            if (saved.completed) {
                if (saved.resume === 'preview') navigation.current.replace('/preview');
                else if (saved.pending && saved.role) navigation.current.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
                else navigation.current.replace('/sign-in');
                return;
            }
            captureEvent('onboarding_started', { cohort: 'new' });
            setLoading(false);
        });
        return () => { alive = false; };
    }, []);
    async function answer(goal: OneQuestionGoal) {
        if (leaving.current) return;
        leaving.current = true; setBusy(true);
        captureEvent('onboarding_answered', { question: 'goal', answer: goal });
        await completePreAuthOnboarding({ goal, role: null, destination: null }, goal === 'audio' ? 'sign-in' : 'preview');
        if (goal !== 'audio') captureEvent('guest_browse_started', { source: 'result' });
        if (goal === 'image' || goal === 'video') navigation.current.replace({ pathname: '/try-create', params: { kind: goal } });
        else if (goal === 'audio') navigation.current.replace('/sign-in');
        else {
            await markWelcomeSeen();
            navigation.current.replace('/preview');
        }
        leaving.current = false; setBusy(false);
    }
    async function existing() {
        if (leaving.current) return;
        leaving.current = true; setBusy(true);
        await Promise.all([skipPreAuthOnboarding(), markWelcomeSeen()]);
        navigation.current.push({ pathname: '/sign-in', params: { from: 'existing' } });
        leaving.current = false; setBusy(false);
    }
    return <FirstRunQuestion loading={loading} busy={busy} onAnswer={goal => { void answer(goal); }} onExisting={() => { void existing(); }} />;
}
