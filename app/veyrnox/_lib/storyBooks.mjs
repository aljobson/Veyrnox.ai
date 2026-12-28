import { storyBooks } from '../../../lib/i18n/messages/motion/storyBooks.mjs';
import { premieres } from '../../../lib/i18n/messages/motion/premieres.mjs';

export { storyBooks, premieres };
export const illustrated = [...storyBooks, ...premieres];

const frames = new Map();
for (const book of illustrated) {
  book.steps.forEach((_, index) => frames.set(book.key + '-' + index, { book, index }));
}
export const storyFrame = key => frames.get(key);
