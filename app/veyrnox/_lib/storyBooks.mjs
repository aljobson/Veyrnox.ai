import { storyBooks } from '../../../lib/i18n/messages/motion/storyBooks.mjs';

export { storyBooks };

const frames = new Map();
for (const book of storyBooks) {
  book.steps.forEach((_, index) => frames.set(book.key + '-' + index, { book, index }));
}
export const storyFrame = key => frames.get(key);
