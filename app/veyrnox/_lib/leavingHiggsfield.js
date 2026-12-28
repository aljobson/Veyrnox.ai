/**
 * The /leaving-higgsfield comparison. Our side is always passed in from the
 * live catalog and credit packs. Higgsfield's side is this dated record:
 * recheck every value against `sources` and move `checked` with it.
 */
export const HIGGSFIELD = {
  checked: '2026-12-28',
  sources: {
    prices: 'https://higgsfield.ai/pricing.md',
    plans: 'https://higgsfield.ai/blog/higgsfield-pricing-explained',
    terms: 'https://higgsfield.ai/terms-of-use-agreement',
  },
  // US dollars. `video` is whether the plan includes the video models in WORK.
  plans: [
    { name: 'Starter', credits: 270, firstMonth: 19, monthly: 19, yearlyPerMonth: 19, video: false },
    { name: 'Plus', credits: 1200, firstMonth: 47, monthly: 59, yearlyPerMonth: 30, video: true },
    { name: 'Ultra', credits: 3000, firstMonth: 79, monthly: 129, yearlyPerMonth: 45, video: true },
  ],
};

export const MONTHS = 3;

// The same job on both services. `model` is our public model id; `theirCredits`
// is what Higgsfield's own service quoted for that job on the checked date.
export const WORK = [
  { key: 'veo', model: 'veo-3.1-lite-a1', theirCredits: 12, video: true, max: 60, step: 1, start: 10, label: 'Veo 3.1 Lite clips', detail: '8 seconds each, 720p here' },
  { key: 'image', model: 'gpt-image-2.6', theirCredits: 1, video: false, max: 200, step: 5, start: 30, label: 'GPT Image 2.6 pictures', detail: '1K size' },
  { key: 'kling', model: 'kling-3.0-i2v-a1', theirCredits: 8.75, video: true, max: 150, step: 1, start: 0, label: 'Kling 3.0 Pro clips', detail: '5 seconds each, from your picture, no sound' },
];

// An extra checkout has to save more than this to be worth suggesting.
const EXTRA_PACK_CENTS = 50;

/** The packs that cover `need` credits: { cents, packs, left }. */
export function cheapestPacks(need, packs) {
  const [pack, ...smaller] = [...packs].sort((a, b) => b.credits - a.credits);
  const most = Math.ceil(need / pack.credits);
  const counts = smaller.length ? Array.from({ length: most + 1 }, (_, count) => count) : [most];
  const options = counts.map((count) => {
    const left = count * pack.credits - need;
    const rest = left >= 0 ? { cents: 0, packs: 0, left } : cheapestPacks(-left, smaller);
    return { cents: count * pack.price_usd_cents + rest.cents, packs: count + rest.packs, left: rest.left };
  });
  const rank = (option) => option.cents + option.packs * EXTRA_PACK_CENTS;
  return options.reduce((best, option) => (rank(option) < rank(best) ? option : best));
}

function verdictFor(ours, theirs) {
  if (ours.cents < Math.min(theirs.cents, theirs.yearlyCents)) return 'ours';
  return ours.cents < theirs.cents ? 'ours-monthly' : 'theirs';
}

/**
 * What MONTHS months of `amounts` (monthly counts by WORK key) cost.
 * `credits` is our live price for each key, `packs` our live packs.
 */
export function compareCosts(amounts, credits, packs) {
  const total = (price) => WORK.reduce((sum, item) => sum + amounts[item.key] * price(item), 0);
  const need = total((item) => credits[item.key]) * MONTHS;
  if (!need) return { verdict: 'nothing' };

  const theirCredits = total((item) => item.theirCredits);
  const wantsVideo = WORK.some((item) => item.video && amounts[item.key] > 0);
  const plan = HIGGSFIELD.plans.find((p) => p.credits >= theirCredits && (p.video || !wantsVideo));
  const theirs = {
    plan,
    cents: (plan.firstMonth + plan.monthly * (MONTHS - 1)) * 100,
    yearlyCents: plan.yearlyPerMonth * MONTHS * 100,
  };
  const ours = cheapestPacks(need, packs);
  return { ours, theirs, verdict: verdictFor(ours, theirs) };
}

const number = new Intl.NumberFormat('en-US');
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' });
export const formatNumber = (value) => number.format(value);
export const formatCents = (cents) => dollars.format(cents / 100);
