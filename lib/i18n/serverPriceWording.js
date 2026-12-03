import { appRuntimeFlag } from '../appRuntime.js';
import { faqAnswerKey, priceWordingKey } from './priceWordingKeys.mjs';

// Server only: the client asks FirstRunFlag and uses priceWordingKeys.mjs.
export const receiptWording = () => appRuntimeFlag('firstRun');
export const priceCopyKey = key => priceWordingKey(key, receiptWording());
export const faqQuestionCopyKey = index => index === 3 ? 'home.faq.paid.q' : `home.faq.${index}.q`;
export const faqCopyKey = index => index === 3
  ? 'home.faq.paid.a'
  : index === 9 ? 'home.faq.expiry.paid' : faqAnswerKey(index, receiptWording());
