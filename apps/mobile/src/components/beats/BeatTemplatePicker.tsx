import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Text, themedStyles, useAppearance, useThemedStyles } from '../ui';
import { Icon } from '../ui/Icon';
import { BeatModal } from './BeatModal';
import { BEAT_TEMPLATES, type TemplateId } from '../../lib/beatNative/labs';
import { t } from '../../lib/i18n';
import { VIVID_HUES, ds, vividHue } from '../../theme';
import type { MenuIcon } from '../../lib/menuIcons';

const ICONS: Record<TemplateId, MenuIcon> = { hiphop: 'drum', lofi: 'moon', house: 'lightning', blank: 'plus' };

// Four clean icon tiles, two to a row, each in its own colour: the starting point is the icon, the name and one short line.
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
        <View style={s.grid}>
            {BEAT_TEMPLATES.map((item, index) => {
                const tone = vividHue(VIVID_HUES[index % VIVID_HUES.length], scheme), ink = scheme === 'dark' ? tone.glow : tone.fill;
                return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t(`beatLabs.template.${item.id}`)}
                    accessibilityHint={t(`beatLabs.template.${item.id}.description`)} accessibilityState={{ disabled: busy }}
                    disabled={busy} onPress={() => void pick(item.id)} style={[s.tile, busy && s.dim]}>
                    <View style={[s.badge, { borderColor: ink }]}><Icon name={ICONS[item.id]} size={28} tint={ink} /></View>
                    <Text variant="bodyStrong" style={s.name}>{t(`beatLabs.template.${item.id}`)}</Text>
                    <Text variant="footnote" tone="secondary" style={s.note}>{t(`beatLabs.template.${item.id}.description`)}</Text>
                </Pressable>;
            })}
        </View>
        {failed ? <Text accessibilityLiveRegion="polite">{t('beatLabs.createFailed')}</Text> : null}
        <Button variant="tertiary" label={t('beatLabs.cancel')} disabled={busy} onPress={onClose} />
    </BeatModal>;
}
const sheets = themedStyles((p) => ({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    tile: { width: '48.5%', minHeight: 150, alignItems: 'center', gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.surface },
    dim: { opacity: 0.5 },
    badge: { width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
    name: { textAlign: 'center' },
    note: { textAlign: 'center' },
}));
