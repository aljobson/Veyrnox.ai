import Link from 'next/link';
import { MarketingNav } from '../_components/NavBar';
import { Main } from '../_components/Main';
import { FooterForest } from '../_sections/footer';
import { HIGGSFIELD, WORK, formatCents, formatNumber } from '../_lib/leavingHiggsfield';
import { ClipPicker } from './ClipPicker';
import { CostCalculator } from './CostCalculator';
import { EditAndPost } from './EditAndPost';
import { PackExpiry } from './PackExpiry';
import { OPEN_GRAPH_BASE } from '../../seo';
import { readPublicCatalog } from '../../../lib/publicCatalog.js';
import { readPublicCreditPacks } from '../../../lib/publicCreditPacks.js';
import { publicModelId } from '../../../lib/publicModelIds.js';
import { getT } from '../../../lib/i18n/server';

// Per request: our prices come from the live catalog and packs.
export const dynamic = 'force-dynamic';

const title = 'Higgsfield alternative: credit packs that never expire';
const description = 'Compare what Higgsfield and Veyrnox.ai cost, what happens to unused credits, how you edit and schedule posts, and when to stay.';

export const metadata = {
  title,
  description,
  alternates: { canonical: '/leaving-higgsfield' },
  openGraph: { ...OPEN_GRAPH_BASE, title, description, url: '/leaving-higgsfield' },
};

const WIDTH = 'mx-auto max-w-[1300px] px-4 sm:px-6';
const LINK = 'font-semibold underline underline-offset-4 hover:text-vx-accent';
const BUTTON = 'vx-press inline-flex min-h-12 items-center rounded-full px-6 py-3 font-extrabold';
const HEADING = 'vx-display vx-title-detail';

const plus = HIGGSFIELD.plans.find((plan) => plan.name === 'Plus');

const rules = (pack) => [
  { question: 'Can I buy credits without a subscription?', theirs: 'No. Packs need an active plan.', ours: pack ? `Yes. Packs start at ${formatCents(pack.price_usd_cents)}.` : 'Yes.' },
  { question: 'How long do packs last?', theirs: `${HIGGSFIELD.packDays} days.`, ours: 'They never expire.' },
  { question: 'Do monthly plan credits roll over?', theirs: 'No.', ours: 'No.' },
  { question: 'Can I get a refund if I have used nothing?', theirs: 'Within 7 days, on a first plan payment or a pack. A fee of up to 6% can apply. UK and EU buyers have separate rights.', ours: 'Within 14 days, in full, on a pack or a first plan payment.' },
  { question: 'What if a generation fails?', theirs: 'Credits are usually returned automatically.', ours: 'Credits are returned automatically.' },
  { question: 'Which plan includes Veo?', theirs: `Plus and above. Plus is $${plus.monthly} a month after the first month, or $${plus.yearlyPerMonth} a month paid yearly.`, ours: 'Any pack or plan.' },
];

const reasonsToStay = [
  { title: 'You make a lot of Kling or Seedance video', body: 'Higgsfield charges less per clip on those models. If you use most of your plan every month, you will pay less there.' },
  { title: 'You want unlimited pictures', body: 'Higgsfield Plus includes unlimited use of some image models, in its standard queue. We charge for every picture.' },
  { title: 'You want the biggest choice of models', body: <>They offer more video models than we do. Check that the one you rely on is on our <Link href="/models" className={LINK}>models page</Link> before you move.</> },
  { title: 'You work as a team', body: 'They sell team seats with shared credits. We do not sell those.' },
];

const steps = [
  { title: 'Use up your plan credits', body: 'They end with your paid month, so make what you need first.' },
  { title: 'Download your work', body: 'Higgsfield’s terms let you keep using what you have made and exported after you cancel.' },
  { title: 'Cancel the renewal', body: 'Do it in your Higgsfield account’s payment settings. Your plan runs to the end of the period you have paid for.' },
  { title: 'Start with one small pack', body: 'Kling can start from a picture you upload. Veo 3.1 Lite works from a written description. The price is on the button before you press it.' },
];

const questions = [
  { question: 'Do all Veyrnox.ai credits last forever?', answer: 'Credits you buy in a pack never expire. Credits that come with a monthly or yearly plan end with each month and do not roll over.' },
  { question: 'Can I bring my Higgsfield credits with me?', answer: 'No. Credits cannot move between the two services.' },
  { question: 'Can I get my money back?', answer: 'Yes, within 14 days, if you have not made anything since you bought the pack. Once you make anything after buying, that purchase cannot be refunded. Your legal rights are not affected.' },
  { question: 'What if a generation fails?', answer: 'The credits come back to your balance automatically, and the refund shows as its own line in your history.' },
  { question: 'Does a pack cover everything?', answer: 'It covers image and video models and new songs. AI beat loops and AI song edits need a paid plan. Scheduling posts needs the Publish Plan, which is separate.' },
];

// Our live prices, or null: with a price missing the page leaves the
// calculator out instead of comparing against a guess.
async function livePrices() {
  const [catalog, packs] = await Promise.all([
    readPublicCatalog().catch((error) => {
      console.error('[leavingHiggsfield] catalog unavailable:', error && error.message);
      return [];
    }),
    readPublicCreditPacks(),
  ]);
  const byId = new Map(catalog.map((model) => [publicModelId(model.id), model.credits]));
  const credits = Object.fromEntries(WORK.map((item) => [item.key, byId.get(item.model)]));
  const complete = packs.length > 0 && Object.values(credits).every((price) => price > 0);
  if (!complete) console.error('[leavingHiggsfield] a live price is missing; calculator left out');
  return { packs, credits: complete ? credits : null };
}

export default async function LeavingHiggsfield() {
  const [{ locale, t }, { packs, credits }] = await Promise.all([getT(), livePrices()]);
  const pack = packs.length ? packs.reduce((least, next) => (next.credits < least.credits ? next : least)) : null;
  const offer = pack && { price: formatCents(pack.price_usd_cents), credits: formatNumber(pack.credits) };
  const checked = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(HIGGSFIELD.checked));

  return (
    <div className="min-h-dvh">
      <MarketingNav />
      <Main>
        <div className={`${WIDTH} grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2 lg:gap-16`}>
          <div>
            <h1 className="vx-display vx-title-index">Leaving Higgsfield?</h1>
            <p className="mt-6 max-w-[38ch] text-lg leading-relaxed text-vx-fg-body sm:text-xl">
              Pay when you make something, not every month. {offer ? `${offer.price} buys ${offer.credits} credits that never expire.` : 'Credit packs never expire.'} No subscription.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Link href="/pricing" className={`${BUTTON} bg-vx-accent text-vx-accent-ink hover:bg-vx-accent-hover`}>See credit packs</Link>
              <p className="max-w-[34ch] text-sm text-vx-fg-muted">There is no free trial. You buy a pack or a plan before you make anything.</p>
            </div>
          </div>
          <ClipPicker>
            Made on Veyrnox.ai with Veo 3.1 Lite, from written descriptions. We made 11 clips and kept these six.
            {credits && ` Each 8-second clip is ${formatNumber(credits.veo)} credits, so our smallest pack makes ${formatNumber(Math.floor(pack.credits / credits.veo))} clips.`}
          </ClipPicker>
        </div>

        {credits && (
          <section aria-labelledby="calculator" className="border-t border-vx-border bg-vx-panel py-14 sm:py-20">
            <div className={WIDTH}>
              <h2 id="calculator" className={HEADING}>What do you make in a month?</h2>
              <CostCalculator credits={credits} packs={packs} />
            </div>
          </section>
        )}

        <section aria-labelledby="edit-and-post" className="border-t border-vx-border py-14 sm:py-20">
          <div className={WIDTH}>
            <h2 id="edit-and-post" className={HEADING}>Made the clip? Finish it here.</h2>
            <EditAndPost linkClass={LINK} />
          </div>
        </section>

        <section aria-labelledby="expiry" className="border-t border-vx-border py-14 sm:py-20">
          <div className={WIDTH}>
            <h2 id="expiry" className={HEADING}>Buy a pack. Take a break.</h2>
            <p className="mt-5 max-w-[58ch] text-lg text-vx-fg-body">Move the days along and see what happens to the credits you have not used.</p>
            <PackExpiry />
          </div>
        </section>

        <section aria-labelledby="rules" className="border-t border-vx-border py-14 sm:py-20">
          <div className={WIDTH}>
            <h2 id="rules" className={HEADING}>The rules, side by side.</h2>
            <table className="mt-8 w-full border-collapse text-start max-sm:block">
              <thead className="max-sm:hidden">
                <tr className="text-vx-fg-muted">
                  <th scope="col" className="w-1/3 py-3 pe-6 text-start font-semibold">Question</th>
                  <th scope="col" className="w-1/3 py-3 pe-6 text-start font-semibold">Higgsfield</th>
                  <th scope="col" className="py-3 text-start font-semibold">Veyrnox.ai</th>
                </tr>
              </thead>
              <tbody className="max-sm:block">
                {rules(pack).map((row) => (
                  <tr key={row.question} className="border-t border-vx-border align-top max-sm:block max-sm:py-4">
                    <th scope="row" className="text-start font-bold max-sm:block max-sm:text-lg sm:py-5 sm:pe-6">{row.question}</th>
                    <td className="text-vx-fg-body max-sm:mt-2 max-sm:block sm:py-5 sm:pe-6"><RowLabel>Higgsfield</RowLabel>{row.theirs}</td>
                    <td className="font-semibold max-sm:mt-2 max-sm:block sm:py-5"><RowLabel>Veyrnox.ai</RowLabel>{row.ours}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="stay" className="border-t border-vx-border bg-vx-panel py-14 sm:py-20">
          <div className={WIDTH}>
            <h2 id="stay" className={HEADING}>When you should stay.</h2>
            <p className="mt-5 max-w-[58ch] text-lg text-vx-fg-body">Higgsfield is the better choice for some people. You may be one of them.</p>
            <div className="mt-8 grid gap-x-16 gap-y-8 md:grid-cols-2">
              {reasonsToStay.map((reason) => (
                <div key={reason.title}>
                  <h3 className="text-lg font-bold">{reason.title}</h3>
                  <p className="mt-2 max-w-[62ch] text-vx-fg-body">{reason.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="switch" className="border-t border-vx-border py-14 sm:py-20">
          <div className={WIDTH}>
            <h2 id="switch" className={HEADING}>How to switch.</h2>
            <ol className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((step, index) => (
                <li key={step.title} className="border-t-2 border-vx-fg pt-4">
                  <span aria-hidden className="vx-display text-3xl text-vx-accent">{index + 1}</span>
                  <h3 className="mt-3 text-lg font-bold">{step.title}</h3>
                  <p className="mt-2 text-vx-fg-body">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="questions" className="border-t border-vx-border py-14 sm:py-20">
          <div className={WIDTH}>
            <h2 id="questions" className={HEADING}>Fair questions.</h2>
            <div className="mt-8 border-b border-vx-border">
              {questions.map((item, index) => (
                <details key={item.question} open={index === 0} className="border-t border-vx-border">
                  <summary className="min-h-11 cursor-pointer py-4 text-lg font-bold">{item.question}</summary>
                  <p className="max-w-[62ch] pb-5 text-vx-fg-body">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="start" className="bg-vx-accent py-14 text-vx-accent-ink sm:py-20">
          <div className={WIDTH}>
            <h2 id="start" className={HEADING}>Try one pack. Keep what you don’t use.</h2>
            <p className="mt-5 text-lg">{offer ? `${offer.credits} credits for ${offer.price}, plus any tax. It does not renew.` : 'It does not renew.'}</p>
            <Link href="/pricing" className={`${BUTTON} mt-8 bg-vx-accent-ink text-vx-accent focus-visible:outline-vx-accent-ink!`}>See credit packs</Link>
          </div>
        </section>

        <section id="sources" aria-labelledby="sources-title" className="py-10">
          <div className={`${WIDTH} text-sm text-vx-fg-muted`}>
            <h2 id="sources-title" className="font-bold text-vx-fg">How we worked this out</h2>
            <p className="mt-2 max-w-[90ch] leading-relaxed">
              Higgsfield’s prices and rules were checked on <time dateTime={HIGGSFIELD.checked}>{checked}</time> and may have changed since. They come from its <a href={HIGGSFIELD.sources.prices} className={LINK}>price list</a>, <a href={HIGGSFIELD.sources.plans} className={LINK}>plan guide</a>, <a href={HIGGSFIELD.sources.editing} className={LINK}>release notes</a>, <a href={HIGGSFIELD.sources.posting} className={LINK}>posting guide</a> and <a href={HIGGSFIELD.sources.terms} className={LINK}>terms</a>, with credit costs quoted by its own service that day. Our prices are read from our own price list. Our Veo price is for 720p, and 1080p costs more here. Higgsfield does not list a size for that model. The cold drink clip is trimmed to 6 seconds. All prices are in US dollars before tax. The calculator uses the smallest Higgsfield plan that covers the work, and leaves out its free and unlimited offers. For us it favours fewer, larger packs, which can cost a few dollars more than the cheapest mix. Veyrnox.ai is not connected with Higgsfield, and Higgsfield is its owner’s trade mark.
            </p>
          </div>
        </section>
      </Main>
      <FooterForest locale={locale} t={t} flush />
    </div>
  );
}

// On a phone the table stacks, so each answer names whose it is.
function RowLabel({ children }) {
  return <span className="block text-sm font-normal text-vx-fg-muted sm:hidden">{children}</span>;
}
