'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AppNav } from '../NavBar';
import { Main } from '../Main';
import { MUSIC_PREVIEW_FLAG } from '../../_lib/music/previewStore';
import { useI18n } from '../../../../components/I18nProvider';
import { BrandName } from '../BrandName';
import { MusicPlayerProvider } from './MusicMiniPlayer';
import { MusicCreateIcon } from './MusicCreateIcon';

// The server page takes it from here: a client file it names itself is written into 135 route manifests (38 KiB).
export { MusicVideoLoader } from './video/MusicVideoLoader';

const LINKS = [
  { href: '/app/music/create', label: 'Create', key: 'create', icon: 'song' },
  { href: '/app/music/videos', label: 'Music video', key: 'videos', icon: 'video', videos: true },
  { href: '/app/music/discover', label: 'Discover', key: 'discover', icon: 'discover', discover: true },
  { href: '/app/music/instruments', label: 'Instruments', key: 'instruments', icon: 'instruments', discover: true },
  { href: '/app/music/library', label: 'Music Library', key: 'library', icon: 'library' },
  { href: '/app/music/playlists', label: 'Playlists', key: 'playlists', icon: 'playlists' },
  { href: '/app/music/albums', label: 'Albums', key: 'albums', icon: 'albums' },
  { href: '/app/music/beats', label: 'Beats', key: 'beats', icon: 'beats', beats: true },
  { href: '/app/music/labs', label: 'Labs', key: 'labs', icon: 'labs', labs: true },
  { href: '/app/music/studio', label: 'Studio', key: 'studio', icon: 'studio', studio: true },
];

const previewEvent = 'veyrnox:music-preview-gate';
const previewEnabled = () => {
  try { return process.env.NODE_ENV === 'development' && localStorage.getItem(MUSIC_PREVIEW_FLAG) === '1'; }
  catch { return false; }
};
const subscribePreview = (onChange) => {
  window.addEventListener('storage', onChange);
  window.addEventListener(previewEvent, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(previewEvent, onChange);
  };
};

export function MusicPreviewShell({ children, initialEnabled = false, serverMode = false, libraryMode = false, playlistsMode = false, albumsMode = false, studioMode = false, beatsMode = false, labsMode = false, videosMode = false }) {
  const pathname = usePathname().replace(/^\/veyrnox/, '');
  const { t } = useI18n();
  const shell = (key) => t(`app.music.beat.shell.${key}`);
  const [enabled, setEnabled] = useState(initialEnabled);

  useEffect(() => {
    if (serverMode) return undefined;
    return subscribePreview(() => setEnabled(previewEnabled()));
  }, [serverMode]);

  function enable() {
    try {
      localStorage.setItem(MUSIC_PREVIEW_FLAG, '1');
      document.cookie = `${MUSIC_PREVIEW_FLAG}=1; Path=/; Max-Age=86400; SameSite=Lax`;
      window.dispatchEvent(new Event(previewEvent));
    } catch {}
  }

  return (
    <MusicPlayerProvider>
    <div className="min-h-screen bg-vx-base text-vx-fg">
      <AppNav active="music" readAccount={false} />
      {!(serverMode || enabled) && /^\/app\/music\/videos\/[0-9a-f-]{36}$/i.test(pathname) ? (
        // A music video was paid for: its page stays reachable whatever is switched off.
        <Main>{children}</Main>
      ) : !(serverMode || enabled) ? (
        <Main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <section className="rounded-2xl border border-vx-border bg-vx-panel p-8 shadow-2xl">
            <p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-accent">Development preview</p>
            <h1 className="mt-3 font-vx text-4xl font-black tracking-tight">Music Studio is closed here.</h1>
            <p className="mt-4 max-w-2xl leading-7 text-vx-fg-body">
              This vertical slice uses browser-only mock credits and synthetic preview tones. It cannot spend real credits or contact a music provider.
            </p>
            {process.env.NODE_ENV === 'development' ? (
              <button type="button" onClick={enable} className="vx-press mt-6 min-h-12 rounded-full bg-vx-accent px-6 font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover">
                Enable local Music preview
              </button>
            ) : (
              <Link href="/app" className="mt-6 inline-flex min-h-12 items-center rounded-full border border-vx-border px-6 font-bold text-vx-fg-body hover:border-vx-accent hover:text-vx-fg">
                Back to Explore
              </Link>
            )}
          </section>
        </Main>
      ) : (
        <>
          <div className="border-b border-vx-border bg-vx-panel/80 backdrop-blur-xl">
            <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-4 py-2 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-vx-border bg-vx-base text-vx-accent"><MusicCreateIcon name="song" className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <p className="truncate font-vx text-base font-black tracking-tight"><BrandName>Veyrnox.ai Music</BrandName></p>
                  <p className="hidden truncate text-xs text-vx-fg-muted md:block">{shell(libraryMode ? 'subtitleLibrary' : serverMode ? 'subtitleServer' : 'subtitleLocal')}</p>
                </div>
              </div>
              <Link href="/app/credits" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-vx-border bg-vx-base px-3 text-xs font-bold text-vx-fg-body hover:border-vx-accent hover:text-vx-fg">
                <span className="h-2 w-2 rounded-full bg-vx-money" aria-hidden="true" /> Credits
              </Link>
            </div>
          </div>
          <div className="mx-auto grid min-h-[calc(100dvh-8rem)] max-w-[1600px] lg:grid-cols-[76px_minmax(0,1fr)]">
            <nav aria-label={shell('nav')} className="sticky top-0 z-20 flex max-w-full gap-1 overflow-x-auto border-b border-vx-border bg-vx-panel/95 p-2 text-sm font-bold backdrop-blur-xl lg:top-16 lg:h-[calc(100dvh-4rem)] lg:flex-col lg:border-b-0 lg:border-r lg:px-2 lg:py-4">
              {LINKS.filter((link) => {
                  if (link.beats) return beatsMode && !studioMode;
                  if (link.videos) return videosMode;
                  if (link.labs) return labsMode;
                  if (link.studio) return studioMode;
                  if (link.discover) return true;
                  if (link.href.endsWith('/playlists')) return playlistsMode;
                  if (link.href.endsWith('/albums')) return albumsMode;
                  return !serverMode || libraryMode || link.href.endsWith('/create');
              }).map((entry) => {
                  const link = entry.studio && beatsMode ? { ...entry, href: '/app/music/beats', label: 'Beats', key: 'beats', beats: true } : entry;
                  const active = pathname === link.href
                    || pathname.startsWith(`${link.href}/`)
                    || (link.key === 'create' && pathname === '/app/music/sounds')
                    || (link.href.includes('library') && pathname.includes('/songs/'));
                  const NavigationLink = (link.beats || link.studio) && !pathname.startsWith('/app/music/beats') ? 'a' : Link;
                  const label = link.videos ? t('app.music.video.title') : shell(link.key);
                  return (
                    <NavigationLink key={link.href} href={link.href} aria-current={active ? 'page' : undefined} aria-label={label} title={label} className={`vx-press group inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 lg:w-full lg:flex-col lg:gap-1 lg:px-1 lg:text-[10px] ${active ? 'bg-vx-accent/12 text-vx-accent ring-1 ring-inset ring-vx-accent/35' : 'text-vx-fg-muted hover:bg-vx-base hover:text-vx-fg'}`}>
                      <MusicCreateIcon name={link.icon} className="h-[18px] w-[18px]" />
                      <span className="max-w-16 truncate">{label}</span>
                    </NavigationLink>
                  );
              })}
            </nav>
            <Main className="min-w-0">{children}</Main>
          </div>
        </>
      )}
    </div>
    </MusicPlayerProvider>
  );
}
