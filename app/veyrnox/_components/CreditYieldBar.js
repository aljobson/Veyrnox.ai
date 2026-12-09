'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { modelWorkspaceHref, shelfName } from '../_lib/tokens';

const PACK_SIZES = [100, 300, 1000];
const PREFERRED_IDS = ['wan-2.5-kie', 'kling-2.6-pro-kie', 'flux-2-pro', 'ace-step'];

function representativeRows(catalog) {
  if (!Array.isArray(catalog) || catalog.length === 0) return [];
  const picked = [];
  const seen = new Set();

  for (const id of PREFERRED_IDS) {
    const match = catalog.find((model) => model.id === id && Number(model.credits) > 0);
    if (match && !seen.has(match.id)) {
      picked.push(match);
      seen.add(match.id);
    }
  }

  for (const kind of ['video', 'image', 'audio']) {
    if (picked.length >= 4) break;
    const fallback = catalog.find((model) => model.kind === kind && !model.gated && Number(model.credits) > 0 && !seen.has(model.id));
    if (fallback) {
      picked.push(fallback);
      seen.add(fallback.id);
    }
  }

  return picked.slice(0, 4);
}

export function CreditYieldBar({ catalog, heading, description }) {
  const { t } = useI18n();
  const [packCredits, setPackCredits] = useState(300);
  const rows = representativeRows(catalog);
  if (rows.length === 0) return null;

  return (
    <div className="vx-surface mt-8 rounded-2xl p-5 sm:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-black text-vx-fg">{heading}</p>
          <p className="mt-1 max-w-[64ch] text-xs leading-relaxed text-vx-fg-muted">{description}</p>
        </div>
        <div role="group" aria-label={heading} className="inline-flex items-center gap-1 self-start rounded-xl border border-vx-border bg-vx-base p-1 font-vx-mono text-xs vx-num sm:self-auto">
          {PACK_SIZES.map((size) => {
            const active = packCredits === size;
            return (
              <button
                key={size}
                type="button"
                aria-pressed={active}
                onClick={() => setPackCredits(size)}
                className={`vx-press cursor-pointer rounded-lg px-3 py-1.5 font-bold whitespace-nowrap transition-colors ${active ? 'bg-vx-accent text-vx-accent-ink' : 'text-vx-fg-muted hover:text-vx-fg'}`}
              >
                {t('pricing.cards.credits', { credits: size })}
              </button>
            );
          })}
        </div>
      </div>
      <div aria-live="polite" className="mt-5 grid grid-cols-2 gap-4 border-t border-vx-border pt-5 font-vx-mono text-xs vx-num md:grid-cols-4">
        {rows.map((model) => (
          <Link key={model.id} href={modelWorkspaceHref(model)} className="group -m-2 block rounded-xl p-2 transition-colors hover:bg-vx-panel-raised">
            <span className="block text-lg font-bold text-vx-money">{Math.floor(packCredits / model.credits)}</span>
            <span className="mt-0.5 block truncate text-vx-fg-muted group-hover:text-vx-fg">
              {shelfName(model.name)} ({t('pricing.cards.credits', { credits: model.credits })})
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
