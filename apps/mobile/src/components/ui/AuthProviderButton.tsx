import { rawText } from '../../lib/i18n/translate';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import * as Apple from 'expo-apple-authentication';
import { brandColors, ds, loginLook } from '../../theme';
import { t } from '../../lib/i18n';
import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';
import { themedStyles, useThemedStyles, useAppearance } from './AppearanceContext';
export type AuthProviderButtonProps = { provider: 'apple' | 'google' | 'email'; consent: boolean; busy: boolean; nativeAvailable?: boolean; onPress: () => void; label?: string; /** The login screen's pale buttons. Other screens keep the standard ones. */ look?: 'login'; /** Decoration before the words, login look only. */ mark?: ReactNode };
export function AuthProviderButton({ provider, consent, busy, nativeAvailable, onPress, label, look, mark }: AuthProviderButtonProps) {
    const s = useThemedStyles(sheets);
    const { scheme } = useAppearance();
    const blocked = !consent || busy;
    // VoiceOver says only "dimmed" for a disabled button; say why while the consent box is unticked.
    const hint = consent ? undefined : t('signIn.tickFirst');
    const press = () => {
        if (!consent || busy) return;
        onPress();
    };
    const title = label ?? t(provider === 'apple' ? 'authGate.continueWithApple' : provider === 'google' ? 'authGate.continueWithGoogle' : 'signIn.email');
    if (provider === 'apple' && nativeAvailable)
        return (
            <View
                pointerEvents={blocked ? 'none' : 'auto'}
                style={blocked ? (look ? s.loginOff : s.disabled) : undefined}
                accessible={blocked}
                accessibilityLabel={rawText(title)}
                accessibilityHint={hint && rawText(hint)}
                accessibilityRole="button"
                accessibilityState={{ disabled: blocked }}
            >
                <Apple.AppleAuthenticationButton
                    buttonType={Apple.AppleAuthenticationButtonType.CONTINUE}
                    buttonStyle={scheme === 'light' ? Apple.AppleAuthenticationButtonStyle.BLACK : Apple.AppleAuthenticationButtonStyle.WHITE}
                    cornerRadius={ds.radius.md}
                    style={s.native}
                    onPress={press}
                    accessibilityElementsHidden={blocked}
                    importantForAccessibility={blocked ? 'no-hide-descendants' : 'auto'}
                />
            </View>
        );
    if (look && provider !== 'apple')
        return (
            <Button label={title} variant="secondary" disabled={blocked} accessibilityHint={hint} onPress={press} style={[s.login, s[`${provider}Login`]]} disabledStyle={s[`${provider}LoginOff`]}>
                {provider === 'google' ? <View style={s.googleMark}><Icon name="googleG" size={20} /></View> : mark}
                <Text variant="bodyStrong" style={[s.loginText, blocked && s.loginWordsOff]}>{title}</Text>
            </Button>
        );
    return (
        <Button
            label={provider === 'apple' ? ` ${title}` : title}
            variant="secondary"
            icon={provider === 'google' ? 'googleG' : provider === 'email' ? 'envelope' : undefined}
            disabled={blocked}
            accessibilityHint={hint}
            onPress={press}
            style={provider === 'email' ? undefined : s[provider]}
            textStyle={provider === 'email' ? undefined : s[`${provider}Text`]}
            disabledStyle={look ? s.loginOff : undefined}
        />
    );
}
const sheets = themedStyles((_, __, scheme) => ({
    native: { height: 52, width: '100%' },
    disabled: { opacity: 0.4 },
    apple: { backgroundColor: brandColors.apple[scheme].fill },
    appleText: { color: brandColors.apple[scheme].text },
    google: { backgroundColor: brandColors.google[scheme].fill, borderColor: brandColors.google[scheme].border, borderWidth: 1 },
    googleText: { color: brandColors.google[scheme].text },
    login: { borderWidth: 1 },
    loginText: { color: loginLook.ink, textAlign: 'center' },
    loginOff: { opacity: loginLook.offOpacity },
    googleLogin: { backgroundColor: loginLook.google.fill, borderColor: loginLook.google.edge },
    emailLogin: { backgroundColor: loginLook.email.fill, borderColor: loginLook.email.edge },
    googleLoginOff: { opacity: 1, backgroundColor: loginLook.google.offFill, borderColor: loginLook.google.offEdge },
    emailLoginOff: { opacity: 1, backgroundColor: loginLook.email.offFill, borderColor: loginLook.email.offEdge },
    loginWordsOff: { opacity: loginLook.offWordsOpacity },
    googleMark: { width: 30, height: 30, borderRadius: ds.radius.pill, backgroundColor: loginLook.google.markFill, alignItems: 'center', justifyContent: 'center' },
}));
