// Music video templates (gap analysis step 2): a template is a recipe over the existing form. It sets the mode,
// a look, four shot framings, and the cut and caption choices. It adds no model and changes no price: the quote
// is the same as for the hand-made form. Wording lives in app.music.video.template.<id>.* in every language.
// Templates that need stills-first, a singing avatar or motion transfer wait until those routes exist.

const template = (id, category, mode, cuts, captions) => Object.freeze({ id, category, mode, cuts, captions });

export const MUSIC_VIDEO_TEMPLATES = Object.freeze([
  template('spotlight', 'performance', 'sing', true, 'middle'),
  template('bedroom-session', 'performance', 'sing', false, 'bottom'),
  template('arena-night', 'performance', 'sing-story', true, 'bottom'),
  template('night-drive', 'story', 'story', true, 'bottom'),
  template('paper-cut-up', 'stylised', 'sing-story', true, 'top'),
  template('cel-sunset', 'stylised', 'story', false, 'bottom'),
  template('karaoke-glow', 'lyric', 'scenery', true, 'middle'),
  template('elemental', 'scenery', 'scenery', true, null),
]);

export const templateById = (id) => MUSIC_VIDEO_TEMPLATES.find((tpl) => tpl.id === id) || null;
