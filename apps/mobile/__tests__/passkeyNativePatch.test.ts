import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// scripts/patch-passkeys-ios.mjs runs on postinstall. Without it iOS leads the
// sign-in sheet with a QR code instead of the passkeys already on the phone.
test('iOS passkey sign-in asks for the passkeys on the device, not a security key or QR code', () => {
    const source = readFileSync(resolve(
        __dirname,
        '../node_modules/react-native-passkeys/ios/ReactNativePasskeysModule.swift',
    ), 'utf8');
    const getFlow = source.slice(source.indexOf('AsyncFunction("get")'), source.indexOf('AsyncFunction("create")'));

    expect(getFlow).toContain('preparePlatformAssertionRequest');
    expect(getFlow).not.toContain('crossPlatformKeyAssertionRequest');
    expect(getFlow).not.toContain('prepareCrossPlatformAssertionRequest');
});
