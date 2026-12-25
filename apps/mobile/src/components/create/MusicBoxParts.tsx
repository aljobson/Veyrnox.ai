import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { requestCreateType } from '../../lib/createType';
import type { HandedType } from '../../lib/oneCreateBox';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { Button } from '../ui';
import { CreateTypeRow } from './CreateBox';
import type { CreateType } from './CreateTypeTabs';
import { OptionChip } from './OptionChip';
import { useHandedType } from './useHandedType';

const nothingToSave = async () => {};

/**
 * The four choices in the Song and Music Video box (ADR-0406). Every other choice takes the words along and takes the place of
 * this page, so pages do not pile up. Both pages keep their own form, so nothing has to be saved first.
 */
export function MusicTypeRow({ making, words }: { making: HandedType; words: string }) {
    const router = useRouter();
    const handed = useHandedType(nothingToSave, true);
    const open = (type: CreateType) => {
        handed.clear();
        if (type === 'song' || type === 'musicVideo') { void handed.hand(type, words); return; }
        requestCreateType(type, words.trim());
        router.dismissTo('/create');
    };
    return <><CreateTypeRow value={making} onChange={open} />{handed.notice(words)}</>;
}

/** The Music Studio is a place to go and not a choice, so in the one box it is a button beside the other ways to start. */
export function MusicStudioButton() {
    const router = useRouter();
    return <Button size="sm" variant="secondary" icon="pianoKeys" label={t('beat.title')} onPress={() => router.push('/beats')} />;
}

/** The files and links of a music page behind one chip. Once opened they stay mounted: closing the chip must not stop an upload. */
export function useBoxFiles(files: ReactNode, arrow = true) {
    const [open, setOpen] = useState(false), [seen, setSeen] = useState(false);
    return {
        chip: <OptionChip arrow={arrow} icon="paperclip" setting={t('create.workspace.references')} expanded={open} onPress={() => { setSeen(true); setOpen(!open); }} />,
        panel: seen ? <View testID="create-box-files" style={open ? { gap: ds.space.md } : { display: 'none' }}>{files}</View> : null,
    };
}
