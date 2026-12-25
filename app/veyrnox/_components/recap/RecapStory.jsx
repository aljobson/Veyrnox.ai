'use client';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { captureOperationalError, captureProductEvent } from '../../../lib/analyticsClient';
import { drawRecapImage, shareRecapImage } from '../../_lib/recapImage.mjs';
import { Icon } from '../Icon';

const HUE = { accent: { text: 'text-vx-accent', glow: 'from-vx-accent/40' }, 'hue-iris': { text: 'text-vx-hue-iris', glow: 'from-vx-hue-iris/40' }, 'hue-rose': { text: 'text-vx-hue-rose', glow: 'from-vx-hue-rose/40' } };
const ROUND = 'inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border border-vx-border-boost px-5 font-bold disabled:opacity-40';

/** One full-screen card at a time. Tapping the card moves on; every card has its own Share. */
export function RecapStory({ cards }) {
    const { t, locale } = useI18n();
    const [index, setIndex] = useState(0);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const stage = useRef(null), heading = useRef(null), images = useRef(new Map()), moved = useRef(false);
    const about = useId();
    const number = value => new Intl.NumberFormat(locale).format(value);
    const card = cards[index], last = index === cards.length - 1;

    // Analytics gets the card's name only, never a figure, a type or a word on it.
    useEffect(() => { captureProductEvent('recap_opened', { cards: cards.length }); }, [cards.length]);
    useEffect(() => { captureProductEvent('recap_card_viewed', { card: card.key }); }, [card.key]);
    useEffect(() => { if (moved.current) heading.current?.focus(); }, [index]);

    const imageFor = shown => {
        const name = `${locale}:${shown.key}`, saved = images.current.get(name);
        if (saved) return saved;
        const drawing = drawRecapImage(shown, { scope: stage.current, locale });
        images.current.set(name, drawing);
        drawing.catch(() => images.current.delete(name));
        return drawing;
    };
    // Drawn as the card appears: Safari only opens the share sheet right after the tap.
    useEffect(() => { imageFor(card).catch(() => { /* Share tries again and says so. */ }); });

    const go = step => {
        const next = Math.min(cards.length - 1, Math.max(0, index + step));
        if (next === index) return;
        moved.current = true; setNote(''); setIndex(next);
    };
    async function share() {
        if (busy) return;
        captureProductEvent('recap_share_tapped', { card: card.key });
        setBusy(true); setNote('');
        try {
            const result = await shareRecapImage(await imageFor(card), t('recap.shareTitle', { period: card.period }));
            if (result !== 'cancelled') captureProductEvent('recap_share_completed', { card: card.key, way: result });
            if (result === 'saved') setNote(t('recap.saved'));
        } catch {
            captureOperationalError('recap_image_failed');
            setNote(t('recap.imageFailed'));
        } finally { setBusy(false); }
    }
    const onKeyDown = event => {
        const forward = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') go(event.key === forward ? 1 : -1);
    };

    return <section ref={stage} aria-label={t('recap.title', { period: card.period })} onKeyDown={onKeyDown} data-recap-card={card.key}
        className={`vx-dark-scope flex min-h-dvh flex-col bg-vx-base bg-gradient-to-bl to-transparent to-60% rtl:bg-gradient-to-br ${HUE[card.hue].glow} font-vx text-vx-fg`}>
        <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-6 pb-8 pt-4">
            <div aria-hidden="true" className="flex gap-2">{cards.map((c, i) => <span key={c.key} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-vx-fg' : 'bg-vx-fg/25'}`} />)}</div>
            <div className="mt-4 flex items-center justify-between gap-4">
                <p className="font-bold text-vx-fg-body">{card.period}</p>
                <Link href="/app/account/wins" aria-label={t('recap.close')} className="-me-3 inline-flex size-12 items-center justify-center"><Icon name="close" size={24} /></Link>
            </div>
            {/* Tapping is a shortcut for the Next button below, which is what a keyboard or a screen reader uses. */}
            <div onClick={() => go(1)} className={`flex flex-1 flex-col justify-center gap-4 py-8 ${last ? '' : 'cursor-pointer'}`}>
                <Icon name={card.icon} size={72} className={HUE[card.hue].text} />
                {card.figure && <p id={`${about}-figure`} className={`${card.figure.length > 4 ? 'text-7xl' : 'text-8xl'} font-black tabular-nums ${HUE[card.hue].text}`}>{card.figure}</p>}
                {/* Focus lands here on every card, so the figure, the line and the position are read with it. */}
                <h1 ref={heading} tabIndex={-1} aria-describedby={`${card.figure ? `${about}-figure ` : ''}${about}-line ${about}-position`} className="hyphens-auto text-balance break-words text-4xl font-black outline-none sm:text-5xl">{card.headline}</h1>
                <p id={`${about}-line`} className="text-pretty text-xl text-vx-fg-body">{card.line}</p>
                <p id={`${about}-position`} className="sr-only">{t('recap.position', { number: number(index + 1), count: number(cards.length) })}</p>
            </div>
            <p role="status" className="mb-3 min-h-6 text-sm text-vx-fg-body">{note}</p>
            <div className="flex items-center gap-3">
                <button type="button" onClick={() => go(-1)} disabled={index === 0} className={ROUND}>{t('recap.back')}</button>
                <button type="button" onClick={share} aria-disabled={busy} className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink hover:bg-vx-accent-hover aria-disabled:opacity-60">{t('recap.share')}</button>
                {last ? <Link href="/app/account/wins" className={ROUND}>{t('recap.done')}</Link>
                    : <button type="button" onClick={() => go(1)} className={ROUND}>{t('recap.next')}</button>}
            </div>
        </div>
    </section>;
}
