'use client';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { useI18n } from '../../../components/I18nProvider';

/**
 * Two-factor enrolment for the signed-in account.
 *
 * Exists so ADMIN_REQUIRE_AAL2 can be switched on: /api/v1/admin/metrics
 * refuses anything but an aal2 session once it is, and a gate nobody can
 * satisfy is not a gate. Admin is the highest-value credential here — it
 * reads the ledger — so the panel lives on the admin page.
 *
 * Supabase's returned QR is raw SVG, so it is never injected. The panel
 * encodes the otpauth:// URI into React-owned SVG elements and keeps the URI
 * and raw secret as text fallbacks.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  getAal, getStoredUserId, getMfaFreshUntil, onSessionChange, listFactors, enrollTotp, verifyFactor, unenrollFactor,
} from '../../lib/authClient.js';

import RecoveryCodesPanel from './RecoveryCodesPanel.js';
import { generateRecoveryCodes } from '../../lib/mfaRecoveryClient.js';
import { IconTile } from './Icon';

const CODE_RE = /^[0-9]{6}$/;

export function MfaPanel({ requireFresh = false, onVerified } = {}) {
  const { t, locale } = useI18n();
  // Original nine states stay first, in order, so the positional i18n render
  // harness (tests/helpers/appI18nRound5.mjs injects useState by call index)
  // keeps aligning; the recovery state added below takes trailing slots.
  const [factors, setFactors] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(null); // { factorId, secret, uri }
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [aal, setAal] = useState(null);
  const [freshUntil, setFreshUntil] = useState(null);
  const [wasVerified, setWasVerified] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [accountId, setAccountId] = useState(getStoredUserId);
  const account = useRef(getStoredUserId());
  const refreshId = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++refreshId.current;
    const user = getStoredUserId();
    const current = () => request === refreshId.current && user === getStoredUserId();
    setLoading(true);
    try {
      const next = await listFactors();
      if (!current()) return;
      setFactors(next);
      setError(null);
      setAal(getAal());
    } catch {
      if (!current()) return;
      setFactors(null);
      setError(t("app.account.mfa.loadFailed"));
    } finally {
      if (current()) setLoading(false);
    }
  }, [t]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const update = () => {
      if (account.current !== getStoredUserId()) {
        account.current = getStoredUserId();
        setAccountId(account.current);
        setRecoveryCodes(null); setPending(null); setCode(''); setFactors(null);
        void refresh();
      }
      const until = getMfaFreshUntil();
      setFreshUntil(until);
      setAal(getAal());
      if (until) setWasVerified(true);
    };
    update();
    const unsubscribe = onSessionChange(update);
    const timer = setInterval(update, 1000);
    return () => { unsubscribe(); clearInterval(timer); };
  }, [refresh]);

  async function run(fn) {
    setBusy(true); setError(null);
    try { await fn(); } catch (err) { setError(tOr(t, `app.account.mfa.error.${err?.code}`, t('app.account.mfa.failed'))); }
    finally { setBusy(false); }
  }

  const verifiedTime = freshUntil ? new Date(freshUntil).toLocaleTimeString(localeTag(locale, []), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
  const verified = (factors || []).filter((f) => f.status === 'verified');

  return (
    <div className="rounded-2xl border border-vx-border p-5">
      <h2 className="mb-2 flex items-center gap-3 font-bold"><IconTile name="lock" />{t("app.account.mfa.title")}</h2>
      <p className="mt-1 text-[13px] text-vx-fg-body">
        {loading ? t("app.account.mfa.loading") : verified.length > 0
          ? t("app.account.mfa.enabled")
          : factors === null ? t("app.account.mfa.unavailable") : t("app.account.mfa.intro")}
      </p>

      {requireFresh && verified.length > 0 && (
        <p role="status" className="mt-3 text-[13px] text-vx-fg-body">
          {freshUntil
            ? t('app.account.mfa.verified', { time: verifiedTime })
            : wasVerified
              ? t("app.account.mfa.expired")
              : t("app.account.mfa.notVerified")}
        </p>
      )}

      {error && <p role="alert" className="mt-3 text-[13px] text-vx-danger">{error} <button type="button" onClick={refresh} className="underline">{t('app.account.mfa.retry')}</button></p>}

      {factors !== null && verified.length === 0 && !pending && (
        <button
          type="button" disabled={busy}
          onClick={() => run(async () => {
            // GoTrue keeps an interrupted enrolment as an unverified factor
            // and requires friendly names to be unique. Give each attempt a
            // fresh internal label so a lost secret never wedges setup. We do
            // not delete the old factor here: only a verified AAL2 session is
            // allowed to remove factors.
            const attempt = crypto.randomUUID().slice(0, 8);
            setPending(await enrollTotp(`Veyrnox.ai ${attempt}`));
          })}
          className="mt-4 rounded-full bg-vx-accent text-vx-accent-ink font-bold px-4 py-2 text-[13px] disabled:opacity-60"
        >
          {busy ? t("authGate.working") : t("app.account.mfa.setup")}
        </button>
      )}

      {pending && (
        <div className="mt-4 space-y-3">
          <p className="text-[13px] text-vx-fg-body">
            {t("app.account.mfa.setupHelp")}</p>
          {pending.uri && (
            <div className="w-fit rounded-xl bg-white p-3">
              <QRCodeSVG
                value={pending.uri}
                size={192}
                level="M"
                bgColor="#ffffff"
                fgColor="#000000"
                title={t("app.account.mfa.qrTitle")}
              />
            </div>
          )}
          <p className="text-[12px] text-vx-fg-muted">{t("app.account.mfa.scan")}</p>
          <code className="block break-all rounded-lg bg-vx-panel p-3 text-[11px]">{pending.uri}</code>
          <p className="text-[12px] text-vx-fg-body">
            {t("app.account.mfa.secret")}{' '}<code className="break-all">{pending.secret}</code>
          </p>
          <div className="flex gap-2">
            <input
              value={code} onChange={(e) => setCode(e.target.value.trim())}
              inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={6}
              aria-label={t("app.account.mfa.code")}
              className="w-28 rounded-lg bg-vx-panel border border-vx-border px-3 py-2 text-[13px]"
            />
            <button
              type="button" disabled={busy || !CODE_RE.test(code)}
              onClick={() => run(async () => {
                const user = getStoredUserId();
                const nextAal = await verifyFactor(pending.factorId, code);
                if (user !== getStoredUserId()) return;
                setAal(nextAal);
                setPending(null); setCode('');
                await refresh();
                if (user !== getStoredUserId()) return;
                const result = await generateRecoveryCodes();
                if (user === getStoredUserId()) setRecoveryCodes(result.codes);
              })}
              className="rounded-full bg-vx-accent text-vx-accent-ink font-bold px-4 py-2 text-[13px] disabled:opacity-60"
            >
              {busy ? t("cinema.videoUpload.checking") : t("public.ConfirmDialog.confirm")}
            </button>
          </div>
        </div>
      )}

      {verified.length > 0 && (requireFresh ? !freshUntil : aal !== 'aal2') && (
        <div className="mt-4 flex gap-2">
          <input
            value={code} onChange={(e) => setCode(e.target.value.trim())}
            inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={6}
            aria-label={t("app.account.mfa.code")}
            className="w-28 rounded-lg bg-vx-panel border border-vx-border px-3 py-2 text-[13px]"
          />
          <button
            type="button" disabled={busy || !CODE_RE.test(code)}
            onClick={() => run(async () => {
              setAal(await verifyFactor(verified[0].id, code));
              setCode('');
              if (!recoveryCodes) onVerified?.();
            })}
            className="rounded-full bg-vx-accent text-vx-accent-ink font-bold px-4 py-2 text-[13px] disabled:opacity-60"
          >
            {busy ? t("cinema.videoUpload.checking") : requireFresh ? t("app.account.mfa.verify") : t("app.account.mfa.unlock")}
          </button>
        </div>
      )}

      {verified.length > 0 && (
        <RecoveryCodesPanel key={accountId} aal={aal} factors={verified} codes={recoveryCodes}
          onCodes={setRecoveryCodes} onSaved={() => { setRecoveryCodes(null); onVerified?.(); }} />
      )}

      {verified.length > 0 && !recoveryCodes && !requireFresh && aal === 'aal2' && (
        <button
          type="button" disabled={busy}
          onClick={() => run(async () => { await unenrollFactor(verified[0].id); await refresh(); })}
          className="mt-4 text-[13px] underline text-vx-fg-body disabled:opacity-60"
        >
          {t("app.account.mfa.remove")}</button>
      )}
    </div>
  );
}
