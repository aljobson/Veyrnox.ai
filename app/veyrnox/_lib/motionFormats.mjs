// Shared by project validation, the editor's format controls and frame export.
export const palette = ['#55f2d6', '#b99aff', '#f1c75b', '#ff9678', '#91e8ff', '#f99dc8'];
export const coreFormats = { '9:16': [720, 1280], '1:1': [1080, 1080], '16:9': [1280, 720] };
export const formats = {
  ...coreFormats, '4:3':[1280,960], '3:4':[960,1280], '21:9':[1680,720],
  '4:5':[864,1080], '5:4':[1080,864], '3:2':[1440,960], '2:3':[960,1440],
};
export const clipLengths = [6,15,30,60];
export const sceneLengths = [2, 3, 4, 5, 6, 8, 10];
