// All of these choices are local. They never become provider parameters.
export const filmTools = ['resize','enhance','animation','denoise','relight','subtitles','erase','interpolate','stabilize','flicker','background','glow','portrait'];
export const motionPass = { interpolate:'optical-flow', stabilize:'stabilize', flicker:'flicker', background:'replace-background', glow:'person-glow', portrait:'person-light' };

export function filmToolHref(tool) {
  return '/app/create?workflow=video&finish=1&filmTool=' + tool;
}

export function personTool(tool) { return ['background','glow','portrait'].includes(tool); }

export function processingLimit(tool) {
  return tool === 'interpolate' || personTool(tool) ? 10 : 30;
}

export async function processSingleClip(file, settings, signal, progress) {
  const { tool, rate, strength, colour, processHeight } = settings;
  const optical = tool === 'interpolate';
  const person = personTool(tool);
  const run = person ? (await import('./editorVisionVideo.mjs')).processVisionVideo
    : (await import('./editorMotionVideo.mjs')).processMotionVideo;
  signal.throwIfAborted();
  const setup = {
    tool:motionPass[tool], signal, height: optical ? 480 : processHeight,
    frameRate:optical ? rate : 30,
    ...(person && { colour:colour.slice(1).match(/../g).map(s=>parseInt(s,16)) }),
    ...(tool==='portrait' ? {lightAngle:settings.angle,lightExposure:strength/100,lightAmbient:-.1}
      : {strength:tool==='background' ? 1 : strength/100}),
    onProgress:({stage,done,total})=>{
      const start = person || optical ? 0 : 20;
      if (stage === 'model') return;
      const fraction = Math.min(1,done/total);
      progress(Math.floor(stage==='analyse' ? 20*fraction : start+(100-start)*fraction));
    },
  };
  const {blob,report} = await run(file,setup);
  if (person && !report.personFrames) throw Error('filmNoSubject');
  return {blob,...report,audio:report.audioPreserved};
}
