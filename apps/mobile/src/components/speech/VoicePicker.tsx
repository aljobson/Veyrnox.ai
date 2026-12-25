import { useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Icon, ListRow } from '../ui';
import { t } from '../../lib/i18n';
import { MAX_AUDITION_VOICES, speechContractFor, voiceGenderOptions } from '../../lib/speech/shared';
import { speechLayout } from './SpeechFields';
export function VoicePicker({ value, onChange, board, onToggle, onTest, modelId = 'minimax-speech-2.6-hd' }: {
    modelId?: string; value: string; onChange: (id: string) => void; board: readonly string[];
    onToggle: (id: string) => void; onTest: (id: string) => void;
}) {
    const contract = speechContractFor(modelId)!;
    const voices = contract.voices;
    const audition = modelId === 'minimax-speech-2.6-hd';
    const detail = (voice: typeof voices[number], separator = ' · ') => [voice.tone ? t(`speech.tone.${voice.tone}`) : '', t(`speech.gender.${voice.gender}`)].filter(Boolean).join(separator);
    const [gender, setGender] = useState('all');
    return <View style={speechLayout.section}>
        <View style={speechLayout.chips}>{['all', ...voiceGenderOptions(voices)].map(item => <Chip key={item} label={t(`speech.gender.${item}`)} selected={gender === item} onPress={() => setGender(item)} />)}</View>
            {voices.filter(item => gender === 'all' || item.gender === gender).map(item => {
                const selected = board.includes(item.id), disabled = !selected && board.length >= MAX_AUDITION_VOICES;
                return <View key={item.id} style={speechLayout.section}><ListRow title={item.label}
                subtitle={detail(item)} accessibilityLabel={`${item.label}, ${detail(item, ', ')}`}
                accessibilityRole="radio" accessibilityState={{ checked: value === item.id }} trailing={value === item.id ? <Icon name="check" /> : <View />}
                onPress={() => onChange(item.id)} />
                {audition && <><Button size="sm" variant="secondary" icon="listChecks"
                    label={t(selected ? 'speech.audition.remove' : 'speech.audition.add', { voice: item.label })}
                    disabled={disabled} accessibilityState={{ selected, disabled }} onPress={() => onToggle(item.id)} />
                <Button size="sm" variant="tertiary" icon="penNib" label={t('speech.audition.test')}
                    accessibilityLabel={t('speech.audition.testVoice', { voice: item.label })} accessibilityHint={t('speech.audition.testHint')}
                    onPress={() => onTest(item.id)} /></>}
            </View>; })}
    </View>;
}
