import { appRuntimeFlag } from '../appRuntime.js';
import { faqAnswerKey, priceWordingKey } from './priceWordingKeys.mjs';

// Server only: the client asks FirstRunFlag and uses priceWordingKeys.mjs.
export const receiptWording = () => appRuntimeFlag('firstRun');
export const priceCopyKey = key => priceWordingKey(key, receiptWording());
export const faqCopyKey = index => faqAnswerKey(index, receiptWording());
