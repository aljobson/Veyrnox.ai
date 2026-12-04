#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_BASE_URL = 'https://veyrnox.ai';
const TIMEOUT_MS = 20_000;
const STATIC_PREFIX = '/_next/static/';

export function retainedAssetPath(asset, staticRoot) {
    if (typeof asset !== 'string' || !asset.startsWith(STATIC_PREFIX) || /[\s\\#]/.test(asset)) {
        throw new Error(`Invalid static asset path: ${JSON.stringify(asset)}`);
    }
    const parsed = new URL(asset, DEFAULT_BASE_URL);
    const relative = parsed.pathname.slice(STATIC_PREFIX.length);
    if (parsed.origin !== DEFAULT_BASE_URL || !parsed.pathname.startsWith(STATIC_PREFIX)
        || !relative || /%(?:2e|2f|5c)/i.test(relative)
        || relative.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
        throw new Error(`Invalid static asset path: ${JSON.stringify(asset)}`);
    }
    return join(staticRoot, ...relative.split('/'));
}

async function fetchProductionAsset(baseUrl, asset) {
    const response = await fetch(new URL(asset, baseUrl), {
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(`production returned status ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
}

export async function verifyRetainedStaticAssets(manifest, staticRoot, {
    baseUrl = DEFAULT_BASE_URL,
    fetchAsset = fetchProductionAsset,
    readLocal = readFile,
} = {}) {
    if (!manifest || !Array.isArray(manifest.assets)) {
        throw new Error('Static asset manifest must contain an assets array.');
    }
    const assets = [...new Set(manifest.assets)];
    if (assets.length === 0) throw new Error('Static asset manifest contains no assets to verify.');

    const problems = [];
    for (const asset of assets) {
        let local;
        try {
            local = await readLocal(retainedAssetPath(asset, staticRoot));
        } catch (error) {
            problems.push(`${asset}: retained file could not be read (${error.code || error.message})`);
            continue;
        }
        try {
            const production = await fetchAsset(baseUrl, asset);
            if (!Buffer.from(local).equals(Buffer.from(production))) {
                problems.push(`${asset}: retained bytes differ from production`);
            }
        } catch (error) {
            problems.push(`${asset}: ${error.message}`);
        }
    }
    if (problems.length > 0) {
        throw new Error(`Retained static proof failed for ${problems.length} asset(s):\n- ${problems.join('\n- ')}`);
    }
    return { verified: assets.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [manifestPath, staticRoot] = process.argv.slice(2);
    try {
        if (!manifestPath || !staticRoot) throw new Error('Manifest and retained static directory are required.');
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        const result = await verifyRetainedStaticAssets(manifest, staticRoot);
        console.log(`Verified ${result.verified} retained static asset(s) byte-for-byte against production.`);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
