'use client';

import { useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { LOOK_MAX, SHOT_MAX, textProblem } from '../../../_lib/music/video/storyboard.mjs';
import { describeVideo } from '../../../_lib/music/video/view.mjs';
import { clearRedoDraft, readRedoDraft, readVideoWords, redoPressedWith, saveRedoDraft } from './VideoDraft';
import { composeShot } from '../../../_lib/music/video/promptRules.mjs';
import { VideoReceipt } from './VideoReceipt';
import { VideoTextField, useVideoText } from './VideoParts';

/**
 * Buy chosen shots again, or only the join. A failed shot has to be replaced, so it cannot be unticked.
 * The old text is never sent to the browser: an empty box keeps it.
 */
export function VideoRedo({ account, video, press, pick = null }) {
  const { t, number } = useVideoText();
  const failed = describeVideo(video).failedShots;
  const [required, setRequired] = useState([]);
  const [kept] = useState(() => {
    if (press.bought(readRedoDraft(account, video.id)?.pressed)) clearRedoDraft(account, video.id);
    return readRedoDraft(account, video.id);
  });
  const [chosen, setChosen] = useState(kept?.chosen ?? failed);
  const [texts, setTexts] = useState(kept?.texts ?? {});
  const [look, setLook] = useState(kept?.look ?? '');
  useEffect(() => { saveRedoDraft(account, video.id, { chosen, texts, look }); }, [account, video.id, chosen, texts, look]);
  const [quoted, setQuoted] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);
  const asked = useRef(0);
  const locked = (n) => failed.includes(n) || required.includes(n);
  const ordinals = video.shots.map((s) => s.ordinal).filter((n) => locked(n) || chosen.includes(n));
  const filled = (text) => typeof text === 'string' && text !== '';
  // A redone shot keeps the prompt and character its video was made with (A10). A video made before that kept none of them.
  const words = readVideoWords(account, video.id) ?? {};
  const prompts = Object.fromEntries(ordinals.filter((n) => filled(texts[n])).map((n) => [n, composeShot(texts[n], words)]));
  const body = JSON.stringify({ request_id: video.id, ordinals, prompts, ...(filled(look) && ordinals.length ? { look } : {}) });
  const quote = quoted?.body === body ? quoted.quote : null;
  const problems = Object.fromEntries(Object.entries(prompts).map(([n, text]) => {
    const over = [...text].length - SHOT_MAX;
    return [n, over > 0 ? t('app.music.video.problem.shotOver', { n: number(n), over: number(over), max: number(SHOT_MAX) }) : null];
  }));
  const lookProblem = filled(look) ? textProblem(look, LOOK_MAX) : null;
  const canQuote = !lookProblem && Object.values(problems).every((p) => !p);
  const at = quoteError && quoteError.forBody === body && !press.held ? quoteError.error : null;
  const fieldError = (n) => {
    if (at?.code === 'text_refused' && at.body?.field === 'shot' && at.body.ordinal === n) return t(filled(texts[n]) ? 'app.music.video.problem.refused' : 'app.music.video.problem.refusedKept');
    if (at?.code === 'prompt_required' && at.body?.ordinal === n) return t('app.music.video.err.prompt_required');
    return problems[n] ?? null;
  };
  const lookError = at?.code === 'text_refused' && at.body?.field === 'look' ? t(filled(look) ? 'app.music.video.problem.refused' : 'app.music.video.problem.refusedKept')
    : at?.code === 'look_required' ? t('app.music.video.err.look_required') : lookProblem ? t(`app.music.video.problem.${lookProblem}`) : null;
  const clearPressError = press.clearError;
  useEffect(() => { asked.current += 1; setQuoting(false); clearPressError(); }, [body, clearPressError]);

  // "Redo this shot" on the canvas: only that shot is chosen, and its text box takes focus once it is shown.
  const focusOn = useRef(null);
  useEffect(() => {
    if (!pick) return;
    setChosen(pick.chosen);
    focusOn.current = pick.chosen[0];
  }, [pick]);
  useEffect(() => {
    if (focusOn.current == null) return;
    const box = document.getElementById(`redo-text-${focusOn.current}`);
    if (!box) return;
    focusOn.current = null;
    box.focus();
  });

  const toggle = (n) => setChosen((list) => (list.includes(n) ? list.filter((x) => x !== n) : [...list, n]));
  const askQuote = async () => {
    if (press.held) return;
    const mine = (asked.current += 1);
    setQuoting(true); setQuoteError(null); setQuoted(null); press.clearError();
    try {
      const answer = await gatewayFetch('/music/videos/redo-quote', { method: 'POST', body });
      if (asked.current === mine) setQuoted({ body, quote: answer });
    } catch (error) {
      if (asked.current !== mine) return;
      setQuoteError({ forBody: body, error });
      if (error.code === 'redo_required' && Array.isArray(error.body?.ordinals)) setRequired((list) => [...new Set([...list, ...error.body.ordinals])]);
    } finally { if (asked.current === mine) setQuoting(false); }
  };
  return (
    <div>
      <p className="text-sm leading-6 text-vx-fg-body">{t('app.music.video.redo.help')}</p>
      <fieldset className="mt-4">
        <legend className="text-sm font-bold text-vx-fg-body">{t('app.music.video.redo.choose')}</legend>
        <div className="mt-2 space-y-3">
          {video.shots.map(({ ordinal: n }) => (
            <div key={n} className="rounded-xl border border-vx-border bg-vx-base p-4">
              <label className="flex min-h-11 items-center gap-3 font-bold">
                <input type="checkbox" checked={locked(n) || chosen.includes(n)} disabled={locked(n)} onChange={() => toggle(n)} aria-describedby={locked(n) ? `redo-why-${n}` : undefined} className="h-5 w-5 accent-vx-accent" />
                {t('app.music.video.redo.shot', { n: number(n) })}
              </label>
              {locked(n) ? <p id={`redo-why-${n}`} className="text-xs text-vx-fg-muted">{t('app.music.video.redo.required')}</p> : null}
              {ordinals.includes(n) ? <div className="mt-3"><VideoTextField id={`redo-text-${n}`} label={t('app.music.video.redo.text', { n: number(n) })} placeholder={t('app.music.video.redo.keep')} value={texts[n] || ''} max={SHOT_MAX} onChange={(value) => setTexts((x) => ({ ...x, [n]: value }))} problem={fieldError(n)} /></div> : null}
            </div>
          ))}
        </div>
      </fieldset>
      {ordinals.length ? <div className="mt-4"><VideoTextField id="redo-look" rows={2} label={t('app.music.video.redo.look')} placeholder={t('app.music.video.redo.keep')} value={look} max={LOOK_MAX} onChange={setLook} problem={lookError} /></div>
        : <p role="status" className="mt-4 text-sm text-vx-fg-body">{t('app.music.video.redo.joinOnly')}</p>}
      <div className="mt-6">
        <VideoReceipt quote={quote} quoting={quoting} quoteError={quoteError?.error ?? null} press={press} canQuote={canQuote} boughtAs={press.bought(redoPressedWith(account, video.id, { chosen, texts, look }))} onQuote={askQuote} onPress={() => { saveRedoDraft(account, video.id, { chosen, texts, look, pressed: quote.quote_id }); press.press(quote); }} pressLabel={ordinals.length ? t('app.music.video.redo.make') : t('app.music.video.redo.makeJoin')} />
      </div>
    </div>
  );
}
