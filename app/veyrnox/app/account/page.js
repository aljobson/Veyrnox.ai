'use client';
import LegalLink from '../../../../components/LegalLink';
import { useI18n } from '../../../../components/I18nProvider';
import Link from 'next/link';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { ThemePicker } from '../../_components/ThemeToggle';
import { MfaPanel } from '../../_components/MfaPanel';
import { PasskeyPanel } from '../../_components/PasskeyPanel';
import { AccountHandlePanel } from '../../_components/AccountHandlePanel';
import { ReferralPanel } from '../../_components/ReferralPanel';
import { AffiliateEntry } from './affiliate/AffiliateEntry';
import { YourWinsCard } from '../../_components/YourWinsCard';
import { VibeAccountPanel } from '../../_components/VibeAccountPanel';
import { OAuthGrantsPanel } from '../../_components/OAuthGrantsPanel';
import { DevicesPanel } from '../../_components/DevicesPanel';
import { ConfirmDialog } from '../../_components/ConfirmDialog';
import { DeleteAccountPanel } from '../../_components/DeleteAccountPanel';
import { IconRow, IconTile } from '../../_components/Icon';
import { SignOutDialog } from '../../_components/NavAuthButtons';
import { accountLabel } from '../../_lib/account.js';
import { getStoredSession, getStoredUserId, onSessionChange } from '../../../lib/authClient';
import { requestPasswordCode, changePassword, revokeSessions } from '../../../lib/accountSecurity';

const currentAccount = () => getStoredUserId() || '';
const noAccount = () => '';
const button = 'rounded-full border border-vx-border px-4 py-2 text-sm font-bold disabled:opacity-50';
const rows = 'divide-y divide-vx-border overflow-hidden rounded-2xl border border-vx-border';

export default function Account() {
  const { t } = useI18n();
  const account = useSyncExternalStore(onSessionChange, currentAccount, noAccount);
  return <><AppNav /><Main className="max-w-[900px] mx-auto px-4 sm:px-8 py-10">
    <h1 className="text-3xl font-black mb-6">{t("label.Account & security")}</h1>
    {account ? <AccountProfile key={account} /> : null}
    <section className="rounded-2xl border border-vx-border p-5 mb-6">
      <h2 className="mb-2 flex items-center gap-3 font-bold"><IconTile name="palette" />{t("ui.themeAppearance")}</h2>
      <p className="text-sm text-vx-fg-muted mb-4">{t("ui.themeAppearanceHelp")}</p>
      <ThemePicker />
    </section>
    {account ? <AccountControls key={account} /> : <div className="text-vx-fg-body">
      <p className="mb-4">{t("app.account.signInHelp")}</p>
      <button type="button" className={button} onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{t("oauth.signIn")}</button>
    </div>}
  </Main></>;
}
const storedAccount = () => JSON.stringify(accountLabel(getStoredSession()));
const noProfile = () => 'null';

function AccountProfile() {
  const { t } = useI18n();
  const stored = useSyncExternalStore(onSessionChange, storedAccount, noProfile);
  const account = useMemo(() => JSON.parse(stored), [stored]);
  const [confirming, setConfirming] = useState(false);
  if (!account) return null;
  return <section data-testid="account-profile" className="mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-vx-border bg-vx-panel p-5">
    <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-vx-accent text-xl font-extrabold text-vx-accent-ink">{account.initial}</span>
    <div className="min-w-0 flex-1 basis-48">
      <p className="text-lg font-bold wrap-break-word">{account.name}</p>
      {account.email && account.email !== account.name ? <p className="break-all text-sm text-vx-fg-muted">{account.email}</p> : null}
    </div>
    <button type="button" onClick={() => setConfirming(true)} className="min-h-11 w-full rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-accent sm:w-auto">{t('public.account.signOut')}</button>
    {confirming ? <SignOutDialog onCancel={() => setConfirming(false)} /> : null}
  </section>;
}

function AccountControls() {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [nonce, setNonce] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null);
  async function run(action, success) {
    setBusy(true); setMessage(''); setError('');
    try { await action(); setMessage(success); }
    catch { setError(t("app.account.actionFailed")); }
    finally { setBusy(false); }
  }
  return <div className="space-y-6">
    <section>
      <h2 className="mb-1 font-bold">{t("app.account.billing")}</h2>
      <p className="mb-3 text-sm text-vx-fg-muted">{t("app.account.billingHelp")}</p>
      <div className={rows}>
        <IconRow as={Link} href="/app/credits#credit-subscriptions" icon="coins">{t("app.account.manageBilling")}</IconRow>
        <AffiliateEntry />
      </div>
    </section>
    <YourWinsCard linkOnly />
    <MfaPanel />
    <PasskeyPanel />
    <OAuthGrantsPanel />
    <AccountHandlePanel />
    <ReferralPanel />
    <VibeAccountPanel />
    <section className="rounded-2xl border border-vx-border p-5">
      <h2 data-testid="account-password-heading" className="mb-2 flex items-center gap-3 font-bold"><IconTile name="mail" />{t("app.account.setPassword")}</h2>
      <p className="text-sm text-vx-fg-muted mb-4">{t("app.account.passwordHelp")}</p>
      <button type="button" disabled={busy} className={button} onClick={() => run(requestPasswordCode, t("app.account.checkEmail"))}>{t("app.account.emailCode")}</button>
      <form className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); run(async () => { await changePassword(password, nonce); setPassword(''); setNonce(''); }, t("app.account.passwordUpdated")); }}>
        <label className="block text-sm">{t("app.account.newPassword")}<input data-testid="account-new-password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={password} onChange={e => setPassword(e.target.value)} className="block w-full rounded-lg border border-vx-border bg-vx-panel p-3 mt-1" /></label>
        <label className="block text-sm">{t("app.account.verificationCode")}<input data-testid="account-verification-code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6,10}" value={nonce} onChange={e => setNonce(e.target.value.trim())} className="block w-full rounded-lg border border-vx-border bg-vx-panel p-3 mt-1" /></label>
        <button data-testid="account-update-password" type="submit" disabled={busy} className={button}>{t("app.account.updatePassword")}</button>
      </form>
    </section>
    <section className="rounded-2xl border border-vx-border p-5">
      <h2 className="mb-2 flex items-center gap-3 font-bold"><IconTile name="panel" />{t("app.account.devices")}</h2>
      <p className="text-sm text-vx-fg-muted mb-4">{t("app.account.devicesHelp")}</p>
      <DevicesPanel refreshKey={message} />
      <div className="flex flex-wrap gap-3">
        <button data-testid="account-sign-out-others" type="button" disabled={busy} className={button} onClick={() => setConfirm('others')}>{t("app.account.signOutOthers")}</button>
        <button type="button" disabled={busy} className={button} onClick={() => setConfirm('global')}>{t("app.account.signOutEverywhere")}</button>
      </div>
    </section>
    {message && <p role="status" className="text-sm text-vx-accent">{message}</p>}
    {error && <p role="alert" className="text-sm text-vx-danger">{error}</p>}
    <section>
      <h2 className="mb-1 font-bold">{t("app.account.contentDecisions")}</h2>
      <p className="mb-3 text-sm text-vx-fg-muted">{t("app.account.contentHelp")}</p>
      <div className={rows}>
        <IconRow href="/app/account/appeals" icon="article">{t("app.account.appeals")}</IconRow>
        <IconRow href="/app/account/report" icon="warning">{t("app.account.report")}</IconRow>
      </div>
    </section>
    <section>
      <h2 className="mb-1 font-bold">{t("app.account.data")}</h2>
      <p className="mb-3 text-sm text-vx-fg-muted">{t("app.account.exportHelp")}</p>
      <div className={rows}>
        <IconRow href="mailto:privacy@veyrnox.com?subject=Veyrnox.ai%20data%20export%20request" icon="download">{t("app.account.export")}</IconRow>
        <IconRow as={LegalLink} element="a" href="/legal/privacy" icon="textLines">{t("label.Privacy Policy")}</IconRow>
      </div>
    </section>
    <DeleteAccountPanel />
    {confirm && <ConfirmDialog title={confirm === 'global' ? t("app.account.signOutEverywhereConfirm") : t("app.account.signOutOthersConfirm")} body={t("app.account.signOutHelp")} confirmLabel={t("public.account.signOut")} onCancel={() => setConfirm(null)} onConfirm={() => { const scope = confirm; setConfirm(null); run(() => revokeSessions(scope), t("app.account.sessionsEnded")); }} />}
  </div>;
}
