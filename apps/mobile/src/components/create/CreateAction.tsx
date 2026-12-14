import { View } from 'react-native';
import { Button, Text } from '../ui';
import type { ButtonProps } from '../ui/Button';
import { t } from '../../lib/i18n';

/** The end of every Create form: the priced button and what happens if it fails. */
export function CreateAction({ action, refund = true }: { action: Omit<ButtonProps, 'look' | 'variant' | 'size'>; refund?: boolean }) {
    return <View>
        <Button {...action} look="create" />
        {refund ? <Text variant="caption" tone="tertiary" style={{ textAlign: 'center', marginTop: 8 }}>{t('create.workspace.refund')}</Text> : null}
    </View>;
}
