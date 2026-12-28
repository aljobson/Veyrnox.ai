export const caseTabs = [
  ['use-cases', 'Video Apps'],
  ['image-use-cases', 'Image Apps'],
  ['video-effects', 'Video Effects'],
  ['photo-effects', 'Photo Effects'],
];

export const caseText = {
  title: 'Use cases', sections: 'Browse by format', categories: 'Categories',
  videoTools: 'Video tools', imageTools: 'Image tools', skills: 'Story skills',
  mockups: 'Mockups', artboards: 'Designs', remixes: 'Remixes',
  marks: 'Logos', panels: 'Overlays', other: 'More templates', examples: 'Sample footage',
  open: 'Open', more: 'View more', less: 'Show less', clear: 'Clear search',
  credits: 'credits', skill: 'Skill', sample: 'Sample', design: 'Design',
  placements: 'Marketing', plans: 'Story and motion plans', 'illustrated-shorts': 'Anime and cartoons',
  'close-detail': 'ASMR', photography: 'Product photography', 'image-sets': 'Listing image sets',
};

export const videoTools = [
  ['Resize video', 'zoom', 'resize'],
  ['Video editor', 'documentary', '/app/editor'],
  ['Enhance video', 'precision', 'enhance'],
  ['Video background', 'runway', 'background'],
  ['Subtitle cleanup', 'guest', 'subtitles'],
  ['Extend a video', 'crane', '/app/create?workflow=extend'],
  ['Portrait lighting', 'get-ready', 'portrait'],
  ['Frame interpolation', 'sport', 'interpolate'],
  ['Start and end frames', 'match', '/app/create?workflow=frames&model=kling-3.0-standard-i2v'],
  ['Remove text', 'overlay', 'erase'],
  ['Video to video', 'wipe', '/app/create?workflow=restyle'],
  ['Animate a photo', 'petals', '/app/create?workflow=animate'],
  ['Sound effects', 'splash', '/app/create?workflow=sound'],
  ['Denoise video', 'night', 'denoise'],
  ['Video filters', 'neon', 'glow'],
  ['Animation enhancement', 'pixel-world', 'animation'],
];

export const imageTools = [
  ['Product photography','packshot','/app/templates?studioCard=shot-optics#motion-templates'],
  ['Image upscaler','wildlife','/app/create?workflow=upscale'],
  ['Garment fitting','fit-check','/app/templates?motion=fit-check&desk=tryOn#motion-templates'],
  ['Character creator','pet-school','/app/oddlings'],
  ['Listing set','listing-set','/app/templates?studioCard=set-optics#motion-templates'],
];

// These are editorial references. The destination supplies the selected treatment.
export const looks = [
  'packshot','floating','listing-set','shelf','flat-lay','ghost-form','precision','side-by-side','skin','splash','staging','billboard',
  'field','on-body','interior','eyewear','night','architecture','graduation','orbit','get-ready','pet-school','accessory',
  'pet-dance','poster','pixel-world','guest','kite','miniature','profile','fabric','river','birthday','sticker','mark','lost-map','smoke',
  'wedding','runway','founder','mirror','cafe','home','midnight','invite','wildlife','quest','weekend','pet-school','flyer','interior',
];
export const storyMedia = {
  kids:'lost-map',anime:'train',fruit:'ingredients',stick:'whiteboard',cinema:'trailer',cartoon:'pet-school',
  romance:'romance',adventure:'quest',fantasy:'cloudfall',suspense:'midnight',game:'pixel-world',drama:'guest',
};
