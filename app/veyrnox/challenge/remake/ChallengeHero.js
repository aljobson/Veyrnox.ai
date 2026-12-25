import Link from 'next/link';
import { VIEW_REWARDS, formatDay, lastDay } from '../../../../lib/remakeChallenge.js';
import { rich } from '../../../../lib/i18n/rich';
import { tOr } from '../../../../lib/i18n/translate.mjs';

const primary = 'vx-press inline-flex min-h-13 items-center rounded-full bg-vx-accent px-8 text-base font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover';
const secondary = 'inline-flex min-h-11 items-center text-[15px] font-bold text-vx-fg-body underline decoration-vx-border decoration-2 underline-offset-[6px] hover:text-vx-fg hover:decoration-vx-accent';

// One frame per reward, smallest first, each taller than the one before.
const FRAMES = [
  { poster: '/showcase/creator-community-apocalypse-lounge.jpg', width: 'w-[17%]' },
  { poster: '/showcase/viral-community-suit-walk.jpg', width: 'w-[21%]' },
  { poster: '/showcase/creator-community-nightclub-dj-set.jpg', width: 'w-[25%]' },
  { poster: '/showcase/creator-community-kitchen-dance-swap.jpg', width: 'w-[30%]' },
];

const number = (value) => value.toLocaleString('en-GB');

function PrimaryAction({ challenge, phase, say }) {
  if (phase === 'claiming') return <a href={challenge.messageUrl} target="_blank" rel="noopener noreferrer" className={primary}>{say('action.claim')}</a>;
  if (phase === 'over') return <Link href="/presets" className={primary}>{say('action.templates')}</Link>;
  return <a href="#scenes" className={primary}>{say('action.scene')}</a>;
}

export function ChallengeHero({ challenge, phase, say, t }) {
  const days = { opens: formatDay(challenge.opensAt), closes: lastDay(challenge.closesAt), claims: lastDay(challenge.claimsCloseAt) };
  return (
    <div className="grid items-end gap-14 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
      <div>
        <h1 className="vx-display vx-title-detail max-w-[13ch]">{tOr(t, 'challenge.title', 'Put yourself in the scene. Post\u00a0it. Earn\u00a0credits.')}</h1>
        <p className="mt-6 max-w-[46ch] text-lg leading-[1.6] text-vx-fg-body">{tOr(t, 'challenge.lead', 'The Remake Challenge: swap yourself into a Veyrnox.ai scene, share it as an Instagram Reel, and earn credits for the views it reaches.')}</p>
        <p className="mt-6 max-w-[46ch] font-bold" data-challenge-phase={phase}>{say(`status.${phase}`, days)}</p>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
          <PrimaryAction challenge={challenge} phase={phase} say={say} />
          <a href={challenge.profileUrl} target="_blank" rel="noopener noreferrer" className={secondary}>{say('profile', { handle: challenge.handle })}</a>
        </div>
      </div>
      <ol aria-label={say('rewards.label')} className="flex items-end justify-between gap-2 sm:gap-3">
        {VIEW_REWARDS.map(({ views, credits }, i) => (
          <li key={views} className={FRAMES[i].width}>
            {/* Decoration: the numbers below carry the meaning. */}
            <img src={FRAMES[i].poster} alt="" width="600" height="1066" className="aspect-[9/16] w-full rounded-xl object-cover sm:rounded-2xl" />
            <p className="mt-3 text-[13px] leading-tight text-vx-fg-body sm:text-[15px]">{rich(say('rewards.views'), { n: <span className="block font-bold text-vx-fg">{number(views)}</span> })}</p>
            <p className="mt-1.5 text-[13px] leading-tight text-vx-money sm:text-[15px]">{rich(say('rewards.credits'), { n: <span className="block font-bold">{number(credits)}</span> })}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
