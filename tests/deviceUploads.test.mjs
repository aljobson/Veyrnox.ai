import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const uploads = readFileSync(new URL('../app/veyrnox/app/publish/DeviceUploads.js', import.meta.url), 'utf8');

test('Publish device files remain local until a separate private upload action', () => {
    assert.match(uploads, /LOCAL · NOT UPLOADED/);
    assert.match(uploads, /Choose from device/);
    assert.match(uploads, /Upload privately/);
    assert.match(uploads, /Your current local selection is unchanged/);
    assert.match(uploads, /setConsent\(false\)/);
});

test('Publish exposes truthful transfer, retry and ready states inline', () => {
    for (const state of ['RESERVING · NOTHING UPLOADED', 'PRIVATE UPLOAD', 'UPLOADED · CHECKING', 'CLEANUP REQUESTED', 'READY · PRIVATE']) {
        assert.match(uploads, new RegExp(state));
    }
    assert.match(uploads, /Measured upload progress/);
    assert.match(uploads, /Retry private upload/);
    assert.match(uploads, /Nothing is posted until you choose Post now or Schedule post/);
    assert.match(uploads, /data-testid="publish-upload-transfer"/);
});
