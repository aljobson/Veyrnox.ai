import { useState } from 'react';
import { View } from 'react-native';
import { setStringAsync } from 'expo-clipboard';
import { Button, Text, TextField } from '../ui';
import { t } from '../../lib/i18n';
import { musicLyricSelectionFits } from '../../lib/music/lyricAssistantHandoff';
import { MUSIC_LYRIC_ASSISTANT_REQUEST_MAX } from '../../lib/music/musicWriting';
import { LYRIC_LABELS, insertLyricsLabel, LyricsFocusEditor, type LyricSelection } from './LyricsFocusEditor';
export { insertLyricsLabel };
/** Writing tools. Edit selection only stages a Chat draft: nothing is sent or charged until the person presses Send in Chat. */
export type MusicLyricTools = { onEditSelection?: (selection: LyricSelection, request: string) => void; editDisabled?: boolean; onExpandStyle?: () => void };
export function MusicLyricsPanel({ value, max = 3000, onChange, instrumental = false, tools }: {
    value: string; max?: number; onChange?: (value: string) => void; instrumental?: boolean; tools?: MusicLyricTools;
}) {
    const [expanded, setExpanded] = useState(false);
    const [selection, setSelection] = useState<LyricSelection>();
    const [copyError, setCopyError] = useState(false);
    const [focusOpen, setFocusOpen] = useState(false);
    const [selectionOpen, setSelectionOpen] = useState(false);
    const [request, setRequest] = useState('');
    const [selectionError, setSelectionError] = useState<'selectLines' | 'selectionTooFar' | null>(null);
    if (!onChange) {
        if (instrumental || !value) return null;
        return <View>
            <Button variant="secondary" label={t('music.create.submittedLyrics')} onPress={() => setExpanded(!expanded)} />
            {expanded ? <><Text selectable>{value}</Text>
                <Button label={t('music.create.copy')} onPress={() => { void setStringAsync(value).then(() => setCopyError(false), () => setCopyError(true)); }} />
                {copyError ? <Text>{t('music.create.error')}</Text> : null}</> : null}
        </View>;
    }
    const onEditSelection = tools?.onEditSelection;
    function editSelection() {
        if (!onEditSelection) return;
        if (!selection || selection.end <= selection.start || !value.slice(selection.start, selection.end).trim()) { setSelectionError('selectLines'); return; }
        if (!musicLyricSelectionFits(value, selection)) { setSelectionError('selectionTooFar'); return; }
        setSelectionError(null);
        onEditSelection(selection, request);
    }
    return <View>
        <TextField label={t('music.create.lyrics')} multiline value={value} maxLength={max} onChangeText={onChange}
            selection={selection} onSelectionChange={event => setSelection(event.nativeEvent.selection)} />
        <Text>{t('music.create.counter', { count: value.length, max })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {LYRIC_LABELS.map(label => <Button key={label} variant="secondary" label={label} onPress={() => {
                const next = insertLyricsLabel(value, label, max, selection);
                if (next) { onChange(next.value); setSelection(next.selection); }
            }} />)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button variant="secondary" label={t('music.lyricTools.focus')} onPress={() => setFocusOpen(true)} />
            {onEditSelection ? <Button variant="secondary" label={t('music.lyricTools.editLines')} accessibilityState={{ expanded: selectionOpen }} disabled={tools?.editDisabled}
                onPress={() => setSelectionOpen(!selectionOpen)} /> : null}
            {tools?.onExpandStyle ? <Button variant="secondary" label={t('music.lyricTools.expandStyle')} onPress={tools.onExpandStyle} /> : null}
        </View>
        {onEditSelection && selectionOpen ? <View style={{ gap: 8 }}>
            <Text tone="secondary">{t('music.lyricTools.noAutoSend')}</Text>
            <TextField label={t('music.lyricTools.request')} multiline value={request} maxLength={MUSIC_LYRIC_ASSISTANT_REQUEST_MAX} onChangeText={setRequest} />
            {selectionError ? <Text tone="danger" accessibilityRole="alert">{t(selectionError === 'selectLines' ? 'music.lyricTools.selectLines' : 'music.lyricTools.selectionTooFar')}</Text> : null}
            <Button variant="secondary" label={t('music.lyricTools.editInChat')} disabled={!request.trim() || tools?.editDisabled} onPress={editSelection} />
        </View> : null}
        <LyricsFocusEditor open={focusOpen} onClose={() => setFocusOpen(false)} value={value} max={max} onChange={onChange}
            selection={selection} onSelectionChange={setSelection} />
    </View>;
}
