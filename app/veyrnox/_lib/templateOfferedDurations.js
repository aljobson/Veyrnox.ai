// Shared by the server-rendered recipe and the generation controls.
export function templateOfferedDurations(model, templateClip) {
  return templateClip ? [5] : model?.durations?.length ? model.durations : [5, 10];
}
