import { readFileSync } from 'fs';
import { join } from 'path';

// QA: the model name and price wrapped mid-phrase ("... 2 credits per / reply") in the narrow chat header.
describe('chat header model and price', () => {
    const source = readFileSync(join(__dirname, '../src/app/(app)/chat/[id].tsx'), 'utf8');
    test('the model name and the effective price each take one line of their own', () => {
        expect(source).toMatch(/numberOfLines=\{1\} style=\{styles\.modelMeta\}>\{model\.name\}</);
        expect(source).toMatch(/testID="chat-header-cost"[^>]*tone="warning" numberOfLines=\{1\}>\{isFree \? t\('chatDepth\.free'\) : plural\('chat\.perReply', price\)\}</);
        expect(source).not.toMatch(/model\.name\} · <Text/);
    });
});
