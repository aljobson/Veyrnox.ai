import appJson from '../app.json';

const MICROPHONE_USAGE = 'Veyrnox.ai uses the microphone only when you choose to record a voiceover, a beat take, or audio for editable captions.';

// Store-review facts that live in app.json (ADR-0127). A change here should be deliberate.
const expo = appJson.expo;
const manifest = expo.ios.privacyManifests;

describe('iOS privacy manifest', () => {
    test('declares no tracking', () => {
        expect(manifest.NSPrivacyTracking).toBe(false);
        expect(manifest.NSPrivacyTrackingDomains).toEqual([]);
        for (const t of manifest.NSPrivacyCollectedDataTypes) expect(t.NSPrivacyCollectedDataTypeTracking).toBe(false);
    });

    test('lists the four required-reason categories Expo and React Native use, each with a reason', () => {
        const byType = Object.fromEntries(manifest.NSPrivacyAccessedAPITypes.map((a) => [a.NSPrivacyAccessedAPIType, a.NSPrivacyAccessedAPITypeReasons]));
        expect(Object.keys(byType).sort()).toEqual([
            'NSPrivacyAccessedAPICategoryDiskSpace',
            'NSPrivacyAccessedAPICategoryFileTimestamp',
            'NSPrivacyAccessedAPICategorySystemBootTime',
            'NSPrivacyAccessedAPICategoryUserDefaults',
        ]);
        for (const reasons of Object.values(byType)) expect(reasons.length).toBeGreaterThan(0);
    });

    test('collected data matches the store checklist: account, content and purchases linked, crash data not', () => {
        const linked = Object.fromEntries(manifest.NSPrivacyCollectedDataTypes.map((t) => [t.NSPrivacyCollectedDataType, t.NSPrivacyCollectedDataTypeLinked]));
        expect(linked).toEqual({
            NSPrivacyCollectedDataTypeEmailAddress: true,
            NSPrivacyCollectedDataTypeUserID: true,
            NSPrivacyCollectedDataTypeDeviceID: true,
            NSPrivacyCollectedDataTypePurchaseHistory: true,
            NSPrivacyCollectedDataTypeOtherUserContent: true,
            NSPrivacyCollectedDataTypePhotosorVideos: true,
            NSPrivacyCollectedDataTypeAudioData: true,
            NSPrivacyCollectedDataTypeProductInteraction: true,
            NSPrivacyCollectedDataTypeCrashData: false,
        });
    });

    // ADR-0271: with consent, the app sends screen names and events to PostHog under the account id.
    test('optional usage analytics is declared for the events and the id they carry, and nothing else', () => {
        const analytics = manifest.NSPrivacyCollectedDataTypes
            .filter((t) => t.NSPrivacyCollectedDataTypePurposes.includes('NSPrivacyCollectedDataTypePurposeAnalytics'))
            .map((t) => t.NSPrivacyCollectedDataType);
        expect(analytics.sort()).toEqual(['NSPrivacyCollectedDataTypeProductInteraction', 'NSPrivacyCollectedDataTypeUserID']);
    });
});

describe('permissions', () => {
    const plugin = (name: string) => (expo.plugins as unknown[]).find((p) => p === name || (Array.isArray(p) && p[0] === name));

    test('Publish camera and photo wording is explicit; microphone names every recording purpose; Face ID remains off', () => {
        expect(plugin('expo-image-picker')).toEqual(['expo-image-picker', { cameraPermission: 'Veyrnox.ai uses the camera when you take a photo to post with Publish.', photosPermission: 'Veyrnox.ai reads the photo or video you choose, to use as a starting point for a creation or to post with Publish.', microphonePermission: MICROPHONE_USAGE }]);
        expect(plugin('expo-secure-store')).toEqual(['expo-secure-store', { faceIDPermission: false }]);
    });

    test('voiceover microphone is iOS only without background audio', () => {
        expect(plugin('expo-audio')).toEqual(['expo-audio', { microphonePermission: MICROPHONE_USAGE, recordAudioAndroid: false, enableBackgroundRecording: false, enableBackgroundPlayback: false }]);
        expect(expo.android.blockedPermissions).toEqual(['android.permission.RECORD_AUDIO']);
    });

    test('the native beat audio plugin allows iOS background audio, preserves every microphone purpose, and never asks for Android recording', () => {
        const entry = plugin('react-native-audio-api') as [string, Record<string, unknown>];
        expect(entry[1].iosBackgroundMode).toBe(true);
        expect(entry[1].iosMicrophonePermission).toBe(MICROPHONE_USAGE);
        expect(entry[1].androidPermissions).not.toContain('android.permission.RECORD_AUDIO');
        // It writes the same iOS key as expo-image-picker and expo-audio, so it must come last to be the one that sticks.
        expect((expo.plugins as unknown[]).at(-1)).toBe(entry);
    });

    test('no other usage strings are set by hand', () => {
        expect(Object.keys(expo.ios.infoPlist)).toEqual(['ITSAppUsesNonExemptEncryption', 'UIViewControllerBasedStatusBarAppearance', 'CFBundleName', 'SKIncludeConsumableInAppPurchaseHistory', 'UISupportedInterfaceOrientations']);
        // The failed-pack check reads finished credit-pack payments from Apple; without this key they are left out (ADR-0108).
        expect(expo.ios.infoPlist.SKIncludeConsumableInAppPurchaseHistory).toBe(true);
    });

    test('the status bar style is the app\'s own, not the system appearance', () => {
        // With view-controller-based appearance on, iOS ignores expo-status-bar and follows system dark mode, which
        // turned the clock and battery white on a light app.
        expect(expo.ios.infoPlist.UIViewControllerBasedStatusBarAppearance).toBe(false);
    });

    test('iOS names the app Veyrnox.ai in its own prompts, not the dot-less project name', () => {
        expect(expo.ios.infoPlist.CFBundleName).toBe(expo.name);
        expect(expo.ios.infoPlist.CFBundleName.length).toBeLessThanOrEqual(15);
    });
});

test('passkey relying parties are associated without extra native permissions or plugin', () => {
    expect(expo.ios.associatedDomains).toEqual([
        'applinks:veyrnox.ai',
        'webcredentials:veyrnox.ai',
        'webcredentials:veyrnox-ai-staging.al-jobson.workers.dev',
    ]);
    expect(expo.plugins).not.toContain('react-native-passkeys');
});

test('Music links have verified HTTPS Android filters and the existing iOS associated domain', () => {
    expect(expo.ios.associatedDomains).toContain('applinks:veyrnox.ai');
    for (const prefix of ['/music/tracks/', '/music/creators/', '/listen/']) {
        expect(expo.android.intentFilters.some(filter => filter.autoVerify && filter.data.some(data =>
            data.scheme === 'https' && data.host === 'veyrnox.ai' && data.pathPrefix === prefix))).toBe(true);
    }
});
