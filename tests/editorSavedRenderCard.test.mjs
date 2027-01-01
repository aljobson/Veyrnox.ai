import test from 'node:test';
import assert from 'node:assert/strict';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { tOr, translator } from '../lib/i18n/translate.mjs';
import { SAVED_RENDER_MAX_BYTES } from '../app/veyrnox/_lib/editorSavedRender.mjs';
import { renderScenario } from './helpers/appI18nRound6.mjs';

const card = size_bytes => ({ area: 'saved', name: 'RenderCard', states: ['blob:test', '', '', false],
    props: { actor: 'test-user', onRemove: () => {}, row: { id: 'render', label: 'Phone edit', width: 1920, height: 1080, seconds: 105, frame_rate: 30, expires_at: '2027-04-01T12:00:00Z', size_bytes } } });

test('a saved video too large for Publish says so in every language, and asks for no rights confirmation', async () => {
    for (const { code } of LOCALES) {
        const messages = await appMessagesFor(code), html = renderScenario(card(SAVED_RENDER_MAX_BYTES + 1), code, messages);
        assert.ok(html.includes(messages['app.editor.saved.tooLarge'].replaceAll("'", '&#x27;')), code);
        assert.doesNotMatch(html, /type="checkbox"/, code);
        assert.ok(!html.includes(messages['app.editor.saved.prepare']), code);
        assert.ok(html.includes(messages['app.editor.saved.download']), code);
    }
});

test('a saved video that Publish can take keeps its rights confirmation', async () => {
    const messages = await appMessagesFor('en'), html = renderScenario(card(SAVED_RENDER_MAX_BYTES), 'en', messages);
    assert.match(html, /type="checkbox"/);
    assert.ok(html.includes(messages['app.editor.saved.prepare']));
    assert.ok(!html.includes(messages['app.editor.saved.tooLarge']));
});

test('the Editor says why a large saved video cannot be imported, in every language', async () => {
    for (const { code } of LOCALES) {
        const t = translator(code, await appMessagesFor(code)), general = t('app.editor.media.importFailed');
        const shown = tOr(t, 'app.editor.media.error.saved_too_large', general);
        assert.notEqual(shown, general, code);
        assert.match(shown, /50/, code);
    }
});
