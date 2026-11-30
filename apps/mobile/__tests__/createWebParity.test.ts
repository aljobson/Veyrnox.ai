declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync: (p: string, e: 'utf8') => string };
const path = require('path') as { join: (...p: string[]) => string };

describe('the native Create workspace mirrors the website contract', () => {
    const screen = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', '(app)', 'create', '[modelId].tsx'), 'utf8');

    test('leads with the stage, prompt, references and settings hierarchy', () => {
        const header = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'create', 'FormHeader.tsx'), 'utf8');
        expect(screen).toContain('<FormHeader');
        expect(screen).not.toContain("t('create.workspace.eyebrow')");
        expect(header).toContain("t('create.workspace.stageHelp')");
        expect(screen).toContain("t('create.workspace.references')");
        expect(screen).toContain("t('create.workspace.prompt')");
        expect(screen).toContain("t('create.workspace.settings')");
    });

    test('keeps price, balance, refund and the paid action together', () => {
        expect(screen).toContain("t('create.workspace.total')");
        expect(screen).toContain("t('create.workspace.balance'");
        expect(screen).toContain("t('create.workspace.generate'");
        expect(screen).toContain("t('create.workspace.refund')");
        expect(screen).toContain('const price = quote.total');
        expect(screen).toContain('pending.current.snapshot(');
        expect(screen).toContain('confirmedCredits: unit');
    });

    test('skill links open their own details sheets', () => {
        expect(screen).toContain("skillPromptHref('prompt-writer', prompt, model.id)");
        expect(screen).toContain("skillPromptHref('fix-my-prompt', prompt, model.id)");
        expect(screen).not.toContain("router.push('/chat/skills')");
    });

    test('keeps references, drafts, model options, character and cinema controls', () => {
        expect(screen).toContain('<SourcePicker');
        expect(screen).toContain('<CreateOptions');
        expect(screen).toContain('<CharacterPanel');
        expect(screen).toContain('<CameraPanel');
        expect(screen).toContain('useCreateDraftPersistence');
        expect(fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'useCreateDraftPersistence.ts'), 'utf8')).toContain('saveDraft(draft, undefined, owner, sceneServices.current.api, current, shown, edited, undefined, form)');
        expect(fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'create', 'createFormStyles.ts'), 'utf8')).toContain('minHeight: MIN_TARGET');
    });
});
