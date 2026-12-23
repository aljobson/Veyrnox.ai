import localFont from 'next/font/local';
import './veyrnox.css';
import './live-slider.css';
import { JobWatcher } from './_components/JobWatcher';
import { MusicWatcher } from './_components/MusicWatcher';
import { GenerationStatusBar } from './_components/GenerationStatusBar';
import { ReadyCelebration } from './_components/ReadyCelebration';
import { AccountBoundary } from './_components/AccountBoundary';
import { FirstRunFlagProvider, SharedNavProvider } from './_components/FirstRunFlag';
import { FirstRunSinceProvider } from './_components/FirstRunSince';
import { firstRunSince } from '../../lib/firstResult.js';
import { appRuntimeFlag } from '../../lib/appRuntime.js';
import { PublishFlagProvider } from './_components/PublishFlag';
import { EditorFlagProvider } from './_components/EditorFlag';
import { musicUiEnabled } from '../../lib/musicBackend.js';
import { ProjectsFlagProvider } from './_components/ProjectsFlag';
import { OddlingsPublicFlagProvider } from './_components/OddlingsPublicFlag';
import MascotAssistant from './_components/MascotAssistant';
import { HideWhileHardPaywall } from './_components/HideWhileHardPaywall';
import { publishEnabled, publishShellAvailable } from '../../lib/social/publishFeature.js';
import { oddlingsPublicEnabled } from './_lib/oddlingsPublicFlag';
import { MusicQueueProvider } from './_components/music/MusicQueue';
import { musicRailsEnabled } from '../../lib/musicRails.js';
import { musicRuntimeFlag } from '../../lib/musicRuntime.js';

// Self-hosted variable fonts (OFL, app/fonts); see app/layout.js.
const archivo = localFont({
  src: '../fonts/archivo-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-archivo',
  display: 'swap',
});

const jetbrains = localFont({
  src: '../fonts/jetbrains-mono-latin-wght-normal.woff2',
  weight: '100 800',
  variable: '--font-jetbrains',
  display: 'swap',
});

// No title/description here: the landing page is the site default, which
// app/layout.js already sets. Restating it would run it through the
// `%s — Veyrnox.ai` template and print the brand twice.

export default function VeyrnoxLayout({ children }) {
  return (
    <div className={`${archivo.variable} ${jetbrains.variable} vx-root font-vx bg-vx-base text-vx-fg min-h-dvh`}>
      <PublishFlagProvider enabled={publishEnabled()} pilot={publishShellAvailable() && !publishEnabled()}>
        <EditorFlagProvider enabled={process.env.EDITOR_TIMELINE_ENABLED === 'true'}>
          <ProjectsFlagProvider enabled={process.env.TENANT_PROJECTS_ENABLED === 'true'}>
            <OddlingsPublicFlagProvider enabled={oddlingsPublicEnabled()}>
              <FirstRunFlagProvider enabled={appRuntimeFlag('firstRun')}>
              <FirstRunSinceProvider since={firstRunSince()}>
              <SharedNavProvider enabled={appRuntimeFlag('sharedNav')} music={musicUiEnabled()}>
              <AccountBoundary>
                <MusicQueueProvider publicEnabled={musicRailsEnabled()} ownedEnabled={musicRuntimeFlag('persistentQueue')}>
                <ReadyCelebration />
                {children}
                <JobWatcher />
                <MusicWatcher />
                <GenerationStatusBar />
                <HideWhileHardPaywall><MascotAssistant /></HideWhileHardPaywall>
                </MusicQueueProvider>
              </AccountBoundary>
              </SharedNavProvider>
              </FirstRunSinceProvider>
              </FirstRunFlagProvider>
            </OddlingsPublicFlagProvider>
          </ProjectsFlagProvider>
        </EditorFlagProvider>
      </PublishFlagProvider>
    </div>
  );
}
