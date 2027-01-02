// The nine paid song windows, and how a person orders in one of them from the pretend server.
import { SONG } from './musicSongShop.mjs';
import { mount } from './musicSongWindow.mjs';

export const WORDS = 'Dream pop with warm drums';
export const CONFIRM = /^Confirm /;
export const AGAIN = /^Send the same press again · 16 Credits$/;
export const FALSE_CLAIM = /No unconfirmed spend was made|nothing was charged/i;
export const GONE = /That press is no longer waiting for an answer\. Look in your songs/;
export const SIGN_IN = /Your session changed\. Sign in again/;

export const TOOLS = [
  { tool: 'Cover', file: 'MusicCoverDialog', review: 'Review exact Cover quote', done: /Cover pair finished.*\[player\]/ },
  { tool: 'Extend', file: 'MusicExtendDialog', review: 'Review exact Extend quote', done: /Extension pair finished.*\[player\]/ },
  { tool: 'Replace a section', file: 'MusicReplaceSectionDialog', review: 'Review exact replacement quote', done: /\[player\].*Use alternative A as current/ },
  { tool: 'Add a section', file: 'MusicAddSectionDialog', review: 'Review exact Add Section quote', done: /Section pair finished.*\[player\]/ },
  { tool: 'Mashup', file: 'MusicRemixDialog', props: { kind: 'mashup' }, review: 'Review the Mashup price', done: /Mashup pair finished.*\[player\]/ },
  { tool: 'Sample', file: 'MusicRemixDialog', props: { kind: 'sample' }, review: 'Review the Sample price', done: /Sample pair finished.*\[player\]/ },
  { tool: 'Get stems', file: 'MusicStemDialog', review: 'Review exact stem quote', done: /Prepare private ZIP download/ },
  { tool: 'Isolate', file: 'MusicTargetStemDialog', choose: (view) => view.change(view.fields()[0]), review: 'Review exact isolation quote', never: /guitar separation/, done: /vocals separation.*Prepare target \+ residual WAVs/ },
  { tool: 'Add vocals', file: 'MusicTrackAddDialog', choose: (view) => view.press('Add instrumental'), review: 'Review exact two-stage quote', never: /Vocal part/, done: /Instrumental part.*Prepare generated part/ },
];
export const COVER = TOOLS[0];

export const open = (t, { file, props }, server, { song = SONG, ...rest } = {}) => mount(t, `app/veyrnox/_components/music/${file}.jsx`, file, { song, onClose() {}, onSaved() {}, ...props }, { gatewayFetch: server.fetch, ...rest });
export async function price(view, { choose, review }, text = WORDS) { await choose?.(view); await view.fill(text); await view.press(review); }
export async function buy(view, tool, text) { await price(view, tool, text); await view.press(CONFIRM); }
export async function tryAgain(view, tool) { if (view.canPress(AGAIN)) await view.press(AGAIN); else await buy(view, tool); }
