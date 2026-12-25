import { useRouter } from 'expo-router';
import type { Cinema } from '../../lib/cinemaCamera';
import { skillPromptHref } from '../../lib/createHandoff';
import { takesImageCount } from '../../lib/createOptions';
import { plural, rawText, t } from '../../lib/i18n';
import { estimateCredits, type CatalogModel } from '../../lib/media';
import type { Picks } from '../../lib/oddlingsBuilder';
import { CameraPanel } from '../CameraPanel';
import { CharacterPanel } from '../CharacterPanel';
import { CreateOptions, type OptionValues } from '../CreateOptions';
import { FictionalCreatorEntry, FixedOutputCard, SkillLinks } from './CreateMoreLinks';
import { OptionChoices, OptionList, type OptionLists } from './OptionList';
import { ResolutionVariantChips } from './ResolutionVariantChips';
import { SourceDurationCard } from './SourceDurationCard';
import type { useFrameChoice } from './useFrameChoice';

type Choices = Pick<Parameters<typeof CreateOptions>[0], 'options' | 'resolution' | 'audio' | 'tier'>;
/** What the Image and Video chips open under them: shape, length, number of images and everything else. The form keeps the values. */
export function CreateOptionLists({ lists, model, catalog, frame, choices, unit, receipt, opts, onOpts, duration, onDuration, prompt, onModel, character, camera }: {
    lists: { setOpen: (next: null) => void; list: OptionLists<'aspect' | 'count' | 'duration' | 'more'>['list'] }; model: CatalogModel; catalog: CatalogModel[];
    frame: ReturnType<typeof useFrameChoice>; choices: Choices; unit: number; receipt: boolean;
    opts: OptionValues; onOpts: (next: OptionValues) => void; duration: number | null; onDuration: (next: number) => void;
    prompt: string; onModel: (id: string) => void;
    character: { on: boolean; picks: Picks; onToggle: (on: boolean) => void; onChange: (next: Picks) => void } | null;
    camera: { on: boolean; value: Cinema; onToggle: (on: boolean) => void; onChange: (next: Cinema) => void } | null;
}) {
    const router = useRouter();
    const leave = (href: Parameters<typeof router.push>[0]) => { lists.setOpen(null); router.push(href); };
    const aspect = lists.list('aspect'), count = lists.list('count'), length = lists.list('duration');
    const { tier } = choices;
    const tierName = (id: string) => id === '4k' ? '4K' : id;
    const shared = { ...choices, values: opts, showCount: takesImageCount(model), onChange: onOpts };
    return <>
        <OptionList title={t('opt.aspect')} {...aspect}>
            {frame.options ? <OptionChoices label={t('opt.aspect')} value={frame.value} onPick={next => { frame.set(next); aspect.onClose(); }}
                choices={frame.options.map(value => ({ value, label: value || t('create.frameOriginal') }))} /> : null}
            <CreateOptions {...shared} only="aspect" onChange={next => { onOpts(next); aspect.onClose(); }} />
        </OptionList>
        <OptionList title={t('opt.count')} {...count}>
            <CreateOptions {...shared} only="count" onChange={next => { onOpts(next); count.onClose(); }} />
        </OptionList>
        <OptionList title={t('chat.make.length')} {...length}>
            <OptionChoices label={t('chat.make.length')} value={duration} onPick={next => { onDuration(next); length.onClose(); }} choices={model.durations.map(d => {
                const credits = String(estimateCredits(model, d, tier));
                return { value: d, label: t('create.lengthCost', { value1: d, credits }), spoken: `${rawText(plural('form.seconds', d))}, ${t('create.workspace.cost', { credits })}` };
            })} />
        </OptionList>
        <OptionList title={t('create.composer.more')} {...lists.list('more')} stays>
            <ResolutionVariantChips hideSelectedPrice={receipt} model={model} catalog={catalog} duration={duration} onPick={onModel} />
            <CreateOptions {...shared} showCount={false} only="rest" tierLabel={id => receipt && id === tier ? tierName(id) : `${tierName(id)} · ${estimateCredits(model, duration, id)}`} outputPrice={receipt ? undefined : plural('opt.outputPriceSame', unit)} />
            {character ? <><FictionalCreatorEntry onOpen={() => leave('/oddlings')} /><CharacterPanel {...character} /></> : null}
            {camera ? <CameraPanel {...camera} /> : null}
            <SourceDurationCard model={model} />
            <FixedOutputCard model={model} />
            <SkillLinks onWriter={() => leave(skillPromptHref('prompt-writer', prompt, model.id))} onFix={() => leave(skillPromptHref('fix-my-prompt', prompt, model.id))} onAll={() => leave('/chat/skills')} />
        </OptionList>
    </>;
}
