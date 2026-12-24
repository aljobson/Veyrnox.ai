import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Generated songs are MP3 files with no length header. iOS then reports an indefinite length, so the player shows
// 0:00 and an empty bar. Asking for the precise length makes it read the real one. Videos carry their length in the
// file and are left as they are.
const original = `    super.init(url: url, options: Self.assetOptions(headers: videoSource.headers))
  }`;
const replacement = `    var options = Self.assetOptions(headers: videoSource.headers) ?? [:]
    if ["audio", "mp3"].contains(url.pathExtension.lowercased()) {
      options[AVURLAssetPreferPreciseDurationAndTimingKey] = true
    }
    super.init(url: url, options: options)
  }`;

const path = process.argv[2]
    ?? fileURLToPath(new URL('../node_modules/expo-video/ios/VideoAsset.swift', import.meta.url));
let source;
try {
    source = readFileSync(path, 'utf8');
} catch (err) {
    if (err?.code === 'ENOENT') process.exit(0); // not installed in this checkout
    throw err;
}
if (!source.includes(replacement)) {
    if (!source.includes(original)) {
        throw new Error('expo-video iOS source changed; review the song length patch');
    }
    writeFileSync(path, source.replace(original, replacement));
}
