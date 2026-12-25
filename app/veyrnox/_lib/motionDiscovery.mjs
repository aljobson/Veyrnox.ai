export const goals = {
  viral:['effects','motion','social','rhythm'], marketing:['launch','creator','beauty','fashion'],
  presenter:['present','creator'], shop:['shop','beauty','fashion','launch'], design:['design'],
  story:['stories','spaces','rhythm'], season:['social'], business:['launch','present','spaces','design'],
};

export const starts = [
  ['guideShop','listing-set','shop'], ['guideLook','fit-check','fit'], ['guidePlan','trailer','story'],
  ['guideSpeech','podcast','text'], ['guideArtwork','poster','layout'],
];

export function filterState(params, groups) {
  const target = params.get('collection');
  const goal = params.get('goal');
  const group = groups.some(g=>g.id===target) ? target : '';
  const intent = !group && Object.hasOwn(goals,goal) ? goal : '';
  const ratio = params.get('frame');
  return { expanded:!!(group || intent || target==='motion-all'), group, intent,
    aspect:['9:16','1:1','16:9'].includes(ratio) ? ratio : '' };
}
