import type { FeatureHue } from '../theme';
import type { MenuIcon } from './menuIcons';
import { FIRST_DESTINATIONS, FIRST_ROLES, type FirstDestination, type FirstRole } from './firstProfile';
import { t } from './i18n';

const HUES: readonly FeatureHue[] = ['mint', 'iris', 'sky', 'rose', 'amber'];
export const choiceHue = (index: number): FeatureHue => HUES[index % HUES.length];

// The fixed answers to the two follow-up first-run questions: who the person is and where their work will be posted.
export const ROLE_LABEL: Record<FirstRole, () => string> = {
    creator: () => t('create.firstRun.role.creator'),
    business: () => t('create.firstRun.role.business'),
    pro: () => t('create.firstRun.role.pro'),
    hobbyist: () => t('create.firstRun.role.hobbyist'),
    beginner: () => t('create.firstRun.role.beginner'),
};
export const ROLE_ICON: Record<FirstRole, MenuIcon> = {
    creator: 'video', business: 'bag', pro: 'slate', hobbyist: 'heart', beginner: 'sparkle',
};
export const DESTINATION_LABEL: Record<FirstDestination, () => string> = {
    tiktok: () => t('create.firstRun.dest.tiktok'),
    reels: () => t('create.firstRun.dest.reels'),
    youtube: () => t('create.firstRun.dest.youtube'),
    private: () => t('create.firstRun.dest.private'),
};
export const DESTINATION_ICON: Record<FirstDestination, MenuIcon> = {
    tiktok: 'phone', reels: 'video', youtube: 'play', private: 'shieldCheck',
};

export type FollowUpQuestion = 'role' | 'destination';
export interface FollowUpOption { readonly value: string; readonly label: string; readonly icon: MenuIcon }

export function followUpOptions(question: FollowUpQuestion): FollowUpOption[] {
    return question === 'role'
        ? FIRST_ROLES.map(value => ({ value, label: ROLE_LABEL[value](), icon: ROLE_ICON[value] }))
        : FIRST_DESTINATIONS.map(value => ({ value, label: DESTINATION_LABEL[value](), icon: DESTINATION_ICON[value] }));
}
