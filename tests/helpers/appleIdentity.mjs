import { generateKeyPairSync, sign } from 'node:crypto';
import { APP_ID } from '../../lib/mobileAppLinks.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = 'test-apple-key';
export const appleKeys = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }] };
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

export function idToken(sub, overrides = {}) {
    const header = encode({ alg: 'RS256', kid });
    const claims = encode({ iss: 'https://appleid.apple.com', aud: APP_ID, exp: Math.floor(Date.now() / 1000) + 300, sub, ...overrides });
    const input = `${header}.${claims}`;
    const signature = sign('sha256', Buffer.from(input), privateKey);
    return `${input}.${signature.toString('base64url')}`;
}
