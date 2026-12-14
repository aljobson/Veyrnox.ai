import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../../auth/AuthProvider';
import { firstGoalTarget, type FirstGoal } from '../../lib/firstGoal';
import { homeStartRecorded, readFirstGoal, writeFirstGoal } from '../../lib/firstGoalStore';
import { fetchRemoteFirstGoal, pushFirstGoal } from '../../lib/firstGoalSync';
import { firstRunEnabled } from '../../lib/signupDraft';

// The first-goal question is asked once per account. The account's own answer wins when the server has one (so a
// second phone, or a second account on this phone, is right); only when it cannot be asked does this phone's copy decide.
// Until the answer is known nothing is shown.
export function useFirstGoal(openExample: (kind: 'image' | 'video') => void) {
    const { api } = useAuth();
    const router = useRouter();
    const oneQuestion = firstRunEnabled();
    const [asked, setAsked] = useState<'checking' | 'ask' | 'done'>('checking');
    useEffect(() => {
        if (oneQuestion) return;
        let alive = true;
        (async () => {
            if (homeStartRecorded()) { setAsked('done'); return; }
            const remote = await fetchRemoteFirstGoal(api);
            if (!alive) return;
            if (remote.kind === 'goal') { void writeFirstGoal(remote.goal); setAsked('done'); return; }
            if (remote.kind === 'none') { setAsked('ask'); return; }
            const local = await readFirstGoal();
            if (alive) setAsked(local ? 'done' : 'ask');
        })();
        return () => { alive = false; };
    }, [api, oneQuestion]);
    const choose = useCallback((goal: FirstGoal) => {
        setAsked('done');
        void writeFirstGoal(goal);
        void pushFirstGoal(api, goal);
        const target = firstGoalTarget(goal);
        if (target.kind === 'tab') return router.push(target.href);
        if (target.kind === 'create') openExample(target.goal);
    }, [api, router, openExample]);
    const skip = useCallback(() => { setAsked('done'); void writeFirstGoal('skipped'); void pushFirstGoal(api, 'skipped'); }, [api]);
    return { state: oneQuestion ? 'done' as const : asked, choose, skip };
}
