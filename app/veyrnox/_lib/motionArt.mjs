export { artDirections } from '../../../lib/i18n/messages/motion/artDirections.mjs';

const angles = [
  'Straight-on hero view with a clean silhouette.',
  'Three-quarter view from the left with clear depth.',
  'Close crop showing the most characteristic detail.',
  'Slightly elevated view with negative space at the top.',
  'Side profile showing the full outline.',
  'Wider contextual composition with the subject on the right.',
  'Low viewpoint with soft rim light along the silhouette.',
  'Symmetrical closing view with room below the subject.',
];

export function artProject(project,subject,direction,set){
  return {
    ...project, subject:subject.trim().slice(0,160), direction:direction.trim().slice(0,600),
    treatment:'singleArtwork', footage:false, elements:{},
    scenes:project.scenes.map((scene,i)=>({...scene,step:set?angles[i]:''})),
  };
}
