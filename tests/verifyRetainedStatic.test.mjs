import test from 'node:test';
import assert from 'node:assert/strict';
import { retainedAssetPath, verifyRetainedStaticAssets } from '../scripts/verify-retained-static.mjs';

const manifest = { assets: [
    '/_next/static/chunks/a.js?dpl=4ea1c29afa614c24e47a88a68219fda02cdf5ad8',
] };

test('retained asset paths ignore the deployment query and stay under the static root', () => {
    assert.equal(retainedAssetPath(manifest.assets[0], '/tmp/static'), '/tmp/static/chunks/a.js');
    for (const unsafe of [
        'https://example.com/_next/static/a.js',
        '/_next/static/../secret',
        '/_next/static/%2e%2e/secret',
        '/_next/static/chunks\\a.js',
    ]) {
        assert.throws(() => retainedAssetPath(unsafe, '/tmp/static'), /Invalid static asset path/);
    }
});

test('an external live build is covered only by byte-identical retained files', async () => {
    const common = {
        readLocal: async () => Buffer.from('same bytes'),
        fetchAsset: async () => Buffer.from('same bytes'),
    };
    assert.deepEqual(await verifyRetainedStaticAssets(manifest, '/tmp/static', common), { verified: 1 });

    await assert.rejects(
        verifyRetainedStaticAssets(manifest, '/tmp/static', {
            ...common,
            fetchAsset: async () => Buffer.from('different bytes'),
        }),
        /retained bytes differ from production/,
    );
    await assert.rejects(
        verifyRetainedStaticAssets(manifest, '/tmp/static', {
            ...common,
            readLocal: async () => { const error = new Error('missing'); error.code = 'ENOENT'; throw error; },
        }),
        /retained file could not be read \(ENOENT\)/,
    );
});

test('empty and malformed manifests fail closed', async () => {
    await assert.rejects(verifyRetainedStaticAssets({}, '/tmp/static'), /must contain an assets array/);
    await assert.rejects(verifyRetainedStaticAssets({ assets: [] }, '/tmp/static'), /contains no assets/);
});
