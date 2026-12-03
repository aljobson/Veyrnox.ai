# Songs and Music Video clean-room recon

Date: 2026-12-03

## Product boundary

This document records interaction patterns observed in Freebeat's public and signed-in product surfaces. It is a clean-room design reference for Veyrnox.ai. It does not copy Freebeat source code, private endpoints, brand assets, generated examples, copy, or provider contracts.

Veyrnox keeps the existing product rules:

- Songs and Music Video are creation workflows under Create.
- AI Social Streaming is a destination for finished, user-opted-in work only.
- Lip sync is an automatic Music Video stage. It is not exposed as a separate switch or tool.
- Generation has a hard paywall. There are no starter credits or free-generation promises.
- Controls use compact icon surfaces and readable labels, not oversized pill buttons.

## Captured interaction inventory

The durable research bundle contains 138 files: desktop recordings plus screenshots for the main workspaces and their visible menus. The capture covers:

- Song creation: simple and advanced composition, instrumental mode, lyrics, styles, model selection, advanced options, voice/narration, project search, history and audio library.
- Music Video: song selection, music source picker, generation modes, aspect ratio, resolution, captions, watermark state, visibility, speed, agent version and creation history.
- Related modes: Music Video, Dance Video, Lyric Video, Realtime Music Video, Photo Karaoke, OnBeat effects, Music Cover Video, Video to Music and Music Video Swap.
- Account surfaces: API entry point, API Keys restrictions, credits detail, language, updates, models, FAQs and library filters.

The complete capture remains in `artifacts/freebeat-web-recon/` in the owner checkout. The recordings are `01-music-video-workspace.mov` and `02-songs-and-api-workspace.mov`.

## Interaction model to adopt

The useful pattern is a focused creator workbench:

1. A compact creator rail keeps Song, Music Video, Instruments, Voice, Sounds and Library one touch away.
2. The center-left composer holds the input and advanced settings.
3. A persistent result surface shows history, current output and job state without moving the user to another creation category.
4. Model choice is compact and subordinate to the creative task.
5. The primary action stays close to the exact quote; price review and generation remain separate actions.

This pattern is intentionally translated into Veyrnox's own visual system: teal accent, Archivo/Inter typography, Veyrnox wordmark, existing credit receipt behavior and existing private asset lifecycle.

## Veyrnox Songs workflow

```text
Create > Song
  -> choose Describe or Lyrics
  -> choose vocal or instrumental direction
  -> choose an available verified model
  -> set style, mood, tempo and advanced controls
  -> review exact short-lived quote
  -> confirm paid generation
  -> private candidate/history surface
  -> edit, stems, extend, download or Make Music Video
  -> optional opt-in publish to AI Social Streaming > AI Songs
```

## Veyrnox Music Video workflow

```text
Create > Music Video
  -> select an owned Veyrnox song
  -> choose the usable song section and format
  -> choose story/performance direction and visual look
  -> generate or edit the shot plan
  -> review exact quote
  -> confirm paid generation
  -> render shots
  -> automatically detect vocal performance shots
  -> apply hidden lip-sync stage where required
  -> captions/beat alignment and final join
  -> private result
  -> optional opt-in publish to AI Social Streaming > AI Music Videos
```

The hidden lip-sync stage must be observable in internal job telemetry and support diagnostics, but it must not appear as a user-facing creation mode.

## API and provider matrix

| Capability | Observed model/provider label | Official integration status | Veyrnox decision |
| --- | --- | --- | --- |
| Song generation | Mureka V8, V9, V9.5 | Direct commercial REST API at `https://api.mureka.ai`; async song generation and editing APIs are documented. | Preferred direct adapter for songs and advanced edits. |
| Song generation | Google Lyria 3 Pro, Lyria 3.5 | Direct Vertex AI API. Lyria 3 and Lyria 3 Pro are documented in Vertex AI. | Preferred direct adapter where region, preview status and commercial terms fit. |
| Song generation | Suno v5/v5.5/v6 variants | Official OAuth MCP at `https://api.suno.com/mcp`; a conventional multi-tenant REST generation API was not confirmed. | Optional user-authorized integration; do not make it the core server dependency without a commercial agreement. |
| Song generation | MiniMax Music V2.5/V2.6/Music 3 | MiniMax documents music models, but current plan availability differs by product and region. | Commercial-access verification required before enabling a direct adapter. |
| Song generation | ACE-Step V1.5 | Open-source/self-hostable inference API; not a conventional hosted enterprise provider contract. | Self-hosted adapter only, with GPU capacity, license and model provenance review. |
| Song/audio generation | Stable Audio | Stability AI documents direct REST text-to-audio and audio-to-audio endpoints. | Optional direct adapter; it was marketing-visible, not confirmed in the captured live song selector. |
| Song generation | Sonauto | Marketing-visible but not confirmed in the captured live selector; no first-party product documentation was established in this review. | Do not ship until the provider supplies a verified first-party API and contract. |
| Speech | ElevenLabs V3/V4/V4 Turbo | Direct REST API and official SDKs. | Direct `SpeechProvider` adapter. |
| Speech | MiniMax Speech 2.8 HD | Direct official API. | Direct `SpeechProvider` adapter after regional/commercial review. |
| Speech | Gemini 3.8 Flash TTS | Direct Google Cloud/Vertex API. | Direct `SpeechProvider` adapter. |
| Speech | Qwen 3 TTS | Direct Alibaba Model Studio HTTP and realtime WebSocket APIs. | Direct `SpeechProvider` adapter. |
| Speech/audio | Seed Audio 1.0 | ByteDance/Volcengine documents an authenticated API; newer Seed Audio 1.5 uses a different Ark endpoint. | Direct adapter with versioned endpoint capability flags; do not assume 1.0 and 1.5 are interchangeable. |

Primary references:

- Freebeat public MCP: <https://freebeat.ai/mcp>
- Freebeat API guide: <https://freebeat.ai/ugc/en/tool/ai-music-video-generator-api-docs>
- Mureka platform docs: <https://platform.mureka.ai/docs/>
- Google Lyria on Vertex AI: <https://cloud.google.com/blog/products/ai-machine-learning/lyria-3-and-lyria-3-pro-on-vertex-ai>
- Suno official MCP: <https://help.suno.com/en/articles/14551425>
- ElevenLabs API: <https://elevenlabs.io/docs/overview/intro>
- Gemini TTS: <https://docs.cloud.google.com/text-to-speech/docs/gemini-tts>
- Qwen TTS API: <https://help.aliyun.com/en/model-studio/qwen-tts-api>
- Seed Audio 1.0: <https://seed.bytedance.com/en/blog/from-speech-to-audio-creation-introducing-the-seed-audio-1-0-audio-creation-model>
- ACE-Step inference API: <https://ace-step.github.io/ACE-Step-1.5/en/INFERENCE>
- Stability AI API: <https://platform.stability.ai/docs/api-reference/>

### Freebeat automation caveat

Freebeat's current public MCP page advertises remote OAuth at `https://freebeat.ai/api/mcp` with no API key. Older official indexed guides describe `npx -y freebeat-mcp` plus `FREEBEAT_API_KEY` and four asynchronous tools: upload audio, generate a music video, check task status and get task result. Treat this as a versioned documentation conflict. Veyrnox must not hard-code either path without a live connection test and written commercial terms.

## Veyrnox API surface

These are Veyrnox-owned application contracts, not claims about Freebeat's private API. Browser and native clients should use the same gateway families:

| API family | Purpose | Charging rule |
| --- | --- | --- |
| `GET /api/v1/music/entitlements` | Resolve enabled creation, editing, voice, collaboration and video capabilities. | Read only. It advertises no daily free allowance. |
| `GET/POST /api/v1/music/drafts/custom` | Save and restore the private authoritative Song draft. | Read/write only; no generation charge. |
| `POST /api/v1/music/generation-quotes` | Create a short-lived exact quote for the authoritative Song draft. | No charge; returns the payable credit amount. |
| `POST /api/v1/music/generations` | Confirm the quoted Song generation using an idempotency key. | Paid confirmation only; the legacy allowance bit cannot reduce the quote to zero. |
| `GET /api/v1/music/generations/:id` | Poll normalized Song job state and receipts. | Read only. |
| `/api/v1/music/songs/*` | Private library, publication, reuse and editing. Quote/confirm pairs cover stems, target stems, extend, replace, cover, add section, add track and export. | Every spending mutation requires an exact quote or authoritative server-side price. |
| `/api/v1/music/videos/*` | Music Video quote, submit, job lookup, project/history and final result operations behind the catch-all gateway. | Quote is free; submit is paid and idempotent. Hidden lip sync remains a pipeline stage, not a client option. |
| `/api/v1/music/voices/*` | Voice catalog, owned references and permitted voice operations. | Capability- and consent-gated; spending operations are quoted. |
| `/api/v1/music/albums`, `/playlists`, `/workspaces`, `/library-tabs` | Private organization and collaboration metadata. | No generation charge. |
| `/api/v1/music/social` and `/songs/:id/publication` | Explicit opt-in publication and social reactions. | Finished assets only; creation never auto-publishes. |

All write paths require authentication, ownership checks and idempotency. Provider job IDs stay server-side. Clients receive normalized Veyrnox states, immutable receipts and safe public error codes.

### Paid-only enforcement

- New accounts receive zero starter credits.
- Model daily allowances and daily check-ins are disabled at both the application switch and database-policy layers.
- Production and staging web subscription trials are disabled, and the server returns `trial_days: 0` even if an obsolete environment variable is set.
- The mobile paywall refuses to display or purchase a store product that still carries an introductory free period. App Store Connect, Play Console and RevenueCat must also have those introductory offers removed before release; the client-side refusal is the fail-closed backstop.
- Historical free-credit ledger fields remain readable for existing-account accounting, refunds and audit exports. They are not a path for granting new value.

## Provider architecture

Veyrnox should keep provider names behind capability interfaces:

```text
SongProvider
  quote(request, account)
  create(request, idempotencyKey)
  status(providerJobId)
  cancel(providerJobId)
  capabilities()

SpeechProvider
  voices(locale)
  synthesize(request, idempotencyKey)
  capabilities()

MusicVideoPipeline
  plan(songAsset, direction)
  renderShot(shot, providerPolicy)
  lipSyncIfRequired(shot, vocalTiming)
  captionAndBeatAlign(project)
  join(project)
```

Each provider adapter returns a normalized job state and immutable cost receipt. Routing policy owns availability, regional restrictions, queue limits, safety, retries and failover. UI model selectors are generated from capability flags rather than hard-coded provider names.

## Samples and templates policy

The captured product demonstrates useful categories, not assets to copy. Veyrnox should build original templates for:

- performance story, narrative montage, one-take performance and scenery-led video;
- lyric typography, photo karaoke, dance/performance, realtime visualizer and cover-art motion;
- pop, hip-hop, R&B, rock, electronic, EDM, lo-fi, cinematic, jazz, K-pop, Afrobeats, synthwave, acoustic, piano, guitar and strings;
- dreamy, energetic, dark, romantic, melancholic and uplifting moods.

Every Veyrnox template needs an original preview, an explicit input contract, provider capability requirements, an exact quote before spend and a private-by-default result.
