import test from 'node:test';
import assert from 'node:assert/strict';
import { REGISTRY, capabilityFor, publicCapabilities } from '../lib/modelCapabilities.js';
import { NO_DETAIL_PAGE_ENDPOINTS, STEM_TOOL_ENDPOINTS, rowHasDetailPage } from '../lib/modelDetailPages.js';
import { hasModelDetailPage } from '../app/veyrnox/_lib/tokens.js';

// The middleware's endpoint lists must say what the page's own rule says.
test('the endpoint lists match the detail-page rule for every registry record', () => {
  const never = [];
  const stems = [];
  for (const endpoint of Object.keys(REGISTRY)) {
    const capabilities = publicCapabilities(capabilityFor(endpoint));
    if (!hasModelDetailPage({ capabilities, gated: true })) {
      if (hasModelDetailPage({ capabilities, gated: false })) stems.push(endpoint);
      else never.push(endpoint);
    }
  }
  assert.deepEqual([...NO_DETAIL_PAGE_ENDPOINTS].sort(), never.sort());
  assert.deepEqual([...STEM_TOOL_ENDPOINTS].sort(), stems.sort());
});

test('Video Agent, Clip Edit and Auto Short have no page; a gated stems tool has none either', () => {
  for (const provider_endpoint of ['video-agent:v1', 'clip-edit:v1', 'auto-short:v1']) assert.equal(rowHasDetailPage({ provider_endpoint }, true), false, provider_endpoint);
  assert.equal(rowHasDetailPage({ provider_endpoint: 'fal-ai/demucs' }, true), true);
  assert.equal(rowHasDetailPage({ provider_endpoint: 'fal-ai/demucs' }, false), false);
  assert.equal(rowHasDetailPage({ provider_endpoint: 'fal-ai/demucs', gated_flag: true }, true), false);
  assert.equal(rowHasDetailPage({ provider_endpoint: 'fal-ai/flux/dev' }, false), true);
  assert.equal(rowHasDetailPage({ id: 'sana' }, false), true); // no endpoint read: let the page decide
});
