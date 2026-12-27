import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readBody, storableText } from '../lib/social/readBody.js';

const request = (value) => new Request('https://veyrnox.test/x', { method: 'POST', body: typeof value === 'string' ? value : JSON.stringify(value) });

test('returns ordinary text, emoji and other scripts unchanged', async () => {
    const body = { name: 'Café 👩‍👩‍👧 مرحبا\nline two', items: [{ label: '日本語' }], on: true, none: null, n: 3 };
    assert.deepEqual(await readBody(request(body)), body);
});

test('refuses text the database cannot hold, at any depth and in keys', async () => {
    for (const body of [{ name: 'a\u0000b' }, { items: [{ label: '\ud800' }] }, { ['k\u0000']: 1 }, ['\udc00'], 'null'.replace('null', '"\\u0000"')]) {
        await assert.rejects(readBody(request(body)), TypeError);
    }
});

test('still refuses malformed JSON', async () => {
    await assert.rejects(readBody(request('{')), SyntaxError);
});

test('the text check accepts whole emoji and refuses half of one', () => {
    assert.equal(storableText('👍'), true);
    assert.equal(storableText('👍'.slice(0, 1)), false);
});

test('every Publish route reads its body through the shared reader', () => {
    const files = execFileSync('git', ['ls-files', 'app/api/v1/social', 'app/api/publish'], { encoding: 'utf8' }).trim().split('\n').filter((file) => file.endsWith('route.js'));
    assert.ok(files.length > 40);
    const direct = [...files, 'lib/social/extendedConnect.js', 'lib/social/publishPlanApi.js']
        .filter((file) => /\b(?:req|(?:limited|limitedBody)\.request)\.json\(\)/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(direct, []);
});
