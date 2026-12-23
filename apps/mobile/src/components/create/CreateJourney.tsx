import { View } from 'react-native';
import { ds } from '../../theme';
import { plural, rawText, t } from '../../lib/i18n';
import { JOURNEY_STEPS, type Blocker, type JourneyStep } from '../../lib/createJourney';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';

/** The website's line of seven steps. VoiceOver hears it as one sentence: the step the person is on. */
export function CreateJourneyRail({ step }: { step: JourneyStep }) {
    const s = useThemedStyles(sheets);
    const at = JOURNEY_STEPS.indexOf(step);
    const now = t(`app.create.journey.${step}`), help = t(`app.create.journey.${step}Help`);
    return <View testID="create-journey" accessible accessibilityRole="progressbar" accessibilityLabel={rawText(`${t('app.create.journey.aria')}: ${now}. ${help}`)}
        accessibilityValue={{ min: 0, max: JOURNEY_STEPS.length, now: at + 1 }} style={s.rail}>
        <Text variant="micro" tone="secondary">{t('app.create.journey.eyebrow')}</Text>
        <Text variant="caption" tone="secondary"><Text variant="caption" style={s.strong}>{now}</Text>{` · ${help}`}</Text>
        <View style={s.steps}>
            {JOURNEY_STEPS.map((id, index) => <View key={id} testID={`create-step-${id}`} style={[s.step, index === at ? s.current : index < at ? s.done : null]}>
                {index < at ? <Icon name="check" size={16} /> : <Text variant="micro" tone={index === at ? 'accent' : 'secondary'} maxFontSizeMultiplier={1}>{String(index + 1).padStart(2, '0')}</Text>}
                {/* Seven names share one line, so they shrink to fit; the step in use is written in full above. */}
                <Text variant="micro" tone={index <= at ? 'primary' : 'secondary'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1}>{t(`app.create.journey.${id}`)}</Text>
            </View>)}
        </View>
    </View>;
}

/** What the form still needs before the price can be checked, as on the website. */
export function CreateReadiness({ blockers }: { blockers: readonly Blocker[] }) {
    const s = useThemedStyles(sheets);
    const line = (blocker: Blocker) => 'input' in blocker ? t(blocker.key, { input: t(`app.create.readiness.${blocker.input}`) })
        : 'slot' in blocker ? t(blocker.key, { slot: blocker.slot }) : t(blocker.key);
    return <View testID="create-readiness" accessibilityLabel={t('app.create.readiness.aria')} style={s.panel}>
        <Text variant="micro">{blockers.length ? plural('app.create.readiness.pending', blockers.length) : t('app.create.readiness.ready')}</Text>
        <Text variant="caption" tone="secondary">{t(blockers.length ? 'app.create.readiness.pendingHelp' : 'app.create.readiness.readyHelp')}</Text>
        {blockers.map(blocker => <Text key={blocker.id} variant="caption" tone="secondary">{rawText(`• ${line(blocker)}`)}</Text>)}
    </View>;
}
const sheets = themedStyles(p => ({
    rail: { gap: ds.space.xs, borderTopWidth: 1, borderBottomWidth: 1, borderColor: p.borderSubtle, paddingVertical: ds.space.sm },
    strong: { fontWeight: '700' },
    steps: { flexDirection: 'row', gap: ds.space.xs, marginTop: ds.space.xs },
    step: { flex: 1, minWidth: 0, borderTopWidth: 2, borderTopColor: p.borderSubtle, paddingTop: ds.space.xs },
    current: { borderTopColor: p.accent }, done: { borderTopColor: p.textTertiary },
    panel: { gap: ds.space.xs, padding: ds.space.md, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: ds.radius.md, backgroundColor: p.bgElevated1 },
}));
