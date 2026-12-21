import { randomUUID } from 'expo-crypto';
import { Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { KeyboardFormScrollView } from '../../components/KeyboardFormScrollView';
import { KeyboardScreen } from '../../components/KeyboardScreen';
import { Button, Text, TextField, themedStyles, useThemedStyles } from '../../components/ui';
import { SUPPORT_EMAIL } from '../../lib/account';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';

export default function RequestFeature() {
    const { api } = useAuth();
    const styles = useThemedStyles(sheets);
    const [idea, setIdea] = useState('');
    const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
    const [mailFailed, setMailFailed] = useState(false);
    const busy = useRef(false);
    const attempt = useRef<{ body: string; key: string } | null>(null);
    const body = idea.trim();
    const title = t('menu.requestFeature');

    async function send() {
        if (!body || busy.current || state === 'sent') return;
        busy.current = true;
        setState('sending');
        try {
            // Reuse the key if a response was lost. An edited request is a new submission.
            if (attempt.current?.body !== body) attempt.current = { body, key: randomUUID() };
            const result = await api.request<{ ok: boolean }>('/api/v1/support/tickets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.current.key },
                body: JSON.stringify({ category: 'other', subject: title, body }),
            });
            setState(result?.ok === true ? 'sent' : 'error');
        } catch {
            setState('error');
        } finally {
            busy.current = false;
        }
    }

    async function email() {
        try {
            await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`);
        } catch {
            setMailFailed(true);
        }
    }

    return (
        <KeyboardScreen style={styles.screen}>
            <Stack.Screen options={{ title }} />
            <KeyboardFormScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                {state === 'sent' ? <Text accessibilityRole="alert">{t('app.smartCut.feedback.thanks')}</Text> : <>
                    <TextField label={t('menu.featurePrompt')} multiline maxLength={1000} style={styles.input}
                        value={idea} editable={state !== 'sending'} onChangeText={value => {
                            setIdea(value);
                            setState('idle');
                            setMailFailed(false);
                        }} />
                    <Button label={t(state === 'sending' ? 'app.smartCut.feedback.sending' : 'app.smartCut.feedback.send')}
                        disabled={!body} loading={state === 'sending'} onPress={() => void send()} />
                    {state === 'error' ? <>
                        <Text accessibilityRole="alert" tone="danger">{t('app.smartCut.feedback.error')}</Text>
                        <Button variant="secondary" label={t('help.emailsupport', { value1: SUPPORT_EMAIL })} onPress={() => void email()} />
                        {mailFailed ? <Text selectable accessibilityRole="alert">{t('common.error')} {SUPPORT_EMAIL}</Text> : null}
                    </> : null}
                </>}
            </KeyboardFormScrollView>
        </KeyboardScreen>
    );
}

const sheets = themedStyles(p => ({
    screen: { backgroundColor: p.bg },
    content: { padding: ds.space.gutter, gap: ds.space.md },
    input: { minHeight: 120, textAlignVertical: 'top' },
}));
