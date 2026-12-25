import { t } from '../../lib/i18n';
import { OptionChoices, OptionList } from '../create/OptionList';

export interface PickChoice {
    readonly value: string;
    readonly label: string;
    readonly swatch?: string | null;
}

interface Props {
    visible: boolean;
    title: string;
    noneLabel?: string | null;
    choices: readonly PickChoice[];
    value: string;
    onPick: (value: string) => void;
    onClose: () => void;
}

// One group's options, on the page under the row that opened them. "Not set" clears the pick.
export function PickList({ visible, title, choices, value, onPick, onClose, noneLabel }: Props) {
    const all: readonly PickChoice[] = noneLabel === null ? choices : [{ value: '', label: noneLabel ?? t('oddlings.build.notSet') }, ...choices];
    return <OptionList title={title} visible={visible} onClose={onClose}>
        <OptionChoices label={title} value={value} choices={all} onPick={next => { onPick(next); onClose(); }} />
    </OptionList>;
}
