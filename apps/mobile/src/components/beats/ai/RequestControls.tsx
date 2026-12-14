import { Alert } from 'react-native';
import { Button, Text } from '../../ui';
import { t } from '../../../lib/i18n';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import type { Receipt, ReceiptRequest, View } from '../../../lib/beatAi/request';
import { QuoteCard } from './QuoteCard';
export function confirmDiscard(action: () => void) {
    Alert.alert(t('beatAi.discard'), t('beatAi.discardBody'), [
        { text: t('beatAi.cancel'), style: 'cancel' }, { text: t('beatAi.discard'), style: 'destructive', onPress: action },
    ]);
}
export function RequestControls<R extends Receipt>({ request, view, elapsed, offline, disabled = false, subject }: { request: ReceiptRequest<R>; view: View<R>; elapsed: number; offline: boolean; disabled?: boolean; subject?: string }) {
    // Each message is spoken once when it arrives, on both systems. The seconds are never spoken.
    const original = view.noticeKey === 'beatAi.original', quote = view.record && !original ? null : view.quote;
    useAnnouncement(quote ? [original ? t('beatAi.original') : '', subject, t('beatAi.priceValue', { credits: quote.total_credits }),
        t('beatAi.balance', { balance: quote.balance, after: quote.balance_after }), quote.affordable ? '' : t('beatAi.notEnough')].filter(Boolean).join('. ') : null,
    { everywhere: true, onMount: true });
    useAnnouncement([view.pricing ? t('beatAi.pricing') : '', view.noticeKey && !original ? t(view.noticeKey) : '', ...view.messages.map(key => t(key))].filter(Boolean).join(' ') || null, { everywhere: true });
    const offlineText = offline && view.error !== 'beatAi.offline' ? t('beatAi.offline') : '';
    useAnnouncement(offlineText || null, { everywhere: true });
    return <>
        {view.quote ? <>
            <QuoteCard quote={view.quote} original={!!view.record && !view.record.requestId} subject={subject} />
            <Button label={t(view.record?.requestId ? 'beatAi.check' : view.record ? 'beatAi.retry' : 'beatAi.send')}
                disabled={disabled || view.busy || offline || !view.quote.affordable} onPress={() => void request.send()} />
            {!view.record ? <Button variant="secondary" label={t('beatAi.change')} disabled={disabled || view.busy} onPress={request.reset} /> : null}
        </> : null}
        {view.record ? <Button label={t('beatAi.discard')} disabled={disabled || view.busy} onPress={() => confirmDiscard(() => void request.discard())} /> : null}
        {view.pricing ? <Text>{t('beatAi.pricing')}</Text> : null}
        {view.record && (view.busy || view.record.requestId) ? <Text>{t('beatAi.elapsed', { seconds: elapsed })}</Text> : null}
        {view.noticeKey ? <Text>{t(view.noticeKey)}</Text> : null}
        {view.messages.map((key, index) => <Text key={`${key}.${index}`}>{t(key)}</Text>)}
        {offlineText ? <Text>{offlineText}</Text> : null}
        {view.error ? <Text accessibilityRole="alert" tone="danger">{t(view.error, view.errorParams)}</Text> : null}
        <Text variant="footnote">{t('beatAi.library')}</Text>
    </>;
}
