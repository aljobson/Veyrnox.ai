import { publicEffectCards } from '../../../lib/clientTemplates.js';
import { caseTabs } from '../../../lib/i18n/messages/motion/useCases.mjs';
import { UseCases } from './UseCases';

export function caseTab(value) {
  return caseTabs.find(([id])=>id===value) || caseTabs[0];
}

export function UseCaseDirectory({section,workspace=false}) {
  const [tab]=caseTab(section);
  const effects=tab==='photo-effects' || tab==='video-effects';
  const presets=effects ? publicEffectCards().filter(p=>p.photo===(tab==='photo-effects')) : [];
  return <UseCases key={tab} section={tab} presets={presets} workspace={workspace}/>;
}
