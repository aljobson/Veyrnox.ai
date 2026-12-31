import { appRuntimeFlag } from './appRuntime.js';
import { visiblePhotoStudioInventory } from './photoStudioGate.mjs';
import { REMAKE_CHALLENGE_PATH, remakeChallenge } from './remakeChallenge.js';
import { REFERRAL_PROGRAM_PATH, referralProgramOpen } from './referralProgram.js';
import { AUTO_PRODUCT_DOCS, AUTO_PRODUCT_INVENTORY } from './generatedProductInventory.js';
import { ODDLING_KNOWLEDGE } from './oddlingKnowledge.js';
import { ENTITY } from '../app/legal/_lib/entity.js';
import { oddlingsPublicEnabled } from '../app/veyrnox/_lib/oddlingsPublicFlag.js';

/** Where Vey sends a question it has no reviewed answer for. */
export const SUPPORT_EMAIL = ENTITY.email;

const article = (value) => Object.freeze(value);

// Reviewed, product-owned help content. The model receives only the few
// articles relevant to the question; this is deliberately separate from the
// model prompt so the application remains the source of truth.
export const PRODUCT_KNOWLEDGE = Object.freeze([
  article({
    id: 'infinite-canvas', title: 'Plan on Infinite Canvas', routes: ['/app/canvas'],
    keywords: ['canvas', 'infinite canvas', 'visual workflow', 'film plan', 'music video plan', 'storyboard', 'node', 'branch'], target: 'canvas.workspace', action: 'show_target',
    summary: 'Infinite Canvas is a simple visual workspace for planning films, music videos and connected image, video or audio generations without technical project files.',
    steps: ['Choose a blank, film or music-video starter.', 'Add prompt, reference, image, video or audio cards.', 'Connect related cards and branch ideas by duplicating a node.', 'Select a prepared image or video card to open it in Create, or continue a music-video plan in Music Video.'],
    facts: ['The canvas saves in the current browser for the current account or guest. Replacing existing work requires a second confirmation press. Opening Create or Music Video does not submit a generation or spend Credits. The hidden seven-stage Film Studio is not required.'],
  }),
  article({
    id: 'music', title: 'Create and manage original music', routes: ['/app/music', '/music', '/listen'],
    keywords: ['music', 'song', 'audio', 'music studio', 'music library', 'playlist', 'private listening link', 'sound effect'], target: 'nav.create', action: 'show_target',
    summary: 'Veyrnox Music is a gated private beta for creating two private candidate versions from an original brief, reviewing exact credit quotes, organising owned versions, and sharing or publishing only through explicit controls.',
    steps: ['Start in Music and describe an original direction.', 'Sign in and review the exact quote before confirming; no provider request or credit spend occurs on the public page.', 'Compare completed private versions in Songs.', 'Use Studio, playlists, private listening links or public profiles only when those separately gated capabilities are enabled.'],
    facts: ['Music rollout flags may keep the workspace unavailable. The current Studio slice does not promise durable arrangements, recording, effects, time-stretching or mix export. Private listening links grant listening only, not ownership, remix, download or publication rights.'],
  }),
  article({
    id: 'product-overview', title: 'Choose the right Veyrnox workspace', routes: ['/app'],
    keywords: ['start', 'overview', 'what can i do', 'help', 'feature', 'content types'], target: 'nav.explore', action: 'show_target',
    summary: 'Veyrnox has distinct workspaces for generation, AI chat, visual planning, saved media, projects, local enhancement, publishing, Credits and account security.',
    steps: ['Use Create for one image or video generation.', 'Use Music for songs, and Audio for speech and sound.', 'Use Infinite Canvas to plan a film, music video or connected visual workflow.', 'Use LLM Chat for text, research and prompt help.', 'Use Library to review, reuse, download or schedule finished work.'],
    facts: ['Projects, Enhance, Publish, Video Agent and AI Social Streaming can be preview- or deployment-gated. Vey should say when a feature is unavailable rather than promise access.'],
  }),
  article({
    id: 'explore-templates-models', title: 'Explore templates, models and tools', routes: ['/app', '/app/tools', '/presets', '/models', '/tools'],
    keywords: ['explore', 'template', 'preset', 'model page', 'tools', 'inspiration', 'price list'], target: 'explore.presets', action: 'show_target',
    summary: 'Explore and Templates provide ready-made prompts linked to suitable models. Models lists every live catalog model and exact price; Tools focuses on models that start from a user file.',
    steps: ['Open a template to inspect its prompt and model.', 'Choose Use in Studio to hand the prompt to Create.', 'Review the final cost in Create before generating.'],
    facts: ['A retired or unavailable model link falls back to the first available ungated model. Opening a template never spends Credits.'],
  }),
  article({
    id: 'use-cases', title: 'Find a template or tool in Use cases', routes: ['/use-cases', '/app/use-cases'],
    keywords: ['use cases', 'video apps', 'image apps', 'video effects', 'photo effects', 'story skills', 'mockups'], target: 'explore.presets', action: 'show_target',
    summary: 'Open Use cases from Templates to browse tools, effects and story skills. Browsing is free.',
    steps: ['Choose Video Apps, Image Apps, Video Effects or Photo Effects.', 'Search by name or pick a category. Choose View more to see the rest of a long list.', 'Open a card and add the references it asks for. For a paid generation, check the settings and credit total before you generate.'],
    facts: ['A Sample label marks example footage or a style reference. Your result depends on your inputs.', 'A missing price on a card does not mean generation is free. Check the price in the tool.'],
  }),
  article({
    id: 'trends', title: 'Open a trend in Studio', routes: ['/trends', '/app/trends'],
    keywords: ['trends', 'video draft', 'trending templates', 'photo trends'], target: 'explore.presets', action: 'show_target',
    summary: 'Trends lets you browse image templates and video ideas. Opening a draft is free.',
    steps: ['Open Trends from Templates and choose a photo or video.', 'For a video, sign in and choose Open draft in Studio.', 'Add your image, edit the prompt and review the duration and price before choosing Generate.'],
    facts: ['One-image adaptations can differ from the preview in duration and motion. Preview-only videos cannot open as drafts.'],
  }),
  article({
    id: 'template-catalog', title: 'Browse the template catalog', routes: ['/app/templates'],
    keywords: ['template catalog', 'kling template', 'seedance template', 'veo template', 'suno template', 'music template', 'effect template'], target: 'explore.presets', action: 'show_target',
    summary: 'The template catalog brings together Veyrnox-ready Kling templates, live Kling and Seedance provider indexes, Veyrnox-owned Veo prompt recipes and SUNO music starts.',
    steps: ['Choose Kling, Seedance, Veo or SUNO Music.', 'Search the selected catalog.', 'Open a Veyrnox-ready template or send a Veo or SUNO start to its workspace.', 'Treat live provider effects as previews until Veyrnox shows a price and enables generation.'],
    facts: ['Provider credits are upstream metadata, not a Veyrnox price. Live provider effects remain preview-only until each effect has Veyrnox pricing and a paid proof. The CRUN API key stays on the server.'],
  }),
  article({
    id: 'oddlings', title: 'Build a reusable Oddling character', routes: ['/app/oddlings'],
    keywords: ['oddling', 'character', 'character passport', 'reusable character', 'recurring character', 'visual canon', 'character design', 'same story', 'consistent theme'], target: 'oddlings.builder', action: 'show_target',
    summary: 'Oddling Studio builds a fictional adult creator with a repeatable identity, silhouette, visual canon, voice and recurring show, then carries that canon into LLM Chat or Create.',
    steps: ['Start from an original cast preset or edit every trait yourself.', 'Set the name, voice, audience hook, recurring show and never-drift visual canon.', 'Set the current scene, then choose Develop story in Chat for a continuity-aware multi-skill plan or continue directly to Create.', 'Open a Chat Studio draft in Create; the same passport follows it, ready for price review.'],
    facts: ['Oddling Studio stores passports in this browser. The one-time Chat launch stays in the current tab for 30 minutes and puts only an opaque identifier in the URL; after the first message, the canon is saved to that chat and its structured passport stays bound to that signed-in user in this browser for 30 days, including after closing the tab. Upload references stay local to the browser preview. Building, planning and saving cost nothing; Chat replies and generation show their prices before the user acts.'],
  }),
  article({
    id: 'oddlings-history', title: 'Find saved Oddling passports', routes: ['/app/oddlings'],
    keywords: ['saved oddling', 'oddling history', 'saved passport', 'saved character passports', 'character history', 'find character', 'load oddling'], target: 'oddlings.history', action: 'activate_target',
    summary: 'The History view contains Oddling passports saved in the current browser and lets the user load one back into the editable builder.',
    steps: ['Open History.', 'Choose a saved passport.', 'Select Load and edit.', 'Review the character before continuing to Create.'],
    facts: ['Oddling passports are browser-local and are not account Library assets. Vey may open the History tab but never saves, overwrites or generates the character.'],
  }),
  article({
    id: 'create-image', title: 'Create an image', routes: ['/app/create'],
    keywords: ['create image', 'make image', 'make an image', 'generate image', 'photo', 'picture', 'illustration', 'image model'], target: 'create.models', action: 'show_target',
    summary: 'Create makes still images with image models, including text-to-image, image editing, upscaling and background tools when the selected model supports them.',
    steps: ['Choose an image model.', 'Write the subject, composition, lighting and visual style in the prompt.', 'Add a source image if the model requires one.', 'Choose aspect or image count when offered, check Total cost, then personally press Generate.'],
    facts: ['Some image models can create 1–4 images in one job. Source-file requirements and controls come from the live model catalog.'],
  }),
  article({
    id: 'create-video', title: 'Create a video', routes: ['/app/create'],
    keywords: ['create video', 'make video', 'generate video', 'image to video', 'text to video', 'clip', 'camera movement', 'duration'], target: 'create.prompt', action: 'focus_target',
    summary: 'Create makes short video clips from text or from a starting image/video, depending on the selected model.',
    steps: ['Choose a video model that matches text-to-video or image-to-video.', 'Describe the subject action, scene motion and camera movement.', 'Add the required source file.', 'Choose duration and aspect when offered, check Total cost, then personally press Generate.'],
    facts: ['Available durations are model-specific. A 10-second option can cost twice the 5-second price. Infinite Canvas is better for planning several connected shots.'],
  }),
  article({
    id: 'faceless-reel', title: 'Plan a faceless short video', routes: ['/app/faceless-reel'],
    keywords: ['faceless reel', 'faceless video', 'short form video', 'reels', 'tiktok', 'youtube shorts', 'generated sound'], target: 'nav.create', action: 'show_target',
    summary: 'Faceless Reel plans one original 5- or 10-second visual story without a presenter, then hands the reviewed brief to Create for a live Wan 2.5 quote.',
    steps: ['Describe the visual story and optional caption hook.', 'Choose its structure, pacing, platform frame and duration.', 'Confirm the originality and no-imitation review.', 'Open the draft in Create, review the live price and personally generate.', 'For an eligible five-second result, optionally continue to the separately priced generated-sound pass.'],
    facts: ['The planner spends no Credits. Narration, captions, music, generated sound and publishing remain separate reviewable steps. The generated-sound continuation requires fresh source consent and a fresh live quote.'],
  }),
  article({
    id: 'creative-workflows', title: 'Start from a guided creative workflow', routes: ['/app/features'],
    keywords: ['creative workflow', 'talking avatar', 'talking photo', 'lip sync', 'video dubbing', 'text to speech', 'product video', 'product image', 'hair colour', 'hairstyle', 'ai influencer', 'ai human', 'talking cartoon', 'talking animal', 'baby podcast', 'ad clone'], target: 'nav.features', action: 'show_target',
    summary: 'Creative Workflows provides guided starting points for 22 avatar, voice, photo, performance, character and commerce jobs, then hands the prepared brief to the live Create engine.',
    steps: ['Choose the result you want from Creative Workflows.', 'Write the requested brief or performance direction.', 'Review which source image, video or audio Create will require.', 'Continue to Create, add the cleared source files, review the live price and personally press Generate.'],
    facts: ['The workflow page spends no Credits. Create remains authoritative for live model availability, source limits and price, and failed paid generations refund automatically. Voice cloning remains unavailable until speaker verification, recorded consent, revocation and impersonation safeguards are complete.'],
  }),
  article({
    id: 'create-image-shape', title: 'Choose image aspect ratio', routes: ['/app/create'],
    keywords: ['image shape', 'image aspect ratio', 'square image', 'portrait image', 'landscape image', 'widescreen image'], target: 'create.aspect', action: 'show_target',
    summary: 'Aspect ratio sets the image shape. Create shows only the ratios supported by the selected model.',
    steps: ['Choose an image model.', 'Select an offered ratio such as 1:1, 16:9 or 9:16.', 'Review the prompt and total before generating.'],
    facts: ['The image walkthrough in Ask Vey points to each available step and skips controls the model does not offer.'],
  }),
  article({
    id: 'create-image-count', title: 'Choose image quantity', routes: ['/app/create'],
    keywords: ['image count', 'how many images', 'image quantity', 'batch images', 'multiple images', 'number of images'], target: 'create.count', action: 'show_target',
    summary: 'Supported image models offer an Images control for choosing one to four images.',
    steps: ['Choose the image model.', 'Choose an offered image count.', 'Check the updated total and free allowance.', 'Personally press Generate when ready.'],
    facts: ['Each additional image can increase the cost or use a free allowance. Vey cannot press Generate.'],
  }),
  article({
    id: 'create-duration', title: 'Choose video duration and aspect', routes: ['/app/create'],
    keywords: ['duration', 'length', 'seconds', '5s', '10s', 'aspect ratio', 'vertical video', 'widescreen'], target: 'create.duration', action: 'show_target',
    summary: 'Duration and aspect controls appear only when the selected model supports those choices.',
    steps: ['Choose the video model first.', 'Select an offered duration and aspect.', 'Check Total cost again because a longer clip can cost more.', 'Generate only when the settings and price are right.'],
    facts: ['The live catalog is authoritative. A 10-second option can cost twice the 5-second price.'],
  }),
  article({
    id: 'create-audio', title: 'Create music, speech or sound', routes: ['/app/music', '/app/audio', '/app/text-to-speech', '/app/dialogue'],
    keywords: ['create audio', 'make audio', 'speech', 'voice', 'tts', 'text to speech', 'sound effect', 'music', 'lip sync'], target: 'create.models', action: 'show_target',
    summary: 'Music owns songs. Audio routes speech, dialogue, sound effects and audio-driven workflows such as lip sync to dedicated workspaces.',
    steps: ['Open Music for a song, or Audio for speech and sound.', 'Choose the dedicated workspace for the result.', 'Enter the requested brief, script or sound description.', 'Check the displayed cost and personally press Generate.'],
    facts: ['Create is for image and video. Exact audio inputs vary by workspace, and the live quote remains authoritative.'],
  }),
  article({
    id: 'voice-performance-studios', title: 'Build a consistent cast voice and lip-sync performance', routes: ['/app/audio', '/app/dialogue', '/app/lip-sync', '/app/performance', '/app/text-to-speech'],
    keywords: ['text to speech', 'dialogue', 'cast voice', 'lip sync', 'performance studio', 'voice audition', 'voice recipe', 'audio shelf', 'signature voice'], target: 'nav.create', action: 'show_target',
    summary: 'Veyrnox separates reusable stock-voice direction from the generated audio itself: Text to Speech creates and auditions narration, Dialogue remembers stock voices for named cast members, Audio Shelf keeps approved account audio references, and Performance Studio applies a finished audio track to an owned portrait or video.',
    steps: ['Create or audition a stock voice in Text to Speech, or assemble a named cast in Dialogue.', 'Save an approved result to Audio Shelf and optionally keep its delivery settings as a Voice Recipe or Signature Voice.', 'Open Performance Studio or Lip Sync, choose the owned visual source and the approved Library or Audio Shelf track.', 'Review consent, duration, source limits and the current price, then personally submit the generation.'],
    facts: ['These studios use provider stock voices and do not clone a real person. Voice Recipes and cast choices keep settings in this browser, while generated audio remains an account Library job. Veyrnox rechecks access to referenced jobs and requires fresh consent where a visual likeness is used.'],
  }),
  article({
    id: 'create-sources', title: 'Upload and reuse source media', routes: ['/app/create'],
    keywords: ['upload', 'source image', 'source video', 'source audio', 'own file', 'from library', 'rights', 'consent'], target: 'create.upload', action: 'show_target',
    summary: 'Models that transform media show source pickers for images, video or audio. A Library image can also be reused as a source.',
    steps: ['Choose a compatible model first.', 'Pick a local file or From library.', 'Confirm the rights-and-consent attestation yourself.', 'Review the prompt and cost before generating.'],
    facts: ['Images accept PNG, JPEG or WebP up to 20 MB; video accepts MP4 up to 100 MB; speech accepts MP3 or WAV up to 20 MB. Vey never confirms consent.'],
  }),
  article({
    id: 'create-prompts', title: 'Write a strong generation prompt', routes: ['/app/create', '/app/chat'],
    keywords: ['prompt', 'write prompt', 'improve prompt', 'negative prompt', 'seed', 'describe'], target: 'create.prompt', action: 'focus_target',
    summary: 'A useful prompt states what should be present, how it should look, and—for video—what moves and how the camera moves.',
    steps: ['Name the main subject and action.', 'Describe location, composition, lighting, lens or art style.', 'For video, add timing, motion and camera direction.', 'Use a negative prompt or seed only when the selected model exposes those controls.'],
    facts: ['Prompt writer, Fix my prompt and Model picker Studio skills can help in LLM Chat.'],
  }),
  article({
    id: 'generation-cost-safety', title: 'Costs, generation and refunds', routes: ['/app/create', '/app/credits'],
    keywords: ['cost', 'price', 'credits', 'generate', 'failed', 'free allowance', 'balance'], target: 'create.cost', action: 'show_target',
    summary: 'Create shows the exact cost before submission. Credits are debited only when the user presses Generate, and failed generation jobs refund automatically.',
    steps: ['Check Total cost.', 'Confirm the model, inputs and prompt.', 'Press Generate yourself.', 'Watch the job or leave it running; Library will show its result and status.'],
    facts: ['New accounts receive no free generation allowance. Any historical free-credit balance is preserved and spent before purchased Credits. Vey may point at Generate but can never press it.'],
  }),
  article({
    id: 'library', title: 'Use the Library', routes: ['/app/library'],
    keywords: ['library', 'generation history', 'finished generations', 'find work', 'filter', 'favourite', 'favorite', 'grid', 'list', 'job status'], target: 'library.filters', action: 'show_target',
    summary: 'Library contains the account’s media generation jobs, including queued, running, successful and failed items.',
    steps: ['Filter by status or media type.', 'Switch grid or list view and mark favourites.', 'Open a successful item to download, reuse, ask about it or schedule it.', 'Use Load older to fetch earlier account jobs.'],
    facts: ['The browser cache helps labels render quickly, but the signed-in account list is authoritative. Chat jobs are excluded. Generated assets have limited retention, so download important files.'],
  }),
  article({
    id: 'library-download-reuse', title: 'Download, reuse, edit or publish media', routes: ['/app/library'],
    keywords: ['download', 'save file', 'use again', 'reuse', 'ask about', 'edit clip', 'captions', 'schedule generation'], target: 'library.download', action: 'show_target',
    summary: 'Successful Library items expose actions for downloading and, where enabled, reuse, chat analysis, clip editing or social scheduling.',
    steps: ['Find the successful item.', 'Use Download to save the original result.', 'Use a reuse or Ask about action when shown.', 'Publishing and Clip Editor actions appear only when their features are enabled.'],
    facts: ['Download links are short-lived and checked against the signed-in account. Vey never publishes or deletes for the user.'],
  }),
  article({
    id: 'llm-chat', title: 'Use LLM Chat', routes: ['/app/chat'],
    keywords: ['chat', 'llm', 'ask ai', 'message', 'reply', 'thinking', 'web search', 'research'], target: 'chat.message', action: 'focus_target',
    summary: 'LLM Chat provides priced text replies from selectable models, with optional Thinking, Web search, Deep research and image understanding when supported.',
    steps: ['Choose a model and review its per-reply price.', 'Optionally enable capabilities or tools and attach media.', 'Type a message and check the final Send price.', 'Press Send yourself; Stop can interrupt a reply.'],
    facts: ['Stopping before text arrives refunds; stopping after text arrives keeps the partial text and charge. Provider cut-off after partial text keeps the text but refunds. Plain replies may qualify for a free allowance.'],
  }),
  article({
    id: 'chat-organisation', title: 'Organise and customise chats', routes: ['/app/chat'],
    keywords: ['persona', 'system prompt', 'instructions', 'rename chat', 'pin chat', 'folder', 'star reply', 'chat settings'], target: 'chat.settings', action: 'activate_target',
    summary: 'Chat supports personas, per-chat instructions, model filters, folders, pinning, renaming, deletion and starred replies.',
    steps: ['Use Chat settings to choose a persona, model and capabilities.', 'A persona applies only when starting a new chat.', 'Use the chat list to pin, rename, move or delete conversations.', 'Save instructions inside an existing chat when needed.'],
    facts: ['Unsent drafts are kept per chat in the browser. Deleting a chat deletes it; Vey never performs that action.'],
  }),
  article({
    id: 'studio-skills', title: 'Use Studio skills', routes: ['/app/skills', '/app/chat'],
    keywords: ['studio skill', 'prompt writer', 'fix prompt', 'model picker', 'assistant', 'film assistant'], target: 'chat.skills', action: 'show_target',
    summary: 'Studio skills are specialist chat starters for prompting and model choice.',
    steps: ['Browse Studio skills, then open one to review what it is for and what it produces.', 'Choose Use this skill before a chat has started.', 'Answer its questions one at a time.', 'Review its final Studio draft, then personally generate from Create.'],
    facts: ['Skills can prepare drafts but cannot spend Credits, approve film references, lock identities or accept takes.'],
  }),
  article({
    id: 'projects', title: 'Organise work with Projects', routes: ['/app/projects'],
    keywords: ['project', 'workspace', 'project document', 'new project', 'rename project'], target: 'projects.search', action: 'show_target',
    summary: 'Projects provide workspace-scoped containers for an idea and its project document.',
    steps: ['Choose a workspace.', 'Create or search for a project.', 'Open a project to edit its document.', 'Rename or delete only after reviewing the confirmation.'],
    facts: ['Projects are preview-gated. Deleting a project does not delete generated Library media.'],
  }),
  article({
    id: 'brand-kit', title: 'Keep your colours, fonts and logo in the Brand kit', routes: ['/app/brand-kit'],
    keywords: ['brand kit', 'brand colours', 'brand colors', 'palette', 'brand fonts', 'logo', 'brand voice'],
    summary: 'The Brand kit holds your workspace colours, fonts, logo, voice and hashtags, and the video editor and Publish use it.',
    steps: ['Open Brand kit from the menu.', 'Tap up to twelve of the ten offered colours to add or remove them.', 'Choose fonts and add your logo, voice and hashtags.', 'Save the brand kit.'],
    facts: ['Brand kit shares the Projects preview switch. Inserting a brand colour or text style onto a video happens in the editor, not on this page.'],
  }),
  article({
    id: 'video-editor', title: 'Edit videos on the timeline', routes: ['/app/editor', '/app/editor/review'],
    keywords: ['video editor', 'editor', 'timeline', 'edit video', 'edit a video', 'cut clips', 'export mp4', 'project version', 'review comment', 'brand kit'],
    summary: 'The Editor is a timeline for cutting and combining your videos, sounds and text. Editing and export run in your browser and use no Credits.',
    steps: ['Open Editor and use Add from my Library to bring in your generations.', 'Arrange clips and text on the timeline; select one to change it, and use Undo or Redo.', 'Choose Export MP4 and keep the tab open until it finishes.', 'To keep the edit, use Save to a project; Versions lists earlier saves.'],
    facts: ['Files from your computer stay on your computer; saving a project stores the timeline and settings in your workspace. Review shows a saved version and lets people with workspace access leave comments. Paid AI steps are separate from the editor itself and show their price first.'],
  }),
  article({
    id: 'editor-suite', title: 'Choose Video Editor, Music Studio or Smart Cut', routes: ['/editors'],
    keywords: ['editors', 'video editor', 'music studio', 'music editor', 'audio editor', 'smart cut', 'edit clips', 'edit audio', 'first cut', 'rough cut'],
    summary: 'The Editors overview helps you choose between assembling owned video clips, creating non-destructive audio versions, and preparing a reviewable Smart Cut before opening the relevant Veyrnox workspace.',
    steps: ['Use Video Editor to cut and combine clips, sound and titles on a timeline of up to 16 tracks and 10 minutes; editing and export use no Credits.', 'Use the Clip Editor in Library to quickly trim and join up to 10 owned clips into a video up to 60 seconds, with its price shown first.', 'Use Music Studio to crop or render a new version while keeping the source recoverable.', 'Use Smart Cut to select Library takes, review a proposed section-by-section first cut, and apply it to the Clip Editor.', 'Inspect the proposed result and exact price, then personally confirm any paid render.'],
    facts: ['The default Smart Cut is a deterministic local preview and does not claim to identify mistakes, repeated lines, picture quality or the best performance. Editor availability depends on the relevant Library, Music and preview gates.'],
  }),
  article({
    id: 'video-agent', title: 'Plan a video from a brief', routes: ['/app/video-agent'],
    keywords: ['video agent', 'video brief', 'plan video', 'approve plan'], target: 'video_agent.brief', action: 'focus_target',
    summary: 'Video Agent turns a short brief into a proposed video plan before any generation is approved.',
    steps: ['Describe the subject, goal and feeling.', 'Choose an aspect ratio.', 'Review the proposed plan and estimated price.', 'Approve personally before any generation step.'],
    facts: ['Video Agent is feature-gated and currently not a generally available priced workflow.'],
  }),
  article({
    id: 'credit-subscriptions-pricing', title: 'Compare monthly Credit subscriptions', routes: ['/pricing'],
    keywords: ['subscription', 'monthly plan', 'best value', 'cheapest credits', 'regular creating', 'renewal'], target: 'pricing.subscriptions', action: 'show_target',
    summary: 'Monthly Credit plans and one-off packs cost about the same per credit. Their Credits refresh after each paid renewal and do not roll over.',
    steps: ['Compare the live monthly plans first.', 'Choose a plan only if you expect to use its Credits during the billing period.', 'Review the renewal and expiry terms.', 'Open Credits when you are ready to subscribe.'],
    facts: ['Monthly plans renew until cancelled. Unused Subscription Credits expire at the billing-period end. One-off Pack Credits cost more per Credit but never expire. Vey never starts, changes or cancels a plan.'],
  }),
  article({
    id: 'credit-subscriptions', title: 'Choose a monthly Credit subscription', routes: ['/app/credits'],
    keywords: ['subscription', 'monthly plan', 'best value', 'cheapest credits', 'regular creating', 'renewal'], target: 'credits.subscriptions', action: 'show_target',
    summary: 'Monthly Credit plans and one-off packs cost about the same per credit. Their Credits refresh after each paid renewal and do not roll over.',
    steps: ['Compare the live monthly plans first.', 'Choose a plan only if you expect to use its Credits during the billing period.', 'Review the renewal and expiry terms.', 'Confirm checkout personally.'],
    facts: ['Monthly plans renew until cancelled. Unused Subscription Credits expire at the billing-period end. One-off Pack Credits cost more per Credit but never expire. Vey never starts, changes or cancels a plan.'],
  }),
  article({
    id: 'credits', title: 'Understand and buy Credits', routes: ['/app/credits'],
    keywords: ['buy credits', 'buy more credits', 'credit pack', 'top up', 'billing', 'balance', 'statement', 'invoice'], target: 'credits.packs', action: 'show_target',
    summary: 'One Credit balance covers every generation model and paid Chat reply. Monthly plans and packs cost about the same per Credit; Credit Packs are flexible one-off purchases whose Credits do not expire.',
    steps: ['Open Credits and review the balance.', 'Choose a Credit Pack.', 'Read and personally tick the supply-consent checkbox.', 'Open Stripe checkout and review tax and total before paying.'],
    facts: ['New accounts receive no free Credits. Any historical free-credit balance is shown separately and can expire. Failed work is returned as a separate statement movement. Vey never selects consent or buys a pack.'],
  }),
  article({
    id: 'credit-packs', title: 'Credit Pack sizes, prices and payment problems', routes: ['/app/credits'],
    keywords: ['credit pack', 'pack price', 'pack prices', 'pack cost', 'pack size', 'pack sizes', 'how much pack', 'much credit pack', 'cheapest pack', 'biggest pack', 'payment failed', 'card declined', 'payment method', 'payment methods', 'pay with', 'paypal', 'apple pay', 'google pay', 'receipt', 'vat', 'sales tax'], target: 'credits.packs', action: 'show_target',
    summary: 'Credit Pack sizes and prices are shown live on the Credits page, so I do not quote them from memory. Checkout is on Stripe, which shows tax and the total before you pay.',
    steps: ['Open Credits and compare the packs shown there.', 'Pick a pack and tick the supply-consent box yourself.', `If a payment fails or a method you want is missing, email ${ENTITY.email} with your account email.`],
    facts: [`Credits are added when the payment completes. Stripe decides which payment methods appear for your country. I cannot see, retry or change a payment. Billing problems go to ${ENTITY.email}.`],
  }),
  article({
    id: 'credit-refunds', title: 'Refunds and unexpected charges', routes: ['/app/credits', '/app/create'],
    keywords: ['refund', 'refunds', 'refunded', 'refund policy', 'money back', 'charged', 'charged twice', 'double charged', 'duplicate charge', 'why was i charged', 'wrong charge', 'cancel pack'], target: 'credits.statement', action: 'show_target',
    summary: 'Failed generations refund automatically as their own line on the Credits statement. A Credit Pack can be refunded in full within 14 days if nothing has been generated since; finished generations cannot be refunded.',
    steps: ['Open the Credits statement: every charge and refund is a separate line.', 'For a failed job, look for its refund line; no request is needed.', `To ask about a pack refund or a double charge, email ${ENTITY.email} with your account email and the job reference.`],
    facts: [`Refunding a pack removes that pack's Credits from your balance and goes back to the original payment method. UK and EU statutory rights are not limited. I cannot see your account, issue refunds or grant Credits. The Refund Policy page also covers Subscriptions and Cinema Pass.`],
  }),
  article({
    id: 'credit-expiry', title: 'Do Credits expire?', routes: ['/app/credits'],
    keywords: ['expire', 'expires', 'expired', 'expiry', 'expiration', 'credits expire', 'free credits', 'sign up credits', 'signup credits', 'give me credits', 'extra credits'], target: 'credits.statement', action: 'show_target',
    summary: 'New accounts receive no free Credits. Credit Pack Credits never expire; Subscription Credits expire at the end of their paid period. Any historical free-credit balance keeps its original expiry.',
    steps: ['Open Credits and read your balance and statement.', 'Check the expiry shown beside each balance type.', 'Buy a Credit Pack or paid plan only if you need more.'],
    facts: ['Historical free Credits have no cash value and are not refundable in money. I cannot grant, top up or move Credits.'],
  }),
  article({
    id: 'account-frozen', title: 'Frozen, paused or appealed accounts', routes: ['/app/account', '/app/account/appeals'],
    keywords: ['frozen', 'freeze', 'froze', 'suspended', 'banned', 'appeal', 'appeals', 'content removed', 'takedown', 'account paused', 'generation paused', 'generating paused', 'locked account'], target: 'nav.account', action: 'show_target',
    summary: 'A warning, a content removal or a freeze is recorded under the Acceptable Use Policy. Account has a Content decisions and appeals page that lists each one and lets you appeal it.',
    steps: ['Open Account, then Content decisions and appeals.', 'Read each decision and press Appeal on one you disagree with.', 'A person reviews every appeal and replies by email.'],
    facts: [`While generating is paused, your Library, downloads and Credits are unaffected. Each decision can be appealed once. A reversed removal stops counting against you; deleted files cannot be restored. I cannot see, lift or appeal a decision for you; other questions go to ${ENTITY.email}.`],
  }),
  article({
    id: 'vibe-check', title: 'The vibe check', routes: ['/app/vibe', '/app/account'],
    keywords: ['vibe check', 'vibe', 'creator card', 'interview', 'personalise', 'personalize', 'customise', 'customize', 'tune my home', 'retake', 'reset my vibe', 'questions about me'], target: 'nav.account', action: 'show_target',
    summary: 'The vibe check is seven quick taps that tune Explore to how you create: templates that fit your goal and look come first, and you get a creator card. It never changes prices or what a template does.',
    steps: ['Start it from the Quick vibe check card on Explore, or from Account, under Your vibe.', 'Tap one answer on each screen; Skip for now is always available.', 'To change your answers, open Account and choose Retake the vibe check; Reset my vibe clears them.'],
    facts: ['Skipping leaves Explore exactly as everyone else sees it. Your answers only reorder templates and are removed with your account. I cannot see or change your answers for you.'],
  }),
  article({
    id: 'account-security', title: 'Manage account security', routes: ['/app/account'],
    keywords: ['account', 'security', 'two factor', '2fa', 'mfa', 'passkey', 'password', 'signed in devices', 'session'], target: 'account.security', action: 'show_target',
    summary: 'Account & security manages authenticator-based 2FA, passkeys, password changes and signed-in devices.',
    steps: ['Set up and verify an authenticator if desired.', 'Add or remove named passkeys.', 'Request an email code before setting a new password.', 'Use device controls to end other sessions or sign out everywhere.'],
    facts: ['Security changes and device sign-outs require the user’s direct confirmation.'],
  }),
  article({
    id: 'account-referrals-data', title: 'Referrals and account data', routes: ['/app/account'],
    keywords: ['referral', 'refer friend', 'data export', 'delete account', 'privacy'], target: 'account.data', action: 'show_target',
    summary: 'Account may show a referral link and provides email drafts for data export or account deletion requests.',
    steps: ['Copy the referral link when the feature is enabled.', 'A friend’s qualifying payment can earn a delayed Credit reward.', 'Use Your data to draft an export or deletion email.', 'Send the email yourself to submit the request.'],
    facts: ['The current share, and which payments count, are shown next to the referral link on Account. Referral rewards are Credits, not money, and normally release after 14 days if the purchase is not refunded or disputed. Vey never sends or confirms deletion requests.'],
  }),
  article({
    id: 'publish', title: 'Connect accounts and publish', routes: ['/app/publish'],
    keywords: ['publish', 'social account', 'connect instagram', 'connect youtube', 'connect tiktok', 'social media'], target: 'publish.accounts', action: 'show_target',
    summary: 'Veyrnox.ai Publish connects supported social accounts, prepares posts from Library or device media, and tracks scheduled and published targets.',
    steps: ['Connect an available network and complete its provider consent.', 'Choose media and write the caption.', 'Select an account and choose Post now or a scheduled time.', 'Review the final post and personally submit or approve it.'],
    facts: ['Publish is deployment-gated. Accounts can be connected without a plan; posting, now or scheduled, needs the Publish Plan. TikTok receives a draft in the creator inbox. Platform availability and media rules vary. Vey never connects, posts, approves drafts or disconnects accounts.'],
  }),
  article({
    id: 'publish-compose', title: 'Compose and review social posts', routes: ['/app/publish'],
    keywords: ['schedule post', 'compose post', 'caption', 'brand draft', 'draft review', 'post now'], target: 'publish.composer', action: 'show_target',
    summary: 'The Publish composer uses one Library asset or an enabled device upload, caption text, selected accounts and a send time.',
    steps: ['Review brand drafts before approving a batch.', 'Choose compatible media.', 'Write text within each network’s limits.', 'Choose accounts and schedule time, then submit personally.'],
    facts: ['The API validates media type and text limits before queueing and uses idempotency protections against duplicate posts.'],
  }),
  article({
    id: 'publish-calendar-analytics', title: 'Publishing calendar and analytics', routes: ['/app/publish/calendar', '/app/publish/analytics'],
    keywords: ['publishing calendar', 'reschedule', 'publish analytics', 'social analytics', 'best time', 'insights'], target: 'publish.calendar', action: 'show_target',
    summary: 'Publish includes calendar views for scheduled posts and analytics for enabled networks.',
    steps: ['Use month, week or list calendar views.', 'A drag proposes a new time; confirm to save it.', 'Use Analytics date ranges to review per-network results and timing insights.'],
    facts: ['Calendar, analytics, insights and device uploads have separate deployment flags. Twitch statistics may be collected without appearing in the current analytics UI.'],
  }),
  article({
    id: 'admin-operations', title: 'Use the operations and review tools', routes: ['/app/admin', '/app/admin/violations', '/app/admin/cinema', '/app/admin/cinema/submissions'],
    keywords: ['admin', 'operations', 'metrics', 'content violation', 'cinema submission', 'publication queue', 'moderation'], target: 'admin.overview', action: 'show_target',
    summary: 'The admin area exposes operational metrics, content-violation records and gated AI Social Streaming creator or publication review tools.',
    steps: ['Open only the area your role permits.', 'Use account lookup and review evidence before recording a violation.', 'Review Cinema submissions and publication state under the Cinema gates.', 'Decide every moderation or suspension yourself.'],
    facts: ['Admin routes require an authorised role and can also require Cloudflare Access, AAL2 and fresh MFA. Vey explains controls but never records violations, approves, suspends or changes publication state.'],
  }),
  article({
    id: 'mcp', title: 'Use the Veyrnox MCP connector', routes: ['/mcp'],
    keywords: ['mcp', 'connector', 'external ai', 'tool connection', 'api tool', 'model context protocol', 'connect claude', 'connect chatgpt', 'ai client', 'claude desktop', 'cursor'], target: 'nav.credits', action: 'show_target',
    summary: 'The MCP connector lets a compatible AI client inspect models and prices, prepare work and request generation through focused tools. Paid generation uses the same Veyrnox Credits and requires an exact estimate and the user’s confirmation.',
    steps: ['Open the MCP page and follow its three connection steps.', 'Let the client inspect prices before any paid action.', 'Keep final spend confirmation under the user’s control.'],
    facts: ['MCP access uses the same Veyrnox account and Credits.'],
  }),
  article({
    id: 'developers-cli-api', title: 'Use the Veyrnox command line and developer API', routes: ['/developers'],
    keywords: ['cli', 'command line', 'terminal', 'pipx', 'developer api', 'developers', 'api key', 'openapi', 'oauth', 'sdk', 'script', 'automate', 'automation', 'veyrnox auth login'], action: 'none',
    summary: 'Veyrnox has an official command-line client and a small OAuth 2.1 developer API, both described on the Developers page. You sign in through your browser, so there is no password or API key to copy, and every generation is priced and confirmed first.',
    steps: ['Open the Developers page and install the CLI with the pipx command shown there.', 'Run veyrnox auth login; it opens Veyrnox in your browser to approve access.', 'Run veyrnox models list to see live prices, then veyrnox generations create with a model and prompt.', 'Use the OpenAPI JSON on the same page to build against the API.'],
    facts: ['The API covers model discovery, exact price estimates, balance, uploading your own source files, creating generations, reading your own jobs and short-lived asset links. A generation must send the exact estimate as confirmed_credits; a changed price returns a 409 before any debit. Failed jobs refund as usual. There are no permanent API keys: sign in with OAuth, and revoke any CLI, API or MCP client from Account & security. The CLI is separate from the MCP connector.'],
  }),
  article({
    id: 'social-cinema', title: 'Watch or create for AI Social Streaming', routes: ['/social-cinema'],
    keywords: ['ai social streaming', 'social cinema', 'cinema pass', 'watch series', 'creator workspace', 'publish series'], target: 'nav.explore', action: 'show_target',
    summary: 'AI Social Streaming is a gated catalogue for episodic viewing and creator publication workflows.',
    steps: ['Browse available titles and episodes.', 'Open a title and use Play when the episode is available.', 'Creators use the separate creator workspace and publication review process.'],
    facts: ['AI Social Streaming and creator publishing are feature-gated. Profile publishing and voting may not yet be open.'],
  }),
  ...ODDLING_KNOWLEDGE.map(article),
]);

// The public Oddlings gallery (/oddlings and /oddlings/<id>) answers not-found
// while ODDLINGS_PUBLIC_ENABLED is off, so Vey must not name it to anyone.
const PUBLIC_GALLERY_ROUTE = /^\/oddlings(?:\/|$)/;
const inventoryByGalleryState = new Map();

// The Worker env on the server. The browser bundle has no flag (it is a server
// var), so a page-context answer assembled there leaves the gallery out too.
// The same holds for Photo Studio: Vey omits it in client context even where it is on.
function runtimeEnv() {
  return typeof process !== 'undefined' && process.env ? process.env : {};
}

// My Voice only lists and deletes while its switch is off (ADR-0404).
const OWN_VOICE_ROUTE = '/app/my-voice';
const withoutOwnVoice = new WeakMap();
function visibleOwnVoiceInventory(inventory, env) {
  if (appRuntimeFlag('ownVoice', env)) return inventory;
  if (!withoutOwnVoice.has(inventory)) withoutOwnVoice.set(inventory, Object.freeze(inventory.filter((entry) => entry.route !== OWN_VOICE_ROUTE)));
  return withoutOwnVoice.get(inventory);
}

// The recap opens for administrators only until its switch is fully on (ADR-0407).
const RECAP_ROUTE = '/app/account/recap';
const withoutRecap = new WeakMap();
function visibleRecapInventory(inventory, env) {
  if (appRuntimeFlag('recap', env)) return inventory;
  if (!withoutRecap.has(inventory)) withoutRecap.set(inventory, Object.freeze(inventory.filter((entry) => entry.route !== RECAP_ROUTE)));
  return withoutRecap.get(inventory);
}

// The Remake Challenge exists only while its setting names an account and dates (ADR-0408).
const withoutChallenge = new WeakMap();
function visibleChallengeInventory(inventory, env) {
  if (remakeChallenge(env)) return inventory;
  if (!withoutChallenge.has(inventory)) withoutChallenge.set(inventory, Object.freeze(inventory.filter((entry) => entry.route !== REMAKE_CHALLENGE_PATH)));
  return withoutChallenge.get(inventory);
}

// The referral programme page opens with its switch (ADR-0411).
const withoutReferralProgram = new WeakMap();
function visibleReferralInventory(inventory, env) {
  if (referralProgramOpen(env)) return inventory;
  if (!withoutReferralProgram.has(inventory)) withoutReferralProgram.set(inventory, Object.freeze(inventory.filter((entry) => entry.route !== REFERRAL_PROGRAM_PATH)));
  return withoutReferralProgram.get(inventory);
}

/** The discovered pages Vey may name: all of them, less the gallery routes while its flag is closed. */
export function publicProductInventory(env = runtimeEnv()) {
  const open = oddlingsPublicEnabled(env);
  if (!inventoryByGalleryState.has(open)) {
    inventoryByGalleryState.set(open, open
      ? AUTO_PRODUCT_INVENTORY
      : Object.freeze(AUTO_PRODUCT_INVENTORY.filter((entry) => !PUBLIC_GALLERY_ROUTE.test(entry.route))));
  }
  return visibleReferralInventory(visibleChallengeInventory(visibleRecapInventory(visibleOwnVoiceInventory(visiblePhotoStudioInventory(inventoryByGalleryState.get(open), env), env), env), env), env);
}

function normal(value) {
  return String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const AUTO_STOP_WORDS = new Set(['about', 'and', 'are', 'can', 'does', 'for', 'from', 'how', 'into', 'the', 'this', 'use', 'what', 'where', 'with', 'you', 'your']);

function searchWords(value) {
  return normal(value).split(' ').filter((word) => word.length > 2 && !AUTO_STOP_WORDS.has(word));
}

function routeMatches(pattern, pathname) {
  if (pattern === pathname) return true;
  const expression = pattern
    .split('/')
    .map((part) => (/^\[.+\]$/.test(part) ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${expression}$`).test(pathname);
}

function automaticScore(item, words, query, pathname) {
  const haystack = normal([
    item.title,
    ...(item.headings || []),
    ...(item.controls || []),
    ...(item.descriptions || []),
    item.text,
    item.route,
  ].filter(Boolean).join(' '));
  let score = item.route && routeMatches(item.route, pathname) ? 14 : 0;
  if (query && normal(item.title) && query.includes(normal(item.title))) score += 12;
  for (const word of words) if (haystack.includes(word)) score += 2;
  return score;
}

export function searchAutomaticProductKnowledge(question, pathname = '/app', limits = {}, env = runtimeEnv()) {
  const query = normal(question);
  const words = searchWords(question);
  const routeLimit = limits.routes ?? 2;
  const documentLimit = limits.documents ?? 1;
  const rank = (items) => items
    .map((item, index) => ({ item, index, score: automaticScore(item, words, query, pathname) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
  return {
    routes: rank(publicProductInventory(env)).slice(0, routeLimit),
    documents: rank(AUTO_PRODUCT_DOCS).slice(0, documentLimit),
  };
}

export function automaticProductKnowledgeContext(question, pathname, env = runtimeEnv()) {
  const matches = searchAutomaticProductKnowledge(question, pathname, {}, env);
  const sections = [];
  for (const entry of matches.routes) {
    const lines = [`AUTO-DISCOVERED PAGE: ${entry.title}`, `ROUTE: ${entry.route}`];
    if (entry.headings.length) lines.push(`SECTIONS: ${entry.headings.slice(0, 8).join('; ')}`);
    if (entry.controls.length) lines.push(`VISIBLE LABELS: ${entry.controls.slice(0, 12).join('; ')}`);
    if (entry.descriptions.length) lines.push(`PAGE COPY: ${entry.descriptions.slice(0, 3).join(' ')}`);
    sections.push(lines.join('\n'));
  }
  for (const entry of matches.documents) {
    sections.push(`APPROVED PRODUCT DOC: ${entry.title}\nSOURCE: ${entry.source}\nDETAILS: ${entry.text}`);
  }
  return sections.join('\n\n').slice(0, 3500);
}

export function searchProductKnowledge(question, pathname = '/app', limit = 4) {
  const query = normal(question);
  const phraseQuery = ` ${query} `;
  const words = new Set(query.split(' ').filter((word) => word.length > 2));
  const stopWords = new Set(['and', 'are', 'can', 'for', 'how', 'the', 'this', 'use', 'what', 'where', 'with', 'you', 'your']);
  const scored = PRODUCT_KNOWLEDGE.map((entry, index) => {
    let score = 0;
    for (const route of entry.routes) {
      if (pathname === route) score = Math.max(score, 4);
      else if (pathname.startsWith(`${route}/`)) score = Math.max(score, Math.min(5, 1 + route.split('/').filter(Boolean).length));
    }
    for (const keyword of entry.keywords) {
      const key = normal(keyword);
      if (phraseQuery.includes(` ${key} `)) score += key.includes(' ') ? 9 : 5;
      else if (!key.includes(' ') && words.has(key)) score += 1;
      else if (key.includes(' ')) {
        const meaningful = key.split(' ').filter((word) => word.length > 2 && !stopWords.has(word));
        if (meaningful.length >= 2 && meaningful.every((word) => words.has(word))) score += 6;
      }
    }
    if (query.includes(normal(entry.title))) score += 10;
    return { entry, score, index };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  const matches = scored.filter((item) => item.score > 0).slice(0, limit).map((item) => item.entry);
  return matches.length ? matches : [PRODUCT_KNOWLEDGE[0]];
}

const GROUNDING_STOP_WORDS = new Set([...AUTO_STOP_WORDS, 'have', 'has', 'was', 'were', 'will', 'would', 'could', 'should', 'much', 'many', 'any', 'get', 'got', 'give', 'make', 'need', 'want', 'there', 'that', 'them', 'they', 'their', 'when', 'why', 'who', 'which', 'its', 'but', 'not', 'please', 'tell', 'show']);
const groundingVocabularyByGalleryState = new Map();

function vocabulary(env) {
  const inventory = publicProductInventory(env);
  const cached = groundingVocabularyByGalleryState.get(inventory);
  if (cached) return cached;
  const text = [
    ...PRODUCT_KNOWLEDGE.flatMap((entry) => [entry.title, entry.summary, ...entry.keywords, ...entry.steps, ...entry.facts]),
    ...inventory.flatMap((item) => [item.title, ...(item.headings || []), ...(item.controls || []), ...(item.descriptions || [])]),
    ...AUTO_PRODUCT_DOCS.flatMap((doc) => [doc.title, doc.text]),
  ].join(' ');
  const words = new Set(normal(text).split(' ').filter((word) => word.length > 2));
  groundingVocabularyByGalleryState.set(inventory, words);
  return words;
}

/**
 * True when most of the question's meaningful words appear in reviewed or approved
 * product knowledge. A question that fails this has no grounded answer, so Vey
 * says so and points to support instead of guessing from the nearest article.
 */
export function isGroundedQuestion(question, env = runtimeEnv()) {
  const known = vocabulary(env);
  const words = searchWords(question).filter((word) => !GROUNDING_STOP_WORDS.has(word));
  const hits = words.filter((word) => known.has(word)).length;
  // More than half the meaningful words must be known: one stray shared word ("weather") is not grounding.
  return hits > 0 && hits * 2 > words.length;
}

export function productKnowledgeContext(question, pathname, allowedTargets = [], env = runtimeEnv()) {
  const allowed = new Set(allowedTargets);
  const reviewed = searchProductKnowledge(question, pathname).map((entry) => {
    const lines = [
      `ARTICLE: ${entry.title} (${entry.id})`,
      `SUMMARY: ${entry.summary}`,
      `STEPS: ${entry.steps.map((step, index) => `${index + 1}. ${step}`).join(' ')}`,
      `FACTS: ${entry.facts.join(' ')}`,
    ];
    if (entry.target && allowed.has(entry.target)) lines.push(`SAFE UI TARGET: ${entry.target}`);
    return lines.join('\n');
  }).join('\n\n');
  const automatic = automaticProductKnowledgeContext(question, pathname, env);
  return (automatic ? `${reviewed}\n\n${automatic}` : reviewed).slice(0, 8999);
}
