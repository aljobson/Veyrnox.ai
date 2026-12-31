'use client';
import { useI18n } from '../../../../../components/I18nProvider';
import { useState } from 'react';
import { CopyButton } from '../../../_components/CopyButton';
import { Icon } from '../../../_components/Icon';

export const control = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent focus-visible:outline-vx-accent disabled:opacity-50';
const panel = 'min-w-0 wrap-anywhere rounded-2xl border border-vx-border bg-vx-panel';
const muted = 'text-sm text-vx-fg-muted';
function useReportFormat() {
  const { locale, t } = useI18n();
  const usd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' });
  const rate = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  return {
    locale, t,
    money: cents => usd.format(cents / 100),
    percent: bps => rate.format(bps / 10000),
    day: (value, time = false) => new Date(value).toLocaleString(locale, {
      month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
      ...(time ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : {}),
    }),
  };
}

function Totals({ report }) {
  const { t, locale, money } = useReportFormat();
  const { balance_cents: due, pending_cents: pending, paid_cents: paid, net_cents: sales } = report;
  return <>
    <dl className={panel + ' grid grid-cols-2 overflow-hidden lg:grid-cols-4'}>
      {[
        [t('app.affiliate.balance'), due, t('app.affiliate.clearedLess')],
        [t('app.affiliate.pending'), pending, t('app.affiliate.hold')],
        [t('app.affiliate.paid'), paid, t('app.affiliate.recordedBy')],
        [t('app.affiliate.net'), sales, t('app.affiliate.orders', { count: report.orders.toLocaleString(locale) })],
      ].map(([label, value, note], index) =>
        <div key={label} className="min-w-0 bg-vx-panel p-4 sm:p-6">
          <dt className={muted}>{label}</dt>
          <dd className={'my-2 break-words font-vx text-xl font-bold tabular-nums tracking-tight sm:text-3xl ' +
            (index ? '' : due < 0 ? 'text-vx-warn' : 'text-vx-accent')}>{money(value)}</dd>
          <dd className="text-xs text-vx-fg-muted">{note}</dd>
        </div>)}
    </dl>
    {due < 0 && <p className="mt-3 text-sm text-vx-warn">{t('app.affiliate.negative', { amount: money(-due) })}</p>}
  </>;
}

function PartnerLink({ report }) {
  const { t, locale, percent } = useReportFormat();
  const link = report.code && 'https://veyrnox.ai/?ref=' + report.code;
  return <section className={panel + ' flex flex-col p-5 sm:p-6 lg:order-last'}>
    <h2 className="text-lg font-bold">{t('app.affiliate.link')}</h2>
    <dl className="my-5 grid grid-cols-2 gap-3">
      <div><dt className={muted}>{t('app.affiliate.rate')}</dt><dd className="mt-1 text-xl font-bold">{report.rate_bps ? percent(report.rate_bps) : t('app.affiliate.paused')}</dd></div>
      <div><dt className={muted}>{t('app.affiliate.referrals')}</dt><dd className="mt-1 text-xl font-bold">{report.referrals.toLocaleString(locale)}</dd></div>
    </dl>
    {report.rate_bps === 0 && <p className="mb-4 text-sm text-vx-warn">{t('app.affiliate.pausedNote')}</p>}
    {link ? <div className="mt-auto">
      <code dir="ltr" aria-label={t('app.affiliate.linkLabel')}
        className="mb-3 block select-all break-all rounded-lg border border-vx-border bg-vx-base p-3 text-xs leading-5 sm:text-sm">{link}</code>
      <CopyButton value={link} label={t('app.affiliate.copy')} copiedLabel={t('app.affiliate.copied')} title={t('app.affiliate.copy')}
        className="min-h-11 w-full justify-center gap-2 bg-vx-accent !text-sm !text-vx-accent-ink hover:bg-vx-accent-hover [&_svg]:size-4" />
    </div> : <p className={muted}>{t('app.affiliate.missing')}</p>}
  </section>;
}

const metrics = ['commission_cents', 'net_cents'];
const views = ['sales', 'payments'];
const platforms = { ios: 'iOS', android: 'Android' };

function Performance({ months }) {
  const { t, locale, money } = useReportFormat();
  const [metric, setMetric] = useState('commission_cents');
  const [selected, setSelected] = useState(null);
  const active = months.find(item => item.month === selected) || months.at(-1);
  const peak = Math.max(1, ...months.map(item => item[metric]));
  const monthName = (item, long = false) => new Date(item.month).toLocaleString(locale, {
    month: long ? 'long' : 'short', year: long ? 'numeric' : undefined, timeZone: 'UTC',
  });
  return <section className={panel + ' p-5 sm:p-6'} aria-label={t('app.affiliate.chart')}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">{t('app.affiliate.months')}</h2>
      <div className="flex max-w-full rounded-full border border-vx-border p-1">
        {metrics.map(key =>
          <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}
            className="min-h-9 min-w-0 wrap-anywhere rounded-full px-3 text-sm font-semibold text-vx-fg-muted aria-pressed:bg-vx-panel-raised aria-pressed:text-vx-fg">
            {key === 'net_cents' ? t('app.affiliate.net') : t('app.affiliate.commission')}
          </button>)}
      </div>
    </div>
    <p aria-live="polite" className="mt-3 flex flex-wrap items-baseline gap-2">
      <strong className="text-2xl tabular-nums">{money(active[metric])}</strong>
      <span className={muted}>{monthName(active,true)}</span>
    </p>
    <div className="mt-3 grid grid-cols-6 gap-2 sm:gap-4">
      {months.map(item => <button key={item.month} type="button" onClick={() => setSelected(item.month)}
        aria-label={monthName(item,true) + ', ' + money(item[metric])} aria-pressed={item === active}
        className="group min-w-0 wrap-anywhere rounded text-xs text-vx-fg-muted aria-pressed:font-bold aria-pressed:text-vx-accent">
        <span className="mb-2 flex h-20 items-end justify-center border-b border-vx-border">
          <span className={'block w-3/4 max-w-12 rounded-t ' + (item[metric] ? 'bg-vx-accent/40 group-hover:bg-vx-accent/70 group-aria-pressed:bg-vx-accent' : 'bg-vx-border')}
            style={{ height: Math.max(3, item[metric] / peak * 100) + '%' }} />
        </span>
        {monthName(item)}
      </button>)}
    </div>
    <p className="mt-3 text-xs text-vx-fg-muted">{t('app.affiliate.adjusted')}</p>
  </section>;
}

function Sale({ row, asOf }) {
  const { t, money, day, percent } = useReportFormat();
  const store = row.state === 'store';
  const pending = Date.parse(row.available_at) > Date.parse(asOf);
  const state = { disputed: t('app.affiliate.disputed'), refunded: t('app.affiliate.refunded'), review: t('app.affiliate.review'), store: t('app.affiliate.store') }[row.state];
  const status = state || (pending ? t('app.affiliate.clears', { date: day(row.available_at) }) : t('app.affiliate.cleared'));
  return <li className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-4 text-sm sm:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
    <div><p className="font-semibold">{row.kind === 'pack' ? t('app.affiliate.pack') : t('app.affiliate.subscription')}</p>
      <p className={muted}>{day(row.paid_at)}{store && <> · {platforms[row.channel]}</>}</p></div>
    <div className="text-end tabular-nums">{store ? '—' : <>
      <span className="hidden sm:inline">{money(row.net_cents)}</span>
      <span className="sm:hidden">{t('app.affiliate.netValue', { amount: money(row.net_cents) })}</span>
    </>}
      {row.state === 'partial' && <p className="text-xs text-vx-fg-muted">{t('app.affiliate.partial', { amount: money(row.gross_cents) })}</p>}</div>
    <div className="tabular-nums sm:text-end"><strong>{money(row.commission_cents)}</strong>
      {!store && <span className="ms-1 text-vx-fg-muted">({percent(row.rate_bps)})</span>}</div>
    <div className={'text-end ' + (state ? 'text-vx-fg-muted' : pending ? 'text-vx-warn' : 'text-vx-accent')}>{status}</div>
  </li>;
}

function History({ report, view, page, waiting, navigate }) {
  const { t, money, day } = useReportFormat();
  const sales = view === 'sales';
  const rows = report.rows;
  return <section className={panel + ' px-5 sm:px-6'} aria-label={t('app.affiliate.activity')}>
    <div className="flex flex-wrap gap-x-6 border-b border-vx-border">
      {views.map(key => <button key={key} type="button" aria-pressed={view === key}
        className="min-h-14 border-b-2 border-transparent font-bold text-vx-fg-muted aria-pressed:border-vx-accent aria-pressed:text-vx-fg"
        onClick={() => navigate({ view:key, page:0 })}>{key === 'sales' ? t('app.affiliate.sales') : t('app.affiliate.payments')}</button>)}
    </div>
    {waiting ? <p role="status" className="py-8 text-vx-fg-muted">{t('app.affiliate.loadingHistory')}</p> :
     !rows.length ? <p className="py-8 text-center text-vx-fg-muted">{sales ? t('app.affiliate.noSales') : t('app.affiliate.noPayments')}</p> :
      <>
        {sales && <div aria-hidden="true" className="mt-4 hidden grid-cols-[1.4fr_1fr_1fr_1.2fr] gap-4 text-end text-xs font-semibold text-vx-fg-muted sm:grid">
          <span className="text-start">{t('app.affiliate.purchase')}</span><span>{t('app.affiliate.netSale')}</span><span>{t('app.affiliate.commission')}</span><span>{t('app.affiliate.status')}</span>
        </div>}
        <ul className="divide-y divide-vx-border">
          {rows.map((row,i) => sales ? <Sale key={i} row={row} asOf={report.as_of} /> :
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-4">
              <div><p className="font-semibold">{t('app.affiliate.recorded')}</p><p className={muted}>{day(row.recorded_at,true)}</p></div>
              <strong className="tabular-nums">{money(row.amount_cents)}</strong>
            </li>)}
        </ul>
      </>}
    {(page > 0 || report.has_more) && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-vx-border py-3">
      <button type="button" className={control} disabled={waiting || !page} onClick={() => navigate({ view, page:page-1 })}>{t('app.affiliate.previous')}</button>
      <span className={muted}>{t('app.affiliate.page', { page: page + 1 })}</span>
      <button type="button" className={control} disabled={waiting || !report.has_more} onClick={() => navigate({ view, page:page+1 })}>{t('app.affiliate.next')}</button>
    </div>}
  </section>;
}

export function AffiliateReport(props) {
  const { t, day, money } = useReportFormat();
  const { report, refresh, waiting } = props;
  return <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="font-semibold tabular-nums">{t('app.affiliate.total', { amount: money(report.pending_cents + report.balance_cents + report.paid_cents) })}</p>
        <p className={muted}>{t('app.affiliate.since', { date: day(report.joined_at) })}</p>
      </div>
      <button type="button" className={control} disabled={waiting} onClick={refresh}>
        <Icon name="history" />{waiting ? t('app.affiliate.updating') : t('app.affiliate.refresh')}
      </button>
    </div>
    <Totals report={report} />
    <div className="my-5 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
      <PartnerLink report={report} />
      <Performance months={report.months} />
    </div>
    <History {...props} />
    <p className="mt-4 text-sm leading-relaxed text-vx-fg-muted">
      {t('app.affiliate.terms', { count: report.store_orders })}
    </p>
  </>;
}
