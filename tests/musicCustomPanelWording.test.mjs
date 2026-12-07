import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The panel beside the Custom form shows for instrumentals too, which need no declaration.
test('the Custom panel does not ask an instrumental for a lyrics declaration', async () => {
  const source = await readFile(new URL('../app/veyrnox/_components/music/MusicCreateResults.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /after attestation|until the ownership attestation/);
  assert.match(source, /unless the track is instrumental, your lyrics\. Lyrics need your ownership declaration/);
});
