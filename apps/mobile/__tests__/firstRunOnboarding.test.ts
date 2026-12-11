import { parseFirstRunOnboarding } from '../src/lib/firstRunOnboarding';

describe('first-run questionnaire', () => {
    it('restores the three answers and completion state', () => {
        expect(parseFirstRunOnboarding(JSON.stringify({
            version: 1,
            goal: 'video',
            role: 'creator',
            destination: 'youtube',
            completed: true,
        }))).toEqual({ goal: 'video', role: 'creator', destination: 'youtube', completed: true });
    });

    it('does not trust unknown stored choices', () => {
        expect(parseFirstRunOnboarding(JSON.stringify({ version: 1, goal: 'unknown', completed: true })))
            .toEqual({ goal: null, role: null, destination: null, completed: true });
    });

    it.each(['edit-video', 'edit-music'])('restores the original %s Editing goal', goal => {
        expect(parseFirstRunOnboarding(JSON.stringify({ version: 1, goal, completed: false })).goal).toBe(goal);
    });
});
