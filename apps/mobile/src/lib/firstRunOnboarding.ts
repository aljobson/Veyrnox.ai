import * as SecureStore from 'expo-secure-store';

export const FIRST_RUN_ONBOARDING_KEY = 'veyrnox.firstRunQuestionnaire.v1';

export type FirstRunGoal = 'image' | 'video' | 'music-video' | 'song' | 'edit-video' | 'edit-music';
export type FirstRunRole = 'creator' | 'business' | 'professional' | 'hobbyist' | 'beginner';
export type FirstRunDestination = 'tiktok' | 'reels' | 'youtube' | 'private';

export interface FirstRunAnswers {
    goal: FirstRunGoal | null;
    role: FirstRunRole | null;
    destination: FirstRunDestination | null;
}

export interface FirstRunOnboardingState extends FirstRunAnswers {
    completed: boolean;
}

const EMPTY: FirstRunOnboardingState = { goal: null, role: null, destination: null, completed: false };
const GOALS = new Set<FirstRunGoal>(['image', 'video', 'music-video', 'song', 'edit-video', 'edit-music']);
const ROLES = new Set<FirstRunRole>(['creator', 'business', 'professional', 'hobbyist', 'beginner']);
const DESTINATIONS = new Set<FirstRunDestination>(['tiktok', 'reels', 'youtube', 'private']);

export function parseFirstRunOnboarding(raw: string | null | undefined): FirstRunOnboardingState {
    if (!raw) return EMPTY;
    try {
        const value = JSON.parse(raw) as Record<string, unknown> | null;
        if (!value || Array.isArray(value) || value.version !== 1) return EMPTY;
        const goal = typeof value.goal === 'string' && GOALS.has(value.goal as FirstRunGoal) ? value.goal as FirstRunGoal : null;
        const role = typeof value.role === 'string' && ROLES.has(value.role as FirstRunRole) ? value.role as FirstRunRole : null;
        const destination = typeof value.destination === 'string' && DESTINATIONS.has(value.destination as FirstRunDestination)
            ? value.destination as FirstRunDestination
            : null;
        return { goal, role, destination, completed: value.completed === true };
    } catch {
        return EMPTY;
    }
}

export async function readFirstRunOnboarding(): Promise<FirstRunOnboardingState> {
    const raw = await SecureStore.getItemAsync(FIRST_RUN_ONBOARDING_KEY).catch(() => null);
    return parseFirstRunOnboarding(raw);
}

export async function writeFirstRunOnboarding(state: FirstRunOnboardingState): Promise<void> {
    await SecureStore.setItemAsync(FIRST_RUN_ONBOARDING_KEY, JSON.stringify({ version: 1, ...state }));
}

export async function resetFirstRunOnboarding(): Promise<void> {
    await SecureStore.deleteItemAsync(FIRST_RUN_ONBOARDING_KEY).catch(() => undefined);
}
