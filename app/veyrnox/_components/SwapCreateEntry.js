'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useResolvedSwap, TemplateSwapBoundary, TemplateSwapSummary } from './TemplateSwapBoundary.js';
import { ClipToolEntry } from './ClipToolEntry.js';
import { SwapComposer } from './SwapComposer.js';
import { SwapTemplatePreview } from './SwapTemplatePreview.js';
import { SwapAttemptStatus } from './SwapAttemptStatus.js';
function Placeholder() { return <div aria-busy="true" className="min-h-96" />; }
function Entry({ id, children }) {
  const resolved = useResolvedSwap();
  return <>{resolved?.offer ? (
    <section className="mx-auto grid max-w-4xl items-start gap-4 px-4 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] md:gap-7 md:py-8">
      <SwapTemplatePreview id={id} />
      <div className="min-w-0 space-y-3">
        <TemplateSwapSummary />
        <SwapComposer offer={resolved.offer} />
        <SwapAttemptStatus templateId={id} />
      </div>
    </section>
  ) : <>{resolved?.loading ? <Placeholder /> : children}<SwapAttemptStatus templateId={id} /></>}</>;
}
function QueryEntry({ children }) {
  const query = useSearchParams();
  const id = query.get('preset') || query.get('template') || query.get('template_id');
  const model = query.get('model');
  if (!id && !query.has('swap') && !query.has('videoFit') &&
      (model === 'seedance-2.5-edit' || model === 'seedance-2.5-extend')) {
    return <ClipToolEntry key={model} modelId={model} />;
  }
  return id ? <TemplateSwapBoundary key={id} id={id}><Entry id={id}>{children}</Entry></TemplateSwapBoundary> : children;
}
export function SwapCreateEntry({ children }) {
  return <Suspense fallback={<Placeholder />}><QueryEntry>{children}</QueryEntry></Suspense>;
}
