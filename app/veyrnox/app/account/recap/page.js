'use client';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { useI18n } from '../../../../../components/I18nProvider';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { RecapStory } from '../../../_components/recap/RecapStory';
import { useRecap } from '../../../_lib/recap';
import { periodName, recapCards } from '../../../_lib/recapCards.mjs';

const BUTTON = 'inline-flex min-h-12 items-center rounded-full border border-vx-border px-5 font-bold';

export default function Recap() {
    const { t, locale } = useI18n();
    const { data, signedOut, failed, missing, retry } = useRecap();
    if (missing) notFound();
    const cards = recapCards(data, { t, locale });
    if (cards.length) return <Main><RecapStory cards={cards} /></Main>;
    const early = data && { title: t('recap.early', { period: periodName(data.period, locale) }), body: t('recap.earlyBody') };
    return <><AppNav /><Main className="mx-auto max-w-[640px] space-y-5 px-4 py-16 sm:px-8">
        {early ? <><h1 className="text-3xl font-black">{early.title}</h1><p className="text-lg text-vx-fg-body">{early.body}</p>
            <Link href="/app/create" className={BUTTON}>{t('recap.create')}</Link></>
            : <><h1 className="text-3xl font-black">{t('recap.heading')}</h1>
                <p role="status" className="text-vx-fg-body">{t(signedOut ? 'recap.signIn' : failed ? 'recap.failed' : 'recap.loading')}</p>
                {signedOut && <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))} className={BUTTON}>{t('oauth.signIn')}</button>}
                {failed && <button type="button" onClick={retry} className={BUTTON}>{t('recap.retry')}</button>}</>}
    </Main></>;
}
