import { Seedance25Actions } from './Seedance25Actions';
import { VideoShapeBadge, videoShapeLabel } from './VideoShapeBadge';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { DeleteCreation } from './DeleteCreation';
import { canDeleteCreation } from '../_lib/deleteCreation.mjs';
import { readGenerationReplay } from '../_lib/generationReplay.mjs';
import { replayHref, retryTierChange } from '../_lib/libraryRetry.mjs';
import { AskAboutThis } from './AskAboutThis';
import { AssetRetention } from './AssetRetention';
import { DownloadAsset } from './DownloadAsset';
import { ReportAsset } from './ReportAsset';
import { LibraryCardMenu, MENU_ITEM } from './LibraryCardMenu';
import { assetRetention } from '../_lib/assetRetention';
import { AssetLoadStatus } from './AssetLoadStatus';
import { Chip } from './Chip';
import { LibraryClip } from './LibraryClip';
import { ScheduleGeneration } from './ScheduleGeneration';
import { SaveToAudioShelfButton } from './SaveToAudioShelfButton';
import { useI18n } from '../../../components/I18nProvider';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { formatWhen } from '../_lib/formatWhen';
import { addToEditName } from '../_lib/libraryCardName.mjs';
import { useAssetUrl } from '../_lib/useAssetUrl';
import { libraryEditorHref } from '../_lib/editorMedia.mjs';
import { useEditorEnabled } from './EditorFlag';
import { MusicPrivateAudio } from '../_lib/useMusicAudioSrc';
import { SongCover, VideoCover } from './MediaTape';
import { Icon } from './Icon';

const VideoLibraryFacts = dynamic(() => import('./music/video/VideoLibraryFacts').then((module) => module.VideoLibraryFacts), { ssr: false });

// Account list is authoritative; local history supplies cached display names.
const STATE_UI = {
  queued:    { chip: 'accent', icon: 'dot' },
  running:   { chip: 'accent', icon: 'dot' },
  succeeded: { chip: 'accent', icon: 'check' },
  // FAILED is not REFUNDED: the refund is a second call, and /jobs/:id says
  // whether it has landed. Claiming it either way was the old bug.
  failed:    { chip: 'danger', icon: 'close' },
  failed_pending: { chip: 'danger', icon: 'close' },
  // We could not read this job's state: it 404s (not ours, or aged out of the
  // window) or the server was unreachable. Deliberately neutral — claiming
  // either DONE or FAILED · REFUNDED would assert something about the ledger
  // that we have not checked.
  unknown:   { chip: 'neutral', icon: 'question' },
};

// A label on a picture is read against the picture, not the page, so it is the same in both themes.
const OVER_MEDIA = '!border-transparent !bg-black/75 !text-white';

export function LibraryJobCard({ row, models, selectable, selected, onToggle, starred, onStar, onSmartCut, shapeMismatch, list = false, onDeleted }) {
  const asset = useAssetUrl(row.job_id, row.asset_url);
  const { t, locale } = useI18n();
  const editorEnabled = useEditorEnabled();
  const refundPending = row.state === 'failed' && row.refunded !== true;
  const s = STATE_UI[refundPending ? 'failed_pending' : row.state] || STATE_UI.queued;
  // No delta for `unknown`: a +N would claim a refund landed and a −N would
  // claim the debit stands, and we do not know which.
  // No delta while a refund is owed but not yet made: +N would claim it landed.
  // A job that used a free allowance (ADR-0069) has credits 0: say FREE, and show nothing if it failed
  // (its allowance went back, there is no refund line to claim).
  const free = row.credits === 0;
  const creditCount = locale === 'en' ? row.credits : Number(row.credits).toLocaleString(localeTag(locale));
  // A music video is several jobs: its own line says what the whole press cost (ADR-0381).
  const delta = row.music_video || row.state === 'unknown' || refundPending ? ''
    : free ? (row.state === 'failed' ? '' : t('app.library.free'))
    : row.state === 'failed' ? `+${creditCount}` : `−${creditCount}`;
  const deltaCls = free || row.state === 'failed' ? 'text-vx-accent' : 'text-vx-fg-muted';
  // Live catalog (tokens.js fallback) so newly added models show their name.
  const model = models.find((m) => m.id === row.model_id);
  // A retired model is in no catalog: the account list sends its name.
  // A Kling 4.0 swap job carries the server's name for the row it ran on; its public model id is the O1 one.
  // A saved Music song carries the name Music sells it under, and its saved title (UAT 22 Dec I-2).
  const modelName = row.swap_model_name || row.music_model_name || model?.name || row.model_name;
  // The full editor takes a finished video or audio result straight from the Library, where the editor is switched on.
  const editHref = libraryEditorHref(row, modelName);
  const shelfPurpose = row.model_id === 'elevenlabs-dialogue'
    ? 'lip-sync-dialogue'
    : ['minimax-speech-2.6-hd', 'qwen3-tts'].includes(row.model_id)
      ? 'narration-presenter'
      : 'timing-rhythm';
  const queueSource = row.model_id === 'elevenlabs-dialogue' ? 'dialogue'
    : ['minimax-speech-2.6-hd', 'qwen3-tts'].includes(row.model_id) ? 'speech'
      : model?.modality?.includes('music') ? 'music' : 'audio_shelf';
  // The whole card: hover or focus anywhere on it plays its clip (LibraryClip).
  const card = useRef(null);

  const isAudio = !!row.mime_type?.startsWith('audio/');
  // A Music video part is named by its song and its part, never by the hidden model behind it (UAT 22 Dec I-12:
  // "More: LatentSync" on a card titled with the song). Buttons and menus use the title the card shows.
  const videoPart = row.music_video ? t(row.music_video.part === 'shot' ? 'app.music.video.shot' : 'app.music.video.title', { n: row.music_video.ordinal }) : null;
  const title = row.music_video
    ? row.music_video.song_title || t('app.music.video.title')
    : row.music_title || row.name || row.prompt || row.song_title || modelName || row.job_id.slice(0, 8);
  // Add to edit is named "Add to edit: <title> · <model> · <time> · <job>": cards from one prompt share a title (UAT L-1 / G-6).
  const addName = addToEditName(t("app.library.addToEdit"), { title, model: videoPart || modelName || row.model_id, submittedAt: row.submitted_at, jobId: row.job_id, locale });
  const shape = videoShapeLabel(row, t);
  // How long the file is kept sits in the menu until it is urgent, or there is no file to show.
  const retention = assetRetention(row);
  const retentionOnCard = !!retention && (retention.urgent || !row.asset_url);
  // A failed card gets its own menu (UAT C-10): try again where this browser kept the prompt,
  // and delete once the refund has settled. The saved prompt is read after mount, never on the server.
  const [retryHref, setRetryHref] = useState(null);
  // Try again opens Create at the model's base tier; a tier the model no longer offers is named (UAT 22 Dec I-11).
  const tierChange = row.state === 'failed' ? retryTierChange(row, model) : null;
  useEffect(() => {
    setRetryHref(row.state === 'failed' && !row.music_video ? replayHref(row.job_id, readGenerationReplay(row.job_id)) : null);
  }, [row.job_id, row.state, row.music_video]);
  const failedDelete = row.state === 'failed' && !!onDeleted && canDeleteCreation(row);

  return (
    // Not overflow-hidden: the menu opens past the card's edge, so the picture rounds its own corners.
    <div ref={card} className={`flex min-w-0 rounded-2xl border border-vx-border bg-vx-panel ${list ? 'items-stretch' : 'flex-col'}`}>
      <div
        className={`relative shrink-0 overflow-hidden ${list ? 'w-32 rounded-s-2xl sm:w-48' : 'aspect-square rounded-t-2xl'} ${list && isAudio ? 'min-h-32' : ''} ${row.state === 'running' ? 'vx-shimmer' : ''} ${row.state === 'failed' ? 'bg-vx-panel-raised' : ''}`}
        style={row.state === 'failed' ? undefined : { background: row.asset_url ? 'black' : row.bg }}
      >
        {row.asset_url && row.mime_type?.startsWith('video/') && (
          <>
            <VideoCover className="absolute inset-0" />
            <LibraryClip cardRef={card} src={asset.url} onError={asset.onError} onLoadedData={asset.onLoad} />
          </>
        )}
        {row.asset_url && row.mime_type?.startsWith('audio/') && (
          <div className="absolute inset-0 flex flex-col">
            <SongCover className="min-h-0 w-full flex-1 pt-8" />
            <MusicPrivateAudio src={asset.url} onError={asset.onError} onLoadedData={asset.onLoad} controls className="w-full" />
          </div>
        )}
        {row.asset_url && row.mime_type?.startsWith('image/') && (
          <img loading="lazy" decoding="async" src={asset.url} onError={asset.onError} onLoad={asset.onLoad} alt={row.name || t("app.library.generation")} className="absolute inset-0 w-full h-full object-cover" />
        )}
        <AssetLoadStatus asset={asset} />
        {/* A finished card shows its file, which says so; the word stays for a screen reader. */}
        <div className={row.state === 'succeeded' && row.asset_url ? 'sr-only' : 'absolute top-3 start-3 end-3'}>
          <Chip tone={s.chip} noGlyph className={row.asset_url ? OVER_MEDIA : ''}>
            <Icon name={s.icon} size={10} className="me-1" />
            <span data-library-status={refundPending ? 'failed_pending' : row.state}>{row.music_video && row.state === 'failed' ? t('app.music.video.phase.failed') : tOr(t, `app.library.status.${refundPending ? 'failed_pending' : row.state}`, t('app.library.status.queued'))}</span>
          </Chip>
        </div>
        {row.asset_url && (
          // Disclosure on every generated asset (ADR-0058 decision 8; provider
          // GenAI policies and EU AI Act Article 50 both ask for it).
          <div className={`absolute top-2 start-2 ${selectable ? 'end-12' : 'end-2'}`}>
            <Chip tone="neutral" noGlyph className={`${OVER_MEDIA} !px-2 !py-1 !tracking-normal`}>{t("app.library.generated")}</Chip>
          </div>
        )}
        {selectable && (
          <button onClick={onToggle} aria-pressed={selected} data-testid="library-add-to-edit" aria-label={addName} title={t("app.library.addToEdit")} type="button"
            className="absolute top-0 end-0 grid size-11 place-items-center">
            <span aria-hidden="true" className={`grid size-7 place-items-center rounded-full border-2 text-sm font-bold ${
              selected ? 'bg-vx-accent border-vx-accent text-vx-accent-ink' : 'bg-black/50 border-white/70 text-transparent'
            }`}><Icon name="check" size={16} /></span>
          </button>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="min-w-0 shrink-0 px-3 pt-3">
          <div className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere] text-sm font-bold">{row.music_video ? <span dir="auto">{title}</span> : title}</div>
          <div className="mt-1 flex items-baseline justify-between gap-2 text-xs text-vx-fg-muted">
            <span className="min-w-0 truncate">
              {videoPart || (row.song_title ? t('app.library.vocalSplit') : modelName || row.model_id)}
              {row.submitted_at ? ` · ${formatWhen(row.submitted_at, locale)}` : ''}
            </span>
            <span dir="ltr" className={`shrink-0 font-vx-mono font-bold vx-num ${deltaCls}`}>{delta}{free || !delta ? '' : ' cr'}</span>
          </div>
          {shape ? <div className="mt-1"><VideoShapeBadge item={row} mismatch={shapeMismatch} /></div> : null}
        </div>
        {row.music_video && <div className="-mb-2 mt-2"><VideoLibraryFacts id={row.music_video.id} part={row.music_video.part} state={row.state} /></div>}
        {retentionOnCard ? <div className="-mx-1 -mb-2 mt-2"><AssetRetention row={row} /></div> : null}
        {/* Pushed to the bottom, so the controls of one row of cards line up whatever their titles do. */}
        <div className="mt-auto flex flex-wrap items-center justify-end gap-x-1 p-1 ps-3">
          {/* Two cards to a row on a phone leave no room beside the two icon buttons, so it has its own line there. */}
          <div className={list ? 'min-w-0 flex-1' : 'min-w-0 basis-full sm:flex-1 sm:basis-0'}>
            <DownloadAsset row={row} stemClassName="block pe-2 pt-2 text-xs [&_select]:ms-0 [&_select]:mt-1 [&_select]:block [&_select]:min-h-11 [&_select]:w-full" className="inline-flex min-h-11 items-center text-sm font-semibold text-vx-accent hover:underline disabled:opacity-60" />
          </div>
          <button onClick={onStar} aria-pressed={starred} data-testid="library-favourite" aria-label={t("app.library.favourite")} type="button"
            className={`grid size-11 shrink-0 place-items-center rounded-full text-lg leading-none hover:bg-vx-panel-raised ${starred ? 'text-vx-accent' : 'text-vx-fg-muted hover:text-vx-fg'}`}>
            <Icon name={starred ? 'starFill' : 'star'} size={20} />
          </button>
          {row.state === 'succeeded' ? (
            <LibraryCardMenu name={title}>
              {editorEnabled && editHref && (
                <Link href={editHref} data-testid="library-open-editor" className={MENU_ITEM}>{t('app.library.openInEditor')}</Link>
              )}
              {selectable && onSmartCut && row.mime_type?.startsWith('video/') && (
                <button type="button" onClick={onSmartCut} data-testid="library-smart-cut" className={MENU_ITEM}>{t('app.library.smartCutThis')}</button>
              )}
              {row.state === 'succeeded' && row.asset_url && row.mime_type?.startsWith('audio/') && (
                <SaveToAudioShelfButton
                  jobId={row.job_id}
                  name={`Library · ${modelName || 'Owned audio'}`}
                  purpose={shelfPurpose}
                  queueSource={queueSource}
                  className={MENU_ITEM}
                />
              )}
              <ScheduleGeneration job={row} bare className={MENU_ITEM} />
              <AskAboutThis row={row} className={MENU_ITEM} />
              {row.mime_type?.startsWith('video/') && <Seedance25Actions models={models} assetId={row.job_id} />}
              <ReportAsset row={row} className={MENU_ITEM} />
              {/* Songs owns a saved song, so it is trashed there: a Delete here would only be refused (used_by_music). */}
              {row.music_song ? <Link href={`/app/music/songs/${row.music_song.id}`} data-testid="library-open-song" className={MENU_ITEM}>{t('app.library.openInSongs')}</Link>
                : onDeleted ? <DeleteCreation row={row} name={title} onDeleted={onDeleted} bare /> : null}
              {retention && !retentionOnCard ? <p className="mt-1 border-t border-vx-border px-3 py-2 text-xs text-vx-fg-muted">{retention.text}</p> : null}
            </LibraryCardMenu>
          ) : row.state === 'failed' && (retryHref || failedDelete) ? (
            <LibraryCardMenu name={title}>
              {retryHref ? <Link href={retryHref} data-testid="library-retry" className={MENU_ITEM}>{t('recovery.retry')}</Link> : null}
              {retryHref && tierChange ? <p data-testid="library-retry-tier" className="px-3 pb-2 text-xs text-vx-fg-muted">{t('app.library.retryTier', tierChange)}</p> : null}
              {failedDelete ? <DeleteCreation row={row} name={title} onDeleted={onDeleted} bare /> : null}
            </LibraryCardMenu>
          ) : null}
        </div>
      </div>
    </div>
  );
}
