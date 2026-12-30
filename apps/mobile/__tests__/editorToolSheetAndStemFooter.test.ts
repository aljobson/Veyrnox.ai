declare const require: (id: string) => { readFileSync(path: string, utf8: string): string };
declare const __dirname: string;
const read = (rel: string) => require('fs').readFileSync(`${__dirname}/../src/${rel}`, 'utf8');

describe('editor tool panels sit in a bottom sheet', () => {
    const screen = read('components/editor/FullEditorScreen.tsx');
    it('renders the inspector inside EditorToolSheet, not as an inline flex sibling', () => {
        expect(screen).toMatch(/<EditorToolSheet[\s\S]*styles\.inspector[\s\S]*<\/EditorToolSheet>/);
    });
    it('scrolls the field being typed in into view when the panel gets shorter', () => {
        expect(screen).toMatch(/<KeyboardFormScrollView testID="editor-tool-panel"/);
    });
    it('keeps the five-tab simple dock available while its tool panel is open', () => {
        expect(screen).toMatch(/\{advanced \? null : <SimpleEditorBar/);
        expect(screen).not.toMatch(/\{advanced \|\| panelOpen \? null : <SimpleEditorBar/);
    });
    it('takes its size and place from the measured workspace, which the preview also uses', () => {
        expect(screen).toMatch(/testID="editor-workspace" ref=\{workspaceRef\} onLayout=\{onWorkspaceLayout\}/);
        expect(screen).toMatch(/testID="editor-preview-frame" onLayout=\{onPictureLayout\}/);
        expect(screen).toMatch(/<EditorToolSheet[^>]*bottom=\{sheetBottom\} height=\{sheetHeight\}/);
    });
});

describe('stems result footer', () => {
    const job = read('app/(app)/job/[id].tsx');
    it('renders the expiry footer inside the stems scroll content, after the player', () => {
        const stems = job.slice(job.indexOf('<StemList'), job.indexOf(') : asset ? ('));
        expect(stems).toContain('{retentionFooter}');
        expect(job).toMatch(/\(stems\.length > 0 && asset\) \|\| inlineOutput \? null : retentionFooter/);
    });
});
