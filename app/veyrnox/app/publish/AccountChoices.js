'use client';
import { useI18n } from '../../../../components/I18nProvider';
import { accountReason } from '../../../../lib/social/carouselSelection.js';
import NetworkLogo from './NetworkLogo.js';

// Every connected account, usable ones first. One that cannot take the chosen files says why instead of going missing.
// A person disconnected a revoked account on purpose, so it is not listed.
export default function AccountChoices({ accounts, items, carouselEnabled, selectedIds, networkName, onToggle }) {
    const { t } = useI18n();
    const rows = (accounts || []).filter(account => account.status !== 'revoked').map(account => ({ account, reason: accountReason(account, items, carouselEnabled) }));
    return <ul className="flex flex-wrap gap-2">
        {[...rows.filter(row => !row.reason), ...rows.filter(row => row.reason)].map(({ account, reason }) => {
            const on = selectedIds.has(account.id);
            // A chosen account whose files changed stays clickable, so it can be taken off the post.
            const off = Boolean(reason) && !on;
            return <li key={account.id}>
                <button type="button" aria-pressed={on} aria-disabled={off || undefined} data-testid={`publish-account-${account.id}`} onClick={() => { if (!off) onToggle(account.id); }}
                    className={`inline-flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-1.5 text-start text-sm font-bold ${on ? 'border-vx-accent text-vx-accent' : off ? 'cursor-not-allowed border-dashed border-vx-border text-vx-fg-muted' : 'border-vx-border text-vx-fg'}`}>
                    <NetworkLogo network={account.network} className="h-4 w-4" />
                    {networkName(account.network)}: {account.display_name || account.external_account_id}
                    {reason && <span className="text-xs font-normal text-vx-fg-muted">{t(`app.publish.accountReason.${reason}`)}</span>}
                </button>
            </li>;
        })}
    </ul>;
}
