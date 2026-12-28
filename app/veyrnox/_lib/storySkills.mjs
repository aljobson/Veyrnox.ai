import { motionTemplates, startMotion } from './motionTemplates.mjs';

export { storySkills } from './storyPresets.mjs';

export function skillProject(skill) {
  const base = startMotion(motionTemplates.find(item=>item.id==='lost-map'));
  return {
    ...base, footage:false, subject:skill.sample, direction:skill.treatment, treatment:skill.mode,
    scenes:skill.shots.map(step=>({title:'',line:'',step})),
  };
}
