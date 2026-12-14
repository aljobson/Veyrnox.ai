import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { ComposerIconButton } from '../create/OptionChip';
import { OptionSheet } from '../create/OptionSheet';
import { Button, Text, TextField } from '../ui';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { musicLyricSelectionFits } from '../../lib/music/lyricAssistantHandoff';
import { MUSIC_LYRIC_ASSISTANT_REQUEST_MAX } from '../../lib/music/musicWriting';
import { LYRIC_LABELS, insertLyricsLabel, type LyricSelection } from './LyricsFocusEditor';

/** Writing tools. Both Chat tools only stage a Chat draft: nothing is sent or charged until the person presses Send in Chat. */
export type MusicLyricToolSet = {
    onEditSelection?: (selection: LyricSelection, request: string) => void;
    /** What the Chat sheet shows. It gets `close`, because opening Chat leaves this page. */
    coWrite?: (close: () => void) => ReactNode;
    editDisabled?: boolean;
    onExpandStyle?: () => void;
};
type Sheet = 'structure' | 'coWrite' | 'editLines' | null;

/** The row above the lyrics, in the website's order: structure, Chat, selected lines, full screen. */
export function MusicLyricTools({ value, max, onChange, selection, onSelectionChange, onFocus, tools }: {
    value: string; max: number; onChange: (value: string) => void; selection?: LyricSelection;
    onSelectionChange: (selection: LyricSelection) => void; onFocus: () => void; tools?: MusicLyricToolSet;
}) {
    const [sheet, setSheet] = useState<Sheet>(null);
    const [request, setRequest] = useState('');
    const [selectionError, setSelectionError] = useState<'selectLines' | 'selectionTooFar' | null>(null);
    const close = () => { setSheet(null); setSelectionError(null); };
    const onEditSelection = tools?.onEditSelection;
    function editSelection() {
        if (!onEditSelection) return;
        if (!selection || selection.end <= selection.start || !value.slice(selection.start, selection.end).trim()) { setSelectionError('selectLines'); return; }
        if (!musicLyricSelectionFits(value, selection)) { setSelectionError('selectionTooFar'); return; }
        close();
        onEditSelection(selection, request);
    }
    return <>
        <View accessibilityRole="toolbar" style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <ComposerIconButton icon="treeStructure" label={t('app.music.suno.structure')} onPress={() => setSheet('structure')} />
            <ComposerIconButton icon="chat" label={t('app.music.suno.coWrite')} disabled={!tools?.coWrite} onPress={() => setSheet('coWrite')} />
            <ComposerIconButton icon="textLines" label={t('music.lyricTools.editLines')} disabled={!onEditSelection || tools?.editDisabled} onPress={() => setSheet('editLines')} />
            <ComposerIconButton icon="expand" label={t('music.lyricTools.focus')} onPress={onFocus} />
            {tools?.onExpandStyle ? <ComposerIconButton icon="magicWand" label={t('music.lyricTools.expandStyle')} onPress={tools.onExpandStyle} /> : null}
        </View>
        <OptionSheet title={t('app.music.suno.structure')} visible={sheet === 'structure'} onClose={close}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm }}>
                {LYRIC_LABELS.map(label => <Button key={label} variant="secondary" label={label} onPress={() => {
                    const next = insertLyricsLabel(value, label, max, selection);
                    if (next) { onChange(next.value); onSelectionChange(next.selection); }
                    close();
                }} />)}
            </View>
        </OptionSheet>
        <OptionSheet title={t('app.music.suno.coWrite')} visible={sheet === 'coWrite' && !!tools?.coWrite} onClose={close}>{tools?.coWrite?.(close)}</OptionSheet>
        <OptionSheet title={t('music.lyricTools.editLines')} visible={sheet === 'editLines' && !!onEditSelection} onClose={close}>
            <Text tone="secondary">{t('music.lyricTools.noAutoSend')}</Text>
            <TextField label={t('music.lyricTools.request')} multiline value={request} maxLength={MUSIC_LYRIC_ASSISTANT_REQUEST_MAX} onChangeText={setRequest} />
            {selectionError ? <Text tone="danger" accessibilityRole="alert">{t(selectionError === 'selectLines' ? 'music.lyricTools.selectLines' : 'music.lyricTools.selectionTooFar')}</Text> : null}
            <Button variant="secondary" label={t('music.lyricTools.editInChat')} disabled={!request.trim() || tools?.editDisabled} onPress={editSelection} />
        </OptionSheet>
    </>;
}
