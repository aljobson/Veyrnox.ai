import { SegmentedControl } from '../ui';
import { rawText, t } from '../../lib/i18n';

export type MusicMode = 'simple' | 'custom';
/** Describe the song, or write its lyrics. The words and icons are the website's, and both sides always stay in view. */
export function MusicModeSwitch({ mode, onChange }: { mode: MusicMode; onChange: (next: MusicMode) => void }) {
    return <SegmentedControl<MusicMode> look="create" testID="music-mode" accessibilityLabel={rawText(t('modelPage.fact.mode'))} value={mode}
        options={[
            { value: 'simple', label: t('music.create.describe'), icon: 'article' },
            { value: 'custom', label: t('music.create.lyrics'), icon: 'textLines' },
        ]}
        // Changing the mode clears a price and resets settings, so a tap on the side that is already on must do nothing.
        onChange={next => { if (next !== mode) onChange(next); }} />;
}
