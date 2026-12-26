'use client';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../../components/I18nProvider';

import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../_components/ConfirmDialog';
import { hasUnsavedPost, setUnsavedPost } from './unsavedPost.js';
import { brandLabel } from '../../_lib/publishPresentation.js';
import { getSelectedSocialBrand, listSocialBrands, setSelectedSocialBrand } from '../../../lib/socialBrandClient.js';

export default function BrandSwitcher() {
  const { t } = useI18n();
  const [brands, setBrands] = useState(null);
  const [selected, setSelected] = useState('');
  const [asking, setAsking] = useState('');

  useEffect(() => {
    let active = true;
    listSocialBrands().then((result) => {
      if (!active) return;
      const available = result.brands || [];
      const stored = getSelectedSocialBrand();
      const current = available.some((brand) => brand.id === stored) ? stored : available[0]?.id || '';
      if (current !== stored) setSelectedSocialBrand(current);
      setSelected(current); setBrands(available);
    }).catch(() => { if (active) setBrands([]); });
    return () => { active = false; };
  }, []);

  // The brand is stored only once the page is sure to reload: everything on it belongs to the old one.
  function switchTo(brandId) {
    setUnsavedPost(false); setAsking('');
    setSelectedSocialBrand(brandId); setSelected(brandId);
    window.location.reload();
  }

  if (!brands?.length) return null;
  const current = brands.find((brand) => brand.id === selected) || brands[0];
  if (brands.length === 1) return <p className="mb-5 break-words text-xs text-vx-fg-muted">{t("app.publish.brand.label")}{' '}<strong className="text-vx-fg">{brandLabel(current)}</strong> · {tOr(t, `app.publish.role.${current.role}`, current.role)}</p>;
  return <><label className="mb-5 grid max-w-sm gap-1 text-xs font-bold text-vx-fg-muted">{t("app.publish.brand.working")}<select aria-label={t("app.publish.brand.working")} value={selected} onChange={(event) => (hasUnsavedPost() ? setAsking(event.target.value) : switchTo(event.target.value))} className="w-full min-w-0 rounded-xl border border-vx-border bg-vx-panel px-3 py-2 text-sm text-vx-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent">
      {brands.map((brand) => <option key={brand.id} value={brand.id}>{brandLabel(brand)} · {tOr(t, `app.publish.role.${brand.role}`, brand.role)}</option>)}
    </select>
  </label>
    {asking && <ConfirmDialog tone="danger" title={t('app.publish.brand.unsavedPost')} confirmLabel={t('app.publish.drafts.discard')}
      onConfirm={() => switchTo(asking)} onCancel={() => setAsking('')} />}
  </>;
}
