import { CLAIM_DAYS, VIEW_REWARDS } from '../../../../lib/remakeChallenge.js';
import { rich } from '../../../../lib/i18n/rich';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { CopyButton } from '../../_components/CopyButton';

const link = 'font-bold underline underline-offset-4 hover:text-vx-accent';

function CopyBlock({ text, label }) {
  return (
    <div className="mt-5 rounded-2xl border border-vx-border bg-vx-panel p-4">
      <p className="text-[15px] leading-[1.6] whitespace-pre-line break-words text-vx-fg">{text}</p>
      <CopyButton value={text} label={label} title={label} className="mt-4 min-h-11 px-4! text-sm!" />
    </div>
  );
}

function Step({ title, body, children }) {
  return (
    <li className="border-t-2 border-vx-fg pt-5">
      <h3 className="text-xl font-black">{title}</h3>
      <p className="mt-3 leading-[1.65] text-vx-fg-body">{body}</p>
      {children}
    </li>
  );
}

export function ChallengeSteps({ challenge, say, t }) {
  const message = <a className={link} href={challenge.messageUrl} target="_blank" rel="noopener noreferrer">{say('step3.message', { handle: challenge.handle })}</a>;
  return (
    <section aria-labelledby="how-to-enter" className="mt-24 sm:mt-32">
      <h2 id="how-to-enter" className="vx-display text-[34px] sm:text-[44px]">{tOr(t, 'challenge.steps.title', 'How to enter')}</h2>
      <ol className="mt-8 grid gap-10 lg:grid-cols-3 lg:gap-8">
        <Step title={say('step1.title')} body={say('step1.body')} />
        <Step title={say('step2.title')} body={say('step2.body')}>
          <CopyBlock text={say('step2.caption', { handle: challenge.handle })} label={say('step2.copy')} />
        </Step>
        <Step title={say('step3.title')} body={rich(say('step3.body'), { views: VIEW_REWARDS[0].views.toLocaleString('en-GB'), message, days: CLAIM_DAYS })}>
          <CopyBlock text={say('step3.claim')} label={say('step3.copy')} />
        </Step>
      </ol>
    </section>
  );
}
