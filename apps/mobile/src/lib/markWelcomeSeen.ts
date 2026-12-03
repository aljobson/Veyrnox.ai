import { setFirstRunPending } from './firstRunPending';
import * as SecureStore from 'expo-secure-store';
import { appStorage } from './appCache';
import { FIRST_RUN_SLOT, serializeSeen } from './firstRun';
// Records that the welcome was shown (or skipped). A failure to save only means it may show once more.
export async function markWelcomeSeen(): Promise<void> {
    setFirstRunPending(false);
    await persistWelcomeSeen();
}

// Skipping welcome must not release the analytics-consent gate.
export async function persistWelcomeSeen(): Promise<void> {
    const seen = serializeSeen();
    await Promise.all([SecureStore.setItemAsync(FIRST_RUN_SLOT, seen).catch(() => undefined), appStorage.set(FIRST_RUN_SLOT, seen).catch(() => undefined)]);
}

