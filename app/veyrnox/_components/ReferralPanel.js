'use client';
import { pluralKey } from '../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../components/I18nProvider';
import Link from 'next/link';
import { localeTag } from '../../../lib/i18n/locales.mjs';

import { useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../_lib/gateway';
import { CopyButton } from './CopyButton';
import { IconTile } from './Icon';
import { ReferralClimb } from './ReferralClimb';

const whole = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

// ADR-0071: the signed-in account's own referral link, how many friends joined through it and the Credits that earned. `program` is the live
// ADR-0411 terms; without it the first-Pack terms apply. Shows nothing while the feature is off.
export function ReferralPanel() {
  const { t, locale } = useI18n();
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let live = true;
    gatewayFetch('/referrals')
      .then((r) => { if (live && r && r.enabled && typeof r.code === 'string') setInfo({ code: r.code, referred: whole(r.referred), pending: whole(r.pending), earned: whole(r.earned), program: r.program || null, guide: r.guide === true }); })
      .catch(() => {}); // no panel is the safe answer
    return () => { live = false; };
  }, []);
  const section = useRef(null);
  // /app/account#refer opens before the panel exists, so go to it once it does, unless the reader has already moved.
  useEffect(() => {
    if (info && window.location.hash === '#refer' && window.scrollY < 1) section.current?.scrollIntoView({ block: 'start' });
  }, [info]);
  if (!info) return null;
  const link = `${window.location.origin}/?ref=${info.code}`;
  const { program, guide, pending, earned } = info;
  const number = (value) => value.toLocaleString(localeTag(locale));
  return (
    <section ref={section} id="refer" className="scroll-mt-24 rounded-2xl border border-vx-border p-5" aria-labelledby="refer-heading">
      <h2 id="refer-heading" className="mb-2 flex items-center gap-3 font-bold"><IconTile name="heart" />{t("app.account.referral.title")}</h2>
      {program ? (
        <p className="text-sm text-vx-fg-muted mb-4">
          {program.steps ? t("app.account.referral.climb", { months: program.months }) : t("app.account.referral.program", { percent: program.percent, months: program.months })} {t("app.account.referral.friend")}
          {guide ? <> <Link href="/referral-program" className="font-semibold text-vx-accent underline underline-offset-2">{t("app.account.referral.guide")}</Link></> : null}</p>
      ) : (
        <p className="text-sm text-vx-fg-muted mb-4">
          {t("app.account.referral.policy")} {t("app.account.referral.friend")}</p>
      )}
      {program?.steps ? <ReferralClimb program={program} t={t} number={number} /> : null}
      <div className="flex flex-wrap items-center gap-3">
        <input readOnly aria-label={t("app.account.referral.link")} value={link} onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 rounded-lg border border-vx-border bg-vx-panel p-3 text-sm" />
        <CopyButton value={link} label={t("cinema.share.copyLink")} title={t("app.account.referral.copy")} />
      </div>
      <p className="text-sm text-vx-fg-muted mt-3">
        {t(pluralKey(t, locale, 'app.account.referral.joined', info.referred), { count: locale === 'en' ? info.referred : info.referred.toLocaleString(localeTag(locale)) })}
      </p>
      {program || pending || earned ? (
        <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 border-t border-vx-border pt-4">
          <div><dt className="text-sm text-vx-fg-muted">{t("app.account.referral.pending")}</dt><dd className="font-bold tabular-nums">{number(pending)}</dd></div>
          <div><dt className="text-sm text-vx-fg-muted">{t("app.account.referral.earned")}</dt><dd className="font-bold tabular-nums">{number(earned)}</dd></div>
        </dl>
      ) : null}
    </section>
  );
}
