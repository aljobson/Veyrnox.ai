import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The panel beside the Custom form shows for instrumentals too, which need no declaration.
test('the Custom panel does not ask an instrumental for a lyrics declaration', async () => {
  const source = await readFile(new URL('../app/veyrnox/_components/music/MusicCreateResults.jsx', import.meta.url), 'utf8');
  const { default: en } = await import('../lib/i18n/messages/app/en/music-suno.mjs');
  // The wording now lives in the catalogue (L-5); the panel reads it by key.
  assert.match(source, /customReady \? t\('app\.music\.suno\.lyricsMode\.readyTitle'\)/);
  assert.match(source, /t\('app\.music\.suno\.lyricsMode\.readyBody'\)/);
  const copy = Object.entries(en).filter(([key]) => key.startsWith('app.music.suno.lyricsMode.')).map(([, value]) => value).join('\n');
  assert.doesNotMatch(source + copy, /after attestation|until the ownership attestation/);
  assert.match(en['app.music.suno.lyricsMode.readyBody'], /unless the track is instrumental, your lyrics\. Lyrics need your ownership declaration/);
});
