import { useState } from 'react';
import { Platform, View } from 'react-native';
import { setStringAsync } from 'expo-clipboard';
import { PromptBox } from '../create/PromptBox';
import { Button, Text } from '../ui';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { insertLyricsLabel, LyricsFocusEditor, type LyricSelection } from './LyricsFocusEditor';
import { MusicLyricTools, type MusicLyricToolSet } from './MusicLyricTools';
export { insertLyricsLabel };
/** The lyrics: tools above the box. Without `onChange` it only shows the words a song was made with. */
export function MusicLyricsPanel({ value, max = 3000, onChange, instrumental = false, tools, saved }: {
    value: string; max?: number; onChange?: (value: string) => void; instrumental?: boolean; tools?: MusicLyricToolSet; saved?: string;
}) {
    const [expanded, setExpanded] = useState(false);
    const [selection, setSelection] = useState<LyricSelection>();
    const [copyError, setCopyError] = useState(false);
    const [focusOpen, setFocusOpen] = useState(false);
    if (!onChange) {
        if (instrumental || !value) return null;
        return <View>
            <Button variant="secondary" label={t('music.create.submittedLyrics')} onPress={() => setExpanded(!expanded)} />
            {expanded ? <><Text selectable>{value}</Text>
                <Button label={t('music.create.copy')} onPress={() => { void setStringAsync(value).then(() => setCopyError(false), () => setCopyError(true)); }} />
                {copyError ? <Text>{t('music.create.error')}</Text> : null}</> : null}
        </View>;
    }
    return <View style={{ gap: ds.space.xs }}>
        <MusicLyricTools value={value} max={max} onChange={onChange} selection={selection} onSelectionChange={setSelection}
            onFocus={() => setFocusOpen(true)} tools={tools} />
        <PromptBox accessibilityLabel={t('music.create.lyrics')} placeholder={t('music.create.lyrics')} value={value} maxLength={max} onChangeText={onChange}
            style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }} saved={saved} counter={t('music.create.counter', { count: value.length, max })}
            selection={selection} onSelectionChange={event => setSelection(event.nativeEvent.selection)} />
        <LyricsFocusEditor open={focusOpen} onClose={() => setFocusOpen(false)} value={value} max={max} onChange={onChange}
            selection={selection} onSelectionChange={setSelection} />
    </View>;
}
