import { File, Paths } from 'expo-file-system';
import { Asset } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { bindCacheUser, clearExportFiles, resetCacheUser, wipeCache } from '../src/lib/appCache';
import { exportReport } from '../src/lib/publishReports';
import { extensionFor, fileNameFor, saveOutput, shareOutput } from '../src/lib/output';

jest.mock('expo-media-library', () => ({ requestPermissionsAsync: jest.fn(async () => ({ granted: true })), Asset: { create: jest.fn(async () => undefined) } }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => undefined) }));

describe('output files', () => {
    test('picks the extension from the media type, defaulting to bin', () => {
        expect(extensionFor('image/png')).toBe('png');
        expect(extensionFor('image/jpeg')).toBe('jpg');
        expect(extensionFor('image/webp')).toBe('webp');
        expect(extensionFor('video/mp4')).toBe('mp4');
        expect(extensionFor('audio/mpeg')).toBe('mp3');
        expect(extensionFor('audio/wav')).toBe('wav');
        expect(extensionFor('application/x-weird')).toBe('bin');
    });

    test('names the file from the job id and never from the link', () => {
        expect(fileNameFor('8f1c2d3e-aaaa-bbbb-cccc-123456789abc', 'video/mp4')).toBe('veyrnox-8f1c2d3e.mp4');
        expect(fileNameFor('../../etc/passwd', 'image/png')).toBe('veyrnox-job.png');
    });
});

describe('shared and saved copies leave with the account', () => {
    const job = '8f1c2d3e-aaaa-bbbb-cccc-123456789abc';
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (_url, target) => { const file = target as File; if (!file.exists) file.create(); file.write('bytes'); return file; });
    });
    afterEach(() => jest.restoreAllMocks());

    test('clearing the export folder, as sign-out does, deletes them', async () => {
        await shareOutput('https://assets.example/a', job, 'video/mp4');
        await saveOutput('https://assets.example/a', job, 'image/png');
        const copies = [jest.mocked(Sharing.shareAsync).mock.calls[0][0], jest.mocked(Asset.create).mock.calls[0][0] as string].map(uri => new File(uri));
        expect(copies.map(file => file.exists)).toEqual([true, true]);
        clearExportFiles();
        expect(copies.map(file => file.exists)).toEqual([false, false]);
    });
    test('a Publish report goes to the same folder', async () => {
        const api = { stream: async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2]).buffer }) };
        const uri = await exportReport(api as any, job, 'pdf');
        expect(new File(uri).exists).toBe(true);
        expect(new File(Paths.cache, 'veyrnox-report-8f1c2d3e.pdf').exists).toBe(false);
        clearExportFiles();
        expect(new File(uri).exists).toBe(false);
    });
    test('a download that ends after sign-out is thrown away and never shared', async () => {
        await bindCacheUser('owner');
        jest.mocked(File.downloadFileAsync).mockImplementationOnce(async (_url, target) => {
            await wipeCache();
            const file = target as File; file.parentDirectory.create({ intermediates: true, idempotent: true }); file.create(); file.write('late');
            return file;
        });
        await expect(shareOutput('https://assets.example/a', job, 'video/mp4')).rejects.toThrow('account_changed');
        expect(new File(Paths.cache, 'veyrnox-export', 'veyrnox-8f1c2d3e.mp4').exists).toBe(false);
        expect(Sharing.shareAsync).not.toHaveBeenCalled();
        resetCacheUser();
    });
    test('copies an older build left in the cache folder go too, and nothing else there does', () => {
        const old = ['veyrnox-8f1c2d3e.mp4', 'veyrnox-8f1c2d3e-vocals.mp3', 'veyrnox-job.bin', 'veyrnox-report-8f1c2d3e.pdf'];
        const others = ['veyrnox-look-1-a.png', 'veyrnox-own-audio-8f1c2d3e.wav', 'beat-ai-1.audio', 'photo.png'];
        const files = (names: string[]) => names.map(name => new File(Paths.cache, name));
        files([...old, ...others]).forEach(file => { if (!file.exists) file.create(); });
        clearExportFiles();
        expect(files(old).map(file => file.exists)).toEqual(old.map(() => false));
        expect(files(others).map(file => file.exists)).toEqual(others.map(() => true));
        files(others).forEach(file => file.delete());
    });
});
