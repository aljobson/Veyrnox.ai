import { usePromptHeight } from '../ui/usePromptHeight';
import { isChatText } from '../../lib/chatLongText';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { starterModel } from '../../lib/createOptions';
import { promptHref } from '../../lib/explore';
import { t } from '../../lib/i18n';
import type { CatalogModel, Kind } from '../../lib/media';
import { ds } from '../../theme';
import { SONG_PROMPT_MAX } from '../../lib/music/createHandoff';
import { MUSIC_VIDEO_MODELS } from '../../lib/music/video/shared';
import type { CreateType } from '../create/CreateTypeTabs';
import { Button, Card, Chip, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import { PromptRing } from './PromptRing';

const CHOICES = [
    { type: 'image', chip: 'mediaKind.image', action: 'explore.makeImage' },
    { type: 'video', chip: 'mediaKind.video', action: 'explore.makeVideo' },
    { type: 'musicVideo', chip: 'explore.kind.musicVideo', action: 'create.goal.musicVideo', max: MUSIC_VIDEO_MODELS[0].promptMax },
    { type: 'song', chip: 'explore.kind.song', action: 'create.goal.song', max: SONG_PROMPT_MAX },
] as const satisfies readonly { type: CreateType; chip: string; action: string; max?: number }[];

// The home opens on a prompt box. It only hands the words to Create, which shows the price before anything is charged.
export function HomePrompt({ catalog, onStart }: { readonly catalog: readonly CatalogModel[] | null; onStart(): void }) {
    const styles = useThemedStyles(sheets);
    const router = useRouter();
    const [prompt, setPrompt] = useState('');
    const [focused, setFocused] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [type, setType] = useState<CreateType>('video');
    const choice = CHOICES.find((item) => item.type === type)!;
    const words = prompt.trim();
    const input = usePromptHeight(prompt, 72, 200);
    const invalidContent = !!words && !isChatText(words);
    const over = 'max' in choice ? Math.max(0, [...words].length - choice.max) : 0;

    function make() {
        // The home stays mounted under Create, so an open keyboard would still cover it on the way back.
        Keyboard.dismiss();
        if (type === 'song' || type === 'musicVideo') {
            onStart();
            router.push(type === 'song' ? { pathname: '/music/create', params: { templatePrompt: words } } : { pathname: '/music/videos/new', params: { idea: words } });
            return;
        }
        startModel(type);
    }

    function startModel(kind: Kind) {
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
                    style={input.style}
                    onContentSizeChange={input.onContentSizeChange}
                    textAlignVertical="top" scrollEnabled
                    error={invalidContent ? t('chat.composer.invalidContent') : false}
                    multiline
                    value={prompt}
                    onChangeText={setPrompt}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                />
                <View style={styles.choices}>
                    {CHOICES.map((item) => <Chip key={item.type} label={t(item.chip)} selected={item.type === type} onPress={() => { setType(item.type); setNote(null); }} />)}
                </View>
                {over ? <Text variant="footnote" tone="danger" accessibilityLiveRegion="polite">{t('facelessReel.over', { over })}</Text> : null}
                <Button variant="primary" size="md" label={t(choice.action)} disabled={!words || invalidContent || over > 0} onPress={make} />
                {note ? <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite">{note}</Text> : null}
            </Card>
        </PromptRing>
    );
}

const sheets = themedStyles(() => ({
    card: { gap: ds.space.md, padding: ds.space.md },
    choices: { flexDirection: 'row', flexWrap: 'wrap', columnGap: ds.space.sm },
}));
