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
  assert.doesNotMatch(library, /Add in Create|Add an owned MP3|recording in Create/);
  assert.match(legacyRoute, /permanentRedirect\('\/app\/music\/library'\)/);
});

test('Music keeps Song, AI Video, Music Studio and Library in its primary surfaces', async () => {
  const [shell, create, videoNew, creationTypes, labels] = await Promise.all([
    source('app/veyrnox/_components/music/MusicPreviewShell.jsx'),
    source('app/veyrnox/_components/music/MusicCreateStudio.jsx'),
    source('app/veyrnox/_components/music/video/VideoNew.jsx'),
    source('app/veyrnox/_components/music/MusicCreationTypeNav.jsx'),
    source('lib/i18n/messages/app/en/music-beat-polish.mjs'),
  ]);

  for (const key of ['app.create.workflow.song.label', 'app.music.video.new.title', 'app.music.beat.shell.editor', 'app.music.beat.ui.library']) assert.ok(shell.includes(`labelKey: '${key}'`));
  assert.match(labels, /"app\.music\.beat\.shell\.editor": "Music Studio"/);
  for (const label of ['Discover', 'Instruments', 'Playlists', 'Albums', 'Beats', 'Labs', 'Studio']) assert.doesNotMatch(shell, new RegExp(`label: '${label}'`));
  assert.match(shell, /if \(link\.videos\) return videosMode/);
  assert.match(shell, /if \(link\.editor\) return editorMode/);
  assert.match(shell, /if \(link\.library\) return !serverMode \|\| libraryMode/);
  // The Music rail already offers Song and AI Video, so the create pages do not repeat that choice.
  assert.doesNotMatch(create, /MusicCreationTypeNav/);
  assert.doesNotMatch(videoNew, /MusicCreationTypeNav/);
  assert.match(creationTypes, /app\.create\.workflow\.song\.label/);
  assert.match(creationTypes, /app\.music\.video\.new\.title/);
  assert.doesNotMatch(creationTypes, /Sound effect|voice|speech/i);
});
