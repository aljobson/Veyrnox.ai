import { bindCacheUser, resetCacheUser, userDocStorage } from '../../src/lib/appCache';
import { loadVideoWords, readVideoWords, saveVideoWords } from '../../src/lib/music/video/drafts';
import { ID } from '../fixtures/musicVideo';

// QA probe for MUSIC-VIDEO-FORM-01 A10. Unlike the suite's own mock, Directory.list() returns the files that exist, as the phone does.
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
    class File { uri: string; constructor(...parts: any[]) { this.uri = parts.map(p => p.uri ?? p).join('/'); } get name() { return this.uri.split('/').pop(); } get exists() { return mockFiles.has(this.uri); }
        create() {} async text() { return mockFiles.get(this.uri); } async write(v: string) { mockFiles.set(this.uri, v); } writeSync(v: string) { mockFiles.set(this.uri, v); } delete() { mockFiles.delete(this.uri); } }
    class Directory { uri: string; constructor(...parts: any[]) { this.uri = parts.map(p => p.uri ?? p).join('/'); } get exists() { return true; } create() {} delete() {}
        list() { return [...mockFiles.keys()].filter(k => k.startsWith(`${this.uri}/`)).map(k => new File(k)); } }
    return { Directory, File, Paths: { cache: 'cache', document: 'docs' } };
});
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 5)); };

test('QA W1: the prompt and character of a created video are still there after an app restart (A10)', async () => {
    const owner = 'words-owner';
    await bindCacheUser(owner);
    saveVideoWords(owner, ID(3), { prompt: 'Rain', character: 'A tall singer' }); await settle();
    expect(await userDocStorage.get(`music-video-words.${owner}`)).not.toBeNull();
    resetCacheUser(); await bindCacheUser(owner); // the restart
    await loadVideoWords(owner);
    expect(await userDocStorage.get(`music-video-words.${owner}`)).not.toBeNull();
    expect(readVideoWords(owner, ID(3))).toEqual({ prompt: 'Rain', character: 'A tall singer' });
    resetCacheUser(); await bindCacheUser('another-owner');
    expect(await userDocStorage.get(`music-video-words.${owner}`)).toBeNull();
});
