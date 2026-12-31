'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { Icon } from '../_components/Icon';
import { Logo } from '../_components/Logo';

// One dated snapshot for both views. Amounts in US cents per billing period.
// Lite: /api/credit-subscription-plans. Publish: /publish#plans.
// Higgsfield publishes the US rate card at https://higgsfield.ai/pricing.md.
// Metricool quotes its annual Starter rate at $20/month for five brands.
const checked = '2026-12-31';
const lite = { name: 'Veyrnox.ai', plan: 'Lite', month: 1000, year: 9699, href: '/pricing' };
const publish = { plan: 'Publish', month: 1500, year: 12599, href: '/publish#plans' };
const alternatives = [
  { task: 'video', icon: 'filmSlate', name: 'Higgsfield', plan: 'Starter', month: 1900, year: 22800, href: 'https://higgsfield.ai/pricing', ours: lite },
  { task: 'edit', icon: 'scissors', name: 'CapCut', plan: 'Pro', month: 1999, year: 17999, href: 'https://www.capcut.com/pricing/', ours: lite },
  { task: 'social', icon: 'send', name: 'Metricool', plan: 'Starter', month: 2500, year: 2000 * 12, href: 'https://metricool.com/pricing/', ours: publish },
  { task: 'music', icon: 'waveform', name: 'Suno', plan: 'Pro', month: 1000, year: 9600, href: 'https://suno.com/pricing', ours: lite },
];
const periods = ['month', 'year'];
const plans = [lite, ...alternatives];
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' });
const money = cents => usd.format(cents / 100);
const date = new Date(checked).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });

export function Benchmark({ children }) {
  const { t } = useI18n();
  const [period, setPeriod] = useState('month');
  const max = Math.max(...plans.map(plan => plan[period]));
  const price = cents => t(`benchmark.${period}Unit`, { price: money(cents) });

  return (
    <>
      <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.12fr] lg:gap-14 xl:gap-24">
        {children}
        <section aria-labelledby="costs" className="rounded-2xl border border-vx-border-boost bg-vx-panel p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="costs" className="text-xl font-extrabold">{t('benchmark.chart')}</h2>
            <div role="group" aria-label={t('benchmark.period')} className="flex rounded-full border border-vx-border-boost bg-vx-base p-1">
              {periods.map(key => (
                <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}
                  className={`min-h-10 cursor-pointer rounded-full px-4 text-sm font-bold ${period === key ? 'bg-vx-fg text-vx-base' : 'text-vx-fg-body hover:text-vx-accent'}`}>
                  {t(`benchmark.${key}`)}
                </button>
              ))}
            </div>
          </div>
          <div aria-live="polite" aria-atomic="true">
            <ul className="my-7 grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-5 text-sm sm:gap-x-5 sm:text-base">
              {plans.map(plan => (
                <li key={plan.name} className={`col-span-full grid grid-cols-subgrid items-center ${plan === lite ? 'font-extrabold text-vx-accent' : 'font-semibold'}`}>
                  <span>{plan.name}</span>
                  <span aria-hidden="true" className="h-4 rounded-sm bg-vx-border">
                    <span className={`block h-full rounded-sm transition-[width] duration-300 ${plan === lite ? 'bg-vx-accent' : 'bg-vx-fg-muted'}`}
                      style={{ width: `${100 * plan[period] / max}%` }} />
                  </span>
                  <span className="text-end font-vx-mono vx-num">{money(plan[period])}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-vx-border-boost pt-5">
              <div>
                <p className="font-bold">{t('benchmark.combined')}</p>
                <Link href={publish.href} className="text-sm text-vx-fg-body underline underline-offset-4 hover:text-vx-accent">
                  {t('benchmark.publish', { price: price(publish[period]) })}
                </Link>
              </div>
              <p className="font-vx-mono text-lg font-bold text-vx-accent">{price(lite[period] + publish[period])}</p>
            </div>
          </div>
        </section>
      </div>

      <section id="features" aria-labelledby="comparison" className="mt-16 scroll-mt-24 sm:mt-24">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
          <h2 id="comparison" className="vx-display text-3xl sm:text-[40px]">{t('benchmark.table')}</h2>
          <p className="text-sm text-vx-fg-muted">{t('benchmark.checked', { date })}</p>
        </div>
        <table className="w-full text-start text-[15px] leading-relaxed max-md:block" aria-labelledby="comparison">
          <thead className="text-sm text-vx-fg-body max-md:sr-only">
            <tr className="border-y border-vx-border-boost">
              <th scope="col" className="w-[18%] py-4 pe-4 text-start">{t('benchmark.workflow')}</th>
              <th scope="col" className="w-[19%] pe-4 text-start">{t('benchmark.plan')}</th>
              <th scope="col" className="w-[30%] pe-6 text-start">{t('benchmark.included')}</th>
              <th scope="col" className="bg-vx-accent/[0.07] px-5 text-start text-vx-accent">
                <span className="flex items-center gap-2"><Logo size={18} />{lite.name}</span>
              </th>
            </tr>
          </thead>
          <tbody className="max-md:block">
            {alternatives.map(plan => (
              <tr key={plan.task} className="border-b border-vx-border-boost align-top max-md:block max-md:py-6">
                <th scope="row" className="text-start max-md:block md:py-6 md:pe-4">
                  <span className="flex items-center gap-3 text-base font-bold">
                    <Icon name={plan.icon} size={22} className="text-vx-accent" />
                    {t(`benchmark.${plan.task}.task`)}
                  </span>
                </th>
                <td className="max-md:mt-4 max-md:block md:py-6 md:pe-4">
                  <a href={plan.href} className="inline-flex items-center gap-1 font-bold hover:text-vx-accent hover:underline">
                    {plan.name} {plan.plan} <Icon name="arrowUpRight" />
                  </a>
                  <p className="mt-1 font-vx-mono text-sm text-vx-fg-body">{price(plan[period])}</p>
                </td>
                <td className="text-vx-fg-body max-md:mt-2 max-md:block md:py-6 md:pe-6">{t(`benchmark.${plan.task}.included`)}</td>
                <td className="bg-vx-accent/[0.05] p-5 max-md:mt-4 max-md:block max-md:rounded-xl md:py-6">
                  <Link href={plan.ours.href} className="inline-flex flex-wrap items-baseline gap-x-2 font-bold text-vx-accent hover:underline">
                    <span><span className="md:hidden">{lite.name} </span>{plan.ours.plan}</span>
                    <span className="font-vx-mono text-sm">{price(plan.ours[period])}</span>
                  </Link>
                  <p className="mt-2 text-vx-fg-body">{t(`benchmark.${plan.task}.ours`)}</p>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-6 max-w-[90ch] text-sm leading-relaxed text-vx-fg-muted">{t('benchmark.notes')} {t('benchmark.links')}</p>
      </section>
    </>
  );
}
