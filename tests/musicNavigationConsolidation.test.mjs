import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const source = (path) => readFile(new URL(path, root), 'utf8');

test('workspace management is consolidated into Music Library', async () => {
  const [shell, libraryPage, library, legacyRoute] = await Promise.all([
    source('app/veyrnox/_components/music/MusicPreviewShell.jsx'),
    source('app/veyrnox/app/music/library/page.js'),
    source('app/veyrnox/_components/music/MusicServerLibrary.jsx'),
    source('app/veyrnox/app/music/workspaces/page.js'),
  ]);

  assert.doesNotMatch(shell, /label: 'Workspaces'/);
  assert.match(libraryPage, /collaborationEnabled=\{musicCollaborationEnabled\(\)\}/);
  assert.match(library, /collaborationEnabled \? <MusicWorkspaceCollaboration/);
  assert.doesNotMatch(library, /workspaceView/);
  assert.match(legacyRoute, /permanentRedirect\('\/app\/music\/library'\)/);
});

test('Music keeps only Song, AI Video and Library in its primary surfaces', async () => {
  const [shell, create, creationTypes] = await Promise.all([
    source('app/veyrnox/_components/music/MusicPreviewShell.jsx'),
    source('app/veyrnox/_components/music/MusicCreateStudio.jsx'),
    source('app/veyrnox/_components/music/MusicCreationTypeNav.jsx'),
  ]);

  for (const label of ['Make a Song', 'Make an AI Video', 'Library']) assert.match(shell, new RegExp(`label: '${label}'`));
  for (const label of ['Discover', 'Instruments', 'Playlists', 'Albums', 'Beats', 'Labs', 'Studio']) assert.doesNotMatch(shell, new RegExp(`label: '${label}'`));
  assert.doesNotMatch(shell, /if \(link\.videos\)|if \(link\.library\)/);
  assert.match(create, /MusicCreationTypeNav active="track"/);
  assert.match(creationTypes, /Choose a music workflow/);
  assert.match(creationTypes, /Make a Song/);
  assert.match(creationTypes, /Make an AI Video/);
  assert.doesNotMatch(creationTypes, /Sound effect|voice|speech/i);
});
