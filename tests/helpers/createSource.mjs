import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
export function createSourceFiles() {
  const folders = ['app/veyrnox/app/create/', 'app/veyrnox/_components/create/'];
  return ['app/veyrnox/app/create/page.js', ...folders.flatMap(folder => readdirSync(new URL(folder, root))
    .filter(name => name.endsWith('.js') && name !== 'page.js').sort().map(name => folder + name))];
}
export function readCreateSource() {
  return createSourceFiles().map(file => readFileSync(new URL(file, root), 'utf8')).join('\n');
}
