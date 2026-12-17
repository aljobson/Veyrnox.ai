import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Card, Checkbox, Text, useThemedStyles } from '../../ui';
import { rawText, t } from '../../../lib/i18n';
import { asVideoError, askVideoQuote } from '../../../lib/music/video/client';
import { clearRedoDraft, loadVideoWords, readRedoDraft, readVideoWords, redoPressedWith, saveRedoDraft } from '../../../lib/music/video/drafts';
import { LOOK_MAX, SHOT_MAX, composeShot, describeVideo, overflowingShots, textProblem } from '../../../lib/music/video/shared';
import { number } from '../../../lib/music/video/text';
import type { MusicVideo, VideoError, VideoQuote } from '../../../lib/music/video/types';
import type { VideoAccount } from '../../../lib/music/video/useVideoAccount';
import type { VideoPress } from '../../../lib/music/video/useVideoPress';
import { VideoReceipt } from './VideoReceipt';
import { VideoTextField, videoSheets } from './VideoParts';

const filled = (text: string | undefined): text is string => typeof text === 'string' && text !== '';
/**
 * Buy chosen shots again, or only the join. A failed shot has to be replaced, so it cannot be unticked.
 * The old text is never sent to the phone: an empty box keeps it.
 */
/** `pick`: "Redo this shot" on the shot canvas. Only that shot is chosen, and its text box opens focused. */
export interface RedoPick { readonly chosen: readonly number[]; readonly at: number }
export function VideoRedo({ who, video, press, pick = null }: { who: VideoAccount; video: MusicVideo; press: VideoPress; pick?: RedoPick | null }) {
    const s = useThemedStyles(videoSheets);
    const { account, gateway } = who;
    const failed = describeVideo(video).failedShots;
    const [required, setRequired] = useState<number[]>([]);
    const [kept] = useState(() => {
        if (press.bought(readRedoDraft(account, video.id)?.pressed)) clearRedoDraft(account, video.id);
        return readRedoDraft(account, video.id);
    });
    const [chosen, setChosen] = useState<readonly number[]>(kept?.chosen ?? failed);
    const [texts, setTexts] = useState<Readonly<Record<string, string>>>(kept?.texts ?? {});
    const [look, setLook] = useState(kept?.look ?? '');
    useEffect(() => { saveRedoDraft(account, video.id, { chosen, texts, look }); }, [account, video.id, chosen, texts, look]);
    useEffect(() => { if (pick) setChosen(pick.chosen); }, [pick]);
    const focusOn = pick?.chosen[0];
    const [quoted, setQuoted] = useState<{ body: string; quote: VideoQuote } | null>(null);
    const [quoting, setQuoting] = useState(false);
    const [quoteError, setQuoteError] = useState<{ forBody: string; error: VideoError } | null>(null);
    const asked = useRef(0);
    // The words of this video (its prompt and character) are kept with each redone shot (A10). They load from the phone's store.
    const [wordsReady, setWordsReady] = useState(false);
    useEffect(() => { let live = true; void loadVideoWords(account).then(() => { if (live) setWordsReady(true); }); return () => { live = false; }; }, [account]);
    const words = (wordsReady ? readVideoWords(account, video.id) : null) ?? {};
    const locked = (n: number) => failed.includes(n) || required.includes(n);
    const ordinals = video.shots.map(shot => shot.ordinal).filter(n => locked(n) || chosen.includes(n));
    // Each typed shot is sent with the prompt and character of the video, as the first quote of the video was (A3).
    const prompts = Object.fromEntries(ordinals.filter(n => filled(texts[n])).map(n => [n, composeShot(texts[n], words)]));
    const body = JSON.stringify({ request_id: video.id, ordinals, prompts, ...(filled(look) && ordinals.length ? { look } : {}) });
    const quote = quoted?.body === body ? quoted.quote : null;
    // A shot that is too long with the prompt and character is named, and by how much; nothing is cut silently (A4).
    const overs = Object.fromEntries(ordinals.filter(n => filled(texts[n])).map(n => [n, overflowingShots([texts[n]], words)[0]?.over ?? 0]));
    const problems = Object.fromEntries(ordinals.filter(n => filled(texts[n])).map(n => [n, textProblem(texts[n], SHOT_MAX)]));
    // The look is sent, and its box is there, only when a shot is redone.
    const lookProblem = filled(look) && ordinals.length ? textProblem(look, LOOK_MAX) : null;
    const canQuote = !lookProblem && Object.values(problems).every(p => !p) && Object.values(overs).every(over => !over);
    const at = quoteError && quoteError.forBody === body && !press.held ? quoteError.error : null;
    const refused = (text: string | undefined) => t(filled(text) ? 'app.music.video.problem.refused' : 'app.music.video.problem.refusedKept');
    const shotError = (n: number) => {
        if (at?.code === 'text_refused' && at.body?.field === 'shot' && at.body.ordinal === n) return refused(texts[n]);
        if (at?.code === 'prompt_required' && at.body?.ordinal === n) return t('app.music.video.err.prompt_required');
        if (overs[n]) return t('app.music.video.problem.shotOver', { n: number(n), over: number(overs[n]), max: number(SHOT_MAX) });
        return problems[n] ? t(`app.music.video.problem.${problems[n]}`) : null;
    };
    const lookError = at?.code === 'text_refused' && at.body?.field === 'look' ? refused(look)
        : at?.code === 'look_required' ? t('app.music.video.err.look_required') : lookProblem ? t(`app.music.video.problem.${lookProblem}`) : null;
    const { clearError } = press;
    useEffect(() => { asked.current += 1; setQuoting(false); clearError(); }, [body, clearError]);
    const askQuote = async () => {
        if (press.isHeld()) return;
        const mine = (asked.current += 1);
        setQuoting(true); setQuoteError(null); setQuoted(null); press.clearError();
        try {
            const answer = await askVideoQuote(gateway, 'redo-quote', body);
            if (asked.current === mine) setQuoted({ body, quote: answer });
        } catch (reason) {
            if (asked.current !== mine) return;
            const error: VideoError = asVideoError(reason);
            setQuoteError({ forBody: body, error });
            const more = error.body?.ordinals;
            if (error.code === 'redo_required' && Array.isArray(more)) setRequired(list => [...new Set([...list, ...more.filter((n): n is number => Number.isInteger(n))])]);
        } finally { if (asked.current === mine) setQuoting(false); }
    };
    return <View style={s.group}>
        <Text tone="secondary">{t('app.music.video.redo.help')}</Text>
        <Text variant="bodyStrong">{t('app.music.video.redo.choose')}</Text>
        {video.shots.map(({ ordinal: n }) => {
            const on = ordinals.includes(n), name = t('app.music.video.redo.shot', { n: number(n) });
            return <Card key={n} style={s.group}>
                <Checkbox checked={on} disabled={locked(n)} accessibilityState={{ disabled: locked(n) }} accessibilityLabel={rawText(name)} accessibilityHint={locked(n) ? t('app.music.video.redo.required') : undefined}
                    onChange={() => setChosen(list => (list.includes(n) ? list.filter(x => x !== n) : [...list, n]))}><Text variant="bodyStrong">{name}</Text></Checkbox>
                {locked(n) ? <Text variant="footnote" tone="secondary">{t('app.music.video.redo.required')}</Text> : null}
                {on ? <VideoTextField key={n === focusOn ? `pick-${pick?.at}` : 'text'} autoFocus={n === focusOn} testID={`redo-text-${n}`} label={t('app.music.video.redo.text', { n: number(n) })} placeholder={t('app.music.video.redo.keep')} value={texts[n] ?? ''} max={SHOT_MAX}
                    onChange={value => setTexts(all => ({ ...all, [n]: value }))} problem={shotError(n)} /> : null}
            </Card>;
        })}
        {ordinals.length ? <VideoTextField label={t('app.music.video.redo.look')} placeholder={t('app.music.video.redo.keep')} value={look} max={LOOK_MAX} onChange={setLook} problem={lookError} />
            : <Text accessibilityLiveRegion="polite">{t('app.music.video.redo.joinOnly')}</Text>}
        <VideoReceipt quote={quote} quoting={quoting} quoteError={quoteError?.error ?? null} press={press} canQuote={canQuote}
            boughtAs={press.bought(redoPressedWith(account, video.id, { chosen, texts, look }))} onQuote={() => void askQuote()}
            onPress={() => { if (!quote) return; saveRedoDraft(account, video.id, { chosen, texts, look, pressed: quote.quote_id }); void press.press(quote); }}
            pressLabel={t(ordinals.length ? 'app.music.video.redo.make' : 'app.music.video.redo.makeJoin')} />
    </View>;
}
