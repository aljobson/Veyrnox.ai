import localFont from 'next/font/local';
import { archivo } from '../siteFonts';
import './veyrnox.css';
import './live-slider.css';
import {
  JobWatcher, MusicWatcher, GenerationStatusBar, ReadyCelebration,
  AccountBoundary, FirstRunFlagProvider, SharedNavProvider, FirstRunSinceProvider,
  PublishFlagProvider, EditorFlagProvider, ProjectsFlagProvider, OddlingsPublicFlagProvider, HideWhileHardPaywall,
} from './_components/LayoutClient';
import { firstRunSince } from '../../lib/firstResult.js';
import { appRuntimeFlag } from '../../lib/appRuntime.js';
import { musicUiEnabled } from '../../lib/musicBackend.js';
import { REFERRAL_PROGRAM_TERMS, referralProgramOpen } from '../../lib/referralProgram.js';
import MascotAssistant from './_components/MascotAssistant';
import { publishEnabled, publishShellAvailable } from '../../lib/social/publishFeature.js';
import { oddlingsPublicEnabled } from './_lib/oddlingsPublicFlag';
import { MusicQueueProvider } from './_components/music/MusicQueue';
import { musicRailsEnabled } from '../../lib/musicRails.js';
import { musicRuntimeFlag } from '../../lib/musicRuntime.js';

// Self-hosted variable font (OFL, app/fonts); see app/layout.js.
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
              <SharedNavProvider enabled={appRuntimeFlag('sharedNav')} music={musicUiEnabled()} refer={referralProgramOpen() ? REFERRAL_PROGRAM_TERMS.steps.at(-1).percent : 0}>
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
