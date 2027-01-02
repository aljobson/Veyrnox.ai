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
import { useOneCreateBox } from '../OneCreateBoxFlag';

// The server page takes it from here: a client file it names itself is written into 135 route manifests (38 KiB).
export { MusicVideoLoader } from './video/MusicVideoLoader';
export { MusicPageMissing } from './video/MusicVideoLoader';

const LINKS = [
  { href: '/app/music/create', labelKey: 'app.create.workflow.song.label', key: 'create', icon: 'song' },
  { href: '/app/music/videos/new', labelKey: 'app.music.video.new.title', key: 'videos', icon: 'video', videos: true },
  { href: '/app/music/beats', labelKey: 'app.music.beat.shell.editor', key: 'editor', icon: 'studio', editor: true },
  { href: '/app/music/library', labelKey: 'app.music.beat.shell.library', key: 'library', icon: 'library', library: true },
];

// The pages the one Create box is drawn on (ADR-0406): its own choices replace the first two links here.
const BOX_PAGES = new Set(['/app/music/create', '/app/music/videos/new']);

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

export function MusicPreviewShell({ children, initialEnabled = false, serverMode = false, libraryMode = false, videosMode = false, editorMode = false }) {
  const pathname = usePathname().replace(/^\/veyrnox/, '');
  const { t } = useI18n();
  const shell = (key) => t(`app.music.beat.shell.${key}`);
  const [enabled, setEnabled] = useState(initialEnabled);
  const boxed = useOneCreateBox() && BOX_PAGES.has(pathname);
  const links = LINKS.filter((link) => {
    if (boxed && BOX_PAGES.has(link.href)) return false;
    if (link.videos) return videosMode;
    if (link.editor) return editorMode;
    if (link.library) return !serverMode || libraryMode;
    return true;
  });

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
      <AppNav active="music" readAccount={serverMode} />
      {!(serverMode || enabled) && /^\/app\/music\/videos\/[0-9a-f-]{36}$/i.test(pathname) ? (
        // A music video was paid for: its page stays reachable whatever is switched off.
        <Main>{children}</Main>
      ) : !(serverMode || enabled) ? (
        <Main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <section className="rounded-2xl border border-vx-border bg-vx-panel p-8 shadow-2xl">
            <p className="text-sm font-semibold text-vx-accent">Development preview</p>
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
      ) : boxed ? (
        <Main>
          {links.length ? <nav aria-label={shell('nav')} className="mx-auto flex max-w-3xl justify-end gap-2 px-4 pt-3 sm:px-8">
            {links.map((link) => <Link key={link.href} href={link.href} className="vx-press inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-vx-fg-muted hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent"><MusicCreateIcon name={link.icon} className="h-4 w-4" />{t(link.labelKey)}</Link>)}
          </nav> : null}
          {children}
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
            </div>
          </div>
          <div className="mx-auto grid min-h-[calc(100dvh-8rem)] max-w-[1600px] lg:grid-cols-[96px_minmax(0,1fr)]">
            <nav aria-label={shell('nav')} className="sticky top-0 z-20 flex max-w-full gap-1 overflow-x-auto border-b border-vx-border bg-vx-panel/95 p-2 text-sm font-bold backdrop-blur-xl lg:top-16 lg:h-[calc(100dvh-4rem)] lg:flex-col lg:gap-2 lg:border-b-0 lg:border-r lg:px-2 lg:py-4">
              {links.map((entry) => {
                  const link = entry;
                  const active = pathname === link.href
                    || pathname.startsWith(`${link.href}/`)
                    || (link.href.includes('library') && pathname.includes('/songs/'));
                  const NavigationLink = Link;
                  const label = t(link.labelKey);
                  return (
                    <NavigationLink key={link.href} href={link.href} aria-current={active ? 'page' : undefined} aria-label={label} className={`vx-press group inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 lg:min-h-[4.5rem] lg:w-full lg:flex-col lg:justify-start lg:gap-1.5 lg:whitespace-normal lg:px-1 lg:py-2.5 lg:text-[11px] lg:leading-tight ${active ? 'bg-vx-accent/12 text-vx-accent ring-1 ring-inset ring-vx-accent/35' : 'text-vx-fg-muted hover:bg-vx-base hover:text-vx-fg'}`}>
                      <MusicCreateIcon name={link.icon} className="h-[18px] w-[18px]" />
                      <span className="lg:text-center lg:[text-wrap:balance]">{label}</span>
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
