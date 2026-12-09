// Film Canvas launches with one reviewed English catalog. Other locales inherit
// only these new keys until complete human translations are available.
import englishFilmWorkspace from './messages/app/en/film-workspace.mjs';

const WORKSPACE_VIEW_KEYS = new Set([
  'app.film.workspace.views',
  'app.film.workspace.productionStages',
]);

const FILM_CANVAS_ENGLISH = Object.fromEntries(
  Object.entries(englishFilmWorkspace).filter(([key]) => (
    key.startsWith('app.film.canvas.') || WORKSPACE_VIEW_KEYS.has(key)
  )),
);

export default FILM_CANVAS_ENGLISH;
