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
  useEffect(() => {
    const storage = deviceStorage();
    setHandover(storage ? readFirstRunHandover(storage, account) : null);
  }, [account]);
  const note = firstRunPaywallNote({ enabled: true, handover, models, live });
  if (note.kind === 'none') return null;
  return <p className="mt-3 max-w-2xl text-vx-fg-body" data-first-run-note>
    {note.kind === 'savedPrice'
      ? t('app.hardPaywall.firstRun.savedPrice', { model: note.model, credits: note.credits })
      : t('app.hardPaywall.firstRun.saved')}
  </p>;
}
