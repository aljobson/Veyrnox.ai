import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { AUTO_PRODUCT_DOCS, AUTO_PRODUCT_INVENTORY } from '../lib/generatedProductInventory.js';
import { buildVeyKnowledgeArtifact, renderVeyKnowledgeModule } from '../scripts/lib/vey-knowledge-source.mjs';

const root = process.cwd();
const retiredFilmStudioKnowledge = {
    controls: new Set(['Import studio JSON', 'Prepare 16:9 master']),
    links: new Set(['/legal/aup']),
    descriptions: new Set([
        'Your current film is still here. Export it first if you want to keep a separate copy.',
        'The studio export contains your project documents and this folder structure.',
        'Create an exact 16:9 master at 1920×1080. The picture fills the frame with a centre crop, without stretching. The shot card sets the length. Export is free. Masters prepared from a Library take can be saved directly to your Library.',
        'To save directly to Library, log a Library take ID and prepare its master without choosing a local file.',
        'Saving is free. The video stays in your Library until its source take expires, up to 90 days.',
    ]),
};
// The live figure beside the catalog was retired with its category tabs, and the page intro and preview notes were shortened.
const retiredOddlingsKnowledge = {
    headings: new Set(['Pick it, see it.']),
    controls: new Set(['Catalog category']),
    descriptions: new Set([
        'Local moodboard preview; describe what to borrow below.',
        'Build a fictional adult creator with a repeatable silhouette, worldview and show—then hand the finished draft to Create.',
        'Explore expressive silhouettes, statement fashion, sculptural hair and contemporary basics. Choose head, body and individual feature sizes independently, then refine your character for portraits and motion. Dancing puppet previews in Explore are free: no generation or credits.',
        'A simple preview. The final picture is made by AI from these choices.',
        'Change anything, anytime, like a character creator. Every choice updates the real generation prompt.',
        'MEET THE CAST · TAP A PORTRAIT FOR ITS CHARACTER SHEET',
        'Free dancing puppet previews · blinking, breathing, head bobs, shoulder pumps, arm swings, hip shifts and alternating steps with still backgrounds · no generation or credits. Covered eyes use stylized shutters. Reduced-motion settings respected. For generated action videos, use Animate this character (paid).',
    ]),
};
const retiredSocialCinemaKnowledge = {
    headings: new Set(['Stories worth coming back for.']),
    controls: new Set(['Social Cinema']),
    descriptions: new Set(['Original episodes. Ongoing series. An audience with a say in what happens next.']),
};
// The chat settings sidebar was folded into the message box: Thinking, Web search, Deep research and image
// attachment are controls in its setup row, which simply hides an option a model does not offer.
const retiredChatKnowledge = {
    controls: new Set(['Capabilities', 'Tools']),
    descriptions: new Set(['This model does not offer Thinking.', 'This model cannot read images.', 'This model does not offer Web search.']),
};
// The source-rights tick on Create was removed: the statement now lives in the Terms of Service and
// Acceptable Use Policy, so its help line, its Acceptable Use link and its assistant target are retired.
const retiredCreateKnowledge = {
    descriptions: new Set([
        'This confirmation applies only to this tab and these sources. Replacing a source or opening another draft requires a new confirmation.',
        // The voice field now appends a live character count to this help.
        'Describe how the voice sounds (age, accent, pace, tone), not a real person. The box above holds the words it will say, up to 1,000 characters.',
        // One-screen Create: goal help and the secondary credit-comparison paragraph are deliberately removed.
        'Free to use — this only narrows the model list and picks its lowest-cost open option.',
        'Compare a monthly plan with a one-off pack before leaving the Studio.',
        // The owner removed the Terms reminder under the Create button; sign-in still links the Terms.
        'Commercial use depends on the selected model and provider terms. Check the Terms before publishing.',
    ]),
    controls: new Set(['Generation model']), // The native select is replaced by the Model chip.

    links: new Set(['/legal/aup']),
    targets: new Set(['create.consent']),
};
// The same move retired the Editor panel's Acceptable Use link, and the Terms and Acceptable Use Policy
// paragraphs that described asking for the tick now say the statement is made by attaching a file.
// Project JSON save/open controls were removed from the editor (JSON is too technical for users).
const retiredEditorKnowledge = { links: new Set(['/legal/aup']), controls: new Set(['Download project file','Files Project files','Choose project JSON file','Local project files']), descriptions: new Set(['Opening project file…','Timestamped VTT and enhanced LRC retain word timing. JSON accepts word/start/end in seconds. ASS retains text and cue timing; its style tags use your editor style.','Detach from the cloud project before opening a local project file.','Project files contain your edits and media details. Keep the original media and font files; reopening may require relinking them.']) };
// The layout's success card used to link to the Library ("Open Library"). The Ready card that replaced it
// opens the result itself, so legal pages (whose only Library link came from that card) no longer list it.
const retiredReadyCardLibraryLink = new Set(['/legal/aup', '/legal/cinema-content', '/legal/gdpr', '/legal/privacy', '/legal/refund', '/legal/terms']);
const retiredLegalKnowledge = {
    // ADR-0411: any payment for Credits can earn the referrer a reward, not only a Pack.
    '/legal/privacy': new Set(["If you join through someone's referral link, we record which account referred yours. That person can see how many friends joined through their link and is never told who you are. If you buy a Credit Pack, they may earn Credits as described in the Terms; the reward is reversed if that purchase is refunded or disputed."]),
    '/legal/aup': new Set(['Before you upload a photo, a video or a recording of a voice, you must either own it or have the permission of everyone identifiable in it. When a generation takes an upload, we ask you to confirm that, and we record the confirmation against that job. Confirming it falsely is a breach of these terms.']),
    '/legal/terms': new Set(['You keep whatever rights you hold in the prompts and reference files you upload. You grant us a licence to process them solely to run the service.']),
    '/legal/refund': new Set([
        'Free credits',
        'The 10 credits granted on sign-up have no cash value, are not refundable in money, and expire 90 days after they are granted if unused. Purchased credits never expire.',
        'Refund requests that indicate abuse of the free-credit grant or the service may be declined.',
    ]),
};
// 17 November 2026: the legal pages stopped naming suppliers, hosting layers and regions and dropped system-internals detail.
// These are the English paragraphs and headings they replaced or removed; the remaining wording is pinned by legalTranslation.test.mjs.
const retiredSupplierDisclosure = [
    "Optional session replay",
    "if you separately consent, a privacy-masked reconstruction of up to 100% of eligible browser sessions. All text and inputs are masked; images, video, audio, canvas and iframes are blocked; console output, request or response bodies and headers are not recorded; and replay is disabled on sign-in, account, admin and payment pages.",
    "credit packs are sold through Stripe Managed Payments, under which Stripe, Inc. is the Merchant of Record and seller of record, and charges and remits any VAT or sales tax. Stripe collects your payment details, billing address and any tax information as its own controller, under its own privacy policy. We receive the payment reference, amount, currency, country and email so we can add the credits to your account. We never see or store full card numbers.",
    "Where your data lives",
    "We run on Supabase for the database and authentication, and on Cloudflare for edge hosting and object storage. Account data, credit ledger, generation metadata and your chat conversations sit in our Supabase database, which is hosted in the European Union (Frankfurt, Germany). Generated media is stored in the European Union, in Cloudflare R2 with an EU jurisdictional restriction. If you consent to optional analytics, analytics, masked replay and error events are processed in PostHog Cloud EU. Your prompts, chat messages and reference files or images are transmitted to the third-party model provider that runs the model you selected, through our model gateway, for the sole purpose of producing your output. For chat we ask the gateway to use only providers that do not store your content or use it to train models. If you switch on Web search, your question is also sent to a web search provider. When Web search runs through our own search, that provider is Exa (exa.ai) or Parallel (parallel.ai), depending on the service configuration. It receives your question as the search query; Parallel also receives a chat conversation identifier and the selected model identifier, and the text of the pages it finds is sent, through our model gateway, to the model provider along with your question so the answer can cite sources.",
    "Some of the companies that process your personal data are outside the United Kingdom and the EEA: our edge hosting, the model providers, and Stripe, Inc. (United States), which is the Merchant of Record for credit pack purchases. Where your personal data is processed outside the United Kingdom or the EEA, we rely on the UK International Data Transfer Agreement or the EU Standard Contractual Clauses with the company concerned. If we move the database to another region we will update this page before the move takes effect.",
    "We store the connected channel details, granted permissions, posting history and analytics in our Supabase database. Access and refresh tokens are encrypted before storage and used by our server to make the authorized YouTube API calls, including scheduled uploads. Selecting a Library video does not by itself upload it to YouTube. When you post or schedule it, we send the selected video and its title and description to YouTube.",
    "Disconnecting a channel removes its stored access and refresh tokens and stops further publishing and analytics collection for that connection. It does not delete videos already uploaded to YouTube. Account details, posting history and previously collected analytics remain part of your Veyrnox.ai account; you can request their deletion using the contact and data-rights process below. You can also revoke Veyrnox.ai Publish’s access through your Google Account.",
    "How we protect your data",
    "We use the following safeguards to protect personal data, including sensitive Google user data obtained through the YouTube API, against unauthorized access and disclosure:",
    "Encryption in transit",
    "we use HTTPS/TLS to encrypt data sent between your browser and Veyrnox.ai, and between our servers and Google’s APIs and our database.",
    "Protection of stored OAuth tokens",
    "YouTube access and refresh tokens are encrypted with AES-256-GCM before they are stored in our database. The encryption key is held separately in a server-side secret. Tokens are used by our servers for the features you authorize and are not returned to the browser in connected-account responses.",
    "Access controls",
    "our APIs verify your signed-in identity and check that the connected accounts and associated data belong to you. Connected-account and analytics tables use database row-level security, with access through controlled server-side operations rather than direct browser access.",
    "Planned model processor: BytePlus",
    "BytePlus Pte. Ltd. (Singapore) is a planned processor for selected Seedance video models. These models are not currently available on Veyrnox.ai. When enabled, choosing one of these models will send your prompt and any reference images to BytePlus ModelArk in Singapore to generate your video. This processing takes place outside the United Kingdom and the EEA; storing the finished video in our EU storage does not keep the generation processing within those regions.",
    "We will enable these models only after the applicable data-processing and international-transfer arrangements are in place. We will update this notice when the models become available.",
    "Completed Publish uploads stay in your Publish uploads until removed. A file used by a draft, scheduled or in-progress post cannot be removed until that post finishes or is canceled; its metadata remains in the posting history. Abandoned uploads are deleted after 24 hours. Removing an unused file queues its storage deletion after its upload link expires, normally within 20 minutes.",
    "Chat conversations are kept until you delete them. Deleting a chat removes it and its messages from our database straight away.",
    "Our database is backed up daily and each backup is kept for around seven days, so a chat you delete can remain in a backup for up to that long before it expires.",
    "Images you upload to a chat are kept in our storage only long enough to answer, and are deleted within 24 hours. An image you pick from your Library for a chat stays in your Library, and is sent to the model provider to answer. If you choose a video, your browser takes a few still frames from it and those are attached as images; the video itself is not uploaded.",
    "Ledger records are kept for as long as your account exists plus the period required by tax law. A chat reply’s entry in your credit history records which model, which options and the Credits charged; it never contains the text of your messages.",
    "Request logs are kept for a short security window and then discarded.",
    "Optional product analytics and error events are kept for up to 12 months. Optional session replays are kept for up to 30 days. Withdrawing consent stops new collection; you can also ask us to delete existing events linked to your account.",
    "You can delete your account yourself from Account & security. Deleting it signs you out everywhere and erases your sign-in, your chats, personas and folders, your generated files and the prompts behind them, your Publish connections and their stored access tokens, and your referral code. Credits you have not used are forfeited and nothing is refunded; the screen tells you how many before you confirm. We cannot delete an account while a payment dispute or a content hold is open, while a subscription is active, or while a generation is still running; the screen says which applies.",
    "To stop deleting and re-registering from restoring the free sign-up Credits, we keep a one-way hash of your email address after you delete. We hold it only for fraud prevention, on the basis of our legitimate interest, and use it for nothing else. Nothing is posted to or removed from networks you published to: revoke Veyrnox.ai’s access in each network’s own settings.",
    "Sharing",
    "We share data only with the companies needed to run the service: authentication and database hosting, edge hosting and storage, PostHog for optional consented analytics and diagnostics, AI model providers and the model gateway that routes requests to them, web search providers when you switch on Web search (Exa or Parallel, when it runs through our own search), Resend for the emails we send about your account, and Stripe, Inc. for credit pack purchases. Stripe, Inc. acts as its own controller for the purchase it makes as Merchant of Record. When you schedule a Publish post, we send its media and caption to the social networks you select. Uploading a file alone does not send it to a social network. We do not sell personal data. Sentry processes the necessary server error reports described above.",
    "We also use Sentry for necessary server-side error reporting, independently of your optional analytics choice. To diagnose failures and protect the service, reports include error types, code locations and sanitized route paths. Reports are configured to exclude prompts, chat text, media, passwords, payment details, request bodies, headers, cookies and signed link tokens. This is not browser analytics or session replay.",
    "We use cookies and local storage that are strictly necessary to remember your sign-in, preferences and privacy choice and to keep the service working. If you open a friend’s referral link, we keep that link’s code in your browser’s local storage for up to three days so it can be linked to your account when you sign up, then remove it. PostHog analytics storage is off by default and starts only if you choose Analytics only or Analytics & replay. You can change or withdraw that choice at any time with the Privacy choices button. We do not use advertising trackers.",
    "Service providers",
    "Supabase — authentication and database; Cloudflare — hosting, storage, video and security; PostHog — optional analytics and replay; Sentry — necessary server diagnostics; Fly.io — media scanning and rendering; Expo — push delivery; fal.ai — generation; Crun — generation; Higgsfield — planned generation (prompts, reference images and generation settings; trains on outputs unless the account-level Console opt-out is on, which we must enable before using this provider); Kie.ai — generation; GrsAI — generation; OpenRouter — model gateway and chat; ElevenLabs — speech generation; Exa — optional web search; Parallel — optional web search; Resend — service email; RevenueCat — store purchase coordination; Stripe — checkout and subscriptions; separate controller for Merchant of Record purchases; Apple — sign-in, store purchases and push transport; Google — sign-in and store purchases; BytePlus — planned video generation.",
    "Retention periods for store customer records, referral rewards, security events and push records are being finalised.",
    "Where data is processed",
    "Our database, which holds account data, the credit ledger, generation metadata and chat conversations, is hosted in the European Union (Frankfurt, Germany). Generated media is stored in the European Union, in Cloudflare R2 with an EU jurisdictional restriction. Model providers may process your prompt and reference files outside the UK or EEA for the duration of the generation. For every transfer outside the UK or EEA we rely on the UK International Data Transfer Agreement or the EU Standard Contractual Clauses with the processor concerned.",
    "See  for service providers, retention and the lawful bases for each purpose.",
    "Privacy Policy",
    "Credit packs are sold through Stripe Checkout. Under Stripe Managed Payments, Stripe, Inc. is the Merchant of Record and the seller of record for your credit pack purchase: Stripe takes the payment, charges and remits any VAT or sales tax due for your location, and issues your receipt. The total including tax is shown before you pay. Veyrnox Ltd provides the Veyrnox.ai service that the credits are spent on, and these terms govern your use of it. Stripe handles your card details; we never see them.",
    "You can stop renewal from the Publish Plan page or its Stripe billing portal. You will not be charged for another cycle, and paid features continue until the displayed paid-period end.",
    "You can cancel from the Cinema Pass page or use its Stripe billing portal. Outside the initial cooling-off period, cancellation stops the next renewal and access continues until the displayed paid-period end.",
    "You can stop weekly, monthly or annual renewal from the Publish Plan page or its Stripe billing portal. The Plan continues until the current paid period ends.",
    "You can cancel from the Cinema Pass page or its Stripe billing portal. After the initial cooling-off period, cancellation stops renewal and the Pass continues until the current paid period ends."
];
const isRetiredSupplierDisclosure = (route, field, expected) => ['/legal/privacy', '/legal/gdpr', '/legal/terms', '/legal/refund'].includes(route) && ['descriptions', 'headings'].includes(field)
    && retiredSupplierDisclosure.some(old => old === expected || old.includes(expected) || expected.includes(old));
// ADR-0262: each attachment supplies its own type; the global media-type
// selector and the single-selection instruction were replaced by an ordered strip.
// Posting became part of the Publish Plan on 31 December 2026 (ADR-0063), so the free-posting lines went.
const retiredPublishKnowledge = {
    controls: new Set(['Media type', 'Choose file from device', 'Upload progress']),
    descriptions: new Set([
        'Media selected. Choose accounts, add a caption and confirm when to post.',
        'No uploads yet. Choose a file from your device.',
        'Free posts to one account at a time. Upgrade for multi-account publishing .',
        'Post now is included with Free. Upgrade to schedule posts .',
    ]),
};
// WCAG 2.5.3 (Label in Name): the editor's "Fit all" button's accessible name now starts with its visible text,
// so the former standalone label "Fit whole timeline" became "Fit all, Fit whole timeline".
const replacedEditorKnowledge = {
    controls: new Set(['Fit whole timeline']),
};
const extendedAccountKnowledge = new Set([
    // A cancelled plan's remaining time ends with the account (ADR-0111 amendment 5).
    'Permanently delete your account, library, chats and Publish connections. Unused Credits are forfeited and nothing is refunded. Payment records we must keep (see our Privacy Policy) stay without your name.',
    'When a friend you refer buys their first Credit Pack, you earn Credits worth 10% of that Pack, added to your balance 14 days later if the purchase has not been refunded or disputed. Credits only; they never expire. Nothing is paid out as money.',
]);
// The public and signed-in preset galleries now distinguish Veyrnox templates
// from CRUN provider previews instead of presenting the old model-count line.
const retiredTemplateCountKnowledge = new Set(['{templates} on {models}']);
// The floating mail and back-to-top buttons no longer sit over every page:
// support is in the help panel, the page menu and the footer, and Back to top
// is a footer link, so studio pages without a footer no longer list either.
// "Contact support" is still in the help panel, as a link, and links are not controls.
const retiredFloatingChromeKnowledge = { controls: new Set(['Back to top', 'Contact support by email', 'Contact support']) };
// Home now embeds the full unified catalogue, so its legacy 166-card gallery
// heading, help and filter copy are intentionally replaced by the exact same
// catalogue UI and search control as /app/templates.
const retiredHomeTemplateKnowledge = {
    headings: new Set(['Explore presets']),
    descriptions: new Set([
        'Each one opens the studio on its model and prompt, priced before you press Generate.',
        'Showing {shown} of {total} templates',
    ]),
    controls: new Set(['Filter templates']),
};

// Explicit ADR-0386 copy changes; every other captured fact still has to survive.
const repriceKnowledge = text => text
    .replace('Want prompt feedback? Studio skills cost 2 Credits a reply:', 'Review the price before each reply. Generation is charged separately. Get help with')
    .replace('The 10 credits granted on sign-up', 'The 50 credits granted on sign-up')
    .replace('New accounts receive 10 free credits.', 'New accounts receive 50 free credits.');

// The frozen one-screen work order explicitly retires these decorative/help surfaces.
const retiredOneScreenKnowledge = {
    // ADR-0414: the section links come from lib/adminTabs.js (tests/adminOverview.test.mjs checks that none is missing).
    '/app/admin': {
        headings: new Set(['By model']),
        links: new Set(['users', 'cinema', 'violations', 'appeals', 'reports', 'webhooks', 'security'].map(id => `/app/admin/${id}`)),
    },
    '/app/admin/users': {
        headings: new Set(['Account ledger']),
        descriptions: new Set(['Every credit movement on one account, with the reason the ledger recorded, and the append-only action log. A grant adds Pack credits through the ledger with your email and a note that only administrators see; it cannot be edited afterwards. Content warnings and takedowns are recorded on the violations page .']),
    },
    '/app/text-to-speech': {
        headings: new Set(['Give the script a voice.', 'Script', 'See the result before you start']),
        descriptions: new Set(['TEXT TO SPEECH STUDIO', '17 stock voices · 17 named languages plus auto-detect · no cloning', 'PRICE PINNED · STOCK VOICES · REFUND ON FAILURE']),
    },
    '/app/video-agent': {
        headings: new Set(['Before you start', 'Money', 'What happens after you approve', 'Writing a good brief']),
        controls: new Set(['How Video Agent works', 'Approve and create it · {credits} cr']),
        descriptions: new Set([
            'Describe the video you want. The agent plans it, shows you the price, and only makes it after you approve.',
            'Making a video can take several minutes. It keeps running if you leave this page, and your finished video appears on this page when it is ready.',
            "The price on the plan is the price you pay. Nothing is charged until you approve, and if the video can't be made the Credits are returned automatically.",
        ]),
    },
    '/app/music/[[...path]]': {
        controls: new Set(['Fine-tune scenes +', 'Output details']),
        descriptions: new Set(['Choose a song, describe the world, then review the exact price before creating.', 'Private by default. A finished video appears in AI Social Streaming only if you choose to post it afterwards.']),
    },
};

// Owner, 2026-12-11: fewer messages on screen. Page and section intros that only described the screen were removed.
const retiredIntroKnowledge = {
    "/app/chat": new Set([
        "A persona is saved instructions, a default model and options. It starts a new chat and never changes one you already have. It costs nothing to keep.",
        "Pick up to four to work together. They prepare the job; you press Generate in the Studio.",
        "Show only models at these prices per reply. Pick none to see them all.",
        "Choose a model and the controls it supports below. The displayed price includes the selected length and quantity, and every finished result is saved to your Library.",
    ]),
    "/app/create": new Set([
        "Local uploads need reattaching after a reload. Saved Library sources restore automatically.",
        "Explore body shapes, sculptural hair, imaginative costumes and fantasy characters. Build a distinctive personality, visual style and recurring show.",
        "Remix one changes a styling trait. Choose body shape and arm, leg, hand and foot sizes yourself in Body.",
    ]),
    "/app/credits": new Set([
        "All credit movements on your account, across devices. Charges and refunds appear separately.",
    ]),
    "/app/editor": new Set([
        "Import timed subtitles or write captions. Text and timing remain editable.",
        "Original editable styles for titles, labels and captions.",
    ]),
    "/app/film-studio": new Set([
        "Choose the tools you already use. Every later stage uses these choices.",
    ]),
    "/app/oddlings": new Set([
        "Save a character on the left and it will appear here on this browser.",
        "Change anything, anytime, like a character creator. Every choice updates the real generation prompt.",
    ]),
    "/app/projects": new Set([
        "A home for your next idea. Create and manage projects in your workspace.",
    ]),
    "/app/projects/[id]": new Set([
        "Capture the idea, audience, and direction. Your changes save automatically.",
        "These settings belong to this project. They do not change existing media in your library.",
        "Each save keeps a snapshot. Restore a previous version whenever you need.",
    ]),
    "/app/publish": new Set([
        "Choose a platform and tailor its caption. Leave it empty to use the main caption.",
        "Reuse caption text and connected accounts. Media is always chosen separately.",
    ]),
    "/app/publish/activity": new Set([
        "See who changed publishing settings, conversations, approvals and team access for this brand.",
    ]),
    "/app/publish/ads": new Set([
        "Prepare standalone campaigns or boost a published post across supported ad networks.",
    ]),
    "/app/publish/analytics": new Set([
        "Compare formats, find your strongest posts and see which hashtags accompany engagement. Metrics are lifetime totals reported by the platform.",
    ]),
    "/app/publish/autolists": new Set([
        "Turn RSS or Atom feed items into queue-ready posts without copying feed HTML or media.",
    ]),
    "/app/publish/calendar": new Set([
        "Scheduled and completed posts. Cancel an untouched post safely, then restore it when you are ready.",
    ]),
    "/app/publish/commerce": new Set([
        "Build a product catalogue with variants, inventory, collections and discounts for social campaigns.",
    ]),
    "/app/publish/contacts": new Set([
        "People who have messaged or commented across your connected accounts, with shared tags, consent status and private team notes.",
    ]),
    "/app/publish/developer": new Set([
        "Create scoped API keys and signed webhook endpoints for your Publish integrations. Secrets are shown once.",
        "Inspect recent customer API outcomes without exposing request bodies or credentials.",
    ]),
    "/app/publish/inbox": new Set([
        "Read messages, comments and reviews across connected accounts. Switch to one account whenever you need its own inbox.",
        "Message volume and team response performance across this inbox.",
    ]),
    "/app/publish/queues": new Set([
        "Set recurring weekly times, then send finished posts to the next open slot.",
    ]),
    "/app/publish/reports": new Set([
        "Save branded analytics views for regular client and team reporting.",
        "Choose the repeatable view. Running it always uses the latest available provider data.",
    ]),
    "/app/publish/smartlink": new Set([
        "One branded page for every place you want your audience to go, with click totals built in.",
    ]),
    "/app/publish/team": new Set([
        "Invite people to your brand, assign clear roles and keep access under your control.",
    ]),
};

// WEB-UI-SMELLS-01 reworded these items (Create, not Make; plainer ledger and
// error copy). Each old line must be replaced by its new wording, never dropped.
// The credit-pack sheet is no longer on every route through the navigation bar.
// Both the tax disclosure and the refund link must remain on Credits.
function movedToCredits(field, text) {
    const packTax = 'Prices are in USD and exclude tax. Stripe, Inc. is the Merchant of Record for credit pack purchases and charges and remits any VAT or sales tax for your location; your total including tax is shown at checkout before you pay.';
    if (!(field === 'links' && text === '/legal/refund') && !(field === 'descriptions' && text === packTax)) return false;
    return AUTO_PRODUCT_INVENTORY.find(item => item.route === '/app/credits')?.[field]?.includes(text);
}

const rewordedCopyKnowledge = new Map([
    // Publish QA, 2026-12-26: buttons name what they delete, and the wording says what an import and a plan do.
    ["Delete Autolist", "Delete {name}?"],
    ["Delete queue", "Delete {name}?"],
    ["Headers: external_id, name, tags, subscription_status, notes. Separate tags with |. Missing consent status defaults to unknown.",
     "Headers: external_id, name, tags, subscription_status, notes. Separate tags with |. If a contact already exists, a column you leave out keeps what is saved, and an empty tags or notes cell clears it."],
    ["They require the Publish Plan and the inbox workflows rollout switch.", "Inbox workflows are included with the Publish Plan."],
    ['You can stop renewal here. An unused initial cycle may qualify for a full cooling-off refund within fourteen days. Terms · Privacy',
     'You can stop renewal on the credits page. An unused initial cycle may qualify for a full cooling-off refund within fourteen days. Terms · Privacy'],
    ["Lines are never edited.", "Your full history stays in your account."],
    ["Your balance is the sum of them, and the full history is in your account.", "Every charge and refund is listed there."],
    ["Nothing in Music is available right now. You can still make an image or a video. Create", "Nothing in Music is available right now. You can still create an image or a video. Create"],
    ["You have 20, the most you can keep. Delete one to make another.", "You have 20, the most you can keep. Delete one to create another."],
    ["What do you want to make first?", "What do you want to create first?"],
    ["Make a creator nobody has met", "Create a creator nobody has met"],
    ["See the price. Then make it.", "See the price. Then create it."],
    ["This model cannot make {shape}.", "This model cannot create {shape}."],
    ["Only a style direction is used. The track's audio is not copied or used to make music.", "Only a style direction is used. The track's audio is not copied or used to create music."],
    ["Film Studio helps you keep characters, locations and style consistent. It prepares each shot for generation; it does not make or edit the whole film for you.", "Film Studio helps you keep characters, locations and style consistent. It prepares each shot for generation; it does not create or edit the whole film for you."],
    ["Make a first cut in minutes.", "Create a first cut in minutes."],
    ["Adjust and make another", "Adjust and create another"],
    ["Make a portrait speak or sing, or change the words in a video. You see the price before anything is created. Turn the preview on for this browser to try it.", "Have a portrait speak or sing, or change the words in a video. You see the price before anything is created. Turn the preview on for this browser to try it."],
    ["Sign in to make a music video", "Sign in to create a music video"],
    ["Tap steps to make a beat, or drag a loop in.", "Tap steps to build a beat, or drag a loop in."],
    ["Make your first beat", "Create your first beat"],
    ["This device has 50 beats. Delete one to make room.", "This device has 50 beats. Delete one to free up space."],
    ["Build a drum groove, make it yours, and keep it on this device.", "Build a drum groove, shape it your way, and keep it on this device."],
    ["Hear it. Shape it. Make it yours.", "Hear it. Shape it. Create with it."],
    ["Want something a keyboard cannot make? Generate a full track with AI or create a sound or loop .", "Want something a keyboard cannot play? Generate a full track with AI or create a sound or loop ."],
    ["You have no finished images yet. Use Make new artwork.", "You have no finished images yet. Choose Create new artwork to start one."],
    ["Enable Seamless loop in Settings when the sound needs to repeat. BPM and musical key are prompt directions, not guaranteed structured controls.", "Enable Seamless loop in Settings when the sound needs to repeat. BPM and key are hints for the AI, not exact settings."],
    ["No points. Add one at the current playhead to make the live master gain follow this lane.", "No points. Add one at the current playhead so the live master gain follows this lane."],
    ["Choose the workspace that fits the job. Make one asset, or plan with AI.", "Choose the workspace that fits the job. Create one asset, or plan with AI."],
    ["Make a video from a brief", "Create a video from a brief"],
    ["Approve and make it", "Approve and create it"],
    ["This plan expired. Make a new plan to continue. Nothing was charged.", "This plan expired. Create a new plan to continue. Nothing was charged."],
    ["The prompt always describes an original adult fictional character, never a real person. Save the strongest result to your Library and reuse it as a visual reference for consistency.", "The prompt always describes an original fictional character, never a real person. Save the strongest result to your Library and reuse it as a visual reference for consistency."],
    ["The brief changed after the plan was made. Make a new plan. Nothing was charged.", "The brief changed after the plan was made. Create a new plan. Nothing was charged."],
    ["Idempotency keys make safe retries reuse the same generation. Existing ownership checks, account holds, rate limits, moderation, refunds and provider controls remain in force.", "With idempotency keys, a retry safely reuses the same generation. Existing ownership checks, account holds, rate limits, moderation, refunds and provider controls remain in force."],
    ["Make media from your assistant.", "Create media from your assistant."],
    ["Templates, priced before you tap.", "Ready-made templates, each with its price."],
    ["What should it make?", "What do you want to create?"],
    ["Create makes images and video. Music, speech and sound use dedicated workspaces on the same credit balance, with every price shown before you run it.", "Images, video, music and speech on one credit balance. Every price is shown before you create."],
    ["Make it here. Schedule it everywhere.", "Create it here. Schedule it everywhere."],
    ["Fifteen attempts missed. Simplify the shot card: split the shot, remove an action or change its angle before making another prompt.", "Fifteen attempts missed. Simplify the shot card: split the shot, remove an action or change its angle before creating another prompt."],
    ["Tell us about the films or series you want to make. Your application is private and reviewed by the Cinema team. Do not include payment or identity documents.", "Tell us about the films or series you want to create. Your application is private and reviewed by the Cinema team. Do not include payment or identity documents."],
]);

test('phase B retains every app route knowledge item from origin/main', async () => {
    const baseline = JSON.parse(await readFile(path.join(root, 'tests/fixtures/app-knowledge-main.json'), 'utf8'));
    assert.equal(baseline.routes.length, 31);
    const words = value => value.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    for (const entry of baseline.routes) {
        const current = AUTO_PRODUCT_INVENTORY.find(row => row.route === entry.route);
        assert.ok(current, entry.route);
        for (const [field, values] of Object.entries(entry)) {
            if (field === 'route') continue;
            const normal = ['links', 'targets'].includes(field) ? value => value : words;
            const actual = new Set(current[field].map(normal));
            for (const value of values) {
                // Film export/import and verified-master creation were retired
                // deliberately. Keep each removed item explicit so later
                // knowledge loss still requires a conscious decision.
                if (entry.route === '/app/film-studio' && retiredFilmStudioKnowledge[field]?.has(value)) continue;
                if (movedToCredits(field, value)) continue;
                if (rewordedCopyKnowledge.has(value) && actual.has(normal(rewordedCopyKnowledge.get(value)))) continue;
                // Oddlings now uploads a source image for the recommended edit
                // pipeline instead of treating it as a local-only moodboard.
                if (entry.route === '/app/oddlings' && retiredOddlingsKnowledge[field]?.has(value)) continue;
                if (entry.route === '/app/publish' && retiredPublishKnowledge[field]?.has(value)) continue;
                if (entry.route === '/app/editor' && replacedEditorKnowledge[field]?.has(value)) continue;
                if (entry.route === '/app/account' && field === 'descriptions' && extendedAccountKnowledge.has(value)
                    && [...actual].some(currentValue => currentValue.startsWith(normal(value)))) continue;
                if (['/app', '/presets'].includes(entry.route) && field === 'descriptions' && retiredTemplateCountKnowledge.has(value)) continue;
                if (entry.route === '/app' && retiredHomeTemplateKnowledge[field]?.has(value)) continue;
                // ADR-0326 replaces the comma-separated palette with native swatches.
                if (entry.route === '/app/editor' && field === 'descriptions' && value === 'Use up to 12 hex colours separated by commas.') continue;
                if (entry.route === '/app/chat' && retiredChatKnowledge[field]?.has(value)) continue;
                if (entry.route === '/app/create' && retiredCreateKnowledge[field]?.has(value)) continue;
                if (entry.route === '/app/editor' && retiredEditorKnowledge[field]?.has(value)) continue;
                if (retiredOneScreenKnowledge[entry.route]?.[field]?.has(value)) continue;
                if (field === 'descriptions' && retiredIntroKnowledge[entry.route]?.has(value)) continue;
                if (retiredLegalKnowledge[entry.route]?.has(value)) continue;
                if (retiredFloatingChromeKnowledge[field]?.has(value)) continue;
                assert.ok(actual.has(normal(repriceKnowledge(value))), `${entry.route} ${field}: ${value}`);
            }
        }
    }
});

test('generated Vey knowledge matches the current product source', async () => {
    const artifact = await buildVeyKnowledgeArtifact(root);
    const generated = await readFile(path.join(root, 'lib/generatedProductInventory.js'), 'utf8');
    assert.equal(generated, renderVeyKnowledgeModule(artifact), 'run npm run sync:vey-knowledge');
});

test('aligned popovers preserve their trigger and close labels in product knowledge', () => {
    for (const [route, labels] of [
        ['/app/music/[[...path]]', ['Song reference', 'Length', 'Shape', 'More', 'Close']],
        ['/app/text-to-speech', ['Generation model', 'Voice', 'More', 'Close']],
        ['/app/video-agent', ['Aspect ratio', 'More', 'Close']],
    ]) {
        const controls = AUTO_PRODUCT_INVENTORY.find(entry => entry.route === route)?.controls;
        for (const label of labels) assert.ok(controls?.includes(label), `${route}: ${label}`);
    }
});

test('automatic knowledge inventories product routes and approved documentation', () => {
    const routes = new Set(AUTO_PRODUCT_INVENTORY.map((entry) => entry.route));
    for (const route of ['/app', '/app/create', '/app/chat', '/app/film-studio', '/app/library', '/app/credits', '/app/publish', '/models', '/presets', '/tools', '/mcp', '/social-cinema']) {
        assert.ok(routes.has(route), `missing generated route ${route}`);
    }
    assert.ok(AUTO_PRODUCT_INVENTORY.every((entry) => entry.title && entry.source));
    assert.ok(AUTO_PRODUCT_DOCS.some((entry) => entry.source === 'docs/product/film-studio.md'));
    assert.ok(AUTO_PRODUCT_DOCS.every((entry) => entry.text && entry.source));
});

// Whole-file and per-route hashes change whenever any imported file changes, so two PRs that
// regenerate this file conflicted on lines no reader uses. The file holds only extracted content.
test('the generated knowledge carries no hashes, so independent PRs merge without conflicts', async () => {
    const generated = await readFile(path.join(root, 'lib/generatedProductInventory.js'), 'utf8');
    assert.doesNotMatch(generated, /GENERATED_KNOWLEDGE_VERSION/);
    assert.doesNotMatch(generated, /"sourceHash"/);
    assert.ok([...AUTO_PRODUCT_INVENTORY, ...AUTO_PRODUCT_DOCS].every((entry) => !('sourceHash' in entry)));
});

test('ancestor layout notices retain knowledge after selectors switch to stable hooks', () => {
    for (const route of ['/legal/aup', '/m', '/social-cinema', '/social/review/[token]']) {
        const entry = AUTO_PRODUCT_INVENTORY.find(value => value.route === route);
        assert.ok(entry.controls.includes('Browser storage notice'), route);
        assert.ok(entry.controls.includes('Got it'), route);
    }
});

test('every app page is represented exactly once, including legal and callback routes', async () => {
    async function pages(directory) {
        const entries = await readdir(directory, { withFileTypes: true });
        return (await Promise.all(entries.map((entry) => entry.isDirectory()
            ? pages(path.join(directory, entry.name))
            : /^page\.(js|jsx|mjs|tsx)$/.test(entry.name) ? [path.join(directory, entry.name)] : []))).flat();
    }
    const sources = (await pages(path.join(root, 'app'))).map((file) => path.relative(root, file)).sort();
    assert.deepEqual(AUTO_PRODUCT_INVENTORY.map((entry) => entry.source).sort(), sources);
    assert.equal(new Set(AUTO_PRODUCT_INVENTORY.map((entry) => entry.route)).size, sources.length);
    for (const route of ['/legal/privacy', '/auth/callback', '/s/[slug]', '/social/review/[token]', '/social/team/invite/[token]', '/design-system']) {
        assert.ok(AUTO_PRODUCT_INVENTORY.some((entry) => entry.route === route), route);
    }
});

test('static translation resolution preserves English copy, rich labels and literal slots without executing code', async () => {
    const { resolveI18nSource } = await import('../scripts/lib/vey-knowledge-i18n.mjs');
    const messages = { title: 'Creator workspace', detail: 'Up to {count} minutes.', linked: 'Read {policy}.', 'label.Start frame': 'Start frame' };
    const source = `<h1>{t('title')}</h1><p>{t('detail', { count: 10 })}</p><label>{t.label('Start frame')}</label><p>{rich(t('linked'), { policy: <a href="/legal/privacy">Privacy</a> })}</p><a href={localizedHref('/m')}>Mobile</a>`;
    const resolved = resolveI18nSource(source, messages);
    assert.ok(resolved.includes('<h1>Creator workspace</h1>'));
    assert.ok(resolved.includes('<p>Up to 10 minutes.</p>'));
    assert.ok(resolved.includes('<label>Start frame</label>'));
    assert.ok(resolved.includes('<p>Read Privacy.</p>'));
    assert.ok(resolved.includes('href="/m"'));
    const linked = `<p>{rich(t('linked'), { policy: <a href={localize('/legal/privacy')}>Privacy</a> })}</p>`;
    assert.ok(resolveI18nSource(linked, messages, { attributesOnly: true }).includes('href="/legal/privacy"'));
    const dynamic = `<p>{t(serverKey)}</p><p>{t('absent')}</p><p>{dangerous()}</p>`;
    assert.equal(resolveI18nSource(dynamic, messages), dynamic);
});

test('all main route knowledge survives localization except the retired unknown-series fallback', async () => {
    const baseline = JSON.parse(await readFile(path.join(root, 'tests/fixtures/public-site-knowledge-main.json'), 'utf8'));
    // Case, typographic punctuation and link-adjacent spaces are presentation,
    // not facts. Links and assistant target identifiers must remain exact.
    const words = value => value.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    for (const [route, fields] of Object.entries(baseline.routes)) {
        const current = AUTO_PRODUCT_INVENTORY.find(entry => entry.route === route);
        assert.ok(current, route);
        for (const [field, indices] of Object.entries(fields)) {
            const normal = ['links', 'targets'].includes(field) ? value => value : words;
            const actual = new Set(current[field].map(normal));
            for (const index of indices) {
                const expected = baseline.texts[index];
                // The accepted phase-A correction calls notFound() for unknown
                // series. Do not restore nonexistent HTTP-200 fallback copy.
                if (route === '/social-cinema/series/[slug]' && field === 'descriptions' && expected === 'This series is not available.') continue;
                if (route === '/app/film-studio' && retiredFilmStudioKnowledge[field]?.has(expected)) continue;
                if (movedToCredits(field, expected)) continue;
                if (rewordedCopyKnowledge.has(expected) && actual.has(normal(rewordedCopyKnowledge.get(expected)))) continue;
                if (route === '/app/oddlings' && retiredOddlingsKnowledge[field]?.has(expected)) continue;
                if (route === '/social-cinema' && retiredSocialCinemaKnowledge[field]?.has(expected)) continue;
                if (route === '/app/publish' && retiredPublishKnowledge[field]?.has(expected)) continue;
                if (route === '/app/chat' && retiredChatKnowledge[field]?.has(expected)) continue;
                if (route === '/app/create' && retiredCreateKnowledge[field]?.has(expected)) continue;
                if (route === '/app/editor' && retiredEditorKnowledge[field]?.has(expected)) continue;
                if (retiredOneScreenKnowledge[route]?.[field]?.has(expected)) continue;
                if (field === 'descriptions' && retiredIntroKnowledge[route]?.has(expected)) continue;
                if (retiredLegalKnowledge[route]?.has(expected)) continue;
                if (field === 'links' && expected === '/app/library' && retiredReadyCardLibraryLink.has(route)) continue;
                if (['/app', '/presets'].includes(route) && field === 'descriptions' && retiredTemplateCountKnowledge.has(expected)) continue;
                if (route === '/app' && retiredHomeTemplateKnowledge[field]?.has(expected)) continue;
                if (isRetiredSupplierDisclosure(route, field, expected)) continue;
                // A hidden h2 that came before the page's h1 (WCAG 1.3.1); the
                // brand name is still the page title and the logo's name.
                if (route === '/' && field === 'headings' && expected === 'Veyrnox.ai') continue;
                if (route === '/presets/[id]' && field === 'headings' && expected === 'PROMPT') continue;
                // The design-system legend now names Phosphor icons, not typed glyphs.
                if (route === '/design-system' && field === 'descriptions' && expected.startsWith('Every semantic state carries an unambiguous glyph.')) continue;
                if (route === '/presets/[id]' && field === 'controls' && expected === 'Template prompt') continue;
                assert.ok(actual.has(normal(repriceKnowledge(expected))), `${route} ${field}: ${expected}`);
            }
        }
    }
    const series = await readFile(path.join(root, 'app/veyrnox/social-cinema/series/[slug]/page.js'), 'utf8');
    assert.match(series, /if \(!series\) notFound\(\)/);
});

test('shared CreateShell titles remain route headings in generated knowledge', () => {
    for (const [route, title] of [['/app/text-to-speech', 'Text to Speech'], ['/app/video-agent', 'Create a video from a brief']]) {
        const entry = AUTO_PRODUCT_INVENTORY.find(row => row.route === route);
        assert.equal(entry.title, title);
        assert.ok(entry.headings.includes(title));
    }
});

test('assistant targets never contain unevaluated selector interpolation', () => {
    for (const entry of AUTO_PRODUCT_INVENTORY) for (const target of entry.targets) {
        assert.ok(!target.includes('${'), `${entry.route}: ${target}`);
    }
});
