import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { Button } from './Button';

// Keeps the finer print of a message one tap away on the same screen, closed until the person asks for it.
export function Details({ children }: { readonly children: ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <View style={{ gap: ds.space.sm }}>
            <Button
                variant="tertiary"
                size="sm"
                label={t(open ? 'common.hideDetails' : 'common.showDetails')}
                accessibilityState={{ expanded: open }}
                onPress={() => setOpen((value) => !value)}
                containerStyle={{ alignSelf: 'flex-start' }}
                style={{ paddingHorizontal: 0 }}
                textStyle={{ textDecorationLine: 'underline' }}
            />
            {open ? children : null}
        </View>
    );
}
