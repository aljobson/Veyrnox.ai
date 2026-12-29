/** The steps of the referral share, with the reader's own marked (ADR-0411 amendment 1). */
export function ReferralClimb({ program, t, number }) {
  return (
    <div className="mb-4">
      <p id="referral-climb-label" className="mb-2 text-sm text-vx-fg-muted">{t("app.account.referral.paying")}</p>
      <ol aria-labelledby="referral-climb-label" className="grid grid-cols-3 gap-2">
        {program.steps.map(({ friends, percent }) => {
          const current = percent === program.percent;
          return (
            <li key={friends} aria-current={current ? 'step' : undefined} className={`rounded-xl border p-3 tabular-nums ${current ? 'border-vx-accent bg-vx-panel' : 'border-vx-border'}`}>
              <bdi className="block text-sm text-vx-fg-muted">{number(friends)}+</bdi>
              <span className="mt-1 block text-xl font-black">{percent}%</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-sm text-vx-fg-muted">{t("app.account.referral.now", { percent: program.percent, count: number(program.paying) })}</p>
    </div>
  );
}
