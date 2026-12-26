import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const uploads = readFileSync(new URL('../app/veyrnox/app/publish/DeviceUploads.js', import.meta.url), 'utf8');
const messages = readFileSync(new URL('../lib/i18n/messages/app/en/publish-uploads.mjs', import.meta.url), 'utf8');

test('Publish device files remain local until a separate private upload action', () => {
    assert.match(uploads, /app\.publish\.uploads\.transfer\.local/);
    assert.match(uploads, /app\.publish\.uploads\.transfer\.choose/);
    assert.match(uploads, /app\.publish\.uploads\.transfer\.start/);
    assert.match(messages, /Your current local selection is unchanged/);
    assert.match(uploads, /setConsent\(false\)/);
});

test('Publish exposes truthful transfer, retry and ready states inline', () => {
    for (const state of ['RESERVING · NOTHING UPLOADED', 'PRIVATE UPLOAD', 'UPLOADED · CHECKING', 'CLEANUP REQUESTED', 'READY · PRIVATE']) {
        assert.match(messages, new RegExp(state));
    }
    assert.match(uploads, /app\.publish\.uploads\.transfer\.measured/);
    assert.match(messages, /Retry private upload/);
    assert.match(messages, /Nothing is posted until you choose Post now or Schedule post/);
    assert.match(uploads, /data-testid="publish-upload-transfer"/);
});
