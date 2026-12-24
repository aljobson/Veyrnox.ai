import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// scripts/patch-expo-video-ios.mjs runs on postinstall. Without it a generated song plays with a length of 0:00.
test('iOS reads the precise length of a sound file, and videos keep their own', () => {
    const source = readFileSync(resolve(__dirname, '../node_modules/expo-video/ios/VideoAsset.swift'), 'utf8');
    expect(source).toMatch(/if \["audio", "mp3"\]\.contains\(url\.pathExtension\.lowercased\(\)\) \{\s+options\[AVURLAssetPreferPreciseDurationAndTimingKey\] = true\s+\}\s+super\.init\(url: url, options: options\)/);
});
