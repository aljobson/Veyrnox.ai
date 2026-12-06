// Pages that render the Dictate button (app/veyrnox/_components/PromptTools.js). Browser speech
// recognition captures the microphone, so these pages send microphone=(self) instead of the site-wide
// microphone=(). A new page that renders DictateButton or PromptBox must be added here.
export const DICTATION_ROUTES = Object.freeze([
  '/app/create',
  '/app/chat',
  '/app/features',
  '/app/faceless-reel',
  '/app/oddlings',
  '/app/music/create',
  '/app/performance',
  '/app/text-to-speech',
  '/app/video-agent',
]);

export const DICTATION_PERMISSIONS_POLICY = 'camera=(), microphone=(self), geolocation=()';
