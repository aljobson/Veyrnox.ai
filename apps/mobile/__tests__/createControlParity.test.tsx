import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'test-renderer';
import * as RN from 'react-native';
import controls from './fixtures/createControls.json';
import { MusicModeSwitch } from '../src/components/music/MusicModeSwitch';
import { PromptBox } from '../src/components/create/PromptBox';
import { CREATE_LOOK } from '../src/components/create/createLook';
import { JOURNEY_STEPS } from '../src/lib/createJourney';
import { t } from '../src/lib/i18n';

// The app half of the shared list. The website half is tests/createControlParity.test.mjs in the repository root.
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const SRC = join(__dirname, '../src');
const read = (file: string) => readFileSync(join(SRC, file), 'utf8');
const draw = async (node: React.ReactElement) => { const root = createRoot(); await act(async () => root.render(node)); return root; };

test('the Song switch has the website\'s two sides, in its order, with its words and icons', async () => {
    const root = await draw(<MusicModeSwitch mode="simple" onChange={() => {}} />);
    const sides = root.container.queryAll(n => n.props.accessibilityRole === 'tab').map(n => ({
        label: n.props.accessibilityLabel, icon: n.queryAll(i => String(i.props.testID ?? '').startsWith('icon:'))[0].props.testID.slice(5),
    }));
    expect(sides).toEqual(controls.song.modeSwitch.map(side => ({ label: side.label, icon: side.app })));
    await act(async () => root.unmount());
});

test('the Song screen has the website\'s title, and the switch stands above both boxes', () => {
    expect(t('app.create.workflow.song.label')).toBe(controls.song.title);
    const screen = read('app/(app)/music/create.tsx');
    expect(screen).toContain("title: t('app.create.workflow.song.label')");
    expect(read('app/(app)/_layout.tsx')).toContain("name=\"music/create\" options={{ title: t('app.create.workflow.song.label') }}");
    expect(screen.split('<MusicModeSwitch')).toHaveLength(2);
    expect(screen.indexOf('<MusicModeSwitch')).toBeLessThan(screen.indexOf('<PromptBox'));
});

test('the box has the website\'s corners', async () => {
    expect(CREATE_LOOK.boxRadius).toBe(controls.boxRadius);
    const root = await draw(<PromptBox accessibilityLabel="box" value="" onChangeText={() => {}} />);
    expect(root.container.queryAll(n => RN.StyleSheet.flatten(n.props.style)?.borderRadius === controls.boxRadius).length).toBeGreaterThan(0);
    await act(async () => root.unmount());
});

test('the Image and Video form has the website\'s chips, icons, steps and place for the shape hint', () => {
    const form = read('components/create/CreateForm.tsx');
    const row = form.slice(form.indexOf('<OptionChipRow'), form.indexOf('</OptionChipRow>'));
    const at = (icon: string) => { const found = row.indexOf(`icon="${icon}"`); expect(found).toBeGreaterThan(-1); return found; };
    const order = controls.form.chips.map(chip => at(chip.app));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(row.indexOf('<SmartCutShapeHint')).toBeGreaterThan(at('timer'));
    expect(row.indexOf('<SmartCutShapeHint')).toBeLessThan(at('expand'));
    expect([...JOURNEY_STEPS]).toEqual(controls.form.steps);
});

test('every Create screen uses the one box and the one option chip, and none builds its own', () => {
    const screens = ['components/create/CreateForm.tsx', 'app/(app)/create/agent.tsx', 'app/(app)/music/create.tsx', 'components/music/video/VideoForm.tsx', 'components/speech/SpeechStudio.tsx'];
    for (const file of screens) { expect(read(file)).toContain('<PromptBox'); expect(read(file)).toContain('<OptionChip'); }
    const parts = readdirSync(join(SRC, 'components/create')).filter(file => file.endsWith('.tsx') && file !== 'PromptBox.tsx').map(file => `components/create/${file}`);
    // Two long fields are not the main box: the Agent's narration sheet and the lyric assistant's request.
    const own = [...screens, ...parts].flatMap(file => (read(file).match(/<(TextField|TextInput)\b(?:=>|[^>])*\bmultiline\b(?:=>|[^>])*/g) ?? [])
        .filter(field => !field.includes("t('videoAgent.narration')") && !field.includes("t('music.lyricAssistant.request')")).map(() => file));
    expect(own).toEqual([]);
});
