declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync: (path: string, encoding: 'utf8') => string };
const path = require('path') as { join: (...parts: string[]) => string };

describe('build 83 Creative tools', () => {
    const route = fs.readFileSync(path.join(__dirname, '..', 'src', 'app', '(app)', 'features', 'index.tsx'), 'utf8');
    const mock = fs.readFileSync(path.join(__dirname, '..', 'dev', 'mock-server.mjs'), 'utf8');

    test('keeps the released guided directory and opens Create', () => {
        expect(route).toContain('Make the exact thing you need');
        expect(route).toContain("title: 'AI Avatar Generator'");
        expect(route).toContain("title: 'Talking Avatar'");
        expect(route).toContain("title: 'Product Video Generator'");
        expect(route).toContain("pathname: '/create/[modelId]'");
    });

    test('the simulator catalogue contains every model used by the directory', () => {
        const ids = [...route.matchAll(/modelId: '([^']+)'/g)].map((match) => match[1]);
        for (const id of new Set(ids)) expect(mock).toContain(`id: '${id}'`);
    });
});
