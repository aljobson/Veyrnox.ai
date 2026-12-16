import { MusicCreateStudio } from '../../../_components/music/MusicCreateStudio';
import { getT } from '../../../../../lib/i18n/server';
import { musicSourcesEnabled, musicUiEnabled } from '../../../../../lib/musicBackend.js';
import { getMusicDiscoverSeed, normalizeMusicSampleMix } from '../../../../../lib/musicDiscover.js';
import { licensedTemplateFor } from '../../../../../lib/licensedTrackTemplates.js';
import { musicRuntimeFlag } from '../../../../../lib/musicRuntime.js';
import { musicDailyChallengeForId } from '../../../../../lib/musicDailyChallenge.js';

export async function generateMetadata() { const { t } = await getT(); return { title: t('music.meta.createPrivate') }; }

export default async function MusicCreatePage({ searchParams }) {
  const serverMode = musicUiEnabled();
  const params = await searchParams;
  const rawSample = params?.sample;
  const sampleId = Array.isArray(rawSample) ? rawSample[0] : rawSample;
  const sampleSeed = getMusicDiscoverSeed(sampleId);
  const rawTemplate = params?.template;
  // An explicit sample wins over a licensed template; an unknown id is ignored.
  const licensedTemplate = sampleSeed ? null : licensedTemplateFor(Array.isArray(rawTemplate) ? rawTemplate[0] : rawTemplate);
  const rawChallenge = Array.isArray(params?.challenge) ? params.challenge[0] : params?.challenge;
  const challengeSeed = !sampleSeed && !licensedTemplate && musicRuntimeFlag('dailyChallenge')
    ? musicDailyChallengeForId(rawChallenge)
    : null;
  const hasMix = ['tempo', 'drums', 'bass', 'melody'].some((key) => params?.[key] !== undefined);
  const sampleMix = hasMix ? normalizeMusicSampleMix({
    tempo: params?.tempo,
    drums: params?.drums,
    bass: params?.bass,
    melody: params?.melody,
  }) : null;
  const rawMode = Array.isArray(params?.mode) ? params.mode[0] : params?.mode;
  const initialMode = !challengeSeed && rawMode === 'custom' ? 'custom' : 'simple';
  return <MusicCreateStudio serverMode={serverMode} sourcesEnabled={serverMode && musicSourcesEnabled()} initialMode={initialMode} sampleSeed={sampleSeed} sampleMix={sampleMix} licensedTemplate={licensedTemplate} challengeSeed={challengeSeed} />;
}
