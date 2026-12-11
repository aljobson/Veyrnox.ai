import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Text, themedStyles, useAppearance, useThemedStyles } from '../ui';
import { Icon } from '../ui/Icon';
import { ListRow } from '../ui/ListRow';
import { BeatModal } from './BeatModal';
import { BEAT_TEMPLATES, type TemplateId } from '../../lib/beatNative/labs';
import { t } from '../../lib/i18n';
import { VIVID_HUES, vividHue } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';

const ICONS: Record<TemplateId, MenuIcon> = { hiphop: 'drum', lofi: 'moon', house: 'lightning', blank: 'plus' };

// Four compact rows, each with a small icon in its own colour, the name and one short line.
export function BeatTemplatePicker({ onPick, onClose }: { onPick(id: TemplateId): Promise<void>; onClose(): void }) {
    const locked = useRef(false), s = useThemedStyles(sheets), { scheme } = useAppearance();
    const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
    async function pick(id: TemplateId) {
        if (locked.current) return;
        locked.current = true; setBusy(true); setFailed(false);
        try { await onPick(id); } catch { setFailed(true); }
        finally { locked.current = false; setBusy(false); }
    }
    return <BeatModal title={t('beatLabs.templates')} onClose={() => { if (!locked.current) onClose(); }}>
        <View>
            {BEAT_TEMPLATES.map((item, index) => {
                const tone = vividHue(VIVID_HUES[index % VIVID_HUES.length], scheme), ink = scheme === 'dark' ? tone.glow : tone.fill;
                return <ListRow key={item.id} accessibilityLabel={t(`beatLabs.template.${item.id}`)}
                    accessibilityHint={t(`beatLabs.template.${item.id}.description`)} accessibilityState={{ disabled: busy }}
                    disabled={busy} onPress={() => void pick(item.id)} style={busy ? s.dim : undefined}
                    leading={<Icon name={ICONS[item.id]} size={20} tint={ink} />}
                    title={t(`beatLabs.template.${item.id}`)} subtitle={t(`beatLabs.template.${item.id}.description`)} />;
            })}
        </View>
        {failed ? <Text accessibilityLiveRegion="polite">{t('beatLabs.createFailed')}</Text> : null}
        <Button variant="tertiary" label={t('beatLabs.cancel')} disabled={busy} onPress={onClose} />
    </BeatModal>;
}
const sheets = themedStyles(() => ({
    dim: { opacity: 0.5 },
}));
