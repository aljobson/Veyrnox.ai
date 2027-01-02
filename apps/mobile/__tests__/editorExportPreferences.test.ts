import { createMemoryStorage } from '../src/lib/cache';
import { DEFAULT_EDITOR_SERVER_EXPORT_RESOLUTION, readEditorExportResolution, readPhoneExportResolution, writeEditorExportResolution,
    writePhoneExportResolution } from '../src/lib/editorExportPreferences';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';

test('mobile export resolution is account-scoped, validated and durable', async () => {
    const storage = createMemoryStorage();
    expect(await readEditorExportResolution(storage, A)).toBe(DEFAULT_EDITOR_SERVER_EXPORT_RESOLUTION);
    expect(await writeEditorExportResolution('2160p', storage, A, () => A)).toBe(true);
    expect(await readEditorExportResolution(storage, A)).toBe('2160p');
    expect(await readEditorExportResolution(storage, B)).toBe(DEFAULT_EDITOR_SERVER_EXPORT_RESOLUTION);
});

test('mobile export preferences fail closed when malformed', async () => {
    const storage = createMemoryStorage();
    await storage.set(`editor.export.preferences.v1:${A}`, JSON.stringify({ owner: A, resolution: '8k' }));
    expect(await readEditorExportResolution(storage, A)).toBe(DEFAULT_EDITOR_SERVER_EXPORT_RESOLUTION);
    expect(await storage.get(`editor.export.preferences.v1:${A}`)).toBeNull();
});

test('the size for an export on the phone is kept per account, apart from the cloud size', async () => {
    const storage = createMemoryStorage();
    expect(await readPhoneExportResolution(storage, A)).toBeNull();
    expect(await writePhoneExportResolution('4k', storage, A, () => A)).toBe(true);
    expect(await readPhoneExportResolution(storage, A)).toBe('4k');
    expect(await readPhoneExportResolution(storage, B)).toBeNull();
    expect(await readEditorExportResolution(storage, A)).toBe(DEFAULT_EDITOR_SERVER_EXPORT_RESOLUTION);
});

test('a phone size that cannot be used is dropped, and nothing is kept after the account changed', async () => {
    const storage = createMemoryStorage();
    await writePhoneExportResolution('1080p', storage, A, () => B);
    expect(await readPhoneExportResolution(storage, A)).toBeNull();
    await writePhoneExportResolution('2160p' as never, storage, A, () => A);
    expect(await readPhoneExportResolution(storage, A)).toBeNull();
});
