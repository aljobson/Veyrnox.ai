'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { gatewayFetch } from '../../_lib/gateway';
import { MusicSoundcloudPublishes } from './MusicSoundcloudPublishes';
import { publishBody, sendUnclear, signInUrl, SOUNDCLOUD_RETURN_KEY, soundcloudErrorKey } from './musicSoundcloudForm';

const PRIMARY = 'min-h-11 w-full rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink disabled:opacity-40';
const SECONDARY = 'min-h-11 rounded-full border border-vx-border px-5 text-sm font-bold disabled:opacity-40';
const FIELD = 'mt-2 min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3';
const CHECKS = ['final', 'details', 'cover', 'rights', 'private', 'copy'];

export function MusicSoundcloudDialog({ song, onClose }) {
  const { t } = useI18n();
  const say = useCallback((key, values) => t(`app.music.soundcloud.${key}`, values), [t]);
  const rootRef = useRef(null);
  const closeRef = useRef(null);
  const sentRef = useRef({ body: '', key: '' });
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ title: song.title || '', description: '', tags: '', sharing: 'private', rights: false });
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [connection, status] = await Promise.all([
        gatewayFetch('/music/soundcloud/connection', { promptOnAuth: false }),
        gatewayFetch(`/music/songs/${song.id}/soundcloud-publish`, { promptOnAuth: false }),
      ]);
      setData({ connection, workspaceId: status.workspace_id, publishes: status.publishes || [] });
    } catch { setData(current => current || { failed: true }); }
  }, [song.id]);

  useEffect(() => {
    closeRef.current?.focus();
    const first = window.setTimeout(load, 0);
    function keyboard(event) {
      if (event.key === 'Escape') { onClose(); return; }
      if (event.key !== 'Tab') return;
      const items = [...(rootRef.current?.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),textarea,iframe') || [])];
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
    }
    document.addEventListener('keydown', keyboard);
    return () => { window.clearTimeout(first); document.removeEventListener('keydown', keyboard); };
  }, [load, onClose]);

  async function run(name, action) {
    if (busy) return;
    setBusy(name); setError(''); setNotice('');
    try { await action(); } catch (reason) { setError(say(soundcloudErrorKey(reason?.code).replace('app.music.soundcloud.', ''))); }
    finally { setBusy(''); }
  }

  const connect = purpose => run('connect', async () => {
    const started = await gatewayFetch('/music/soundcloud/connect', { method: 'POST', body: JSON.stringify({ workspace_id: data.workspaceId, purpose }) });
    const url = signInUrl(started.authorizeUrl);
    if (!url) throw new Error('unexpected sign-in address');
    window.sessionStorage.setItem(SOUNDCLOUD_RETURN_KEY, song.id);
    window.location.assign(url);
  });

  const disconnect = () => run('disconnect', async () => {
    const ended = await gatewayFetch('/music/soundcloud/connection', { method: 'DELETE' });
    setNotice(say(ended.revoked ? 'disconnected' : 'disconnectedCheck'));
    await load();
  });

  // The same details keep the same key, so pressing again after a lost answer can never send the song twice.
  const publish = () => run('publish', async () => {
    const body = publishBody({ ...form, versionId: song.version_id });
    const text = JSON.stringify(body);
    if (sentRef.current.body !== text) sentRef.current = { body: text, key: `soundcloud.${globalThis.crypto.randomUUID()}` };
    try {
      const { publish: sent } = await gatewayFetch(`/music/songs/${song.id}/soundcloud-publish`, { method: 'POST', body: JSON.stringify({ ...body, idempotency_key: sentRef.current.key }) });
      if (sent.state === 'published' || sent.state === 'failed') sentRef.current = { body: '', key: '' };
      if (sent.state === 'published') setNotice(say('sent'));
      else setError(say(sent.state === 'failed' ? 'state.failed' : 'state.unknown'));
    } catch (reason) {
      if (!sendUnclear(reason)) throw reason;
      setError(say('state.unknown'));
    } finally { await load(); }
  });

  const set = (name, value) => setForm(current => ({ ...current, [name]: value }));
  const connection = data?.connection;
  const waiting = data?.publishes?.some(row => ['queued', 'submitting', 'unknown_outcome'].includes(row.state));

  return <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={rootRef} role="dialog" aria-modal="true" aria-labelledby="soundcloud-title" aria-busy={!data || Boolean(busy)} className="w-full max-w-xl rounded-2xl border border-vx-border bg-vx-panel p-6 shadow-2xl sm:p-8">
      <div className="flex items-start gap-4"><h2 id="soundcloud-title" className="min-w-0 flex-1 break-words font-vx text-2xl font-black">{say('title', { title: song.title })}</h2><button ref={closeRef} type="button" onClick={onClose} aria-label={say('close')} className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full border border-vx-border font-bold">×</button></div>
      {!data ? <p role="status" className="mt-6 text-sm text-vx-fg-muted">{say('loading')}</p> : null}
      {data?.failed ? <div className="mt-6"><p role="alert" className="text-sm">{say('error.other')}</p><button type="button" onClick={() => { setData(null); load(); }} className={`${SECONDARY} mt-4`}>{say('retry')}</button></div> : null}

      {connection && !connection.available ? <p className="mt-6 text-sm leading-6">{say('error.off')}</p> : null}

      {connection && (connection.connected || connection.needs_reconnect) ? <div className="mt-6 flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 break-words text-sm font-bold">{say('account', { name: connection.username || 'SoundCloud' })}</p>
        {connection.connected && connection.available ? <button type="button" disabled={Boolean(busy)} onClick={() => setReplacing(true)} className={SECONDARY}>{say('replace')}</button> : null}
        <button type="button" disabled={Boolean(busy)} onClick={disconnect} className={SECONDARY}>{say('disconnect')}</button>
      </div> : null}

      {connection?.available && (!connection.connected || replacing) ? <div className="mt-6 space-y-4">
        {connection.needs_reconnect ? <p className="text-sm leading-6">{say('error.reconnect')}</p> : null}
        {replacing ? <p className="text-sm leading-6">{say('replaceBody')}</p> : null}
        <div className="rounded-2xl border border-vx-border bg-vx-base p-4 text-sm leading-6"><strong>{say('accessTitle')}</strong><p className="mt-1 text-vx-fg-body">{say('accessBody')}</p><p className="mt-2 text-vx-fg-body">{say('planNote')}</p></div>
        <button type="button" disabled={Boolean(busy)} onClick={() => connect(replacing ? 'replace' : 'connect')} className={PRIMARY}>{say(replacing ? 'replaceYes' : 'connect')}</button>
        {replacing ? <button type="button" onClick={() => setReplacing(false)} className={`${SECONDARY} w-full`}>{say('cancel')}</button> : null}
      </div> : null}

      {connection?.available && connection.connected && !replacing ? <form className="mt-6 space-y-4" onSubmit={event => { event.preventDefault(); publish(); }}>
        <label className="block text-sm font-bold">{say('name')}<input required maxLength={255} value={form.title} onChange={event => set('title', event.target.value)} className={FIELD} /></label>
        <label className="block text-sm font-bold">{say('description')}<textarea maxLength={4000} rows={3} value={form.description} onChange={event => set('description', event.target.value)} className={`${FIELD} py-2`} /></label>
        <label className="block text-sm font-bold">{say('tags')}<input maxLength={400} value={form.tags} onChange={event => set('tags', event.target.value)} className={FIELD} /></label>
        <fieldset><legend className="text-sm font-bold">{say('sharing')}</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{['private', 'public'].map(value => <label key={value} className="flex min-h-11 items-center gap-3 rounded-xl border border-vx-border px-3 py-2 text-sm"><input type="radio" name="soundcloud-sharing" value={value} checked={form.sharing === value} onChange={() => set('sharing', value)} /> {say(value)}</label>)}</div></fieldset>
        <div className="rounded-2xl border border-vx-border bg-vx-base p-4 text-sm leading-6"><strong>{say('checkTitle')}</strong><ol className="mt-2 list-decimal space-y-1 ps-5 text-vx-fg-body">{CHECKS.map(key => <li key={key}>{say(`check.${key}`)}</li>)}</ol></div>
        <label className="flex items-start gap-3 rounded-2xl border border-vx-accent/30 bg-vx-accent/5 p-4 text-sm leading-5"><input type="checkbox" checked={form.rights} onChange={event => set('rights', event.target.checked)} className="mt-1" /><span>{say('rights')}</span></label>
        <button type="submit" disabled={Boolean(busy) || !form.rights || !form.title.trim() || waiting} className={PRIMARY}>{say(busy === 'publish' ? 'sending' : 'publish')}</button>
      </form> : null}

      {error ? <p role="alert" className="mt-4 rounded-xl border border-vx-danger/40 bg-vx-danger/10 p-3 text-sm text-vx-danger">{error}</p> : null}
      {error === say('error.paid') ? <Link href="/app/credits#credit-subscriptions" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold underline">{say('plans')}</Link> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl border border-vx-accent/30 bg-vx-accent/10 p-3 text-sm">{notice}</p> : null}
      <MusicSoundcloudPublishes publishes={data?.publishes || []} title={song.title} say={say} />
    </section>
  </div>;
}
