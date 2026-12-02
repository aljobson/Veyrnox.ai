'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { deviceStorage, readFirstRunHandover } from '../../../lib/firstRunHandover.js';
import { useCatalog } from '../_lib/useCatalog';
import { firstRunPaywallNote } from '../_lib/hardPaywallFirstRun.mjs';

// ADR-0380: after sign-up the typed words wait in the handover while the paywall holds the account. Say so. The words
// themselves are never shown or logged here; only whether they exist and which model they name.
export function HardPaywallFirstRunNote({ account }) {
  const { t } = useI18n();
  const { models, live } = useCatalog();
  const [handover, setHandover] = useState(null);
  // The handover can expire, be taken or be removed in another tab while this paywall stays open: read it again on
  // focus, when the tab becomes visible and when storage changes.
  useEffect(() => {
    const read = () => {
      const storage = deviceStorage();
      setHandover(storage ? readFirstRunHandover(storage, account) : null);
    };
    read();
    window.addEventListener('focus', read);
    window.addEventListener('storage', read);
    document.addEventListener('visibilitychange', read);
    return () => {
      window.removeEventListener('focus', read);
      window.removeEventListener('storage', read);
      document.removeEventListener('visibilitychange', read);
    };
  }, [account]);
  const note = firstRunPaywallNote({ enabled: true, handover, models, live });
  if (note.kind === 'none') return null;
  return <p className="mt-3 max-w-2xl text-vx-fg-body" data-first-run-note>
    {note.kind === 'savedPrice'
      ? t('app.hardPaywall.firstRun.savedPrice', { model: note.model, credits: note.credits })
      : t('app.hardPaywall.firstRun.saved')}
  </p>;
}
