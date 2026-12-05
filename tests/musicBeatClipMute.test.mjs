import test from 'node:test';
import assert from 'node:assert/strict';
import { createBeat, validateBeat, upgradeBeatToV5 } from '../app/veyrnox/_lib/music/beat/beatDocument.mjs';
import { regionAudible, regionMuted, setRegionMute } from '../app/veyrnox/_lib/music/beat/beatRegionMute.mjs';
import { eventsAtStep } from '../app/veyrnox/_lib/music/beat/beatEvents.mjs';
import { midiNoteOnsInWindow } from '../app/veyrnox/_lib/music/beat/beatMidiWindow.mjs';
import { audioSegments } from '../app/veyrnox/_lib/music/beat/beatAudioSegments.mjs';
import { mixdownSources } from '../app/veyrnox/_lib/music/beat/beatMixdownSources.mjs';
import { exportAssetDocument } from '../app/veyrnox/_lib/music/beat/beatAssetAvailability.mjs';
import { usedAssets } from '../app/veyrnox/_lib/music/beat/beatAudioRules.mjs';
import { addAudioRegion } from '../app/veyrnox/_lib/music/beat/beatOps.mjs';
import { midiDoc } from './musicBeatMidiFixtures.mjs';
import { audioDoc, takeAsset } from './musicBeatAudioFixtures.mjs';

const ID = 'e40439d1-646a-4c11-9c12-69fa3a851234';
const v5 = (doc) => ({ ...structuredClone(doc), version: 5 });
const mute = (doc, trackIndex, regionIndex = 0) => { doc.tracks[trackIndex].regions[regionIndex].mute = true; return doc; };

test('the validator accepts mute: true on a version 5 region of every kind and nothing else', () => {
  for (const make of [() => createBeat({ id: ID }), () => midiDoc([[0, 240, 60, 100]]), () => audioDoc(takeAsset(2))]) {
    const base = v5(make());
    assert.equal(validateBeat(base).ok, true);
    const lastTrack = base.tracks.length - 1;
    assert.equal(validateBeat(mute(structuredClone(base), lastTrack)).ok, true, 'mute true');
    for (const bad of [false, 1, 'true', null]) {
      const doc = structuredClone(base); doc.tracks[lastTrack].regions[0].mute = bad;
      assert.equal(validateBeat(doc).ok, false, `mute ${bad} is invalid`);
    }
    const old = mute(structuredClone(base), lastTrack); old.version = 4;
    assert.equal(validateBeat(old).ok, false, 'mute on a version 4 document is invalid');
  }
});

test('regionAudible covers track mute, solo and region mute together', () => {
  const track = { mute: false, solo: false }, region = {};
  assert.equal(regionAudible(track, region), true);
  assert.equal(regionAudible(track, { mute: true }), false);
  assert.equal(regionAudible({ ...track, mute: true }, region), false);
  assert.equal(regionAudible(track, region, true), false);
  assert.equal(regionAudible({ ...track, solo: true }, region, true), true);
  assert.equal(regionMuted({ mute: false }), false);
});

test('a muted drum region is silent and its neighbour still sounds', () => {
  const doc = v5(createBeat({ id: ID }));
  const track = doc.tracks[0];
  track.regions = [{ id: 'r1', start: 0, length: 3840, offset: 0, pattern: 'A' }, { id: 'r2', start: 3840, length: 3840, offset: 0, pattern: 'A' }];
  assert.ok(eventsAtStep(doc, 0).length > 0);
  track.regions[0].mute = true;
  assert.equal(eventsAtStep(doc, 0).length, 0, 'muted region is silent');
  assert.ok(eventsAtStep(doc, 16).length > 0, 'neighbouring region still sounds');
  assert.ok(eventsAtStep(doc, 0, { includeMuted: true }).length > 0, 'includeMuted still reaches it');
});

test('a muted MIDI region produces no note onsets, and an unmuted one does', () => {
  const doc = v5(midiDoc([[0, 480, 60, 100], [960, 240, 62, 90]]));
  assert.ok(midiNoteOnsInWindow(doc, 0, 4).length > 0);
  mute(doc, 1);
  assert.equal(midiNoteOnsInWindow(doc, 0, 4).length, 0);
  assert.ok(midiNoteOnsInWindow(doc, 0, 4, { includeMuted: true }).length > 0);
});

test('a muted audio region yields no segments, no mixdown source and no export asset', () => {
  let doc = v5(audioDoc(takeAsset(2))); doc.tracks[1].regions[0].length = 8 * 960;
  doc = addAudioRegion(doc, takeAsset(2), 't2', 8 * 960 + 3840, 0);
  assert.ok(audioSegments(doc, 0, 4).length > 0);
  const [first] = doc.tracks[1].regions;
  mute(doc, 1, 0);
  assert.equal(audioSegments(doc, 0, 4).length, 0, 'muted region is silent');
  assert.ok(audioSegments(doc, 0, 4, { includeMuted: true }).length > 0);
  assert.equal(mixdownSources(doc).hasTakes, true, 'the second, unmuted region still contributes');
  assert.ok(exportAssetDocument(doc).tracks[1].regions.every((r) => r.id !== first.id));
  doc.tracks[1].regions = doc.tracks[1].regions.map((r) => ({ ...r, mute: true }));
  assert.equal(mixdownSources(doc).hasTakes, false);
});

test('setRegionMute is immutable, reversible, keeps the version and refuses version 4', () => {
  const doc = v5(createBeat({ id: ID }));
  const muted = setRegionMute(doc, 'r1', true, 5);
  assert.equal(doc.tracks[0].regions[0].mute, undefined, 'input is not changed');
  assert.equal(muted.tracks[0].regions[0].mute, true);
  assert.equal(muted.version, 5);
  assert.equal(validateBeat(muted).ok, true);
  const back = setRegionMute(muted, 'r1', false, 6);
  assert.equal(Object.hasOwn(back.tracks[0].regions[0], 'mute'), false, 'unmute deletes the key');
  assert.throws(() => setRegionMute(createBeat({ id: ID }), 'r1', true), /region_mute_requires_v5|requires/);
  assert.throws(() => setRegionMute(doc, 'nope', true), /region_not_found/);
  assert.throws(() => setRegionMute(doc, 'r1', 'yes'), /invalid_region_mute/);
  assert.equal(upgradeBeatToV5(createBeat({ id: ID })).version, 5);
});

test('a muted audio region does not count as a used asset, so it cannot block or inflate an export', () => {
  const doc = v5(audioDoc(takeAsset(2)));
  assert.ok(usedAssets(doc).length > 0);
  doc.tracks[1].regions = doc.tracks[1].regions.map((r) => ({ ...r, mute: true }));
  assert.deepEqual(usedAssets(doc), []);
});
