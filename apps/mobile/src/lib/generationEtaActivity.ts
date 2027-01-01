import { Platform } from 'react-native';
import { t } from './i18n';
import { expectedDurationMs } from './generationProgress';
import type { GenerationEtaLiveActivityProps } from '../components/GenerationEtaLiveActivity';

// One Live Activity for the creation the person submitted last: a countdown to the usual finish time that keeps
// running in the Dynamic Island and on the Lock Screen after the app is closed. The time is the same estimate the
// progress bar uses (lib/generationProgress.ts), so it is labelled as an estimate and never promises a finish.
type Instance = {
    update(props: GenerationEtaLiveActivityProps, staleDate?: Date): Promise<void>;
    end(policy?: 'default' | 'immediate', props?: GenerationEtaLiveActivityProps, contentDate?: Date): Promise<void>;
};
type Factory = { getInstances(): Instance[]; start(props: GenerationEtaLiveActivityProps, url?: string, staleDate?: Date): Instance };

const STALE_GRACE_MS = 2 * 60_000;

/** Generic on purpose: the Lock Screen never shows the prompt, the model or the account. */
export function generationEtaProps(startMs: number, expectedMs: number, settled: GenerationEtaLiveActivityProps['settled'] = 'running'): GenerationEtaLiveActivityProps {
    return {
        title: t('library.running'),
        caption: t(settled === 'failed' ? 'job.failedPlain' : 'job.eta.caption'),
        startMs,
        endMs: startMs + Math.max(10_000, expectedMs),
        settled,
        settledLabel: t(settled === 'failed' ? 'library.state.failed' : 'job.succeeded'),
    };
}

function nativeFactory(): Factory | null {
    if (Platform.OS !== 'ios') return null;
    // A missing optional native module (an older development build) must degrade to nothing, never block a generation.
    try {
        return require('../components/GenerationEtaLiveActivity').default as Factory;
    } catch {
        return null;
    }
}

export interface GenerationEtaPort {
    start(jobId: string, modelId: string, startedAt?: number): Promise<void>;
    end(jobId: string, state: 'succeeded' | 'failed'): Promise<void>;
}

export function createGenerationEta(factory: Factory | null = nativeFactory()): GenerationEtaPort {
    let tracked: { jobId: string; startMs: number; expectedMs: number } | null = null;
    const instances = () => factory?.getInstances() || [];
    return {
        async start(jobId, modelId, startedAt = Date.now()) {
            if (!factory) return;
            try {
                const expectedMs = expectedDurationMs(modelId);
                tracked = { jobId, startMs: startedAt, expectedMs };
                const props = generationEtaProps(startedAt, expectedMs);
                const stale = new Date(props.endMs + STALE_GRACE_MS);
                const active = instances();
                if (active.length) await Promise.all(active.map(instance => instance.update(props, stale)));
                else factory.start(props, 'ai.veyrnox.app://library', stale);
            } catch {
                // A Live Activity is a refinement: Live Activities off, or too many running, never fails a creation.
            }
        },
        async end(jobId, state) {
            // After the app process restarts nothing is tracked, but the system activity is still on screen: end it.
            // While another job is tracked, a different job's end leaves the activity alone.
            if (!factory || (tracked && tracked.jobId !== jobId)) return;
            try {
                const final = generationEtaProps(tracked?.startMs ?? Date.now(), tracked?.expectedMs ?? 0, state === 'succeeded' ? 'done' : 'failed');
                tracked = null;
                await Promise.all(instances().map(instance => instance.end('default', final, new Date())));
            } catch {
                // Same as above.
            }
        },
    };
}

let shared: GenerationEtaPort | null = null;
export function generationEta(): GenerationEtaPort {
    shared ??= createGenerationEta();
    return shared;
}
