import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// expo-file-system builds its background URLSession off the main actor and reads a @MainActor list;
// iOS 27 traps on it (TestFlight build 79 crashes). Keep every UploadTask on a foreground session
// until the library fixes that. Trade-off: an upload stops if the app is suspended; the caller sees
// `upload_failed` and the user retries.
const files = ['src/lib/uploads.ts', 'src/lib/music/client.ts'];

describe('UploadTask session type', () => {
    it.each(files)('%s never asks for a background session', file => {
        const source = readFileSync(join(__dirname, '..', file), 'utf8');
        expect(source).toContain("sessionType: 'foreground'");
        expect(source).not.toMatch(/sessionType:\s*'background'/);
    });
});
