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

const heading = 'vx-display text-[34px] sm:text-[44px]';

export function ChallengeSteps({ challenge, phase, say, t }) {
  const message = <a className={link} href={challenge.messageUrl} target="_blank" rel="noopener noreferrer">{say('step3.message', { handle: challenge.handle })}</a>;
  // Entries are closed while people claim, so nobody is told to pay for a video that can no longer earn.
  const claiming = phase === 'claiming';
  return (
    <section aria-labelledby="how-to-enter" className="mt-24 sm:mt-32">
      {claiming
        ? <h2 id="how-to-enter" className={heading}>{say('steps.claimTitle')}</h2>
        : <h2 id="how-to-enter" className={heading}>{tOr(t, 'challenge.steps.title', 'How to enter')}</h2>}
      <ol className="mt-8 grid gap-10 lg:grid-cols-3 lg:gap-8">
        {claiming ? null : <Step title={say('step1.title')} body={say('step1.body')} />}
        {claiming ? null : (
          <Step title={say('step2.title')} body={say('step2.body')}>
            <CopyBlock text={say('step2.caption', { handle: challenge.handle })} label={say('step2.copy')} />
          </Step>
        )}
        <Step title={say(claiming ? 'action.claim' : 'step3.title')} body={rich(say('step3.body'), { views: VIEW_REWARDS[0].views.toLocaleString('en-GB'), message, days: CLAIM_DAYS })}>
          <CopyBlock text={say('step3.claim')} label={say('step3.copy')} />
        </Step>
      </ol>
    </section>
  );
}
