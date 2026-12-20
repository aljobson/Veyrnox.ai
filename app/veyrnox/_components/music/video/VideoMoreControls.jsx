'use client';
import { Icon } from '../../Icon';
import { CHARACTER_MAX, LOOKS, MUSIC_VIDEO_IDEAS, MUSIC_VIDEO_MODES, SHOT_MAX } from '../../../_lib/music/video/storyboard.mjs';
import { MUSIC_VIDEO_TEMPLATES } from '../../../_lib/music/video/templates.mjs';
import { SECONDARY, VideoTextField, useVideoText } from './VideoParts';
import { VideoBeatPanel } from './VideoBeatPanel';

const problemText = (t, problem) => problem ? t(`app.music.video.problem.${problem}`) : null;
export function VideoMoreControls({ form, beats, speech, beatChoice, setBeatChoice, applyTemplate, touched, setTouched, shotSeconds, fresh, characterProblem, shotNotes, quote }) {
  const { t, number, credits } = useVideoText();
  const { song, part, lookId, look, mvMode, character, lyricGuide, board } = form;
  const modeIcons = { story: 'filmSlate', 'sing-story': 'sparkle', sing: 'user', scenery: 'compass' };
  return <div className="space-y-4">
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={lyricGuide} onChange={event => form.changeLyricGuide(event.target.checked)} className="accent-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent" />{t('app.music.video.lyrics.title')}</label>
      <div data-testid="music-video-mode-rail" role="group" aria-label={t('app.music.video.mode.title')} className="flex gap-2 overflow-x-auto pb-1 [scroll-padding-inline:2px]">
        {MUSIC_VIDEO_MODES.map((id) => (
          <button key={id} type="button" aria-pressed={mvMode === id} onClick={() => form.changeMode(id)}
            onFocus={event => event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
            className="vx-press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-xs font-bold text-vx-fg-body aria-pressed:border-vx-accent aria-pressed:bg-vx-accent/10 aria-pressed:text-vx-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vx-accent">
            <Icon name={modeIcons[id]} size={20} />{t(`app.music.video.mode.${id}`)}
          </button>
        ))}
      </div>

    {beats ? <VideoBeatPanel key={`${song.versionId}:${part.startMs}:${part.lengthSeconds}:${shotSeconds}`} oneScreen song={song} part={part} shotSeconds={shotSeconds} speech={speech} value={form.beat} onChange={form.setBeat} choice={beatChoice} onChoice={form.edit(setBeatChoice)} onShorten={(lengthSeconds) => form.changePart({ lengthSeconds })} /> : null}
    <div data-testid="music-video-templates" className="mb-4 rounded-2xl border border-vx-border bg-vx-base/45 p-4">
      <p className="text-sm font-bold text-vx-fg">{t('app.music.video.templates.title')}</p>
      <div role="group" aria-label={t('app.music.video.templates.title')} className="mt-3 grid gap-2 @lg:grid-cols-2">
        {MUSIC_VIDEO_TEMPLATES.map((tpl) => (
          <button key={tpl.id} type="button" aria-pressed={form.templateId === tpl.id} onClick={() => applyTemplate(tpl)}
            className="vx-press min-h-14 rounded-xl border border-vx-border px-3 py-2 text-start hover:border-vx-accent aria-pressed:border-vx-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
            <span className="block text-sm font-bold text-vx-fg">{t(`app.music.video.template.${tpl.id}.name`)}</span>
            <span className="mt-1 block text-xs leading-5 text-vx-fg-muted">{t(`app.music.video.template.${tpl.id}.blurb`)}</span>
          </button>
        ))}
      </div>
    </div>
    <div className="rounded-2xl border border-vx-border bg-vx-base/45 p-4">
      <p className="text-sm font-bold text-vx-fg">{t('app.music.video.ideas.title')}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {MUSIC_VIDEO_IDEAS.map((idea) => (
          <button key={idea.id} type="button" onClick={() => form.chooseIdea(idea)} className="vx-press min-h-11 rounded-xl border border-vx-border px-3 text-xs font-bold text-vx-fg-body hover:border-vx-accent hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">{t(`app.music.video.idea.${idea.id}`)}</button>
        ))}
      </div>
    </div>
    <p className="mt-5 text-sm font-bold text-vx-fg">{t('app.music.video.style.title')}</p>
    <div id="video-style" tabIndex={-1} role="group" aria-label={t('app.music.video.style.title')} aria-describedby={fresh?.at === 'look' ? 'video-style-error' : undefined} className="mt-2 flex scroll-mt-28 flex-wrap gap-2">
      {fresh?.at === 'look' && <p id="video-style-error" role="alert" className="w-full text-sm text-vx-danger">{t('app.music.video.problem.refusedLook')}</p>}
      {LOOKS.map((id) => (
        <button key={id} type="button" aria-pressed={lookId === id} onClick={() => form.chooseLook(id)}
          className="vx-press min-h-11 rounded-xl border border-vx-border-boost px-3 text-sm font-bold aria-pressed:border-vx-accent aria-pressed:bg-vx-accent/12 aria-pressed:text-vx-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">{t(`app.music.video.look.${id}.name`)}</button>
      ))}
    </div>
    <div className="mt-5">
      <VideoTextField id="video-character" label={t('app.music.video.character.label')} help={t('app.music.video.character.help')} value={character} max={CHARACTER_MAX} onChange={form.setCharacter} onBlur={() => setTouched((x) => ({ ...x, character: true }))}
        problem={problemText(t, touched.character || character ? characterProblem : null)} />
    </div>

              <div role="group" aria-label={t('app.music.video.step.storyboard')} className="mt-4 grid gap-5 @lg:grid-cols-2">
    {(board?.shots || []).map((text, i) => (
      <VideoTextField key={i} id={`video-shot-${i + 1}`} rows={5} label={t('app.music.video.shot', { n: number(i + 1) })} value={text} max={SHOT_MAX} onChange={(value) => form.editShot(i, value)}
        problem={fresh?.at === i ? t('app.music.video.problem.refusedShot', { n: number(i + 1) }) : shotNotes[i]} />
    ))}
              </div>
              <button type="button" onClick={form.resetBoard} disabled={!board?.edited.some(Boolean)} className={`${SECONDARY} mt-5`}>{t('app.music.video.storyboard.reset')}</button>

    {quote && <section><h3 className="text-sm font-bold">{t('create.oneScreen.breakdown')}</h3><ul className="divide-y divide-vx-border text-sm">
      {quote.lines.map(line => <li key={`${line.kind}${line.ordinal ?? ''}`} className="flex justify-between gap-3 py-2"><span>{line.kind === 'join' ? t('app.music.video.join') : t('app.music.video.shot', { n: number(line.ordinal) })}</span><span className="font-vx-mono text-vx-money">{credits(line.credits)}</span></li>)}
    </ul></section>}
  </div>;
}
