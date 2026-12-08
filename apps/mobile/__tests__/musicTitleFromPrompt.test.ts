import { titleFromPrompt } from '../src/lib/music/titleFromPrompt';

test('matches the database rule for the prompts seen in QA', () => {
    expect(titleFromPrompt('Upbeat indie pop about a summer road trip')).toBe('Upbeat indie pop about a summer road');
    expect(titleFromPrompt('Style Prompt: Modern dark R&B, slow tempo, 85 BPM, moody atmospheric synth pads [Smart direction: Voice: Instrumental]')).toBe('Modern dark R&B, slow tempo, 85 BPM');
    expect(titleFromPrompt('warm acoustic folk, fingerpicked guitar, soft strings, 90 bpm')).toBe('Warm acoustic folk, fingerpicked guitar');
    expect(titleFromPrompt('Create a melancholic piano song')).toBe('Create a melancholic piano song');
});

test('gives no title when nothing is left to name the song with', () => {
    for (const value of ['', '   ', '[only a note]', null, undefined]) expect(titleFromPrompt(value)).toBeNull();
});

test('never runs past 80 characters', () => {
    expect(titleFromPrompt('x'.repeat(120) + ' tail')!.length).toBe(80);
});

test('trims trailing symbols like the database and never splits an emoji', () => {
    expect(titleFromPrompt('Dance beat +')).toBe('Dance beat');
    expect(titleFromPrompt('𝒜'.repeat(90))).toBe('𝒜'.repeat(80));
});
