'use client';
import { useI18n } from '../../../components/I18nProvider';
import { HandleConsentDialog } from './HandleConsentDialog';

const button = 'min-h-11 rounded-full border border-vx-border px-5 text-sm font-bold disabled:opacity-50';

/** The handle part of a profile form. `children` is the form's own typed field, kept while handles are not open. */
export function HandleField({ form, children }) {
  const { t } = useI18n();
  if (form.mode === 'typed') return children;
  return <div className="text-sm">
    <p className="font-bold">{t('handle.title')}</p>
    {form.mode === 'create' ? <>
      <p className="mt-2 text-vx-fg-muted">{t('handle.createHelp')}</p>
      <button type="button" disabled={form.busy} onClick={form.create} className={`${button} mt-3`}>{t(form.busy ? 'handle.creating' : 'handle.create')}</button>
    </> : <>
      <p className="mt-2 break-all text-base font-bold"><bdi dir="ltr">@{form.handle}</bdi></p>
      <p className="mt-1 text-vx-fg-muted">{t(form.mode === 'existing' ? 'handle.existingHelp' : 'handle.assignedHelp')}</p>
    </>}
  </div>;
}

/** The permission question and what happened to it. Place it outside the fields, next to the form's own error. */
export function HandleNotice({ form }) {
  const { t } = useI18n();
  const { notice } = form;
  const failed = notice?.tone === 'error';
  return <>
    {form.asking ? <HandleConsentDialog handle={form.handle} surface={form.surface} onAllow={form.allow} onCancel={form.cancel} /> : null}
    {notice ? <div role={failed ? 'alert' : 'status'} className={`mt-4 rounded-xl border p-3 text-sm ${failed ? 'border-vx-danger/40 bg-vx-danger/10' : 'border-vx-border'}`}>
      <p>{t(notice.key)}</p>
      {notice.canWithdraw ? <button type="button" disabled={form.busy} onClick={form.withdraw} className={`${button} mt-3`}>{t('handle.withdraw')}</button> : null}
    </div> : null}
  </>;
}
