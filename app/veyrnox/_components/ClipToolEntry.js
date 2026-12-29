'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { seedance25Models } from '../../../lib/seedance25Client.mjs';
import { useCatalog } from '../_lib/useCatalog';
import { useOwnerProofCatalog } from '../_lib/useOwnerProofModels';
import { AppNav } from './NavBar';
import { Main } from './Main';
import { Seedance25Actions } from './Seedance25Actions';

// A whole-clip edit has its own upload, measured quote and confirmation contract.
// Keep the generic creation form unmounted so its draft cannot replace the requested action.
export function ClipToolEntry({ modelId }) {
  const { t } = useI18n();
  const { models, loading } = useCatalog();
  const catalog = useOwnerProofCatalog(models);
  const offer = seedance25Models(catalog).find(item => item.id === modelId);
  const [file, setFile] = useState(null);
  const [prompt, setPrompt] = useState('');
  return <>
    <AppNav active="create" />
    <Main className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <h1 className="text-2xl font-bold">{t(modelId === 'seedance-2.5-edit' ? 'app.seedance25.edit' : 'app.seedance25.extend')}</h1>
      <p className="text-sm text-vx-fg-muted">{t('app.seedance25.cap')}</p>
      {!offer ? <p role="status">{t(loading ? 'app.create.openingTemplate' : 'app.chat.error.model_not_found')}</p>
        : file ? <Seedance25Actions models={[offer]} file={file}
            inline={{ initial: prompt, update: setPrompt, back: () => setFile(null), backLabel: t('app.editor.project.chooseFile') }} />
        : <label className="block rounded-xl border border-vx-border p-4">
            {t('app.create.sources.video.label')} · {t('app.seedance25.price', { credits: modelId === 'seedance-2.5-edit' ? [offer.credits, offer.credits * 2].join('–') : offer.credits })}
            <input className="mt-3 block min-h-11 w-full" type="file" accept="video/mp4"
              onChange={event => setFile(event.target.files?.[0] ?? null)} />
          </label>}
      <Link href="/app/library" className="inline-block py-3 underline">{t('label.Library')}</Link>
    </Main>
  </>;
}
