// Synthetic flow: the real Chat page in a real browser with a stored reply. No provider, model output or database.
import { test, expect, installProductFixtures } from './fixtures/authenticated-product.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const THREAD = '00000000-0000-4000-8000-000000000077';
const PROMPT = 'A quiet harbour at sunrise with small wooden boats, soft golden light on calm water, seagulls in the distance, wide cinematic shot, film grain';
const MODEL = { id: 'synthetic-chat', name: 'Synthetic chat', maker: 'other', maker_label: 'Other', credits_per_reply: 2, max_reply_tokens: 1024, gated: false, options: {} };
const CHAT = { id: THREAD, model_id: MODEL.id, title: 'Synthetic harbour', system_prompt: '', pinned: false, folder_id: null };
const MESSAGES = [
  { id: '00000000-0000-4000-8000-000000000078', role: 'user', content: 'Make a picture of a harbour' },
  { id: '00000000-0000-4000-8000-000000000079', role: 'assistant', status: 'complete', credits: 2, content: `Here is your idea.\n\n\`\`\`studio\n${JSON.stringify({ model: 'flux-2-pro', prompt: PROMPT })}\n\`\`\`` },
];

async function openChat(page) {
  const fixture = await installProductFixtures(page, { routes: async ({ url, origin, method, json }) => {
    if (url.origin !== origin || method !== 'GET') return false;
    if (url.pathname === '/api/v1/chat/models') return json({ models: [MODEL], max_reply_tokens: 1024, max_attachments: 4, max_image_edge: 2048 });
    if (url.pathname === '/api/v1/chat/threads') return json({ threads: [CHAT] });
    if (url.pathname === `/api/v1/chat/threads/${THREAD}`) return json({ thread: CHAT, messages: MESSAGES });
    return false;
  } });
  expect((await fixture.open('/app/chat')).status()).toBe(200);
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
}

/** The button lies inside every box that cuts what sticks out, is at least `least` wide and high, and takes a press. */
async function expectWhole(button, least, message) {
  const seen = await button.evaluate(element => {
    const box = element.getBoundingClientRect();
    let left = 0, right = window.innerWidth;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowX === 'visible') continue;
      const edge = parent.getBoundingClientRect();
      left = Math.max(left, edge.left); right = Math.min(right, edge.right);
    }
    return { whole: box.left >= left - 0.5 && box.right <= right + 0.5, width: box.width, height: box.height };
  });
  expect(seen.whole, `${message}: not cut`).toBe(true);
  expect(Math.min(seen.width, seen.height), `${message}: size`).toBeGreaterThanOrEqual(least);
}

test('synthetic Studio card with a long prompt keeps Open on the screen at phone and desktop widths', async ({ page }) => {
  expect(PROMPT.length).toBeGreaterThanOrEqual(135);
  await openChat(page);
  const drawer = page.getByRole('button', { name: 'Chats', exact: true });
  if (await drawer.isVisible()) await drawer.click();
  await page.getByRole('button', { name: CHAT.title, exact: true }).click({ position: { x: 20, y: 12 } });
  const open = page.getByRole('list', { name: 'Studio drafts', exact: true }).getByRole('button');
  await expect(open).toBeVisible();
  for (const width of [320, 390, 1180]) {
    await page.setViewportSize({ width, height: 844 });
    await expectWhole(open, 36, `Open at ${width}`);
    await open.click({ trial: true });
  }
});

test('synthetic Chat composer shows the whole row of controls with Send at 320, 375 and 390 in every language', async ({ page }) => {
  await openChat(page);
  await page.getByLabel('Message', { exact: true }).fill('Hello');
  const send = page.getByRole('button', { name: /^Send · / });
  const row = send.locator('xpath=..');
  for (const { code, dir } of LOCALES) {
    const text = await appMessagesFor(code);
    // The local build speaks English only, so each language's own labels are put on the two buttons that have words.
    await row.evaluate((element, { labels, direction }) => {
      document.documentElement.dir = direction;
      element.querySelectorAll('button[aria-haspopup="menu"]').forEach((button, i) => { [...button.querySelectorAll('span')].at(-1).textContent = labels[i]; });
    }, { labels: [text['app.chat.agent.confirm'].length > text['app.chat.agent.auto'].length ? text['app.chat.agent.confirm'] : text['app.chat.agent.auto'], text['app.chat.agent.skill']], direction: dir || 'ltr' });
    for (const width of [320, 375, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const buttons = await row.locator('button').all();
      expect(buttons, `${code} at ${width}`).toHaveLength(4);
      for (const [i, button] of buttons.entries()) await expectWhole(button, 44, `${code} at ${width}, control ${i + 1}`);
      await send.click({ trial: true });
    }
  }
});
