import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { selectedState } from '../../lib/a11y';
import type { Cinema } from '../../lib/cinemaCamera';
import { skillPromptHref } from '../../lib/createHandoff';
import { takesImageCount } from '../../lib/createOptions';
import { plural, rawText, t } from '../../lib/i18n';
import { estimateCredits, type CatalogModel } from '../../lib/media';
import type { Picks } from '../../lib/oddlingsBuilder';
import { CameraPanel } from '../CameraPanel';
import { CharacterPanel } from '../CharacterPanel';
import { CreateOptions, type OptionValues } from '../CreateOptions';
import { Chip } from '../ui';
import { FictionalCreatorEntry, FixedOutputCard, SkillLinks } from './CreateMoreLinks';
import { OptionSheet } from './OptionSheet';
import { ResolutionVariantChips } from './ResolutionVariantChips';
import { SourceDurationCard } from './SourceDurationCard';

type Choices = Pick<Parameters<typeof CreateOptions>[0], 'options' | 'resolution' | 'audio' | 'tier'>;
/** The sheets behind the Image and Video chips: shape, length, number of images and everything else. The form keeps the values. */
export function CreateOptionSheets({ open, onClose, model, catalog, frame, choices, unit, receipt, opts, onOpts, duration, onDuration, prompt, onModel, character, camera }: {
    open: string | null; onClose: () => void; model: CatalogModel; catalog: CatalogModel[];
    frame: ReactNode; choices: Choices; unit: number; receipt: boolean;
    opts: OptionValues; onOpts: (next: OptionValues) => void; duration: number | null; onDuration: (next: number) => void;
    prompt: string; onModel: (id: string) => void;
    character: { on: boolean; picks: Picks; onToggle: (on: boolean) => void; onChange: (next: Picks) => void } | null;
    camera: { on: boolean; value: Cinema; onToggle: (on: boolean) => void; onChange: (next: Cinema) => void } | null;
}) {
    const router = useRouter();
    // The sheet covers the whole screen, so it closes before the next page opens.
    const leave = (href: Parameters<typeof router.push>[0]) => { onClose(); router.push(href); };
    const { tier } = choices;
    const tierName = (id: string) => id === '4k' ? '4K' : id;
    const shared = { ...choices, values: opts, showCount: takesImageCount(model), onChange: onOpts };
    return <>
        <OptionSheet title={t('opt.aspect')} visible={open === 'aspect'} onClose={onClose}>
            {frame}<CreateOptions {...shared} only="aspect" />
        </OptionSheet>
        <OptionSheet title={t('opt.count')} visible={open === 'count'} onClose={onClose}>
            <CreateOptions {...shared} only="count" />
        </OptionSheet>
        <OptionSheet title={t('chat.make.length')} visible={open === 'duration'} onClose={onClose}>
            {model.durations.map(d => {
                const credits = String(estimateCredits(model, d, tier));
                return <Chip key={d} label={t('create.lengthCost', { value1: d, credits })} accessibilityRole="button" accessibilityLabel={`${rawText(plural('form.seconds', d))}, ${t('create.workspace.cost', { credits })}`}
                    accessibilityState={selectedState(duration === d)} selected={duration === d} onPress={() => onDuration(d)} />;
            })}
        </OptionSheet>
        <OptionSheet title={t('create.composer.more')} visible={open === 'more'} onClose={onClose}>
            <ResolutionVariantChips hideSelectedPrice={receipt} model={model} catalog={catalog} duration={duration} onPick={onModel} />
            <CreateOptions {...shared} showCount={false} only="rest" tierLabel={id => receipt && id === tier ? tierName(id) : `${tierName(id)} · ${estimateCredits(model, duration, id)}`} outputPrice={receipt ? undefined : plural('opt.outputPriceSame', unit)} />
            {character ? <><FictionalCreatorEntry onOpen={() => leave('/oddlings')} /><CharacterPanel {...character} /></> : null}
            {camera ? <CameraPanel {...camera} /> : null}
            <SourceDurationCard model={model} />
            <FixedOutputCard model={model} />
            <SkillLinks onWriter={() => leave(skillPromptHref('prompt-writer', prompt, model.id))} onFix={() => leave(skillPromptHref('fix-my-prompt', prompt, model.id))} onAll={() => leave('/chat/skills')} />
        </OptionSheet>
    </>;
}
