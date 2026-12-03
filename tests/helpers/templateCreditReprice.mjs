import assert from 'node:assert/strict';

// Preserve the pre-release metadata hashes, while checking the exact approved
// price change independently. Prompt, layout and media bytes stay in the hash.
const units = {
  'Kling 3.0 · I2V': [32, 135],
  'Seedance 2.0 Fast': [19, 101],
  'Seedance 2.0 · Reference': [85, 290],
};
export function beforeCreditReprice(template) {
  const pair = units[template.model];
  if (!pair || template.credits === undefined) return { ...template };
  assert.equal(template.credits, pair[1], `${template.id}: approved repriced credits`);
  return { ...template, credits: pair[0] };
}
export function repricedMetadataValue(template, field, value) {
  return field === 'credits' && units[template.model] ? units[template.model][1] : value;
}
