import { useState, type ComponentProps } from 'react';
import { View } from 'react-native';
import { plural, t } from '../../lib/i18n';
import { attachCapacity } from '../../lib/attachModel';
import type { CatalogModel } from '../../lib/media';
import { MAX_UNUSED_UPLOADS } from '../../lib/uploads';
import { AttachFromDevice } from '../AttachFromDevice';
import { Button, Text } from '../ui';

const MAX_REFERENCES = 12;

type Props = ComponentProps<typeof AttachFromDevice> & { readonly hasSlots: boolean };

// Models with their own file slots keep the multi-file picker one tap away; models without slots show it straight away.
// It stays mounted while collapsed so an upload in progress is not lost.
export function AttachMore({ hasSlots, ...attach }: Props) {
    const [open, setOpen] = useState(false);
    const shown = !hasSlots || open;
    return (
        <>
            {hasSlots ? <Button variant="tertiary" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)} label={t(open ? 'create.workspace.addSeveralHide' : 'create.workspace.addSeveral')} /> : null}
            <View style={shown ? undefined : { display: 'none' }}><AttachFromDevice {...attach} /></View>
        </>
    );
}

// States the limits up front: files per creation, and what an account can hold unused.
export function UploadLimitNote({ model }: { readonly model: CatalogModel }) {
    // The same numbers as the picker, and never more than one creation can take (web lib/multiReference.mjs).
    const count = Math.min(MAX_REFERENCES, Object.values(attachCapacity(model)).reduce((sum, n) => sum + n, 0));
    return <Text variant="caption" tone="tertiary">{plural('create.workspace.referencesLimit', count)}. {t('uploads.holdLimit', { max: MAX_UNUSED_UPLOADS })}</Text>;
}
