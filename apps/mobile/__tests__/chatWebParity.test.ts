declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync: (p: string, e: 'utf8') => string };
const path = require('path') as { join: (...p: string[]) => string };

describe('the native LLM chat mirrors the website workspace', () => {
    const read = (...parts: string[]) => fs.readFileSync(path.join(__dirname, '..', 'src', ...parts), 'utf8');
    const conversation = read('app', '(app)', 'chat', '[id].tsx');
    const workspaceEntry = read('app', '(app)', 'chat', 'index.tsx');
    const library = read('components', 'chat', 'ChatLibraryScreen.tsx');
    const deck = read('components', 'chat', 'ChatComposerDeck.tsx');
    const attachments = read('components', 'chat', 'AttachStrip.tsx');

    test('uses the website hierarchy instead of the old mobile control stack', () => {
        expect(conversation).toContain('<ChatComposerDeck');
        expect(conversation).toContain("t('chat.workspace.title')");
        expect(conversation).toContain('SKILL_GROUPS.map');
        expect(conversation).toContain('showManage');
        expect(conversation).not.toContain('<ReplyOptionsBar');
        expect(conversation).not.toContain('<AttachStrip');
    });

    test('opens the working conversation before the management library', () => {
        expect(workspaceEntry).toContain("router.replace({ pathname: '/chat/[id]'");
        expect(workspaceEntry).toContain("router.replace('/chat/new')");
        expect(workspaceEntry).not.toContain('Search chats');
        expect(conversation).toContain("router.push('/chat/library')");
        expect(library).toContain('Your workspace');
        expect(library).toContain('New chat');
    });

    test('keeps creation modes, reply setup, attachments and price in one command deck', () => {
        expect(deck).toContain("{ id: 'chat'");
        expect(deck).toContain("{ id: 'image'");
        expect(deck).toContain("{ id: 'video'");
        expect(deck).toContain("{ id: 'audio'");
        expect(deck).toContain("{ id: 'templates'");
        expect(deck).toContain('props.onTemplates()');
        expect(deck).toContain('props.onMake(item.id)');
        expect(deck).toContain('<AttachStrip');
        expect(deck).toContain('embedded');
        expect(deck).toContain("plural('chat.sendPrice', props.price)");
        expect(deck).toContain('minHeight: MIN_TARGET');
        expect(deck).toContain('<Text style={styles.attachGlyph}>@</Text>');
        expect(deck).toContain('MENU_ICONS.paperclip');
        expect(deck).toContain("accessibilityLabel={t('chat.attach.libraryLabel')}");
        expect(deck).toContain("accessibilityLabel={t('chat.attach.photosLabel')}");
        expect(deck).not.toContain('<ScrollView horizontal');
        expect(deck).toContain("flexWrap: 'wrap'");
        expect(attachments).toContain('MENU_ICONS.image');
        expect(attachments).toContain("accessibilityLabel={t('chat.attach.libraryLabel')}");
        expect(attachments).toContain('MENU_ICONS.paperclip');
        expect(attachments).toContain("accessibilityLabel={t('chat.attach.photosLabel')}");
    });

    test('wires the website agent, skill and research choices into the native request', () => {
        const chat = read('lib', 'chat.ts');
        expect(deck).toContain("setPicker('agent')");
        expect(deck).toContain("setPicker('skill')");
        expect(deck).toContain("props.onOptions({ ...chosen, thinking: false, web: false, research: true })");
        expect(deck).toContain("props.onOptions({ ...chosen, thinking: true, research: false })");
        expect(deck).not.toContain("thinking: true, web: false");
        expect(deck).toContain("props.onAgentMode('auto')");
        expect(deck).toContain('props.onSkill(item.id)');
        expect(deck).toContain('{SKILLS.map((item)');
        expect(deck).not.toContain("SKILLS.filter((item) => item.group !== 'Film')");
        expect(conversation).toContain('{SKILL_GROUPS.map((group)');
        expect(conversation).not.toContain("SKILL_GROUPS.filter((group) => group !== 'Film')");
        expect(conversation).toContain('agentMode={agentMode}');
        expect(conversation).toContain('onSkill={(skillId) => void chooseSkill(skillId)}');
        expect(chat).toContain("...(options.research ? { research: true } : {})");
        expect(chat).toContain("...(options.agentMode ? { agent_mode: options.agentMode } : {})");
    });

    test('offers bounded video frames only for image capable chat models', () => {
        expect(deck).toContain("label={t('chat.attach.video')}");
        expect(deck).toContain('props.imageExtra !== null');
        expect(deck).toContain('props.maxImages - props.images.length < 2');
        expect(conversation).toContain('pickVideoFrames(roomFor(images.length, maxImages))');
        expect(conversation).toContain('imageExtra={imageExtra}');
        expect(conversation).toContain('images.length : 0');
        const photos = read('lib', 'chatPhotos.ts');
        expect(photos).toContain('safeFrameCount(room)');
        expect(photos).toContain('validChatVideo(asset.fileSize, asset.duration, asset.mimeType)');
        expect(photos).toContain('extract(asset.uri, count)');
        expect(photos).toContain('resizer.prepare');
        expect(photos).toContain("contentType = 'image/jpeg'");
    });

    test('opens the matching Create mode from each media tab', () => {
        const panel = read('components', 'chat', 'MakePanel.tsx');
        expect(panel).toContain('initialKind?: Kind');
        expect(panel).toContain('setKind(initialKind)');
    });
});
