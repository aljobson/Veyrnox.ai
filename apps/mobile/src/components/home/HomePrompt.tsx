import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { starterModel } from '../../lib/createOptions';
import { promptHref } from '../../lib/explore';
import { t } from '../../lib/i18n';
import type { CatalogModel, Kind } from '../../lib/media';
import { ds } from '../../theme';
import { Button, Card, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import { PromptRing } from './PromptRing';

// The home opens on a prompt box. It only hands the words to Create, which shows the price before anything is charged.
export function HomePrompt({ catalog, onStart }: { readonly catalog: readonly CatalogModel[] | null; onStart(): void }) {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const [prompt, setPrompt] = useState('');
    const [focused, setFocused] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const empty = prompt.trim().length === 0;

    function make(kind: Kind) {
        const model = starterModel(catalog ?? [], kind);
        if (!model) { setNote(t('explore.noModel')); return; }
        setNote(null);
        onStart();
        router.push(promptHref(model.id, prompt));
    }

    return (
        <PromptRing active={focused}>
            <Card style={styles.card}>
                <TextField
                    accessibilityLabel={t('explore.promptPlaceholder')}
                    placeholder={t('explore.promptPlaceholder')}
                    style={styles.field}
                    multiline
                    value={prompt}
                    onChangeText={setPrompt}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                />
                <View style={styles.actions}>
                    <Button variant="secondary" size="md" label={t('explore.makeImage')} disabled={empty} onPress={() => make('image')} />
                    <Button variant="primary" size="md" label={t('explore.makeVideo')} disabled={empty} onPress={() => make('video')} />
                </View>
                {note ? <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
            </Card>
        </PromptRing>
    );
}

const sheets = themedStyles(() => ({
    card: { gap: ds.space.md, padding: ds.space.md },
    field: { minHeight: 72, textAlignVertical: 'top' },
    actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: ds.space.sm },
}));
