'use client';

// Next repeats the layout's client references in each route manifest. Group these
// imports at one client boundary so the Worker carries one entry per route.
export { JobWatcher } from './JobWatcher';
export { MusicWatcher } from './MusicWatcher';
export { GenerationStatusBar } from './GenerationStatusBar';
export { ReadyCelebration } from './ReadyCelebration';
export { AccountBoundary } from './AccountBoundary';
export { FirstRunFlagProvider } from './FirstRunFlag';
export { SharedNavProvider } from './FirstRunFlag';
export { FirstRunSinceProvider } from './FirstRunSince';
export { PublishFlagProvider } from './PublishFlag';
export { EditorFlagProvider } from './EditorFlag';
export { ProjectsFlagProvider } from './ProjectsFlag';
export { OddlingsPublicFlagProvider } from './OddlingsPublicFlag';
export { HideWhileHardPaywall } from './HideWhileHardPaywall';
