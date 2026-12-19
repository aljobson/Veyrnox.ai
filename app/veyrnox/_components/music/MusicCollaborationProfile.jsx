'use client';
import { useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { HandleField, HandleNotice } from '../HandleField';
import { handleRefusalKey, isUncertain, useHandleForm } from '../../_lib/useAccountHandle';

const input = 'mt-2 min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3';

/** `onSave(profile, copyFor)` saves and returns the failure, or undefined. `copyFor(reason)` is this form's own message, if any. */
export function MusicCollaborationProfile({ busy, onSave }) {
  const { t } = useI18n();
  const handleForm = useHandleForm('music_collaboration');
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  function copyFor(reason) {
    const key = handleRefusalKey(reason?.code);
    if (key) return t(key);
    // The handle notice already says the result is unknown; "not applied" would contradict it.
    return handleForm.mode === 'assigned' && isUncertain(reason) ? '' : undefined;
  }
  function submit(event) {
    event.preventDefault();
    return handleForm.submit(assigned => onSave({ handle: assigned ?? handle, display_name: name }, copyFor));
  }
  return <><form className="mt-5 grid gap-3 sm:grid-cols-3" onSubmit={submit}>
    <HandleField form={handleForm}><label className="text-sm font-bold">Your handle<input aria-label="Your collaboration handle" value={handle} onChange={(e) => setHandle(e.target.value.toLowerCase())} placeholder="harbour_writer" className={input} /></label></HandleField>
    <label className="text-sm font-bold">Display name<input aria-label="Your collaboration display name" value={name} onChange={(e) => setName(e.target.value)} className={input} /></label>
    <button disabled={busy || handleForm.busy || handleForm.mode === 'create'} className="min-h-11 self-end rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink disabled:opacity-50">{handleForm.mode === 'typed' ? 'Claim private handle' : t('handle.saveProfile')}</button>
  </form><HandleNotice form={handleForm} /></>;
}
