export type RecordingFinalizer = () => Promise<void>;
const finalizers = new Map<string, Set<RecordingFinalizer>>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
export function subscribeReplacements(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
const replacements = new Set<string>();
export const replacementUnderway = (id: string) => replacements.has(id);
export function registerRecordingFinalizer(id: string, finish: RecordingFinalizer) {
    let registered = finalizers.get(id);
    if (!registered) { registered = new Set(); finalizers.set(id, registered); }
    registered.add(finish);
    return () => {
        const current = finalizers.get(id);
        current?.delete(finish);
        if (!current?.size) finalizers.delete(id);
    };
}
type RecordingLock = () => string | null;
const locks = new Map<string, Set<RecordingLock>>();
/** An open song page says whether it is recording. The answer is the message key of the reason. */
export function registerRecordingLock(id: string, lock: RecordingLock) {
    const registered = locks.get(id) ?? new Set();
    locks.set(id, registered.add(lock));
    return () => { registered.delete(lock); if (!registered.size && locks.get(id) === registered) locks.delete(id); };
}
export function recordingLock(id: string): string | null {
    for (const lock of locks.get(id) ?? []) { const reason = lock(); if (reason) return reason; }
    return null;
}
/** The caller holds this lease through media preservation, stash and replacement. */
export async function beforeReplace(id: string): Promise<() => void> {
    if (replacements.has(id)) throw new Error('replacement_underway');
    replacements.add(id); emit();
    try {
        const settled = await Promise.allSettled([...(finalizers.get(id) ?? [])].map(finalize => Promise.resolve().then(finalize)));
        const failed = settled.find((result): result is PromiseRejectedResult => result.status === 'rejected');
        if (failed) throw failed.reason;
    } catch (error) { replacements.delete(id); emit(); throw error; }
    return () => { replacements.delete(id); emit(); };
}
