import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { FictionalCreatorEntry, FixedOutputCard, SkillLinks } from '../src/components/create/CreateMoreLinks';
import { CreateJourneyRail, CreateReadiness } from '../src/components/create/CreateJourney';
import type { CatalogModel } from '../src/lib/media';
import { plural, t } from '../src/lib/i18n';
void [RN.View, RN.Text, RN.Pressable];
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const all = () => root.container.queryAll(() => true);
const words = () => all().flatMap(n => n.children.filter((c): c is string => typeof c === 'string'));
const show = (node: React.ReactElement) => act(async () => root.render(node));
const press = (label: string) => act(async () => all().find(n => n.props.accessibilityRole === 'link' && n.props.accessibilityLabel === label)!.props.onClick({ nativeEvent: {} }));
const model = (modality: string, fixedDurationLabel?: string) => ({ id: 'm', name: 'M', modality, credits: 1, gated: false, durations: [], capabilities: { inputs: {}, presentation: { fixedDurationLabel } } }) as unknown as CatalogModel;

test('a model with one set length says so, and no other model does', async () => {
    await show(<FixedOutputCard model={model('text-to-video', '8s')} />);
    expect(words()).toEqual([t('app.create.fixedOutput'), '8s', t('app.create.fixedOutputHelp')]);
    await show(<FixedOutputCard model={model('text-to-video')} />); expect(words()).toEqual([]);
    await show(<FixedOutputCard model={model('text-to-image', '8s')} />); expect(words()).toEqual([]);
});

test('each help link opens its own page', async () => {
    const open = { writer: jest.fn(), fix: jest.fn(), all: jest.fn(), creator: jest.fn() };
    await show(<><SkillLinks onWriter={open.writer} onFix={open.fix} onAll={open.all} /><FictionalCreatorEntry onOpen={open.creator} /></>);
    for (const [label, done] of [[t('app.create.promptWriter'), open.writer], [t('create.workspace.fixPrompt'), open.fix], [t('chat.skills.title'), open.all], [t('app.create.character.open'), open.creator]] as const) {
        expect(done).not.toHaveBeenCalled(); await press(label); expect(done).toHaveBeenCalledTimes(1);
    }
});

test('VoiceOver hears the step in use as one sentence', async () => {
    await show(<CreateJourneyRail step="inputs" />);
    const rail = all().find(n => n.props.testID === 'create-journey' && n.props.accessibilityLabel)!;
    expect(rail.props.accessibilityLabel).toBe(`${t('app.create.journey.aria')}: ${t('app.create.journey.inputs')}. ${t('app.create.journey.inputsHelp')}`);
    expect(rail.props.accessibilityValue).toEqual({ min: 1, max: 7, now: 3 });
});

test('the panel lists what is missing, and says when nothing is', async () => {
    await show(<CreateReadiness blockers={[{ id: 'prompt', key: 'app.create.readiness.prompt', input: 'brief' }, { id: 'source-x', key: 'app.create.readiness.sourceSlot', slot: 'Start image' }]} />);
    expect(words()).toEqual(expect.arrayContaining([plural('app.create.readiness.pending', 2), `• ${t('app.create.readiness.prompt', { input: t('app.create.readiness.brief') })}`, `• ${t('app.create.readiness.sourceSlot', { slot: 'Start image' })}`]));
    await show(<CreateReadiness blockers={[]} />);
    expect(words()).toEqual([t('app.create.readiness.ready'), t('app.create.readiness.readyHelp')]);
});
