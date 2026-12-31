import { withReticle } from '@reticlehq/next';
import { withPostHogConfig } from '@posthog/nextjs-config';
import { buildConfig } from './packages/security/config.js';
import { oauthProvidersFor } from './packages/security/environments.js';
const identityConfig = buildConfig(process.env);

/** @type {import('next').NextConfig} */
import { contentSecurityPolicy } from './lib/contentSecurityPolicy.mjs';
import { LOCAL_SPEECH_WORKER_URL,localSpeechWorkerPolicy } from './app/veyrnox/_lib/localSpeechAssets.mjs';
import {EDITOR_VISION_PATH,editorVisionWorkerPolicy} from './app/veyrnox/_lib/editorVisionRuntime.mjs';
import { DICTATION_PERMISSIONS_POLICY, DICTATION_ROUTES } from './lib/dictationRoutes.mjs';

// All HTML uses middleware's fresh nonce policy (ADR-0060). API responses
// keep a static restrictive policy without allowing inline scripts.
const isDev = process.env.NODE_ENV === 'development';
const CSP = contentSecurityPolicy(undefined, isDev, identityConfig.appEnv);
// GitHub supplies a full commit SHA to production builds. Reject every other
// value so deployment identifiers remain URL-safe and deterministic.
const deploymentId = /^[a-fA-F0-9]{40}$/.test(process.env.GITHUB_SHA || '')
  ? process.env.GITHUB_SHA
  : undefined;

const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig = {
  // Keep the Music browser suite isolated from an owner's active preview.
  distDir: process.env.VEYRNOX_E2E_ISOLATED === 'true' ? '.next-music-e2e' : '.next',
  allowedDevOrigins: process.env.VEYRNOX_E2E_ISOLATED === 'true' ? ['127.0.0.1'] : [],
  // The development status badge sits over the mobile storage notice. Runtime
  // and compilation errors remain visible when only the badge is disabled.
  devIndicators: process.env.VEYRNOX_E2E_ISOLATED === 'true' ? false : undefined,
  deploymentId,
  poweredByHeader: false,
  images: {
    // Served as-is. The Worker's /_next/image resizer answered 503 after ~9 s
    // when a page asked for many images at once, so most template tiles on the
    // landing page showed an empty gradient. Every public image is already a
    // small, pre-sized file, and CSP img-src names each remote host directly.
    unoptimized: true,
    remotePatterns: [{ protocol: 'https', hostname: 'i.ytimg.com', pathname: '/vi/**' }],
  },
  env: {
    NEXT_PUBLIC_SUPABASE_URL: identityConfig.supabaseUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: identityConfig.publishableKey,
    // Which "Continue with ..." buttons sign-in shows (environments.js).
    NEXT_PUBLIC_AUTH_PROVIDERS: oauthProvidersFor(identityConfig.appEnv).join(','),
    // Public, like the anon key. Empty = no widget and no token sent, which is
    // the pre-CAPTCHA behaviour. Never empty this while Supabase CAPTCHA is on:
    // every email/password sign-in would fail (ADR-0026).
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.VEYRNOX_E2E_ISOLATED === 'true'
      ? ''
      : '0x4AAAAAAE-nahDRUDwD5HEx',
    // Public PostHog project token. Empty keeps analytics, replay, consent UI,
    // proxying and error delivery completely dormant.
    NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY || '',
    // Edge middleware bakes env at build time.
    SUPABASE_URL: identityConfig.supabaseUrl,
    APP_ENV: identityConfig.appEnv,
    PUBLIC_HOST: identityConfig.publicOrigin,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        // Voiceover recording is available only inside the editor. Keep the
        // default site-wide microphone denial and override it for this route.
        source: '/app/editor/:path*',
        headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' }],
      },
      {
        // Live camera (ADR-0338, S2b) is available only inside Photo Studio, which is itself off unless the
        // photoStudio runtime flag is on. Every other route keeps camera=() and no route may use the microphone
        // or location. Deleting this one rule rolls the camera back everywhere.
        source: '/app/photo-studio/:path*',
        headers: [{ key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' }],
      },
      {
        // Music Studio requests microphone access only after explicit record intent.
        source: '/app/music/studio/:path*',
        headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' }],
      },
      {
        // Microphone only after record intent on an armed track; ADR-0349.
        source: '/app/music/beats/:path*',
        headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' }],
      },
      {
        // Own-voice recording starts only after the person presses Record (ADR-0404).
        source: '/app/my-voice/:path*',
        headers: [{ key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' }],
      },
      // Dictation (browser speech recognition) asks for the microphone only after the user presses Dictate.
      ...DICTATION_ROUTES.map((route) => ({
        source: `${route}/:path*`,
        headers: [{ key: 'Permissions-Policy', value: DICTATION_PERMISSIONS_POLICY }],
      })),
      {
        // Do not append a second CSP to middleware's nonce policy.
        source: '/api/:path*',
        headers: [{ key: 'Content-Security-Policy', value: CSP }],
      },
      {
        source: LOCAL_SPEECH_WORKER_URL,
        headers: [{key:'Content-Security-Policy',value:localSpeechWorkerPolicy(identityConfig.publicOrigin)}],
      },
      {
        source: `${EDITOR_VISION_PATH}/worker.mjs`,
        headers: [{key:'Content-Security-Policy',value:editorVisionWorkerPolicy(identityConfig.publicOrigin)}],
      },
    ];
  },
  // Marketing site lives at the root, sourced from app/veyrnox/* so the
  // design peer's tree stays intact. /api and /auth stay first-class.
  // /studio, /agents and /workflow were removed with the legacy studio
  // (ADR-0015) and now 404.
  // Canonicalize: /veyrnox/... becomes /...  — the /veyrnox subtree is an
  // internal implementation detail, not a public URL.
  async redirects() {
    return [
      // Template ids no longer name a source platform (app/veyrnox/_lib/templateIds.js).
      { source: '/presets/seedance-:platform(higgs|syntx)-:rest([a-z0-9-]+)', destination: '/presets/seedance-:rest', permanent: true },
      { source: '/:locale([a-z][a-z])/presets/seedance-:platform(higgs|syntx)-:rest([a-z0-9-]+)', destination: '/:locale/presets/seedance-:rest', permanent: true },
      // Short legal addresses people type or guess; the pages live under /legal.
      { source: '/:doc(terms|privacy|refund|gdpr|aup)', destination: '/legal/:doc', permanent: true },
      { source: '/veyrnox', destination: '/', permanent: true },
      { source: '/veyrnox/music', destination: '/music', permanent: true },
      { source: '/veyrnox/music/:path*', destination: '/music/:path*', permanent: true },
      { source: '/cinema', destination: '/social-cinema', permanent: false },
      { source: '/veyrnox/social-cinema', destination: '/social-cinema', permanent: true },
      { source: '/veyrnox/social-cinema/creator', destination: '/social-cinema/creator', permanent: true },
      { source: '/veyrnox/social-cinema/:path*', destination: '/social-cinema/:path*', permanent: true },
      { source: '/veyrnox/pricing', destination: '/pricing', permanent: true },
      { source: '/veyrnox/benchmark', destination: '/benchmark', permanent: true },
      { source: '/veyrnox/about', destination: '/about', permanent: true },
      { source: '/veyrnox/support', destination: '/support', permanent: true },
      { source: '/veyrnox/leaving-higgsfield', destination: '/leaving-higgsfield', permanent: true },
      { source: '/veyrnox/publish', destination: '/publish', permanent: true },
      { source: '/veyrnox/mcp', destination: '/mcp', permanent: true },
      { source: '/veyrnox/developers', destination: '/developers', permanent: true },
      { source: '/veyrnox/oauth/consent', destination: '/oauth/consent', permanent: true },
      // The gallery is /presets; people (and QA) type /templates.
      { source: '/templates', destination: '/presets', permanent: true },
      { source: '/templates/:id', destination: '/presets/:id', permanent: true },
      { source: '/:locale([a-z][a-z])/templates', destination: '/:locale/presets', permanent: true },
      { source: '/:locale([a-z][a-z])/templates/:id', destination: '/:locale/presets/:id', permanent: true },
      { source: '/veyrnox/trends', destination: '/trends', permanent: true },
      { source: '/veyrnox/presets', destination: '/presets', permanent: true },
      { source: '/veyrnox/presets/:id', destination: '/presets/:id', permanent: true },
      { source: '/veyrnox/editors', destination: '/editors', permanent: true },
      { source: '/veyrnox/use-cases', destination: '/use-cases', permanent: true },
      { source: '/veyrnox/image-use-cases', destination: '/image-use-cases', permanent: true },
      { source: '/veyrnox/video-effects', destination: '/video-effects', permanent: true },
      { source: '/veyrnox/photo-effects', destination: '/photo-effects', permanent: true },
      { source: '/veyrnox/tools', destination: '/tools', permanent: true },
      { source: '/veyrnox/guides', destination: '/guides', permanent: true },
      { source: '/veyrnox/guides/:id', destination: '/guides/:id', permanent: true },
      { source: '/veyrnox/models', destination: '/models', permanent: true },
      { source: '/veyrnox/models/:id', destination: '/models/:id', permanent: true },
      { source: '/veyrnox/challenge/remake', destination: '/challenge/remake', permanent: true },
      { source: '/veyrnox/referral-program', destination: '/referral-program', permanent: true },
      { source: '/veyrnox/oddlings', destination: '/oddlings', permanent: true },
      { source: '/veyrnox/oddlings/:id', destination: '/oddlings/:id', permanent: true },
      { source: '/veyrnox/design-system', destination: '/design-system', permanent: true },
      { source: '/veyrnox/app', destination: '/app', permanent: true },
      { source: '/veyrnox/app/:path*', destination: '/app/:path*', permanent: true },
      { source: '/veyrnox/m', destination: '/m', permanent: true },
      { source: '/veyrnox/m/:path*', destination: '/m/:path*', permanent: true },
      { source: '/veyrnox/listen/:path*', destination: '/listen/:path*', permanent: true },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', destination: '/veyrnox' },
        { source: '/music', destination: '/veyrnox/music' },
        { source: '/music/:path*', destination: '/veyrnox/music/:path*' },
        { source: '/social-cinema', destination: '/veyrnox/social-cinema' },
        { source: '/social-cinema/creator', destination: '/veyrnox/social-cinema/creator' },
        // Cinema Pass (ADR-0057) and the viewer pages (ADR-0059).
        { source: '/social-cinema/pass', destination: '/veyrnox/social-cinema/pass' },
        { source: '/social-cinema/series/:slug', destination: '/veyrnox/social-cinema/series/:slug' },
        { source: '/social-cinema/title/:id', destination: '/veyrnox/social-cinema/title/:id' },
        { source: '/social-cinema/watch/:id', destination: '/veyrnox/social-cinema/watch/:id' },
        { source: '/pricing', destination: '/veyrnox/pricing' },
        { source: '/benchmark', destination: '/veyrnox/benchmark' },
        { source: '/about', destination: '/veyrnox/about' },
        { source: '/support', destination: '/veyrnox/support' },
        { source: '/leaving-higgsfield', destination: '/veyrnox/leaving-higgsfield' },
        { source: '/publish', destination: '/veyrnox/publish' },
        { source: '/mcp', destination: '/veyrnox/mcp' },
        { source: '/developers', destination: '/veyrnox/developers' },
        { source: '/oauth/consent', destination: '/veyrnox/oauth/consent' },
        { source: '/trends', destination: '/veyrnox/trends' },
        { source: '/presets', destination: '/veyrnox/presets' },
        { source: '/presets/:id', destination: '/veyrnox/presets/:id' },
        { source: '/editors', destination: '/veyrnox/editors' },
        { source: '/use-cases', destination: '/veyrnox/use-cases?section=use-cases' },
        { source: '/image-use-cases', destination: '/veyrnox/use-cases?section=image-use-cases' },
        { source: '/video-effects', destination: '/veyrnox/use-cases?section=video-effects' },
        { source: '/photo-effects', destination: '/veyrnox/use-cases?section=photo-effects' },
        { source: '/tools', destination: '/veyrnox/tools' },
        { source: '/guides', destination: '/veyrnox/guides' },
        { source: '/guides/:id', destination: '/veyrnox/guides/:id' },
        { source: '/models', destination: '/veyrnox/models' },
        { source: '/models/:id', destination: '/veyrnox/models/:id' },
        { source: '/compare/:pair', destination: '/veyrnox/compare/:pair' },
        { source: '/challenge/remake', destination: '/veyrnox/challenge/remake' },
        { source: '/referral-program', destination: '/veyrnox/referral-program' },
        { source: '/oddlings', destination: '/veyrnox/oddlings' },
        // An id never contains a dot, so the sheet images in public/oddlings
        // (oddling-cast.webp and the rest) are not captured here, and the
        // portraits two segments down are not a page at all.
        { source: '/oddlings/:id([a-z0-9-]+)', destination: '/veyrnox/oddlings/:id' },
        { source: '/design-system', destination: '/veyrnox/design-system' },
        { source: '/app', destination: '/veyrnox/app' },
        { source: '/app/:path*', destination: '/veyrnox/app/:path*' },
        { source: '/m', destination: '/veyrnox/m' },
        { source: '/m/:path*', destination: '/veyrnox/m/:path*' },
        { source: '/listen/:path*', destination: '/veyrnox/listen/:path*' },
      ],
    };
  },
};

const postHogSourceMapsEnabled = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_KEY?.startsWith('phc_')
  && process.env.POSTHOG_PERSONAL_API_KEY
  && process.env.POSTHOG_PROJECT_ID
);

const reticleConfig = process.env.VEYRNOX_E2E_ISOLATED === 'true'
  ? nextConfig
  : withReticle(nextConfig);
const postHogConfig = {
  personalApiKey: process.env.POSTHOG_PERSONAL_API_KEY || '',
  projectId: process.env.POSTHOG_PROJECT_ID,
  host: 'https://eu.posthog.com',
  sourcemaps: {
    enabled: postHogSourceMapsEnabled,
    deleteAfterUpload: true,
    releaseName: 'veyrnox-web',
    releaseVersion: process.env.GITHUB_SHA,
    releaseMode: 'event',
  },
};

// PostHog must be the outermost wrapper when enabled so its production-
// compile hook can upload browser source maps. Keep the ordinary config object
// shape when credentials are absent; local builds and tests then generate and
// send nothing and existing config consumers do not become async.
export default postHogSourceMapsEnabled
  ? withPostHogConfig(reticleConfig, postHogConfig)
  : reticleConfig;
