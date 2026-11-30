// With `firstRun` on, Create prints the price in a receipt instead of on the button, so copy that says
// "on the button" uses its `.receipt` variant (ADR-0380 phase 5).
export const priceWordingKey = (key, receipt) => (receipt ? `${key}.receipt` : key);
// The FAQ answers that say where the price is shown.
export const faqAnswerKey = (index, receipt) => priceWordingKey(`home.faq.${index}.a`, receipt && (index === 0 || index === 2));
