import { ToolsDirectory } from './ToolsDirectory';

const SOURCES = new Set(['image', 'video', 'audio']);

export default async function AppToolsPage({ searchParams }) {
  const params = await searchParams;
  const source = SOURCES.has(params?.source) ? params.source : 'image';
  return <ToolsDirectory source={source} />;
}
