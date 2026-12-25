import { tOr } from '../../../lib/i18n/translate.mjs';
import { finishingCopy } from '../../../lib/i18n/messages/motion/finishing.mjs';

export function finishingText(t) {
  return (key, values) => tOr(t, 'app.workflow.finish.' + key, finishingCopy[key], values);
}
