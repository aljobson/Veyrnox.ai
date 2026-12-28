'use client';

import { useState } from 'react';
import { getAccessToken } from '../../../../lib/authClient.js';
import { readOwnerProof } from '../../../../../lib/ownerProofOverlay.mjs';
import { supplierLimit } from '../../../../../lib/seedMargin.mjs';

export function PricingCheck({ plan }) {
    const { id, mode, values } = JSON.parse(plan);
    const [result, setResult] = useState(null);
    const [price, setPrice] = useState('');
    const limit = /^[1-9]\d{0,7}$/.test(price) && supplierLimit(Number(price));
    const needsAsset = mode === 'upscale' || values.audios > 0 ||
        (id === 'seedream-5-pro' && values.background === 'transparent');

    async function check() {
        setResult({ status: 'busy' });
        try {
            const token = getAccessToken();
            if (!token) throw new Error();
            const data = await readOwnerProof('/api/v1/owner-proof?review=seed&settings=' + encodeURIComponent(plan), token);
            if (token !== getAccessToken()) throw new Error();
            setResult(data);
        } catch { setResult({ status: 'error' }); }
    }

    return <div className="mt-4 space-y-3 rounded-xl border border-vx-border p-4">
        <p className="font-semibold">Private price check</p>
        <p>{needsAsset
            ? 'This setting needs a completed draft, an audio file or a transparent source. Save the draft for review.'
            : 'Uses Veyrnox.ai samples only. Checking the cost won’t generate media or change the catalogue.'}</p>
        {!needsAsset && <>
            <button type="button" onClick={check} disabled={result?.status === 'busy'}
                className="min-h-11 rounded-full border border-vx-border px-4 text-vx-accent disabled:opacity-50">
                {result?.status === 'busy' ? 'Checking…' : 'Check sample cost'}
            </button>
            <div role="status">
                {result?.status === 'error' && 'Cost unavailable. Check your owner sign-in and try again.'}
                {result?.status === 'provisional' && <p>Estimated cost of {result.estimate} supplier credits. The final charge can be higher. Pricing stays on hold.</p>}
                {result?.status === 'fixed' && <p>Sample cost of {result.cost} supplier credits. The minimum price is {result.minimum} Veyrnox.ai credits. Delivery still needs verification.</p>}
            </div>
        </>}
        <label className="flex flex-wrap items-center gap-3">Proposed Veyrnox.ai credits
            <input inputMode="numeric" value={price} maxLength={8} onChange={e => setPrice(e.target.value)}
                className="min-h-11 w-32 rounded-lg border border-vx-border bg-vx-panel px-3" />
        </label>
        <p aria-live="polite">{limit ? 'Maximum supplier cost for a 50% margin is ' + limit + ' credits.'
            : 'Enter a whole price from 1 to 10,000,000 to see the maximum supplier cost.'}
            {limit && result?.status === 'fixed' && Number(price) < result.minimum && ' This price is too low.'}
        </p>
    </div>;
}
