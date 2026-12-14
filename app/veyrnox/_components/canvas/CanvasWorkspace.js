'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { getStoredUserId, onSessionChange } from '../../../lib/authClient';
import { FilmCanvas } from '../film/FilmCanvas';
import { Button } from '../Button';
import { useCatalog } from '../../_lib/useCatalog';
import {
  CANVAS_STARTERS,
  canvasStorageKey,
  canvasWorkspaceFromStarter,
  parseCanvasWorkspace,
  serializeCanvasWorkspace,
  withCanvasModelDefaults,
} from '../../_lib/canvasWorkspace';

const browserStorage = () => { try { return window.localStorage; } catch { return null; } };
const actor = () => getStoredUserId() || 'guest';

export function CanvasWorkspace({ requestedStarter = 'blank' }) {
  const { t } = useI18n();
  const { models, live } = useCatalog();
  const [workspace, setWorkspace] = useState(null);
  const [owner, setOwner] = useState('guest');
  const [notice, setNotice] = useState('');
  const [confirmStarter, setConfirmStarter] = useState('');
  const [loads, setLoads] = useState(0);

  const starterTitles = useCallback((kind) => kind === 'music-video' ? {
    direction: t('app.film.canvas.musicStarter.direction'),
    directionBody: t('app.film.canvas.musicStarter.directionBody'),
    song: t('app.film.canvas.musicStarter.song'),
    songBody: t('app.film.canvas.musicStarter.songBody'),
    performer: t('app.film.canvas.musicStarter.performer'),
    performerBody: t('app.film.canvas.musicStarter.performerBody'),
    image: t('app.film.canvas.musicStarter.image'),
    video: t('app.film.canvas.musicStarter.video'),
  } : {
    prompt: t('app.film.canvas.starterTitle.prompt'),
    reference: t('app.film.canvas.starterTitle.reference'),
    image: t('app.film.canvas.starterTitle.image'),
    video: t('app.film.canvas.starterTitle.video'),
  }, [t]);

  const save = useCallback((next, account = owner) => {
    let stored = true;
    try {
      const storage = browserStorage();
      if (!storage) throw new Error();
      storage.setItem(canvasStorageKey(account), serializeCanvasWorkspace(next));
      setNotice(t('app.film.canvas.saved'));
    } catch {
      stored = false;
      setNotice(t('app.film.canvas.saveFailed'));
    }
    setWorkspace(next);
    return stored;
  }, [owner, t]);

  useEffect(() => {
    const load = () => {
      const account = actor();
      let raw = null;
      try { raw = browserStorage()?.getItem(canvasStorageKey(account)); } catch { /* use an empty workspace below */ }
      const saved = parseCanvasWorkspace(raw);
      const wanted = CANVAS_STARTERS.includes(requestedStarter) ? requestedStarter : 'blank';
      const seeded = !saved.canvas.nodes.length && wanted !== 'blank' ? canvasWorkspaceFromStarter(wanted, starterTitles(wanted)) : saved;
      setOwner(account);
      setWorkspace(seeded);
      setLoads(count => count + 1);
      setConfirmStarter('');
      setNotice(saved.canvas.nodes.length ? t('app.film.canvas.saved') : '');
      if (seeded !== saved) {
        try { browserStorage()?.setItem(canvasStorageKey(account), serializeCanvasWorkspace(seeded)); }
        catch { setNotice(t('app.film.canvas.saveFailed')); }
      }
    };
    load();
    return onSessionChange(load);
  }, [requestedStarter, starterTitles, t]);

  // Cards without a model get the default one after each load, and again when the catalogue arrives later.
  useEffect(() => {
    if (models?.length) setWorkspace(current => current && withCanvasModelDefaults(current, models));
  }, [loads, models]);

  const chooseStarter = kind => {
    if (workspace.canvas.nodes.length && confirmStarter !== kind) {
      setConfirmStarter(kind);
      setNotice(t('app.film.canvas.replaceNotice'));
      return;
    }
    const starter = { ...canvasWorkspaceFromStarter(kind, starterTitles(kind)), stack: workspace.stack };
    const stored = save(withCanvasModelDefaults(starter, models || []));
    setConfirmStarter('');
    if (stored) setNotice(kind === 'blank' ? t('app.film.canvas.blankReady') : t('app.film.canvas.starterReady'));
  };

  if (!workspace) return <p role="status" className="px-4 py-12 text-sm text-vx-fg-muted">{t('app.film.canvas.loading')}</p>;

  return <div className="mx-auto max-w-[112rem] px-4 pb-24 pt-6 sm:px-8 sm:pt-9">
    <header className="mb-5 flex flex-wrap items-end justify-between gap-5">
      <div className="max-w-3xl">
        <p className="font-vx-mono text-[10px] uppercase tracking-[0.18em] text-vx-accent">{t('app.film.canvas.studios')}</p>
        <h1 className="mt-2 text-3xl font-black sm:text-5xl">{t('app.film.canvas.pageTitle')}</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-vx-fg-muted">{t('app.film.canvas.pageIntro')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/app/create" className="inline-flex min-h-11 items-center rounded-full border border-vx-border px-4 text-xs font-extrabold text-vx-fg hover:border-vx-accent">{t('app.film.canvas.openCreate')}</Link>
        <Link href="/app/music/videos/new" className="inline-flex min-h-11 items-center rounded-full bg-vx-accent px-4 text-xs font-extrabold text-vx-accent-ink">{t('app.film.canvas.openMusicVideo')}</Link>
      </div>
    </header>

    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-border bg-vx-panel px-3 py-3">
      <div role="group" aria-label={t('app.film.canvas.starters')} className="flex flex-wrap gap-2">
        {CANVAS_STARTERS.map(kind => <Button key={kind} size="sm" className="min-h-11" variant={workspace.canvasKind === kind ? 'primary' : 'ghost'} onClick={() => chooseStarter(kind)}>
          {confirmStarter === kind ? t('app.film.canvas.replaceConfirm') : t(`app.film.canvas.starter.${kind}`)}
        </Button>)}
      </div>
      <p role="status" className="text-xs text-vx-fg-muted">{notice || t(owner === 'guest' ? 'app.film.canvas.guestSave' : 'app.film.canvas.accountSave')}</p>
    </div>

    <div data-assistant-target="canvas.workspace" className="scroll-mt-24">
      <FilmCanvas film={workspace} update={save} models={models} live={live} showHeader={false} />
    </div>
  </div>;
}
