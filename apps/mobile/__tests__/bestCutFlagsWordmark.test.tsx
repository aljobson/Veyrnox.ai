import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { BestCutSettings } from '../src/components/editor/BestCutSettings';
import { brandText } from '../src/components/BrandText';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
jest.mock('../src/lib/bestCutSettings', () => ({ readBestCutSettings: async () => ({ captions: true, language: 'auto' }), writeBestCutSettings: async () => {} }));
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
test('the transcription language explains paid provider behavior', async () => {
    await act(async () => root.render(<BestCutSettings />));
    expect(root.container.queryAll(n => n.children.includes(t('bestCut.languageHelp'))).length).toBeGreaterThan(0);
    expect(t('bestCut.languageHelp')).toMatch(/transcription service/i);
    expect(t('bestCut.languageHelp')).toMatch(/may cost credits/i);
});
test('the consent text prints the brand as the bold wordmark VEYRNOX.ai', () => {
    const parts = brandText(t('bestCut.consent')) as any[];
    const brand = parts.filter(p => p.props?.style?.fontFamily);
    expect(brand).toHaveLength(1);
    expect(brand[0].props.children.join('')).toBe('VEYRNOX.ai');
    expect(brand[0].props.style.fontWeight).toBe('900');
    expect(parts.filter(p => !p.props?.style?.fontFamily).map(p => p.props.children).join('')).not.toContain('Veyrnox.ai');
});
