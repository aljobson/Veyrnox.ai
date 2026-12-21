// AES-256-GCM for SoundCloud sign-in data at rest. Every value is bound to the row it belongs to (the "additional data" of
// AES-GCM), so a value copied to another row, user, environment or token kind cannot be opened. The key has its own Worker
// secret, SOUNDCLOUD_TOKEN_ENCRYPTION_KEY, and is never shared with the social networks. Web Crypto only.
const IV_BYTES = 12;
export const SOUNDCLOUD_KEY_VERSION = 1;

/** The 32 key bytes, or null when the secret is missing or malformed. */
export function soundcloudKey(env = process.env) {
  const encoded = env.SOUNDCLOUD_TOKEN_ENCRYPTION_KEY || '';
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  const raw = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  return raw.length === 32 ? raw : null;
}

const importKey = raw => crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

function binding(parts) {
  if (!Array.isArray(parts) || parts.length < 4 || parts.some(part => part === undefined || part === null || part === '')) throw new Error('binding_incomplete');
  return new TextEncoder().encode(JSON.stringify(parts.map(String)));
}

export const tokenBinding = ({ env, workspaceId, userId, subject, generation, revision, kind }) => [env, workspaceId, userId, 'soundcloud', subject, generation, revision, kind];
export const verifierBinding = ({ env, workspaceId, userId, session, channel, stateHex }) => [env, workspaceId, userId, 'soundcloud', session, channel, stateHex, 'pkce_verifier'];

export const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
/** Bytes as the "\x.." text the database expects for a bytea argument. */
export const bytea = bytes => `\\x${toHex(bytes)}`;

function fromHex(value) {
  const hex = typeof value === 'string' && value.startsWith('\\x') ? value.slice(2) : value;
  if (typeof hex !== 'string' || hex.length % 2 || !/^[0-9a-f]+$/i.test(hex)) throw new Error('invalid_ciphertext');
  return Uint8Array.from(hex.match(/../g), pair => Number.parseInt(pair, 16));
}

/** IV followed by ciphertext and tag, as a bytea literal. */
export async function seal(plaintext, parts, key) {
  if (typeof plaintext !== 'string' || !plaintext) throw new Error('empty_plaintext');
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: binding(parts) }, await importKey(key), new TextEncoder().encode(plaintext)));
  return `\\x${toHex(iv)}${toHex(body)}`;
}

/** Throws when the value was changed or belongs to another row. */
export async function open(value, parts, key) {
  const bytes = fromHex(value);
  if (bytes.length <= IV_BYTES) throw new Error('invalid_ciphertext');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, IV_BYTES), additionalData: binding(parts) }, await importKey(key), bytes.slice(IV_BYTES)));
}
