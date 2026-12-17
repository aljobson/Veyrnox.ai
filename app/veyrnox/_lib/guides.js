// The /guides pages: short how-tos. Every step describes something the
// product does today; numbers that can change (prices, limits) are stated
// only where the app itself states them (FAQ in tokens.js, the upload hints
// in SourcePickers.js). When one of those changes, change it here too.

export const GUIDES = [
  {
    id: 'veyrnox-user-guide',
    updated: '2026-12-09',
    title: 'Veyrnox.ai User Guide',
    summary: 'Plan, create, connect, edit and finish your work in one clear flow.',
    answer: 'Start with the result you want, choose the Veyrnox.ai workspace that fits it, and keep each useful result in your Library. Film Canvas helps you map bigger productions visually, while every paid generation still waits for you to review the live price and press Generate.',
    promise: 'The Veyrnox.ai rule: plan freely, see the live price before a paid step, and only you decide when to spend Credits.',
    steps: [
      { chapter: 'Choose your starting point', title: 'Start with the result', body: 'Use Create for an image or short video, Music for a song or sound, and Film Studio for a multi-shot production when that preview is available to you. If you want a quicker start, choose a template and change it to fit your idea.' },
      { title: 'Give Veyrnox.ai useful direction', body: 'Describe the subject, action, setting, mood and style. For video, also say what moves and how the camera moves. Add your own cleared image, video or audio only when the chosen model asks for it.' },
      { chapter: 'Plan on Film Canvas', title: 'Lay out the production visually', body: 'Film Canvas uses simple cards for prompts, references, images, video and audio. Place related cards near one another and connect them to show what should guide the next part of the production.' },
      { title: 'Branch without losing the good version', body: 'Create another card from a useful idea when you want to try a different look, shot or sound. Keep both paths on the canvas until you know which direction works best.' },
      { title: 'Prepare a card for Create', body: 'Open a card, refine its instructions and send the prepared idea to Create. Film Canvas organises the plan; it does not spend Credits or generate media by itself.' },
      { chapter: 'Create and refine', title: 'Review before you generate', body: 'Choose the model and settings, check the exact price shown in the workspace, and confirm you have the right to use any source files. Credits are spent only when you press Generate, and a failed generation is refunded automatically.' },
      { title: 'Keep the useful results', body: 'Your generation history appears in Library. Filter it, mark favourites, reuse a suitable result and download anything important before the retention date shown on its card.' },
      { chapter: 'Finish and share', title: 'Turn the pieces into a finished edit', body: 'Open Editors to choose the workspace that fits your media. Arrange the clips, sound and text you own, review the result, then export the finished file.' },
      { title: 'Publish only when you are ready', body: 'Download the finished file for safekeeping. If Publish is enabled for your workspace, review the destination, caption and timing yourself before anything is scheduled or shared.' },
      { title: 'Ask Vey when you get stuck', body: 'Use the Help button for guidance on the page you are viewing. Vey can explain the next step and point to a control, but it will not generate, publish, buy Credits or delete work for you.' },
    ],
    links: [{ label: 'Open Create', href: '/app/create' }, { label: 'Choose an editor', href: '/editors' }, { label: 'Open your Library', href: '/app/library' }],
  },
  {
    id: 'first-generation',
    updated: '2026-11-01',
    title: 'Create your first image or video',
    summary: 'Pick a model, see the price, generate.',
    // English-only lead that answers the question in two sentences (not in the
    // translation catalogs, so it is shown on the English page only).
    answer: 'Open Create, pick a model, write a prompt and press Generate. The price is shown above the button before you press it, and the credits come back automatically if the generation fails.',
    steps: [
      { title: 'Open the studio', body: 'Go to Create. Sign in or create an account first, then choose a paid plan or buy credits before generating.' },
      { title: 'Pick a model', body: 'The list on the right shows every model with its price in credits. Image, video and audio models all spend from the same balance.' },
      { title: 'Write the prompt', body: 'Describe what you want to see. For a video, say what moves and how the camera moves.' },
      { title: 'Check the cost', body: 'The total is shown above the Generate button before you press it. A 10-second clip costs twice a 5-second one, and choosing more than one image multiplies the price by the count.' },
      { title: 'Generate', body: 'Credits are taken when you press Generate. If the generation fails, they come back to your balance automatically.' },
    ],
    links: [{ label: 'Open the studio', href: '/app/create' }, { label: 'See every price', href: '/pricing' }],
  },
  {
    id: 'templates',
    updated: '2026-11-01',
    title: 'Start from a template',
    summary: 'A ready-made prompt, model and aspect ratio in one click.',
    // English-only lead that answers the question in two sentences (not in the
    // translation catalogs, so it is shown on the English page only).
    answer: 'Open a template and press Use this template: the studio opens with the prompt, model and aspect ratio already filled in. Nothing is charged until you press Generate.',
    steps: [
      { title: 'Browse the templates', body: 'Filter by category. Each card shows the model it runs on and its price.' },
      { title: 'Open one', body: 'The template page shows the full prompt, the cost and, if the model needs one, what you have to upload.' },
      { title: 'Use it', body: 'Use this template opens the studio with the prompt, model and aspect ratio filled in. Nothing is charged until you press Generate.' },
      { title: 'Change it to suit you', body: 'Edit the prompt before you generate. The template is a starting point, not a fixed recipe.' },
    ],
    links: [{ label: 'Browse templates', href: '/presets' }],
  },
  {
    id: 'your-own-files',
    updated: '2026-11-01',
    title: 'Work on your own image or video',
    summary: 'Upscale, cut out, expand, edit, animate or lip-sync a file you already have.',
    // English-only lead that answers the question in two sentences (not in the
    // translation catalogs, so it is shown on the English page only).
    answer: 'Pick a tool on the Tools page, add your PNG, JPEG, WebP, MP4, MP3 or WAV file within the size limit, confirm you have the right to use it, and generate. Prices and refunds work as for any other generation.',
    steps: [
      { title: 'Pick a tool', body: 'The Tools page lists every model that starts from your own file, what it needs and what it costs.' },
      { title: 'Add your file', body: 'Images can be PNG, JPEG or WebP up to 20 MB. Video is MP4 up to 100 MB. Speech is MP3 or WAV up to 20 MB.' },
      { title: 'Or reuse a result', body: 'For an image, From library lets you pick one you already generated instead of uploading it again.' },
      { title: 'Confirm you may use it', body: 'Tick the box stating you own the file or have the permission of everyone identifiable in it. The statement is recorded with the generation.' },
      { title: 'Generate', body: 'The price and the refund on failure work exactly as for any other generation.' },
    ],
    links: [{ label: 'See the tools', href: '/tools' }, { label: 'Acceptable Use', href: '/legal/aup' }],
  },
  {
    id: 'library',
    updated: '2026-11-01',
    title: 'Find and keep what you made',
    summary: 'Filter, star and download from your Library.',
    // English-only lead that answers the question in two sentences (not in the
    // translation catalogs, so it is shown on the English page only).
    answer: 'Every generation, failed ones included, is listed in your Library. Filter, star and download from there; files are not kept forever, so download what you need before the date shown on its card.',
    steps: [
      { title: 'Open the Library', body: 'Every generation is listed, including failed ones, so you can see what was refunded.' },
      { title: 'Filter', body: 'Filter by status and by type (images, video, audio), and switch between a grid and a list.' },
      { title: 'Star your favourites', body: 'The star on a card adds it to Favourites. Favourites are remembered in the browser you starred them in.' },
      { title: 'Download what you want to keep', body: 'Generated files are not stored forever. Each card says how long its file is kept; download anything you need before then.' },
    ],
    links: [{ label: 'Open the Library', href: '/app/library' }],
  },
  {
    id: 'credits',
    updated: '2026-11-01',
    // Explains rules rather than steps to follow, so it is not marked up as a HowTo.
    explainer: true,
    title: 'How credits and refunds work',
    summary: 'One balance, prices up front, automatic refunds.',
    // English-only lead that answers the question in two sentences (not in the
    // translation catalogs, so it is shown on the English page only).
    answer: 'Every model spends the same credit balance and shows its price before you generate. A failed generation is refunded automatically; new accounts receive no free generation credits, and purchased credit-pack credits never expire.',
    steps: [
      { title: 'One balance for everything', body: 'Images, video, audio and speech all spend the same credits. Every model shows its price before you generate.' },
      { title: 'Paid credits', body: 'Credit-pack credits never expire. Subscription credits expire at the end of their paid billing cycle and do not roll over.' },
      { title: 'Buying credits', body: 'Credit packs are bought on the Credits page through Stripe. Purchased credits never expire.' },
      { title: 'When something fails', body: 'If a generation fails, its credits return to your balance automatically. The Library shows the failed generation and its refund.' },
      { title: 'Limits', body: 'An account can start 10 generations per minute. Going over that is refused without charging you.' },
    ],
    links: [{ label: 'Credits and billing', href: '/app/credits' }, { label: 'Refund Policy', href: '/legal/refund' }],
  },
];

export function guideById(id) {
  return GUIDES.find((g) => g.id === id) || null;
}
