'use client';

import { useState } from 'react';
import { getAccessToken } from '../../../../lib/authClient.js';
import { readOwnerProof } from '../../../../../lib/ownerProofOverlay.mjs';
import { supplierLimit } from '../../../../../lib/seedMargin.mjs';
import { reviewCost } from '../../../../../lib/seedCostReview.mjs';

const action = 'min-h-11 rounded-full border border-vx-border px-4 text-vx-accent disabled:opacity-50';
const decisions = {
    unknown: '',
    over: 'Above the supplier limit at this price.',
    within: 'Meets both pricing rules. Delivery still needs verification.',
    provisional: 'Within the limit so far. The final charge can be higher.',
};

async function ownerCheck(query) {
    const token = getAccessToken();
    if (!token) throw new Error();
    const data = await readOwnerProof('/api/v1/owner-proof?review=' + query, token);
    if (token !== getAccessToken()) throw new Error();
    return data;
}

function PriceResult({ title, result, price }) {
    if (!result) return null;
    const cost = reviewCost(result, price);
    if (!cost) return <p>{title} cost unavailable. Check your owner sign-in or try again later.</p>;
    return <div className="rounded-lg bg-vx-panel p-3">
        <strong>{title} · {cost.cost} supplier credits</strong>
        <p>{cost.minimum === null ? 'Estimate only. Pricing stays on hold.'
            : 'Fixed sample cost. Minimum price of ' + cost.minimum + ' Veyrnox.ai credits. Delivery still needs verification.'}</p>
        {cost.fit !== 'unknown' && <p className="mt-1 font-medium">{decisions[cost.fit]}</p>}
    </div>;
}

export function PricingCheck({ plan }) {
    const { id, mode, values } = JSON.parse(plan);
    const [results, setResults] = useState([]);
    const [busy, setBusy] = useState(false);
    const [price, setPrice] = useState('');
    const limit = /^[1-9]\d{0,7}$/.test(price) && supplierLimit(Number(price));
    const video = id.startsWith('seedance-');
    const alpha = id === 'seedream-5-pro' && values.background === 'transparent';

    async function check(compare) {
        setBusy(true);
        setResults([]);
        const query = '&settings=' + encodeURIComponent(plan);
        const routes = compare ? ['seed', 'seed-direct'] : ['seed'];
        const samples = await Promise.all(routes.map(route => ownerCheck(route + query).catch(() => ({ status: 'error' }))));
        setResults(samples);
        setBusy(false);
    }

    if (mode === 'upscale') return <p className="mt-3">{'A real draft is needed for this price. You can save the settings for later.'}</p>;
    return <div className="mt-4 space-y-3 rounded-xl border border-vx-border p-4">
        <p className="font-semibold">Private price check</p>
        <p>{'Checking uses Veyrnox.ai samples. No generation, charge or catalogue change.'}
            {alpha && ' Uses one PNG with transparency.'}
            {!!(values.audios || values.videos) && ' Each audio or video slot uses a 2.5-second sample.'}
        </p>
        <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => check(false)} disabled={busy} className={action}>
                {busy ? 'Checking…' : 'Check sample cost'}
            </button>
            {video && <button type="button" onClick={() => check(true)} disabled={busy} className={action}>
                {'Compare standard and direct'}
            </button>}
        </div>
        <label className="flex flex-wrap items-center gap-3">Proposed Veyrnox.ai credits
            <input inputMode="numeric" value={price} maxLength={8} onChange={e => setPrice(e.target.value)}
                className="min-h-11 w-32 rounded-lg border border-vx-border bg-vx-panel px-3" />
        </label>
        <div role="status" className="space-y-3">
            <p>{limit ? 'Supplier limit of ' + limit + ' credits for the 50% margin and 1.5× conversion rules.'
                : 'Enter a whole price from 1 to 10,000,000 to compare costs with your limit.'}</p>
            <PriceResult title={'Standard'} result={results[0]} price={price} />
            <PriceResult title={'Direct'} result={results[1]} price={price} />
        </div>
    </div>;
}

export function ImageListings() {
    const [state, setState] = useState(null);
    async function check() {
        setState('busy');
        try {
            const { listings } = await ownerCheck('image-listings');
            if (!Array.isArray(listings) || listings.length !== 3) throw new Error();
            setState(listings);
        } catch { setState('error'); }
    }
    return <div className="mt-4 space-y-3 border-t border-vx-border pt-4">
        <button type="button" onClick={check} disabled={state === 'busy'} className={action}>
            {state === 'busy' ? 'Checking listings…' : 'Check missing image models'}
        </button>
        <div role="status">
            {state === 'error' && 'Cannot verify the supplier directory right now.'}
            {Array.isArray(state) && <ul>{state.map(row =>
                <li key={row.name} className="py-1"><strong>{row.name}</strong> · {row.matches
                    ? 'Listing found. Verify the version, cost and delivery before release.'
                    : 'No exact image listing found.'}</li>)}</ul>}
        </div>
    </div>;
}
