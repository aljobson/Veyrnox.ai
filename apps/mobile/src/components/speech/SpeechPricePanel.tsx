import { Button } from '../ui';
import { plural, t } from '../../lib/i18n';
import { shortfall } from '../../lib/lowBalance';
export function SpeechPricePanel({ price, payable, balance, disabled, busy, onGenerate, onCredits, audition }: {
    price: number; payable: number; balance: number | null; disabled: boolean; busy: boolean; onGenerate: () => void; onCredits: () => void;
    audition?: { count: number; unit: number; remaining: number | null };
}) {
    const missing = shortfall(balance, payable);
    const label = audition ? audition.count < 2 ? t('speech.audition.addOne')
        : audition.remaining !== null ? plural('create.composer.auditionRetryCost', audition.remaining, { credits: audition.remaining })
            : plural('create.composer.auditionGenerateCost', price, { count: audition.count, credits: price })
        : plural('speech.generate', price);
    return <Button label={label} loading={busy}
        disabled={disabled || busy || missing > 0} accessibilityState={{ busy, disabled: disabled || busy || missing > 0 }} onPress={onGenerate} />;
}
