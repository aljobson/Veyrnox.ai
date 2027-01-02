import { Alert } from 'react-native';
import { confirmSignOut, phoneOnlyWorkWarning } from '../src/lib/confirmSignOut';
import { CATALOGS, t } from '../src/lib/i18n';

type Folder = { [name: string]: Folder | 'file' };
const mockKeys = jest.fn(async (): Promise<string[]> => []);
const mockDocuments = jest.fn((): Folder => ({}));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => undefined, subscribeCacheUser: () => () => {}, userDocStorage: { keys: () => mockKeys() } }));
jest.mock('expo-file-system', () => {
    class File { name: string; constructor(name: string) { this.name = name; } }
    class Directory {
        parent: Directory | null; name: string;
        constructor(parent: Directory | null, name: string) { this.parent = parent; this.name = name; }
        get entries(): Folder | undefined { return this.parent ? this.parent.entries?.[this.name] as Folder | undefined : mockDocuments(); }
        get exists() { return !!this.entries; }
        list() { return Object.entries(this.entries!).map(([name, entry]) => entry === 'file' ? new File(name) : new Directory(this, name)); }
    }
    return { File, Directory, Paths: { document: new Directory(null, 'Documents') } };
});
const owner = '11111111-1111-4111-8111-111111111111', video = 'l-22222222-2222-4222-8222-222222222222.mp4';
const editorFolder = (project: Folder, root = 'veyrnox-editor-media'): Folder => ({ [root]: { [owner]: { project } } });
let alert: jest.SpyInstance;
beforeEach(() => {
    mockKeys.mockReset().mockResolvedValue([]);
    mockDocuments.mockReset().mockReturnValue({});
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => alert.mockRestore());

test.each([
    `veyrnox:canvas:v2:${owner}`, `private-post-v1.${owner}.brand.draft`, `editor.draft.v1:${owner}`,
    `smart-cut.setup.v1:${owner}`, 'oddlings.v1', `instrument-takes.${owner}`, `song-idea-${owner}`, `music-video-draft.${owner}`, 'a-kind-added-later',
])('work kept in %s is named before sign-out deletes it', async key => {
    mockKeys.mockResolvedValue([key]);
    await confirmSignOut(jest.fn());
    expect(alert).toHaveBeenCalledWith(t('account.signOutConfirm'), t('account.signOutLoses'), expect.any(Array));
});

test.each([
    ['video', editorFolder({ [video]: 'file' })], ['font', editorFolder({ 'font.ttf': 'file' }, 'veyrnox-editor-fonts')],
])('an Editor %s on the phone is named before sign-out deletes it, with nothing else at risk', async (_, documents) => {
    mockDocuments.mockReturnValue(documents);
    await confirmSignOut(jest.fn());
    expect(alert).toHaveBeenCalledWith(t('account.signOutConfirm'), t('account.signOutLoses'), expect.any(Array));
});

test.each([
    ['was removed', {}], ['was only half copied', { [`${video}.pending`]: 'file' }],
    ['is a downloaded copy of one in the Library', { 'analysis-33333333-3333-4333-8333-333333333333.mp4': 'file' }],
] as [string, Folder][])('an Editor video that %s gives no warning, though records are still there', async (_, project) => {
    mockDocuments.mockReturnValue(editorFolder(project));
    mockKeys.mockResolvedValue([`editor-device-media.${owner}.project`, `editor-device-media-delete.${owner}.project`]);
    expect(await phoneOnlyWorkWarning()).toBeUndefined();
});

test.each([
    [[]], [[`editor.cloud-sync.v1:${owner}`]], [[`editor.cloud-sync.v2:${owner}.${owner}`]],
    [[`editor.export.preferences.v1:${owner}`, `editor.export.preferences.phone.v1:${owner}`, `editor-asset-packs.${owner}`, `editor-server-export.${owner}.project`, `veyrnox.audio.queue.v2.${owner}`, `music-order.${owner}.create`]],
])('settings and download records alone give no warning: %j', async keys => {
    mockKeys.mockResolvedValue(keys);
    expect(await phoneOnlyWorkWarning()).toBeUndefined();
});

test.each([
    ['saved work', () => mockKeys.mockRejectedValue(new Error('disk'))],
    ['Editor videos', () => mockDocuments.mockImplementation(() => { throw new Error('disk'); })],
])('it warns rather than staying silent when %s cannot be read', async (_, breakStorage) => {
    breakStorage();
    expect(await phoneOnlyWorkWarning()).toBe(t('account.signOutLoses'));
});

test.each([
    ['en', 'Editor', 'videos', 'Library'], ['es', 'editor', 'vídeos', 'Biblioteca'], ['zh', '编辑器', '视频', '素材库'],
    ['hi', 'एडिटर', 'वीडियो', 'लाइब्रेरी'], ['ar', 'المحرر', 'الفيديو', 'مكتبتك'], ['fr', 'éditeur', 'vidéos', 'bibliothèque'],
    ['pt', 'editor', 'vídeos', 'Biblioteca'], ['ru', 'редактор', 'видео', 'библиотек'], ['ja', 'エディター', '動画', 'ライブラリ'],
    ['de', 'Editor', 'Videos', 'Bibliothek'], ['ko', '편집기', '동영상', '라이브러리'],
] as const)('the %s warning names Editor videos, and the Library that sign-out leaves alone', (locale, ...words) => {
    for (const word of words) expect(CATALOGS[locale]?.['account.signOutLoses']).toContain(word);
});

test('a second press while the phone is being read does not stack two questions', async () => {
    const signOut = jest.fn(async () => {});
    await Promise.all([confirmSignOut(signOut), confirmSignOut(signOut)]);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
    alert.mock.calls[0][2].find((button: { style?: string }) => button.style === 'destructive').onPress();
    expect(signOut).toHaveBeenCalledTimes(1);
});
