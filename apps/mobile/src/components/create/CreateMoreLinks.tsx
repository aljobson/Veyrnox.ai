import { Card, Button, Text } from '../ui';
import { SectionLabel } from './SectionLabel';
import { t } from '../../lib/i18n';
import { kindOf, type CatalogModel } from '../../lib/media';

/** A model with one set length has no length chip, so More says what comes out, as on the website. */
export function FixedOutputCard({ model }: { model: CatalogModel }) {
    const kind = kindOf(model.modality), length = model.capabilities?.presentation?.fixedDurationLabel;
    if ((kind !== 'video' && kind !== 'audio') || !length) return null;
    return <Card style={{ gap: 8 }}>
        <SectionLabel accessibilityRole="header">{t('app.create.fixedOutput')}</SectionLabel>
        <Text variant="title3">{length}</Text>
        <Text variant="footnote" tone="secondary">{t('app.create.fixedOutputHelp')}</Text>
    </Card>;
}

/** Image models: the way into Oddling Studio, above the character choices. */
export function FictionalCreatorEntry({ onOpen }: { onOpen: () => void }) {
    return <Card style={{ gap: 8 }}>
        <Text variant="title3" accessibilityRole="header">{t('app.create.character.title')}</Text>
        <Button variant="tertiary" accessibilityRole="link" label={t('app.create.character.open')} onPress={onOpen} />
    </Card>;
}

/** Help with the words: two skills and the whole list. Each opens Chat, which has its own price. */
export function SkillLinks({ onWriter, onFix, onAll }: { onWriter: () => void; onFix: () => void; onAll: () => void }) {
    return <>
        <Text variant="footnote" tone="secondary">{t('app.create.feedbackIntro')}</Text>
        <Button variant="tertiary" accessibilityRole="link" onPress={onWriter} label={t('app.create.promptWriter')} />
        <Button variant="tertiary" accessibilityRole="link" onPress={onFix} label={t('create.workspace.fixPrompt')} />
        <Button variant="tertiary" accessibilityRole="link" onPress={onAll} label={t('chat.skills.title')} />
    </>;
}
