declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync: (p: string, e: 'utf8') => string };
const path = require('path') as { join: (...p: string[]) => string };

describe('the native Create workspace mirrors the website contract', () => {
    const screen = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'create', 'CreateForm.tsx'), 'utf8');

    // The form opens its panels from this file.
    const sheets = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'create', 'CreateOptionSheets.tsx'), 'utf8');
    const action = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'create', 'CreateAction.tsx'), 'utf8');
    const composer = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'create', 'CreateComposer.tsx'), 'utf8');
    // Phone one-screen layout: references, prompt, setting chips, one status line, pinned paid button.
    test('leads with references, prompt and settings, in one screen', () => {
        expect(screen).toContain('<CreateComposer');
        expect(screen).not.toContain("t('create.workspace.eyebrow')");
        expect(screen.indexOf('<SourceTiles')).toBeLessThan(screen.indexOf('<PromptBox'));
        expect(screen.indexOf('<PromptBox')).toBeLessThan(screen.indexOf('<OptionChipRow'));
        expect(screen.indexOf('<OptionChipRow')).toBeLessThan(screen.indexOf('<ComposerStatus'));
    });

    test('keeps price, balance, refund and the paid action together', () => {
        // The price is on the paid button; the balance is the header chip.
        expect(screen).toContain('costLine(price, n, freeLeft, unit)');
        expect(composer).toContain('headerCreditsOptions()');
        expect(screen).toContain('<CreateAction refund={price !== 0} action=');
        expect(action).toContain("t('create.workspace.refund')");
        expect(screen).toContain('const price = quote.total');
        expect(screen).toContain('pending.current.snapshot(');
        expect(screen).toContain('confirmedCredits: unit');
    });

    test('skill links open their own details sheets', () => {
        expect(screen).toContain("skillPromptHref('prompt-writer', prompt, model.id)");
        expect(sheets).toContain("skillPromptHref('fix-my-prompt', prompt, model.id)");
        expect(screen).not.toContain("router.push('/chat/skills')");
        // Each link in More closes the sheet first, then opens a page the app really has.
        expect(sheets).toContain('const leave = (href: Parameters<typeof router.push>[0]) => { onClose(); router.push(href); };');
        expect(sheets).toContain("leave('/oddlings')");
        expect(sheets).toContain("leave('/chat/skills')");
    });

    test('keeps references, drafts, model options, character and cinema controls', () => {
        expect(screen).toContain('<SourcePicker');
        expect(sheets).toContain('<CreateOptions');
        expect(sheets).toContain('<CharacterPanel');
        expect(sheets).toContain('<CameraPanel');
        expect(screen).toContain('useCreateDraftPersistence');
        expect(fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'useCreateDraftPersistence.ts'), 'utf8')).toContain('saveDraft(draft, undefined, owner, sceneServices.current.api, current, shown, edited, undefined, form)');
        expect(fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'create', 'createFormStyles.ts'), 'utf8')).toContain('minHeight: MIN_TARGET');
    });
});
