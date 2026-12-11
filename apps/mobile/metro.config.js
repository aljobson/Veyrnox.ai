const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// The repo root holds the Next.js app's own node_modules (a different React).
// Prefer this app's copy so the bundle never picks up the web copy.
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
// Music Studio shares the pure beat document, render and validation modules
// with the web app. Keep the web app's own React/node_modules out of Metro.
config.watchFolders = [...new Set([
    ...(config.watchFolders || []),
    path.resolve(__dirname, '../../app/veyrnox/_lib'),
    path.resolve(__dirname, '../../lib'),
])];

// Native refuses the web-only Music asset source reached lazily by mixdown.
const webMixdown = path.resolve(__dirname, '../../app/veyrnox/_lib/music/beat/beatMixdown.js');
config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName === './beatAssets.js' && context.originModulePath === webMixdown) {
        return {
            type: 'sourceFile',
            filePath: path.resolve(__dirname, 'src/lib/beatNative/beatAssetsUnavailable.ts'),
        };
    }
    return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
