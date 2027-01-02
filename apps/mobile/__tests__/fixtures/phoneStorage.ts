// The phone's two stores, in memory. Like the real ones they outlive a closed screen, an app restart and a sign-out; only the app
// empties them. Use: jest.mock('expo-secure-store', () => require('./fixtures/phoneStorage').secureStore), and the same with
// 'expo-file-system' and fileSystem.
export const keychain = new Map<string, string>();
/** When the phone lets each item be read, as it was saved. */
export const accessible = new Map<string, unknown>();
export const files = new Map<string, string>();
export const broken = { read: false, write: false };
export function emptyPhone() { keychain.clear(); accessible.clear(); files.clear(); broken.read = false; broken.write = false; }

const check = (failing: boolean) => { if (failing) throw new Error('keychain unavailable'); };
const getItem = (key: string) => { check(broken.read); return keychain.get(key) ?? null; };
const setItem = (key: string, value: string, options?: { keychainAccessible?: unknown }) => {
    check(broken.write); keychain.set(key, value); accessible.set(key, options?.keychainAccessible);
};
export const secureStore = {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    getItem, setItem,
    getItemAsync: async (key: string) => getItem(key),
    setItemAsync: async (key: string, value: string) => setItem(key, value),
    deleteItemAsync: async (key: string) => { keychain.delete(key); },
};

type Part = string | { uri: string };
const pathOf = (parts: Part[]) => parts.map(part => typeof part === 'string' ? part : part.uri).join('/');
class Directory {
    uri: string;
    constructor(...parts: Part[]) { this.uri = pathOf(parts); }
    get exists() { return [...files.keys()].some(path => path.startsWith(`${this.uri}/`)); }
    create() { /* a folder is there as soon as a file is */ }
    delete() { for (const path of files.keys()) if (path.startsWith(`${this.uri}/`)) files.delete(path); }
    list() { return [...files.keys()].filter(path => path.startsWith(`${this.uri}/`)).map(path => new File(path)); }
}
class File {
    uri: string;
    constructor(...parts: Part[]) { this.uri = pathOf(parts); }
    get name() { return this.uri.slice(this.uri.lastIndexOf('/') + 1); }
    get exists() { return files.has(this.uri); }
    create() { files.set(this.uri, ''); }
    writeSync(value: string) { files.set(this.uri, value); }
    async write(value: string) { files.set(this.uri, value); }
    textSync() { return files.get(this.uri)!; }
    async text() { return files.get(this.uri)!; }
    delete() { files.delete(this.uri); }
}
export const fileSystem = { Directory, File, Paths: { document: new Directory('documents'), cache: new Directory('cache') } };
