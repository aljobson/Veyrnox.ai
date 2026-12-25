import type { ApiClient } from '../../lib/api';
import { t } from '../../lib/i18n';
import type { MusicInspirationSource } from '../../lib/music';
import { capMusicTitle, isSunoModel, modelCounterLimit, songLanguageOverhead, sunoDescribeControls } from '../../lib/music/createForm';
import { replaceMusicStyleText, splitMusicStyleDirection } from '../../lib/music/musicStyleDirection';
import type { MusicEntitlements, MusicInputSnapshot, MusicModel } from '../../lib/music/types';
import { OptionList } from '../create/OptionList';
import { Text, TextField } from '../ui';
import { MusicAdvancedControls } from './MusicAdvancedControls';
import { MusicInspirationCard } from './MusicInspirationCard';
import { MusicNotice } from './MusicNotice';
import { MusicSmartDirectionControls, type MusicSmartDirection } from './MusicSmartDirectionControls';
import { MusicSunoControls } from './MusicSunoControls';

/** Everything that shapes the sound, behind the Style chip. The length, the version, the singing and the rights have a place of their own. */
export function MusicStyleList({ visible, onClose, api, input, model, entitlements, sources, direction, directionError, onDirection, onChange }: {
    visible: boolean; onClose: () => void; api: ApiClient; input: MusicInputSnapshot; model?: MusicModel; entitlements: MusicEntitlements;
    sources: MusicInspirationSource[]; direction: MusicSmartDirection; directionError: string;
    onDirection: (next: MusicSmartDirection) => void; onChange: (patch: Partial<MusicInputSnapshot>) => void;
}) {
    const suno = isSunoModel(model), describe = sunoDescribeControls(input, model), simple = input.mode === 'simple';
    const langOverhead = songLanguageOverhead(entitlements, input.songLanguage, input.instrumental, true);
    const stylesMax = Math.min(500, entitlements.custom_drafts.styles_max);
    const title = (value: string) => suno ? capMusicTitle(value, (model && modelCounterLimit(model, 'title')) ?? 80, true)
        : capMusicTitle(value, Math.min(80, entitlements.custom_drafts.title_max), false);
    return <OptionList title={t('music.create.suno.style')} visible={visible} onClose={onClose} stays>
        {directionError ? <MusicNotice message={directionError} /> : null}
        {simple && sources.length ? <MusicInspirationCard api={api} sources={sources}
            onApply={prompt => onChange({ prompt: prompt.slice(0, model ? modelCounterLimit(model, 'prompt') ?? 500 : 500) })} /> : null}
        {!simple && !suno ? <TextField label={t('music.create.styles')} value={splitMusicStyleDirection(input.styles).text} maxLength={stylesMax}
            onChangeText={text => onChange({ styles: replaceMusicStyleText(input.styles, text, stylesMax) })} /> : null}
        <MusicSmartDirectionControls value={direction} onChange={onDirection} voiceLocked={model?.controls.instrumental === 'required'} />
        {!simple && suno && model ? <MusicSunoControls input={input} model={model} rights={false} onChange={onChange} onRights={() => undefined}
            styleOverhead={langOverhead} showVocalGender={false} showLyrics={false} showModel={false} showDuration={false} showRights={false} /> : null}
        {!suno || describe.title ? <TextField label={t('music.create.songTitle')} value={input.title} onChangeText={value => onChange({ title: title(value) })} /> : null}
        {simple && suno && !describe.title ? <Text variant="footnote" tone="secondary">{t('app.music.suno.describeVocalControls')}</Text> : null}
        {simple && !suno && model ? <MusicAdvancedControls input={input} controls={model.controls} onChange={onChange} /> : null}
    </OptionList>;
}
