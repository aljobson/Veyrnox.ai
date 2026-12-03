import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// react-native-passkeys 0.4.2 puts a security-key request next to the platform
// request in every sign-in. iOS then leads with "scan a QR code" instead of the
// passkeys already on the phone. Sign-in here uses discoverable passkeys that
// live on the device (iCloud Keychain), so ask for those only. Registration is
// untouched.
const original = `            let crossPlatformKeyAssertionRequest = prepareCrossPlatformAssertionRequest(
                challenge: challengeData, request: request)
            let platformKeyAssertionRequest = try preparePlatformAssertionRequest(
                challenge: challengeData, request: request)

            let authController = ASAuthorizationController(authorizationRequests: [
                platformKeyAssertionRequest, crossPlatformKeyAssertionRequest,
            ])`;
const replacement = `            let platformKeyAssertionRequest = try preparePlatformAssertionRequest(
                challenge: challengeData, request: request)

            // Platform passkeys only: a security-key request makes iOS lead with a QR code.
            let authController = ASAuthorizationController(authorizationRequests: [
                platformKeyAssertionRequest
            ])`;

const path = process.argv[2]
    ?? fileURLToPath(new URL('../node_modules/react-native-passkeys/ios/ReactNativePasskeysModule.swift', import.meta.url));
let source;
try {
    source = readFileSync(path, 'utf8');
} catch (err) {
    if (err?.code === 'ENOENT') process.exit(0); // not installed in this checkout
    throw err;
}
if (!source.includes(replacement)) {
    if (!source.includes(original)) {
        throw new Error('react-native-passkeys iOS source changed; review the sign-in patch');
    }
    writeFileSync(path, source.replace(original, replacement));
}
