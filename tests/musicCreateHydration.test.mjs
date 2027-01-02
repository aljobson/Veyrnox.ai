// The server never knows who is signed in. When the browser's first drawing already does, React reports an error and
// draws the page again.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';

const firstDrawing = (signedIn) => {
  const f = fixture('en', '/app/music/create', { signedIn });
  const { MusicServerStudio } = f.load('app/veyrnox/_components/music/MusicServerStudio.jsx');
  return f.render(React.createElement(MusicServerStudio));
};

test('a signed-in browser first draws the music create page the server sent', () => {
  const server = firstDrawing(false);
  assert.ok(server.includes('song-workbench'));
  assert.equal(firstDrawing(true), server);
});
