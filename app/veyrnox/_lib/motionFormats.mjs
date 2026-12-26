// Shared by project validation, the editor's format controls and frame export.
export const palette = ['#55f2d6', '#b99aff', '#f1c75b', '#ff9678', '#91e8ff', '#f99dc8'];
export const coreFormats = { '9:16': [720, 1280], '1:1': [1080, 1080], '16:9': [1280, 720] };
export const formats = {
  ...coreFormats, '4:3':[1280,960], '3:4':[960,1280], '21:9':[1680,720],
  '4:5':[864,1080], '5:4':[1080,864], '3:2':[1440,960], '2:3':[960,1440],
};
// Fit the long and short edges within the requested output envelope.
export const videoSizes = { '480p':[854,480], '720p':[1280,720], '1080p':[1920,1080], '4K':[3840,2160] };
export const stillSizes = { '1K':[1024,1024], '2K':[2048,2048], '4K':[4096,4096] };
export function outputSize(ratio,selection,options) {
  const [w,h]=formats[ratio];
  if(!Object.hasOwn(options,selection)) return [w,h];
  const [long,short]=options[selection];
  const factor=Math.min(long/Math.max(w,h),short/Math.min(w,h));
  return [w,h].map(n=>Math.round(n*factor/2)*2);
}

export const clipLengths = [6,15,30,60];
export const sceneLengths = [2, 3, 4, 5, 6, 8, 10, 15, 20, 30];
