import * as SecureStore from 'expo-secure-store';
import { playSuccess } from './haptics';
import type { Job } from './media';
import { emitCelebration, emitReadyFailure, type CelebrationKind, type ReadyResult } from './veyMotion';
import { noteLibraryChanged } from './libraryChanges';
import { getCacheUser, subscribeCacheUser } from './appCache';

export const SUBMISSIONS_SLOT = 'veyrnox.celebrate.submissions.v1';
const OWNER_SLOT = 'veyrnox.celebrate.owner.v1';
const FIRST_SLOT = 'veyrnox.celebrate.first.v1';
const VIDEO_SLOT = 'veyrnox.celebrate.video.v1';
const ONBOARDING_SLOT = 'veyrnox.celebrate.onboarding.v1';
const DAY = 24 * 60 * 60 * 1000;
const MAX_STORED_PROMPT = 512;
const MAX_SUBMISSIONS_BYTES = 16 * 1024;
const utf8Bytes = (value: string) => {
    let bytes = 0;
    for (const character of value) {
        const point = character.codePointAt(0) ?? 0;
        bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    }
    return bytes;
};
/** What `jobId` names when it is not a job: the request the music routes answer for. */
export const REQUEST_SOURCES = ['song', 'stems', 'targetStems', 'trackAdd', 'musicVideo'] as const;
export type RequestSource = typeof REQUEST_SOURCES[number];
export type LocalSubmission = { jobId: string; expiresAt: number; source?: RequestSource; members?: readonly string[]; momentId?: string; size?: number; index?: number; modelId?: string; prompt?: string };
const read = (key: string) => {
    try {
        return SecureStore.getItem(key);
    } catch {
        return null;
    }
};
const write = (key: string, value: string) => {
    try {
        SecureStore.setItem(key, value);
    } catch {
        /* Memory still deduplicates this launch. */
    }
};
export function parseSubmissions(raw: string | null, now: number): LocalSubmission[] {
    try {
        const value: unknown = JSON.parse(raw ?? '[]');
        if (!Array.isArray(value)) return [];
        const unique = new Map<string, LocalSubmission>();
        for (const item of value)
            if (item && typeof item.jobId === 'string' && item.jobId && Number.isFinite(item.expiresAt) && item.expiresAt > now)
                unique.set(item.jobId, { jobId: item.jobId, expiresAt: item.expiresAt,
                    ...(typeof item.momentId === 'string' && item.momentId ? { momentId: item.momentId } : {}),
                    ...(Number.isInteger(item.size) && item.size > 0 ? { size: item.size } : {}),
                    ...(Number.isInteger(item.index) && item.index >= 0 ? { index: item.index } : {}),
                    ...(typeof item.modelId === 'string' && item.modelId ? { modelId: item.modelId } : {}),
                    ...(REQUEST_SOURCES.includes(item.source) ? { source: item.source } : {}),
                    ...(Array.isArray(item.members) && item.members.every((id: unknown) => typeof id === 'string') ? { members: item.members } : {}),
                    ...(typeof item.prompt === 'string' && item.prompt ? { prompt: item.prompt } : {}),
                });
        return [...unique.values()].slice(-50);
    } catch {
        return [];
    }
}
export function isNewCompletion(input: { succeeded: boolean; sawUnfinished: boolean; jobId: string; submissions: readonly LocalSubmission[]; now: number }): boolean {
    return input.succeeded && (input.sawUnfinished || input.submissions.some((entry) => entry.jobId === input.jobId && entry.expiresAt > input.now));
}
let submissions = parseSubmissions(read(SUBMISSIONS_SLOT), Date.now());
let owner = read(OWNER_SLOT);
let firstShown = read(FIRST_SLOT) === '1';
let videoShown = read(VIDEO_SLOT) === '1';
let onboarding = read(ONBOARDING_SLOT) === '1';
let seen: ReadonlyMap<string, boolean> | null = null;
const completed = new Map<string, CelebrationResult>();
let epoch = 0;
const pending = new Set<string>();
let active: CelebrationResult | null = null;
let firstPending = false;
let videoPending = false;
const storedSubmissions = () => {
    let safe = submissions.map(entry => ({ ...entry, ...(entry.prompt ? { prompt: entry.prompt.slice(0, MAX_STORED_PROMPT) } : {}) }));
    let encoded = JSON.stringify(safe);
    while (safe.length > 1 && utf8Bytes(encoded) > MAX_SUBMISSIONS_BYTES) {
        safe = safe.slice(1);
        encoded = JSON.stringify(safe);
    }
    return utf8Bytes(encoded) <= MAX_SUBMISSIONS_BYTES ? encoded : '[]';
};
const persist = () => write(SUBMISSIONS_SLOT, storedSubmissions());
function prune() {
    submissions = submissions.filter((entry) => entry.expiresAt > Date.now()).slice(-50);
    persist();
}
// The cache owner survives normal restarts. Sign-out and a different owner clear submission evidence.
function checkOwner() {
    const next = getCacheUser() ?? null;
    if (next === owner) return;
    owner = next;
    submissions = [];
    persist();
    write(OWNER_SLOT, next ?? '');
    seen = null;
    completed.clear();
    pending.clear();
    firstPending = false;
    videoPending = false;
    active = null;
    epoch++;
}
subscribeCacheUser(checkOwner);
prune();
export type CelebrationAccount = { owner: string | null; epoch: number };
export function captureCelebrationAccount(): CelebrationAccount {
    checkOwner();
    return { owner, epoch };
}
export function isCelebrationAccountCurrent(token: CelebrationAccount): boolean {
    checkOwner();
    return token.owner === owner && token.epoch === epoch;
}
export function noteLocalSubmission(jobId: string, batch: Omit<LocalSubmission, 'jobId' | 'expiresAt'> = {}): void {
    if (!jobId) return;
    checkOwner();
    prune();
    submissions = [...submissions.filter((entry) => entry.jobId !== jobId), { jobId, expiresAt: Date.now() + DAY, ...batch }].slice(-50);
    persist();
}
export function resizeLocalSubmissionBatch(momentId: string, submittedCount: number): void {
    if (!momentId || !Number.isInteger(submittedCount) || submittedCount < 1) return;
    let changed = false;
    submissions = submissions.map(entry => {
        if (entry.momentId !== momentId || entry.size === submittedCount) return entry;
        changed = true;
        return { ...entry, size: submittedCount };
    });
    if (changed) persist();
}
export function localSubmission(jobId: string): LocalSubmission | null {
    prune();
    return submissions.find((entry) => entry.jobId === jobId) ?? null;
}
/** Everything this phone submitted and has not yet celebrated. The completion watcher reads these until they finish. */
export function openSubmissions(): readonly LocalSubmission[] {
    checkOwner();
    const now = Date.now();
    return submissions.filter(entry => entry.expiresAt > now);
}
/** A submission that ended without a result: nothing is left to watch or to celebrate. */
export function dropLocalSubmission(jobId: string): void {
    if (!submissions.some(entry => entry.jobId === jobId)) return;
    submissions = submissions.filter(entry => entry.jobId !== jobId);
    persist();
}
// A take of a song or the join of a video is announced once, by the request it belongs to.
const belongsToRequest = (jobId: string) => submissions.some(entry => entry.members?.includes(jobId) && entry.expiresAt > Date.now());
export function noteFailedOutput(jobId: string, credits?: number, refunded = false): void {
    const submission = localSubmission(jobId);
    if (!submission?.momentId || !submission.size || submission.size <= 1) return;
    emitReadyFailure({ jobId, momentId: submission.momentId, count: submission.size, index: submission.index,
        receiptKnown: refunded === true || credits === 0 });
    submissions = submissions.filter(entry => entry.jobId !== jobId);
    persist();
}
// "First" is a fact about the account, not this phone: a person who already made things (on another phone, or before
// a reinstall) has no first creation or first video left. The server's job list tells us; the flags then stay set.
export function isLocalSubmission(jobId: string): boolean {
    return belongsToRequest(jobId) || submissions.some((entry) => entry.jobId === jobId && entry.expiresAt > Date.now());
}
export function settleMilestones(earlier: { creation: boolean; video: boolean }): void {
    if (earlier.creation && !firstShown) {
        firstShown = true;
        write(FIRST_SLOT, '1');
    }
    if (earlier.video && !videoShown) {
        videoShown = true;
        write(VIDEO_SLOT, '1');
    }
}
export const milestonesOpen = (): boolean => !firstShown || !videoShown;
export function noteOnboardingCompleted(): void {
    onboarding = true;
    write(ONBOARDING_SLOT, '1');
}
export function newlyFinished(previous: ReadonlyMap<string, boolean> | null, jobs: readonly Job[]): Job[] {
    if (!previous) return [];
    return jobs.filter((job) => job.state === 'succeeded' && previous.get(job.job_id) === false);
}
export type CelebrationResult = { big: boolean; done: Promise<void> };
const quiet: CelebrationResult = { big: false, done: Promise.resolve() };
export function celebrateOutput(jobId: string, mime: string, sawUnfinished: boolean, token = captureCelebrationAccount(), ready?: Omit<ReadyResult, 'jobId' | 'mime'>): CelebrationResult {
    if (!isCelebrationAccountCurrent(token)) return quiet;
    noteLibraryChanged();
    const previous = completed.get(jobId);
    if (previous) return previous;
    if (belongsToRequest(jobId)) return quiet;
    ready?.members?.forEach(id => { if (!completed.has(id)) completed.set(id, quiet); });
    prune();
    if (!isNewCompletion({ jobId, succeeded: true, sawUnfinished, submissions, now: Date.now() })) return quiet;
    const video = mime.startsWith('video/');
    const submission = localSubmission(jobId);
    const readyResult: ReadyResult = { jobId, mime,
        ...(submission?.momentId ? { momentId: submission.momentId } : {}),
        ...(submission?.size ? { count: submission.size } : {}),
        ...(submission?.index !== undefined ? { index: submission.index } : {}),
        ...(submission?.modelId ? { modelId: submission.modelId } : {}),
        ...(submission?.prompt ? { prompt: submission.prompt } : {}),
        ...ready,
    };
    const kind: CelebrationKind | null = !(firstShown || firstPending)
        ? onboarding
            ? 'afterOnboarding'
            : 'firstCreation'
        : video && !(videoShown || videoPending)
          ? 'firstVideo'
          : null;
    if (kind) {
        let resolve!: () => void;
        const result = {
            big: true,
            done: new Promise<void>((done) => {
                resolve = done;
            }),
        };
        let shown = false;
        firstPending = true;
        if (video) videoPending = true;
        const accepted = emitCelebration({
            kind,
            ready: readyResult,
            onShown: () => {
                if (!isCelebrationAccountCurrent(token)) return;
                shown = true;
                firstShown = true;
                write(FIRST_SLOT, '1');
                if (video) {
                    videoShown = true;
                    write(VIDEO_SLOT, '1');
                }
                submissions = submissions.filter((entry) => entry.jobId !== jobId);
                persist();
            },
            onDone: () => {
                if (!isCelebrationAccountCurrent(token)) { resolve(); return; }
                firstPending = false;
                if (video) videoPending = false;
                if (!shown) completed.delete(jobId);
                if (active === result) active = null;
                resolve();
            },
        });
        if (accepted) {
            active = result;
            completed.set(jobId, result);
            return result;
        }
        firstPending = false;
        if (video) videoPending = false;
        resolve();
        // No host can display this result. Keep milestone flags available for a
        // later job, but acknowledge this completion once with the existing haptic.
        completed.set(jobId, quiet);
        submissions = submissions.filter(entry => entry.jobId !== jobId);
        persist();
        void playSuccess();
        return quiet;
    }
    let shown = false;
    const accepted = emitCelebration({ kind: 'success', ready: readyResult,
        onShown: () => {
            if (!isCelebrationAccountCurrent(token)) return;
            shown = true;
            submissions = submissions.filter(entry => entry.jobId !== jobId);
            persist();
        },
        onDone: () => { if (!shown && isCelebrationAccountCurrent(token)) completed.delete(jobId); },
    });
    completed.set(jobId, quiet);
    if (!accepted) {
        submissions = submissions.filter(entry => entry.jobId !== jobId);
        persist();
        void playSuccess();
    }
    return quiet;
}

// Existing callers can still request the small success haptic synchronously. Home passes a verified output loader;
// the big celebration never starts until that succeeds. An aborted or inaccessible output consumes nothing.
export function celebrateFinished(jobs: readonly Job[], loadOutput?: (id: string) => Promise<{ mime_type: string }>, signal?: AbortSignal): number {
    const generation = captureCelebrationAccount();
    prune();
    const finished = new Set(newlyFinished(seen, jobs).map((job) => job.job_id));
    jobs.filter(job => job.state === 'failed' && isLocalSubmission(job.job_id)).forEach(job => noteFailedOutput(job.job_id, job.credits, job.refunded));
    const done = jobs.filter(
        (job) =>
            isNewCompletion({ jobId: job.job_id, succeeded: job.state === 'succeeded', sawUnfinished: finished.has(job.job_id), submissions, now: Date.now() }) &&
            !completed.has(job.job_id),
    );
    seen = new Map(jobs.map((job) => [job.job_id, job.state === 'succeeded']));
    if (!loadOutput) {
        if (done.length) {
            done.forEach((job) => completed.set(job.job_id, quiet));
            void playSuccess();
        }
        return done.length;
    }
    for (const job of done) {
        if (pending.has(job.job_id)) continue;
        pending.add(job.job_id);
        void loadOutput(job.job_id)
            .then((output) => {
                if (signal?.aborted || !isCelebrationAccountCurrent(generation)) return;
                celebrateOutput(job.job_id, output.mime_type, finished.has(job.job_id), generation, {
                    credits: job.credits,
                    modelId: job.model_id,
                    ...('url' in output && typeof output.url === 'string' ? { url: output.url } : {}),
                });
            })
            .catch(() => {})
            .finally(() => {
                if (isCelebrationAccountCurrent(generation)) pending.delete(job.job_id);
            });
    }
    return done.length;
}

// Abortable waiting removes its listener on either completion or cancellation.
export function afterCelebration(result: CelebrationResult, delayMs: number, signal: AbortSignal, callback: () => void): () => void {
    let live = !signal.aborted;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
        live = false;
        if (timer) clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
    };
    signal.addEventListener('abort', cancel, { once: true });
    const fire = () => {
        if (!live || signal.aborted) return;
        if (active) {
            void active.done.then(schedule);
            return;
        }
        cancel();
        callback();
    };
    const schedule = () => { if (live && !signal.aborted) timer = setTimeout(fire, delayMs); };
    const showing = result.big ? result : active;
    if (showing) void showing.done.then(schedule);
    else schedule();
    return cancel;
}
export function resetCelebrations(): void {
    seen = null;
    completed.clear();
    pending.clear();
    epoch++;
}
